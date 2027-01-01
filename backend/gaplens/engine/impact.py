"""Does the way you fill gaps matter for the model, and how close are the filled values to the truth?"""
from __future__ import annotations

from collections.abc import Callable

import numpy as np
import pandas as pd
from scipy import stats
from sklearn.compose import make_column_transformer
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import r2_score, roc_auc_score
from sklearn.model_selection import KFold, StratifiedKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, OrdinalEncoder, StandardScaler

from ..config import SEED
from .data import is_text
from .filler import GapFiller

METHODS = {
    "rows": "Delete rows with gaps", "simple": "Median or most common", "flag": "Median plus a gap flag",
    "knn": "Similar rows (KNN)", "chain": "MICE", "pick": "GapLens plan", "none": "Leave the gaps",
}


def score(task: str, y: np.ndarray, p: np.ndarray) -> float:
    if task == "regression":
        return float(r2_score(y, p))
    if task == "binary":
        return float(roc_auc_score(y, p))
    return float(np.mean([roc_auc_score(y == k, p[:, k]) for k in np.unique(y).astype(int) if 0 < (y == k).sum() < len(y)]))


def _ready(X: pd.DataFrame) -> pd.DataFrame:
    """Dates as days and plain text, so scikit-learn accepts every column."""
    out = {}
    for c in X:
        s = X[c]
        if pd.api.types.is_datetime64_any_dtype(s):
            out[c] = (s - pd.Timestamp("2000-01-01")).dt.total_seconds() / 86400
        elif is_text(s):
            out[c] = s.astype(object).where(s.notna(), np.nan)
        else:
            out[c] = s.astype("float64")
    return pd.DataFrame(out, index=X.index)


def _model(X: pd.DataFrame, task: str, family: str):
    text = [c for c in X if is_text(X[c])]
    numbers = [c for c in X if c not in text]
    if family == "linear":
        est = Ridge(alpha=1.0) if task == "regression" else LogisticRegression(max_iter=400)
        return make_pipeline(make_column_transformer((StandardScaler(), numbers), (OneHotEncoder(handle_unknown="infrequent_if_exist", min_frequency=10), text)), est)
    est = HistGradientBoostingRegressor if task == "regression" else HistGradientBoostingClassifier
    return make_pipeline(
        make_column_transformer((OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=np.nan, encoded_missing_value=np.nan), text), remainder="passthrough"),
        est(max_iter=80, learning_rate=0.08, max_leaf_nodes=15, random_state=SEED))


def _predict(m, X: pd.DataFrame, task: str, classes: int) -> np.ndarray:
    if task == "regression":
        return m.predict(X)
    p = m.predict_proba(X)
    if task == "binary":
        return p[:, 1]
    out = np.zeros((len(X), classes))
    out[:, m.classes_.astype(int)] = p
    return out


def folds(task: str, y: np.ndarray, k: int = 5):
    return list((KFold if task == "regression" else StratifiedKFold)(k, shuffle=True, random_state=SEED).split(np.zeros(len(y)), y))


def plan_for(method: str, X: pd.DataFrame, holes: list[str], pick: dict[str, str]) -> dict[str, str]:
    if method == "pick":
        return {c: pick.get(c, "simple") for c in holes}
    return dict.fromkeys(holes, {"rows": "simple", "none": "leave"}.get(method, method))


def _clean(X: pd.DataFrame, train: np.ndarray) -> list[str]:
    """Columns that a fold can learn from."""
    return [c for c in X if X[c].iloc[train].nunique() > 1 or X[c].iloc[train].isna().any()]


def compare_methods(X: pd.DataFrame, y: np.ndarray, task: str, pick: dict[str, str], tick: Callable[[float], None] = lambda f: None,
                    only: tuple[str, ...] | None = None) -> dict:
    """Five-fold test of every method with two kinds of model. Fillers learn from the training part only."""
    holes = [c for c in X if X[c].isna().any()]
    parts = folds(task, y)
    classes = int(y.max()) + 1 if task != "regression" else 0
    got: dict[tuple[str, str], list[float]] = {}
    methods = only or tuple(METHODS)
    total, done, skipped, full = len(methods) * len(parts), 0, {}, float(X.notna().all(axis=1).mean())
    for tr, te in parts:
        cols = _clean(X, tr)
        A, B, ya, yb = X[cols].iloc[tr], X[cols].iloc[te], y[tr], y[te]
        for name in methods:
            done += 1
            learn = A.notna().all(axis=1).to_numpy() if name == "rows" else np.ones(len(A), bool)
            if name == "rows" and (learn.sum() < 50 or (task != "regression" and (len(np.unique(ya[learn])) < len(np.unique(ya)) or np.bincount(ya[learn].astype(int)).min() < 5))):
                skipped[name] = f"Only {full:.0%} of the rows have no gaps. That is not enough to train on."
                continue
            f = GapFiller(plan_for(name, A, holes, pick), seed=SEED).fit(A)
            FA, FB = _ready(f.transform(A)), _ready(f.transform(B))
            FA = FA.loc[:, FA.iloc[learn].notna().any()]
            for family in ("linear", "trees"):
                if family == "linear" and FA.isna().any().any():
                    continue  # a linear model cannot read a gap
                use = FA.iloc[learn]
                m = _model(use, task, family).fit(use, ya[learn])
                got.setdefault((name, family), []).append(score(task, yb, _predict(m, FB[use.columns], task, classes)))
            tick(done / total)
    rows = []
    for (name, family), s in got.items():
        if len(s) < len(parts):
            continue
        base = np.array(got[("simple", family)])
        d = np.array(s) - base
        # Corrected t-test for overlapping training sets (Nadeau and Bengio, 2003).
        spread = d.var(ddof=1) * (1 / len(d) + 1 / (len(parts) - 1))
        p = 1.0 if name == "simple" or spread <= 1e-18 else float(2 * stats.t.sf(abs(d.mean()) / np.sqrt(spread), len(d) - 1))
        rows.append({"method": name, "model": family, "score": round(float(np.mean(s)), 4), "low": round(min(s), 4), "high": round(max(s), 4),
                     "gain": round(float(d.mean()), 4), "p": round(p, 4), "folds": [round(v, 4) for v in s]})
    return {"rows": rows, "skipped": skipped, "complete_rows_pct": round(full * 100, 1), "rows_used": len(X)}


