"""One study: from a table and the user's answers to a complete report."""
from __future__ import annotations

import re
from collections.abc import Callable

import numpy as np
import pandas as pd

from ..config import MODEL_ROWS, SEED, TEST_ROWS
from .data import DataError, apply_stand_ins, is_text, kind, looks_like_time, prepare_target, to_time
from .filler import GapFiller
from .impact import compare_methods, pooled_means, recovery
from .little import little_test
from .mechanism import as_numbers, diagnose, is_identifier, levels

Progress = Callable[[int, str], None]
MAX_GAP_COLUMNS = 40
CODE_NAME = re.compile(r"(^|[_ ])(zip|postal|postcode|phone|code)", re.I)
FILLS = {"simple", "flag", "label", "knn", "chain", "leave", "drop"}


def prepare(df: pd.DataFrame, hidden: dict[str, list[str]] | None) -> pd.DataFrame:
    df = apply_stand_ins(df, hidden)
    for c in df.columns:
        if pd.api.types.is_numeric_dtype(df[c]) and CODE_NAME.search(c) and (df[c].dropna() % 1 == 0).all() and df[c].nunique() > 2:
            # A postcode is a label made of digits. An average postcode means nothing.
            df[c] = df[c].map(lambda v: str(int(v)), na_action="ignore").astype(object).where(df[c].notna(), None)
        if is_text(df[c]) and looks_like_time(df[c]):
            t = to_time(df[c])
            # A date that cannot be read stays as text, so we never create new gaps.
            if t.notna().sum() == df[c].notna().sum():
                df[c] = t
    return df.dropna(axis=1, how="all")


def split_columns(df: pd.DataFrame, target: str | None) -> tuple[list[str], list[str]]:
    """Columns that can be used as inputs, and columns that are only labels or long text."""
    use, skip = [], []
    for c in df.columns:
        if c != target:
            (skip if is_identifier(df[c]) or kind(df[c]) == "text" or df[c].nunique() < 2 else use).append(c)
    return use, skip


