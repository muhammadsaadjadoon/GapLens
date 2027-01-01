"""HTTP API and hosting for the web app."""
from __future__ import annotations

import base64
import binascii
import json
import re
from contextlib import asynccontextmanager
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import func, select

from . import __version__, jobs
from .config import CASE_STUDY_FILE, FRONTEND_DIST, MAX_UPLOAD_MB, SAMPLES
from .db import Dataset, Login, Study, User
from .engine.codegen import write_script
from .engine.data import DataError, describe, read_table
from .engine.study import check_plan, fill_table, preview_fill, score_plan
from .security import Db, Me, check_password, cleared, failed, hash_password, optional_user, same_site, sign_in, sign_out, slow_down

SAMPLE_INFO = {
    "survey": {"title": "Employee survey", "about": "Who leaves the company?", "source": "Made up, so the reason for every gap is known"},
    "complaints": {"title": "Bank complaints", "about": "Who gets money back?", "source": "Real, from the US consumer bureau"},
    "air": {"title": "New York air", "about": "How warm will it be?", "source": "Real, summer of 1973"},
}


@asynccontextmanager
async def lifespan(_: FastAPI):
    jobs.tidy_up()
    jobs.open_pool()
    yield
    jobs.close_pool()


app = FastAPI(title="GapLens API", version=__version__, lifespan=lifespan, dependencies=[Depends(same_site)])


@app.exception_handler(DataError)
def data_error(_: Request, e: DataError) -> JSONResponse:
    return JSONResponse({"detail": str(e)}, 422)


# Accounts ------------------------------------------------------------------

Name = Annotated[str, Field(min_length=1, max_length=80)]
Password = Annotated[str, Field(min_length=8, max_length=200)]