def recovery(X: pd.DataFrame, chances: dict[str, np.ndarray | None], tick: Callable[[float], None] = lambda f: None, share: float = 0.15, repeats: int = 3) -> dict[str, dict]:
    """Hide cells we know, fill them, and compare with the truth.

    Cells are hidden where real gaps are likely too (chance per row), not evenly, so the test is as hard as the real task.
    """
    holes = [c for c in X if X[c].isna().any() and X[c].notna().sum() >= 60]
    out: dict[str, dict] = {c: {m: [] for m in ("simple", "knn", "chain")} for c in holes}
    for r in range(repeats):
        rng = np.random.default_rng(SEED + r)
        Z, hidden = X.copy(), {}
        for c in holes:
            seen = np.flatnonzero(X[c].notna().to_numpy())
            w = chances.get(c)
            w = np.clip(w[seen], 0.02, None) if w is not None else np.ones(len(seen))
            n = min(max(20, int(share * len(seen))), len(seen) // 2)
            hidden[c] = rng.choice(seen, n, replace=False, p=w / w.sum())
            Z.loc[Z.index[hidden[c]], c] = None if is_text(Z[c]) else np.nan
        for i, m in enumerate(("simple", "knn", "chain")):
            F = GapFiller(dict.fromkeys(holes, m), seed=SEED + r).fit_transform(Z)
            for c in holes:
                t, g = X[c].iloc[hidden[c]], F[c].iloc[hidden[c]]
                if is_text(X[c]):
                    out[c][m].append((1 - float((t.astype(str).to_numpy() == g.astype(str).to_numpy()).mean()), np.nan))
                else:
                    a, b = GapFiller._float(t), GapFiller._float(g)
                    sd = GapFiller._float(X[c].dropna()).std() or 1.0
                    out[c][m].append((float(np.sqrt(np.mean((a - b) ** 2)) / sd), float(b.std() / a.std()) if a.std() > 0 else np.nan))
            tick((r * 3 + i + 1) / (repeats * 3))
    res = {}
    for c, by in out.items():
        res[c] = {"measure": "wrong" if is_text(X[c]) else "error", "hidden": int(len(next(iter(by.values())))), "methods": {}}
        for m, v in by.items():
            e, s = np.array(v).T
            res[c]["methods"][m] = {"error": round(float(e.mean()), 4), "shape": None if np.isnan(s).all() else round(float(np.nanmean(s)), 3)}
    return res


def pooled_means(X: pd.DataFrame, columns: list[str], copies: int = 5) -> dict[str, dict]:
    """Average of each number column: filled cells only from MICE, five times, combined with Rubin's rules."""
    if not columns:
        return {}
    found: dict[str, list[tuple[float, float]]] = {c: [] for c in columns}
    for i in range(copies):
        F = GapFiller(dict.fromkeys(columns, "chain"), seed=SEED + 100 + i, bootstrap=True).fit_transform(X)
        for c in columns:
            v = GapFiller._float(F[c])
            found[c].append((v.mean(), v.var(ddof=1) / len(v)))
    out = {}
    for c, v in found.items():
        q, u = np.array(v).T
        seen = GapFiller._float(X[c].dropna())
        b = q.var(ddof=1)
        total = u.mean() + (1 + 1 / copies) * b
        df = (copies - 1) * (1 + u.mean() / ((1 + 1 / copies) * b)) ** 2 if b > 0 else 1e6
        half = float(stats.t.ppf(0.975, min(df, 1e6)) * np.sqrt(total))
        out[c] = {"seen": float(seen.mean()), "filled": float(q.mean()), "low": float(q.mean() - half), "high": float(q.mean() + half),
                  "sd": float(seen.std()), "share": float(X[c].isna().mean())}
    return out