def run_study(df: pd.DataFrame, target: str | None = None, time: str | None = None, hidden: dict[str, list[str]] | None = None,
              answers: dict[str, str] | None = None, progress: Progress = lambda p, t: None) -> dict:
    progress(3, "Reading your table")
    before = int(df.isna().sum().sum())
    raw = df
    df = prepare(df, hidden)
    for role, c in (("target", target), ("time", time)):
        if c and c not in df.columns:
            raise DataError(f"The {role} column '{c}' is not in this file.")
    if target and target == time:
        raise DataError("Target and time must be two different columns.")
    if time and kind(df[time]) != "date":
        raise DataError(f"'{time}' does not contain dates.")
    gaps = [c for c in df.columns if df[c].isna().any()]
    if not gaps:
        raise DataError("This table has no empty cells. If a word or a code stands for empty, go back and mark it.")
    dropped = [c for c in gaps if c not in sorted(gaps, key=lambda c: -df[c].isna().sum())[:MAX_GAP_COLUMNS]]
    gaps = [c for c in gaps if c not in dropped]
    y, task, classes, notes = None, None, [], []
    if target:
        y, task, classes, note = prepare_target(df[target])
        notes += [note] if note else []
    if dropped:
        notes.append(f"The {MAX_GAP_COLUMNS} columns with the most gaps were studied. {len(dropped)} more have gaps.")
    inputs, skipped = split_columns(df, target)
    answers = answers or {}

    T = df.sample(TEST_ROWS, random_state=SEED).sort_index() if len(df) > TEST_ROWS else df
    at = df.index.get_indexer(T.index)
    T = T.reset_index(drop=True)
    witnesses = [*inputs, *([target] if target else [])]
    progress(8, "Testing the whole table")
    numbers = [c for c in witnesses if not is_text(T[c])]
    numbers = sorted(numbers, key=lambda c: (T[c].isna().sum() == 0, c))[:25]
    whole = little_test(np.column_stack([as_numbers(T[c]) for c in numbers])) if len(numbers) > 1 and T[numbers].isna().any().any() else None

    found = []
    for i, c in enumerate(gaps):
        progress(10 + int(40 * i / len(gaps)), f"Asking why {c} is empty")
        d = diagnose(T, c, witnesses, answers.get(c, "unsure"))
        d.update(gaps=int(df[c].isna().sum()), pct=round(float(df[c].isna().mean() * 100), 2), role="target" if c == target else "label" if c in skipped else "input",
                 charts=[_rate_chart(T, c, t["column"]) for t in d["tests"][:3]] if d["verdict"] != "unclear" else [])
        found.append(d)

    M, ym = df[inputs], y
    if target:
        M, ym = M[y.notna()], y[y.notna()]
        if y.isna().any():
            notes.append(f"{int(y.isna().sum()):,} rows without a usable target were left out of the model comparison.")
    rows = _model_rows(df, M)
    M = M.loc[rows].reset_index(drop=True)
    chances = {}
    for d in found:
        p = d.pop("chance")
        if p is not None and d["name"] in M:
            full = pd.Series(np.nan, index=range(len(df)))
            full.iloc[at] = p
            w = full.reindex(rows).to_numpy()
            chances[d["name"]] = None if np.isnan(w).any() else w
    progress(52, "Hiding known cells to test each method")
    back = recovery(M, chances, lambda f: progress(52 + int(13 * f), "Hiding known cells to test each method")) if len(M) >= 100 else {}
    progress(66, "Estimating true averages")
    means = pooled_means(M, [d["name"] for d in found if d["role"] == "input" and d["kind"] == "number" and d["name"] in M and M[d["name"]].notna().sum() >= 60 and M[d["name"]].isna().any()][:12])
    for d in found:
        d["recovery"], d["mean"] = back.get(d["name"]), means.get(d["name"])
        d["advice"] = advise(d, bool(target))
    plan = {d["name"]: d["advice"]["method"] for d in found if d["role"] == "input"}

    impact = None
    if target:
        ya = ym.loc[rows].to_numpy()
        small = task != "regression" and np.bincount(ya.astype(int)).min() < 10
        if len(M) < 100 or small or not M.isna().any().any() or not len(inputs):
            notes.append("There are too few usable rows to compare models." if len(M) < 100 or small else "No input column has gaps, so the filling method cannot change a model.")
        else:
            impact = compare_methods(M, ya, task, plan, lambda f: progress(72 + int(24 * f), "Training models on every version"))
            plan, impact = _keep_it_simple(found, plan, impact, M, ya, task, progress)
            impact.update(task=task, metric="r2" if task == "regression" else "auc", classes=classes)
    progress(97, "Drawing the report")
    empty = df[gaps].isna()
    return {
        "rows": len(df), "columns": len(df.columns), "target": target, "time": time, "task": task, "classes": classes, "notes": notes,
        "cells_empty": int(df.isna().sum().sum()), "cells_pct": round(float(df.isna().to_numpy().mean() * 100), 2), "hidden_found": int(df.isna().sum().sum()) - before,
        "complete_rows": int(df.notna().all(axis=1).sum()), "complete_pct": round(float(df.notna().all(axis=1).mean() * 100), 1), "skipped": skipped, "inputs": inputs,
        "dates": [c for c in df.columns if pd.api.types.is_datetime64_any_dtype(df[c])],
        "codes": [c for c in df.columns if is_text(df[c]) and pd.api.types.is_numeric_dtype(raw[c])],
        "whole": whole and {**whole, "random": whole["p"] >= 0.05}, "gaps": sorted(found, key=lambda d: -d["pct"]), "plan": plan, "impact": impact,
        "map": _map(df, gaps, time), "patterns": _patterns(empty), "together": _together(empty), "timeline": _timeline(df, gaps, time), "verdict": summary_line(found, whole),
    }