class Clean(BaseModel):
    @field_validator("name", "role", mode="before", check_fields=False)
    @classmethod
    def trim(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v


class Register(Clean):
    name: Name
    email: EmailStr
    password: Password


class SignIn(BaseModel):
    email: Annotated[str, Field(max_length=254)]
    password: Annotated[str, Field(max_length=200)]


class ProfileChange(Clean):
    name: Name | None = None
    role: Annotated[str, Field(max_length=80)] | None = None
    avatar: Annotated[str, Field(max_length=700_000)] | None = None


class PasswordChange(BaseModel):
    current: Annotated[str, Field(max_length=200)]
    new: Password


class Confirm(BaseModel):
    password: Annotated[str, Field(max_length=200)] = ""


def me_view(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "role": u.role, "avatar": u.avatar, "guest": u.is_guest, "since": u.created.isoformat() + "Z"}


@app.get("/api/me")
def me(user: Annotated[User | None, Depends(optional_user)]) -> dict:
    return {"user": me_view(user) if user else None}


@app.post("/api/auth/register", status_code=201)
def register(body: Register, response: Response, db: Db, user: Annotated[User | None, Depends(optional_user)]) -> dict:
    """Create an account. A guest keeps their work: the guest becomes the account."""
    email = body.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists. Sign in instead.")
    if user and user.is_guest:
        user.name, user.email, user.password, user.is_guest = body.name, email, hash_password(body.password), False
        db.commit()
        return {"user": me_view(user)}
    user = User(name=body.name, email=email, password=hash_password(body.password))
    db.add(user)
    db.commit()
    sign_in(db, user, response)
    return {"user": me_view(user)}


@app.post("/api/auth/login")
def login(body: SignIn, response: Response, db: Db) -> dict:
    email = body.email.strip().lower()
    slow_down(email)
    user = db.scalar(select(User).where(User.email == email))
    if not check_password(body.password, user.password if user else None):
        failed(email)
        raise HTTPException(401, "Email or password is not correct.")
    cleared(email)
    sign_in(db, user, response)
    return {"user": me_view(user)}


@app.post("/api/auth/guest", status_code=201)
def guest(response: Response, db: Db) -> dict:
    user = User(name="Guest", is_guest=True)
    db.add(user)
    db.commit()
    sign_in(db, user, response)
    return {"user": me_view(user)}


@app.post("/api/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: Db) -> None:
    sign_out(db, request, response)


@app.patch("/api/me")
def change_profile(body: ProfileChange, user: Me, db: Db) -> dict:
    if body.name is not None:
        user.name = body.name
    if body.role is not None:
        user.role = body.role
    if body.avatar is not None:
        user.avatar = _picture(body.avatar) if body.avatar else None
    db.commit()
    return {"user": me_view(user)}


def _picture(url: str) -> str:
    m = re.fullmatch(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)", url)
    try:
        raw = base64.b64decode(m[2], validate=True) if m else b""
    except binascii.Error:
        raw = b""
    start = {b"\x89PNG": "png", b"\xff\xd8\xff": "jpeg", b"RIFF": "webp"}
    if not m or not any(raw.startswith(k) and v == m[1] for k, v in start.items()):
        raise HTTPException(422, "Choose a PNG, JPG or WebP picture.")
    return url


@app.post("/api/me/password", status_code=204)
def change_password(body: PasswordChange, user: Me, db: Db, request: Request, response: Response) -> None:
    """Change the password and sign out every other device."""
    key = f"password:{user.id}"
    slow_down(key)
    if not check_password(body.current, user.password):
        failed(key)
        raise HTTPException(422, "The current password is not correct.")
    user.password = hash_password(body.new)
    db.query(Login).filter(Login.user_id == user.id).delete()
    db.commit()
    sign_in(db, user, response)


@app.post("/api/me/delete", status_code=204)
def delete_account(body: Confirm, user: Me, db: Db, response: Response) -> None:
    key = f"password:{user.id}"
    slow_down(key)
    if not user.is_guest and not check_password(body.password, user.password):
        failed(key)
        raise HTTPException(422, "The password is not correct.")
    for d in db.scalars(select(Dataset.id).where(Dataset.user_id == user.id)):
        jobs.drop_dataset(d)
    db.delete(user)
    db.commit()
    response.delete_cookie("gaplens_session", path="/")


# Tables ---------------------------------------------------------------------

def _store(db: Db, user: User, name: str, raw: bytes) -> dict:
    df = read_table(name, raw)
    d = Dataset(id=jobs.new_id(), user_id=user.id, name=name, rows=len(df), info=describe(df))
    df.to_parquet(jobs.file_of(d.id), index=False)
    db.add(d)
    db.commit()
    return {"id": d.id, "name": d.name, **d.info}


@app.get("/api/samples")
def samples() -> list[dict]:
    return [{"id": k, **v} for k, v in SAMPLE_INFO.items()]


@app.post("/api/datasets/sample/{name}", status_code=201)
def use_sample(name: Literal["survey", "complaints", "air"], user: Me, db: Db) -> dict:
    d = _store(db, user, f"{name}.csv", (SAMPLES / f"{name}.csv").read_bytes())
    return {**d, "suggested": {**d["suggested"], "target": {"survey": "left_company", "complaints": "got_money_back", "air": "temperature_f"}[name]}}


@app.post("/api/datasets", status_code=201)
def upload(file: Annotated[UploadFile, File()], user: Me, db: Db) -> dict:
    raw = file.file.read(MAX_UPLOAD_MB * 1024 * 1024 + 1)
    if len(raw) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"The file is larger than {MAX_UPLOAD_MB} MB. Upload a sample of the rows.")
    return _store(db, user, Path(file.filename or "table.csv").name[:200], raw)


# Studies --------------------------------------------------------------------

Method = Literal["leave", "simple", "flag", "label", "knn", "chain", "drop"]


class NewStudy(Clean):
    dataset_id: str
    name: Annotated[str, Field(min_length=1, max_length=120)]
    target: str | None = None
    time: str | None = None
    hidden: dict[str, list[str]] = {}
    answers: dict[str, Literal["yes", "no", "unsure"]] = {}


class StudyChange(Clean):
    name: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    plan: dict[str, Method] | None = None
    answers: dict[str, Literal["yes", "no", "unsure"]] | None = None


class Plan(BaseModel):
    plan: dict[str, Method]


def _own(db: Db, user: User, study_id: str) -> Study:
    s = db.get(Study, study_id)
    if not s or s.user_id != user.id:
        raise HTTPException(404, "This study does not exist.")
    return s


def _done(s: Study) -> dict:
    if s.status != "done":
        raise HTTPException(409, "This study is not finished.")
    return s.result


def _card(s: Study, file_name: str) -> dict:
    return {"id": s.id, "name": s.name, "file": file_name, "status": s.status, "progress": s.progress, "step": s.step, "summary": s.summary, "created": s.created.isoformat() + "Z"}


@app.post("/api/studies", status_code=201)
def new_study(body: NewStudy, user: Me, db: Db) -> dict:
    d = db.get(Dataset, body.dataset_id)
    if not d or d.user_id != user.id:
        raise HTTPException(404, "Upload the file again. It is no longer here.")
    s = Study(id=jobs.new_id(), user_id=user.id, dataset_id=d.id, name=body.name,
              setup={"target": body.target or None, "time": body.time or None, "hidden": body.hidden, "answers": body.answers})
    db.add(s)
    db.commit()
    jobs.start(s.id)
    return _card(s, d.name)


@app.get("/api/studies")
def list_studies(user: Me, db: Db) -> list[dict]:
    q = select(Study, Dataset.name).join(Dataset, Dataset.id == Study.dataset_id).where(Study.user_id == user.id).order_by(Study.created.desc())
    return [_card(s, n) for s, n in db.execute(q)]


@app.get("/api/studies/{study_id}")
def one_study(study_id: str, user: Me, db: Db) -> dict:
    s = _own(db, user, study_id)
    return {**_card(s, db.get(Dataset, s.dataset_id).name), "setup": s.setup, "result": s.result if s.status == "done" else None, "plan": s.plan}


@app.patch("/api/studies/{study_id}")
def change_study(study_id: str, body: StudyChange, user: Me, db: Db) -> dict:
    s = _own(db, user, study_id)
    if body.name is not None:
        s.name = body.name
    if body.plan is not None:
        s.plan = check_plan(_done(s), body.plan)
    if body.answers is not None:
        s.setup = {**s.setup, "answers": body.answers}  # used the next time the study runs
    db.commit()
    return {"name": s.name, "plan": s.plan}


@app.post("/api/studies/{study_id}/rerun")
def rerun(study_id: str, user: Me, db: Db) -> dict:
    s = _own(db, user, study_id)
    if s.status == "running":
        raise HTTPException(409, "This study is already running.")
    s.status, s.progress, s.step, s.result, s.summary = "running", 0, "Waiting to start", None, None
    db.commit()
    jobs.start(s.id)
    return _card(s, db.get(Dataset, s.dataset_id).name)


@app.delete("/api/studies/{study_id}", status_code=204)
def delete_study(study_id: str, user: Me, db: Db) -> None:
    s = _own(db, user, study_id)
    dataset_id = s.dataset_id
    db.delete(s)
    db.flush()
    if not db.scalar(select(func.count()).select_from(Study).where(Study.dataset_id == dataset_id)):
        db.delete(db.get(Dataset, dataset_id))
        jobs.drop_dataset(dataset_id)
    db.commit()


@app.post("/api/studies/{study_id}/score")
def score(study_id: str, body: Plan, user: Me, db: Db) -> dict:
    """How well a model does with the user's own plan."""
    s = _own(db, user, study_id)
    r = _done(s)
    return score_plan(jobs.load(s.dataset_id), s.setup, r, check_plan(r, body.plan))


@app.get("/api/studies/{study_id}/preview")
def preview(study_id: str, column: str, method: Method, user: Me, db: Db) -> dict:
    """Real and filled values of one column, side by side."""
    s = _own(db, user, study_id)
    check_plan(_done(s), {column: method})
    return preview_fill(jobs.load(s.dataset_id), s.setup, column, method)


def _file(text: str, name: str, kind: str) -> PlainTextResponse:
    safe = re.sub(r"[^A-Za-z0-9_.-]+", "_", name).strip("_") or "file"
    return PlainTextResponse(text, media_type=kind, headers={"Content-Disposition": f'attachment; filename="{safe}"'})


@app.get("/api/studies/{study_id}/filled.csv")
def filled_csv(study_id: str, user: Me, db: Db) -> PlainTextResponse:
    s = _own(db, user, study_id)
    r = _done(s)
    out = fill_table(jobs.load(s.dataset_id), s.setup, check_plan(r, s.plan or {}))
    return _file(out.to_csv(index=False), f"{Path(db.get(Dataset, s.dataset_id).name).stem}_filled.csv", "text/csv; charset=utf-8")


@app.get("/api/studies/{study_id}/fill_gaps.py")
def script(study_id: str, user: Me, db: Db) -> PlainTextResponse:
    s = _own(db, user, study_id)
    r = _done(s)
    return _file(write_script(r, s.setup, check_plan(r, s.plan or {}), db.get(Dataset, s.dataset_id).name), "fill_gaps.py", "text/x-python; charset=utf-8")


# Case study and app -----------------------------------------------------------

@lru_cache(maxsize=1)
def _case_study() -> dict:
    return json.loads(CASE_STUDY_FILE.read_text(encoding="utf-8"))


@app.get("/api/case-study")
def case_study() -> dict:
    return _case_study()


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "version": __version__}


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def no_such_api(path: str) -> None:
    raise HTTPException(404, "Not found")


if FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def web_app(path: str) -> FileResponse:
        """Unknown paths open the app, so page links work."""
        f = (FRONTEND_DIST / path).resolve()
        inside = f.is_file() and FRONTEND_DIST.resolve() in f.parents
        return FileResponse(f if inside else FRONTEND_DIST / "index.html")
