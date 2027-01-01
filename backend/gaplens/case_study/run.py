"""The bank complaints study and the accuracy test. Takes a few minutes.

    python -m gaplens.case_study.run
"""
from __future__ import annotations

import json
import time

import numpy as np
import pandas as pd

from ..config import CASE_STUDY_FILE, ROOT
from ..engine.filler import GapFiller
from ..engine.mechanism import diagnose
from ..engine.study import run_study

DATA = ROOT / "data" / "complaints.parquet"


def chance(z: np.ndarray, share: float) -> np.ndarray:
    """Logistic chances that average to the wanted share."""
    low, high = -40.0, 40.0
    for _ in range(80):
        mid = (low + high) / 2
        p = 1 / (1 + np.exp(-(mid + z)))
        low, high = (mid, high) if p.mean() < share else (low, mid)
    return p


def scale(v: np.ndarray) -> np.ndarray:
    return (v - v.mean()) / v.std()


def people(r: np.random.Generator, n: int) -> pd.DataFrame:
    """A small invented population in which income depends on age and education."""
    age = r.normal(45, 14, n)
    edu = r.choice(["school", "college", "university"], n, p=[.4, .35, .25])
    income = np.exp((20 + .5 * age + pd.Series(edu).map({"school": 0, "college": 8, "university": 20}).to_numpy() + r.normal(0, 10, n)) / 40)
    return pd.DataFrame({"age": age, "education": edu, "hours": r.poisson(38, n).astype(float), "city": r.choice(list("ABCDEFG"), n), "score": r.normal(0, 1, n), "income": income})


def hide(d: pd.DataFrame, column: str, by: str, r: np.random.Generator, share: float, driver: str) -> pd.DataFrame:
    z = {"mcar": np.zeros(len(d)), "mar": 1.0 * scale(d[driver].to_numpy(float)), "mnar": 1.0 * scale(d[column].rank().to_numpy(float))}[by]
    out = d.copy()
    out.loc[r.random(len(d)) < chance(z, share), column] = np.nan
    return out


def accuracy(repeats: int = 100) -> list[dict]:
    """How often is the verdict right when we decide why the cells are empty?"""
    r, rows = np.random.default_rng(2026), []
    for n in (500, 2000):
        for share in (0.1, 0.3):
            for by in ("mcar", "mar", "mnar"):
                v = pd.Series([diagnose(hide(people(r, n), "income", by, r, share, "age"), "income", ["age", "education", "hours", "city", "score"])["verdict"] for _ in range(repeats)])
                rows.append({"rows": n, "share": share, "truth": by, **{k: int((v == k).sum()) for k in ("mcar", "mar", "unclear")}, "repeats": repeats})
                print("  ", rows[-1])
    return rows


def bias(d: pd.DataFrame, repeats: int = 30) -> list[dict]:
    """Hide 30% of a real column in three ways, fill it, and see how far the average moves."""
    r, rows = np.random.default_rng(7), []
    column, driver = "company_hist_relief_rate", "log_volume"
    for i in range(repeats):
        s = d.sample(4000, random_state=i).reset_index(drop=True)
        truth, sd = s[column].mean(), s[column].std()
        for by in ("mcar", "mar", "mnar"):
            h = hide(s, column, by, r, 0.3, driver)
            rows.append((by, "rows", (h[column].mean() - truth) / sd, h[column].std() / sd))
            for m in ("simple", "knn", "chain"):
                f = GapFiller({column: m}, seed=i).fit_transform(h)[column]
                rows.append((by, m, (f.mean() - truth) / sd, f.std() / sd))
    t = pd.DataFrame(rows, columns=["truth", "method", "shift", "spread"]).groupby(["truth", "method"]).agg(shift=("shift", "mean"), se=("shift", "sem"), spread=("spread", "mean"))
    return [{"truth": k[0], "method": k[1], **{c: round(float(v), 4) for c, v in row.items()}} for k, row in t.iterrows()]


def main() -> None:
    start = time.time()
    d = pd.read_parquet(DATA)
    for c in d.select_dtypes("category"):
        d[c] = d[c].astype(object).where(d[c].notna(), None)
    print(f"{len(d):,} complaints")
    result = run_study(d, "got_money_back", "date_received", progress=lambda p, t: print(f"  {p}% {t}") if p % 10 == 0 else None)
    full = d[["company_hist_relief_rate", "company_hist_untimely_rate", "product_group", "submitted_via", "company_complaints_30d"]].dropna().reset_index(drop=True)
    full["log_volume"] = np.log1p(full.pop("company_complaints_30d"))
    print("Bias test")
    b = bias(full)
    print(pd.DataFrame(b).to_string(index=False))
    print("Accuracy test")
    a = accuracy()
    by_channel = d.narrative_words.isna().groupby(d.submitted_via).agg(["mean", "size"]).sort_values("size", ascending=False)
    CASE_STUDY_FILE.write_text(json.dumps({
        "result": result, "bias": b, "accuracy": a,
        "channels": [{"label": k, "rate": round(float(v["mean"]), 4), "rows": int(v["size"])} for k, v in by_channel.iterrows()],
        "start": str(d.date_received.min().date()), "end": str(d.date_received.max().date())}, indent=1, allow_nan=False), encoding="utf-8")
    print(f"Saved in {time.time() - start:.0f} seconds")


if __name__ == "__main__":
    main()