def _model_rows(df: pd.DataFrame, M: pd.DataFrame) -> pd.Index:
    """The rows used to train models. Always the same ones for the same table, and part of the tested rows."""
    pool = M.index.intersection(df.sample(TEST_ROWS, random_state=SEED).index) if len(df) > TEST_ROWS else M.index
    return pool[np.sort(np.random.default_rng(SEED).choice(len(pool), MODEL_ROWS, replace=False))] if len(pool) > MODEL_ROWS else pool


def _keep_it_simple(found: list[dict], plan: dict[str, str], impact: dict, M: pd.DataFrame, y: np.ndarray, task: str, progress: Progress) -> tuple[dict, dict]:
    """A clever method has to earn its place. If the model does not gain from it, suggest the simple one."""
    def best(rows: list[dict], method: str) -> float:
        return max((r["score"] for r in rows if r["method"] == method), default=-np.inf)
    clever = [d for d in found if plan.get(d["name"]) in {"knn", "chain"}]
    if not clever or best(impact["rows"], "pick") > best(impact["rows"], "simple"):
        return plan, impact
    progress(96, "Checking a simpler plan")
    plain = {**plan, **{d["name"]: "flag" if d["verdict"] in {"mar", "mnar"} else "simple" for d in clever}}
    again = compare_methods(M, y, task, plain, only=("simple", "pick"))
    new = [r for r in again["rows"] if r["method"] == "pick"]
    if best(new, "pick") <= best(impact["rows"], "pick"):
        return plan, impact
    for d in clever:
        was = {"knn": "Similar rows", "chain": "MICE"}[plan[d["name"]]]
        d["advice"] = {"method": plain[d["name"]], "why": f"{was} came closer to the hidden values, but the model did not gain from it. The simple way is enough."}
    impact["rows"] = [r for r in impact["rows"] if r["method"] != "pick"] + new
    return plain, impact


def advise(d: dict, predicting: bool) -> dict:
    """A plain recommendation with its reason. The same rules every time."""
    text = d["kind"] == "category"
    if d["role"] == "target":
        return {"method": "leave", "why": "This is what you want to predict. Filling it in would invent answers."}
    if d["role"] == "label":
        return {"method": "leave", "why": "An identifier or long text. There is nothing sensible to fill in."}
    if d["verdict"] == "rule":
        return {"method": "label", "why": "The cell is empty for a reason. Write that down as its own value."} if text else {
            "method": "flag", "why": "The cell is empty for a reason. Keep a flag so the model knows."}
    if d["pct"] > 80:
        return {"method": "flag" if d["verdict"] in {"mar", "mnar"} else "drop", "why": f"{d['pct']:.0f}% is empty. " + (
            "The values carry little, but the gap itself can help." if d["verdict"] in {"mar", "mnar"} else "Almost nothing would be real.")}
    if d["verdict"] == "mnar":
        return {"method": "label" if text else "flag", "why": "No method can fully repair this. " + ("Its own value" if text else "A flag") + " at least tells the model where the gaps are."}
    r = d.get("recovery")
    if r:
        e = {m: v["error"] for m, v in r["methods"].items()}
        best = min(e, key=e.get)
        base = e["simple"]
        if not predicting and e["chain"] < base * 1.15 and min(e["knn"], e["chain"]) < base * 0.97 and not text:
            return {"method": "chain", "why": "The other columns help to guess the value, and MICE keeps the spread of the data."}
        if best != "simple" and e[best] < base * 0.95:
            better = f"{(1 - e[best] / base):.0%} closer to the truth than the median" if not text else f"right in {1 - e[best]:.0%} of the hidden cells, against {1 - base:.0%} for the most common value"
            return {"method": best, "why": f"In the hidden-cell test it was {better}."}
    if d["verdict"] == "mar":
        return {"method": "label" if text else "flag", "why": "The gaps follow a pattern, but the value is hard to guess. " + ("Write Missing as its own value." if text else "Keep the pattern as a flag.")}
    return {"method": "simple", "why": "Nothing predicts this value better than the simplest guess." if r else "Too few values to do anything smarter."}


