"""Run studies in the background and keep files tidy."""
from __future__ import annotations

import datetime as dt
import logging
import secrets
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
from sqlalchemy import delete, select, update

from .config import GUEST_DAYS, STORAGE
from .db import Dataset, Login, SessionLocal, Study, User, now
from .engine.data import DataError
from .engine.study import run_study

log = logging.getLogger("gaplens")
FILES = STORAGE / "files"
FILES.mkdir(parents=True, exist_ok=True)
_pool: ThreadPoolExecutor | None = None


def open_pool() -> None:
    global _pool
    _pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="study")


def close_pool() -> None:
    if _pool:
        _pool.shutdown(wait=False, cancel_futures=True)


def new_id() -> str:
    return secrets.token_hex(8)


def file_of(dataset_id: str) -> Path:
    return FILES / f"{dataset_id}.parquet"


def load(dataset_id: str) -> pd.DataFrame:
    f = file_of(dataset_id)
    if not f.exists():
        raise DataError("The file behind this study is gone. Upload it again.")
    df = pd.read_parquet(f)
    for c in df.columns:
        if not pd.api.types.is_numeric_dtype(df[c]) and not pd.api.types.is_datetime64_any_dtype(df[c]):
            df[c] = df[c].astype(object).where(df[c].notna(), None)
    return df


def start(study_id: str) -> None:
    assert _pool, "the server has not started"
    _pool.submit(_run, study_id)


def _run(study_id: str) -> None:
    def save(**values) -> None:
        with SessionLocal() as db:
            db.execute(update(Study).where(Study.id == study_id).values(**values))
            db.commit()

    with SessionLocal() as db:
        s = db.get(Study, study_id)
        if not s:
            return
        dataset_id, setup = s.dataset_id, s.setup
    try:
        r = run_study(load(dataset_id), setup.get("target"), setup.get("time"), setup.get("hidden"), setup.get("answers"), lambda p, text: save(progress=p, step=text))
        kinds = {v: sum(d["verdict"] == v for d in r["gaps"]) for v in ("mcar", "mar", "mnar", "rule", "unclear")}
        summary = {"cells_pct": r["cells_pct"], "cells_empty": r["cells_empty"], "rows": r["rows"], "columns": r["columns"], "gap_columns": len(r["gaps"]), "complete_pct": r["complete_pct"],
                   "kinds": kinds, "verdict": r["verdict"], "target": r["target"], "shares": [[d["name"], d["pct"], d["verdict"]] for d in r["gaps"][:12]]}
        save(status="done", progress=100, step="Finished", result=r, summary=summary, plan=r["plan"])
    except DataError as e:
        save(status="failed", step=str(e)[:200])
    except Exception:
        log.exception("Study %s failed", study_id)
        save(status="failed", step="Something in this file could not be processed. Check the target and time columns, then run it again.")


def drop_dataset(dataset_id: str) -> None:
    file_of(dataset_id).unlink(missing_ok=True)


def tidy_up() -> None:
    """On start: close interrupted studies, remove old guests, expired logins and unused files."""
    with SessionLocal() as db:
        db.execute(update(Study).where(Study.status == "running").values(status="failed", step="The server stopped during this study. Run it again."))
        db.execute(delete(Login).where(Login.expires < now()))
        db.execute(delete(User).where(User.is_guest, User.created < now() - dt.timedelta(days=GUEST_DAYS)))
        used = select(Study.dataset_id)
        db.execute(delete(Dataset).where(Dataset.id.not_in(used), Dataset.created < now() - dt.timedelta(days=1)))
        db.commit()
        known = set(db.scalars(select(Dataset.id)))
    for f in FILES.glob("*.parquet"):
        if f.stem not in known:
            f.unlink(missing_ok=True)
