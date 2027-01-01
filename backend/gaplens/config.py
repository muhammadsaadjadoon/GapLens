"""Paths and limits. Every value can be changed with an environment variable."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
STORAGE = Path(os.getenv("GAPLENS_STORAGE", BACKEND / "storage"))
SAMPLES = BACKEND / "samples"
CASE_STUDY_FILE = BACKEND / "gaplens" / "case_study" / "results.json"
FRONTEND_DIST = ROOT / "frontend" / "dist"

MAX_UPLOAD_MB = int(os.getenv("GAPLENS_MAX_UPLOAD_MB", "100"))
MAX_COLUMNS = 200
TEST_ROWS = 30_000   # rows used by the statistical tests
MODEL_ROWS = 6_000   # rows used to compare filling methods
SESSION_DAYS = 14
GUEST_DAYS = 3
SECURE_COOKIE = os.getenv("GAPLENS_SECURE_COOKIE", "0") == "1"  # set to 1 behind HTTPS
SEED = 42