def summary_line(found: list[dict], whole: dict | None) -> str:
    n = {v: sum(d["verdict"] == v for d in found) for v in ("mcar", "mar", "mnar", "rule", "unclear")}
    if n["mnar"]:
        return "1 column hides its own values" if n["mnar"] == 1 else f"{n['mnar']} columns hide their own values"
    if n["mar"] + n["rule"] == 0:
        return "The gaps look random" if n["mcar"] else "There are too few gaps to judge"
    if n["mar"] == 0:
        return "The gaps are there by design"
    return "The gaps are not random"


# Pictures ------------------------------------------------------------------------

def _show(v: object) -> str | None:
    if v is None or (isinstance(v, float) and np.isnan(v)) or v is pd.NaT:
        return None
    if isinstance(v, (float, np.floating)):
        return f"{v:,.4g}" if abs(v) < 1e5 else f"{v:,.0f}"
    if isinstance(v, pd.Timestamp):
        return str(v.date())
    return str(v)[:18]


def _map(df: pd.DataFrame, gaps: list[str], time: str | None, rows: int = 260, width: int = 28) -> dict:
    """A sample of rows for the gap map. Each cell has a shade from 0 (low) to 9 (high), or -1 for a gap."""
    full = [c for c in df.columns if c not in gaps]
    cols = [c for c in df.columns if c in set([*gaps[:width], *full[:max(width - len(gaps), 4)]])][:width]
    s = df[cols]
    order = df[time].sort_values(kind="stable").index if time else df.index
    take = order[np.linspace(0, len(df) - 1, min(rows, len(df))).astype(int)]
    shade = {}
    for c in cols:
        if is_text(s[c]):
            v = pd.Series(pd.factorize(s[c].astype(object), sort=False)[0], index=s.index).astype(float).where(s[c].notna())
            q = (v * 7 + 3) % 10
        else:
            q = (pd.Series(as_numbers(s[c]), index=s.index).rank(pct=True) * 9.999).apply(np.floor)
        shade[c] = q.loc[take].fillna(-1).clip(-1, 9).astype(int).tolist()
    return {"columns": cols, "rows": [int(i) + 1 for i in take], "shade": [shade[c] for c in cols], "text": [[_show(v) for v in s.loc[take, c]] for c in cols], "by_time": bool(time)}


def _patterns(empty: pd.DataFrame, top: int = 10) -> list[dict]:
    g = empty.groupby(list(empty.columns)).size().sort_values(ascending=False)
    out = []
    for k, n in g.head(top).items():
        k = k if isinstance(k, tuple) else (k,)
        out.append({"columns": [c for c, v in zip(empty.columns, k) if v], "rows": int(n), "pct": round(n / len(empty) * 100, 2)})
    return out


def _together(empty: pd.DataFrame) -> list[dict]:
    """Pairs of columns that are empty in the same rows, strongest first."""
    use = [c for c in empty if 10 <= empty[c].sum() <= len(empty) - 10]
    if len(use) < 2:
        return []
    m = np.corrcoef(empty[use].to_numpy(float).T)
    out = [{"a": use[i], "b": use[j], "link": round(float(m[i, j]), 3), "both": int((empty[use[i]] & empty[use[j]]).sum())} for i in range(len(use)) for j in range(i + 1, len(use))]
    return sorted((p for p in out if abs(p["link"]) >= 0.1), key=lambda p: -abs(p["link"]))[:60]


def _timeline(df: pd.DataFrame, gaps: list[str], time: str | None) -> dict | None:
    if not time:
        return None
    t = df[time]
    days = (t.max() - t.min()).days
    unit = "D" if days <= 45 else "W" if days <= 200 else "M" if days <= 1500 else "Q" if days <= 4500 else "Y"
    p = t.dt.to_period(unit)
    g = df[[c for c in gaps if c != time]].isna().groupby(p).agg("mean")
    n = p.value_counts().reindex(g.index)
    ok = n >= max(5, 0.1 * n.median())
    g, n = g[ok], n[ok]
    if len(g) < 3:
        return None
    label = [str(i.start_time.date()) if unit in "DW" else str(i) for i in g.index]
    return {"labels": label, "rows": [int(v) for v in n], "series": {c: [round(float(v), 4) for v in g[c]] for c in g}}


def _rate_chart(df: pd.DataFrame, column: str, by: str, bins: int = 8) -> dict:
    """Share of empty cells for each value, or range of values, of another column."""
    gap, s = df[column].isna(), df[by]
    if kind(s) == "category" or s.nunique() <= bins:
        v = levels(s.astype(object).where(s.notna(), None)) if is_text(s) else s
        v = v.map(lambda x: x if x is None or (isinstance(x, float) and np.isnan(x)) else _show(float(x)) if not isinstance(x, str) else x)
        t = pd.DataFrame({"v": v.to_numpy(), "g": gap.to_numpy()}).dropna()
        a = t.groupby("v").g.agg(["mean", "size"]).sort_values("size", ascending=False).head(10)
        if not is_text(s):
            a = a.loc[sorted(a.index, key=lambda k: float(str(k).replace(",", "")))]
        bars = [(str(i), r["mean"], r["size"]) for i, r in a.iterrows()]
    else:
        x = pd.Series(as_numbers(s))
        cut = pd.qcut(x, bins, duplicates="drop")
        a = pd.DataFrame({"v": cut.cat.codes, "g": gap.to_numpy()})[x.notna()].groupby("v").g.agg(["mean", "size"])
        low = float(x.min())

        def name(i: int) -> str:
            e = cut.cat.categories[i]
            left, right = max(e.left, low), e.right
            if kind(s) == "date":
                day = [str((pd.Timestamp("2000-01-01") + pd.Timedelta(days=float(v))).date()) for v in (left, right)]
                return f"{day[0]} to {day[1]}"
            return f"{left:,.4g} to {right:,.4g}"
        bars = [(name(int(i)), r["mean"], r["size"]) for i, r in a.iterrows()]
    return {"by": by, "bars": [{"label": n, "rate": round(float(m), 4), "rows": int(k)} for n, m, k in bars]}


# Repair bench ------------------------------------------------------------------------

def check_plan(result: dict, plan: dict[str, str]) -> dict[str, str]:
    kinds = {d["name"]: d for d in result["gaps"] if d["role"] == "input"}
    for c, m in plan.items():
        if c not in kinds:
            raise DataError(f"'{c}' is not a column that can be filled.")
        if m not in FILLS or (m == "label" and kinds[c]["kind"] != "category"):
            raise DataError(f"'{m}' cannot be used for '{c}'.")
    return {c: plan.get(c, "leave") for c in kinds}


def score_plan(df: pd.DataFrame, setup: dict, result: dict, plan: dict[str, str]) -> dict:
    """The model test again, for a plan the user made."""
    if not result["impact"]:
        raise DataError("This study has no target, so there is no model to score.")
    df = prepare(df, setup.get("hidden"))
    y, task, _, _ = prepare_target(df[result["target"]])
    inputs, _ = split_columns(df, result["target"])
    M, y = df[inputs][y.notna()], y[y.notna()]
    rows = _model_rows(df, M)
    out = compare_methods(M.loc[rows].reset_index(drop=True), y.loc[rows].to_numpy(), task, plan, only=("simple", "pick"))
    return {r["model"]: r for r in out["rows"] if r["method"] == "pick"}


def preview_fill(df: pd.DataFrame, setup: dict, column: str, method: str) -> dict:
    """Before and after for one column: how do the filled values sit in the real ones?"""
    df = prepare(df, setup.get("hidden"))
    inputs, _ = split_columns(df, setup.get("target"))
    X = df[inputs]
    if len(X) > MODEL_ROWS:
        X = X.sample(MODEL_ROWS, random_state=SEED)
    hole = X[column].isna().to_numpy()
    if method in {"leave", "drop"} or not hole.any():
        new = pd.Series([], dtype=object)
    else:
        new = GapFiller({column: method}, seed=SEED).fit_transform(X)[column][hole]
    seen = X[column].dropna()
    if is_text(X[column]):
        top = list(seen.value_counts().index[:8])
        names = [*top, *(["Missing"] if method == "label" else [])]
        a, b = seen.value_counts(), new.value_counts()
        rest = (int(a.sum() - a.reindex(top).sum()), int(b.sum() - b.reindex(names).fillna(0).sum()))
        bars = [{"label": str(n), "seen": int(a.get(n, 0)), "filled": int(b.get(n, 0))} for n in names] + ([{"label": "Other values", "seen": rest[0], "filled": rest[1]}] if sum(rest) else [])
        return {"column": column, "method": method, "bars": bars, "seen": None, "after": None, "rows": len(X)}
    v, w = GapFiller._float(seen), GapFiller._float(new.astype(X[column].dtype)) if len(new) else np.array([])
    low, high = np.quantile(v, [0.005, 0.995]) if len(v) > 50 else (v.min(), v.max())
    if low == high:
        low, high = v.min(), v.max() + 1e-9
    a, edge = np.histogram(np.clip(v, low, high), bins=min(18, max(6, len(np.unique(v)))), range=(low, high))
    b, _ = np.histogram(np.clip(w, low, high), bins=edge)
    date = kind(X[column]) == "date"

    def at(x: float) -> str:
        return str((pd.Timestamp("2000-01-01") + pd.Timedelta(days=x)).date()) if date else f"{x:,.4g}"
    both = np.concatenate([v, w])
    return {"column": column, "method": method, "bars": [{"label": f"{at(edge[i])} to {at(edge[i + 1])}", "seen": int(a[i]), "filled": int(b[i])} for i in range(len(a))],
            "seen": None if date else {"mean": float(v.mean()), "sd": float(v.std())}, "after": None if date or not len(w) else {"mean": float(both.mean()), "sd": float(both.std())}, "rows": len(X)}


def fill_table(df: pd.DataFrame, setup: dict, plan: dict[str, str]) -> pd.DataFrame:
    """The user's own table with the plan applied. Nothing but the gaps changes."""
    clean = prepare(df, setup.get("hidden"))
    inputs, _ = split_columns(clean, setup.get("target"))
    X = clean[inputs]
    filled = GapFiller({c: m for c, m in plan.items() if c in X}, seed=SEED).fit_transform(X)
    out = clean.copy()
    for c in X.columns:
        if c not in filled:
            out = out.drop(columns=c)
        elif X[c].isna().any() and plan.get(c, "leave") != "leave":
            out[c] = filled[c]
        flag = f"{c}_was_missing"
        if flag in filled and plan.get(c) == "flag":
            out.insert(out.columns.get_loc(c) + 1, flag, filled[flag])
    for c in out.columns:
        # Dates go back to the way the user wrote them wherever they were not filled in.
        if c in df.columns and is_text(df[c]) and pd.api.types.is_datetime64_any_dtype(out[c]):
            short = (out[c].dropna().dt.normalize() == out[c].dropna()).all()
            new = out[c].dt.strftime("%Y-%m-%d" if short else "%Y-%m-%d %H:%M:%S")
            out[c] = df[c].where(clean[c].notna(), new)
        elif c in df.columns and pd.api.types.is_integer_dtype(df[c]) and out[c].notna().all():
            out[c] = out[c].astype("int64")
    return out
