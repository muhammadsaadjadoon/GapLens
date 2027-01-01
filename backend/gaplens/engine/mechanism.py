"""Why is a cell empty? Tests for one column at a time.

MCAR  the gaps are spread by chance.
MAR   the gaps depend on other columns that we can see.
MNAR  the gaps depend on the missing value itself.

Data can prove that gaps are not random. It can never prove MNAR, because the values that would
show it are the ones that are missing. So MNAR is only reported when the user says it is likely.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy import stats
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold
from sklearn.preprocessing import OrdinalEncoder
from sklearn.tree import DecisionTreeClassifier

from .data import is_text, kind, to_time

ALPHA = 0.01      # after the Holm correction, per column
MIN_GAPS = 25     # fewer gaps than this cannot be tested
MAX_LEVELS = 30


def as_numbers(s: pd.Series) -> np.ndarray:
    """Dates as days, numbers as they are."""
    if kind(s) == "date":
        return ((to_time(s) - pd.Timestamp("2000-01-01")).dt.total_seconds() / 86400).to_numpy(float)
    return s.to_numpy(float)


def levels(s: pd.Series) -> pd.Series:
    """Text values, with rare ones pooled. Empty cells stay empty."""
    top = s.value_counts().index[:MAX_LEVELS]
    return s.where(s.isin(top) | s.isna(), "Other values")


def is_identifier(s: pd.Series) -> bool:
    """Row numbers and keys: nearly every value is different and it is not a measurement."""
    v = s.dropna()
    if not len(v) or v.nunique() < 0.98 * len(v) or kind(s) in {"date", "text"}:
        return False
    if is_text(s):
        return True
    whole = (v % 1 == 0).all()
    return bool(whole and (v.max() - v.min() + 1 <= 3 * len(v) or str(s.name).lower().strip().endswith("id")))


def holm(p: np.ndarray) -> np.ndarray:
    """Holm's correction: testing many columns must not create false alarms."""
    order = np.argsort(p)
    adj = np.maximum.accumulate((len(p) - np.arange(len(p))) * p[order])
    out = np.empty(len(p))
    out[order] = np.minimum(adj, 1)
    return out


def compare(x: pd.Series, gap: np.ndarray) -> dict | None:
    """Is column x different in rows where the other column is empty?"""
    k = kind(x)
    if k == "text":
        return None
    ok = x.notna().to_numpy()
    g = gap[ok]
    if g.sum() < 10 or (~g).sum() < 10:
        return None
    if k == "category" or x.nunique() == 2:
        t = pd.crosstab(levels(x[ok].astype(object).astype(str)).to_numpy(), g).to_numpy(float)
        expected = t.sum(1, keepdims=True) * t.sum(0) / t.sum()
        small = (expected < 5).any(1)
        if small.sum() > 1 or (small.any() and len(t) > 2):
            pool = t[small].sum(0, keepdims=True)
            rest = t[~small]
            if len(rest) and (pool.sum() * t.sum(0) / t.sum() < 5).any():
                # The pooled rare values are still too few: join them to the smallest usable value.
                i = rest.sum(1).argmin()
                rest[i] += pool[0]
                t = rest
            else:
                t = np.vstack([rest, pool])
        if len(t) < 2 or (t.sum(1) == 0).any():
            return None
        if t.shape == (2, 2) and (t.sum(1, keepdims=True) * t.sum(0) / t.sum() < 5).any():
            p = stats.fisher_exact(t)[1]
        else:
            p = stats.chi2_contingency(t, correction=False)[1]
        share = t / t.sum(0)
        return {"test": "Chi-square", "p": float(p), "effect": float(np.abs(share[:, 0] - share[:, 1]).sum() / 2), "kind": "category"}
    v = as_numbers(x)[ok]
    a, b = v[g], v[~g]
    if np.ptp(v) == 0:
        return None
    pool = np.sqrt((a.var(ddof=1) + b.var(ddof=1)) / 2)
    p_mean = stats.ttest_ind(a, b, equal_var=False).pvalue if pool > 0 else 1.0
    ks = stats.ks_2samp(a, b, method="asymp")
    p = min(1.0, 2 * min(np.nan_to_num(p_mean, nan=1.0), ks.pvalue))  # two looks at one column, so doubled
    return {"test": "Welch t and Kolmogorov-Smirnov", "p": float(p), "effect": float(ks.statistic), "kind": k,
            "mean_gap": float(a.mean()), "mean_seen": float(b.mean()), "smd": float((a.mean() - b.mean()) / pool) if pool > 0 else 0.0}


def _model_inputs(df: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    """Predictors without gaps. Empty cells get a random observed value, so they carry no signal of their own."""
    out = {}
    for c in df.columns:
        s = df[c]
        if kind(s) == "text":
            continue
        v = levels(s).astype(object).to_numpy(copy=True) if is_text(s) and kind(s) != "date" else as_numbers(s).copy()
        hole = pd.isna(v)
        if hole.all():
            continue
        if hole.any():
            v[hole] = rng.choice(v[~hole], hole.sum())
        out[c] = v
    return pd.DataFrame(out, index=df.index)


def predictability(others: pd.DataFrame, gap: np.ndarray, seed: int = 0) -> tuple[float, float, np.ndarray] | None:
    """Can a model tell from the other columns where the gaps are? Returns AUC, p-value and the chance per row."""
    n1 = int(gap.sum())
    n0 = len(gap) - n1
    X = _model_inputs(others, np.random.default_rng(seed))
    if not X.shape[1] or min(n1, n0) < MIN_GAPS:
        return None
    text = [c for c in X if is_text(X[c])]
    if text:
        X[text] = OrdinalEncoder().fit_transform(X[text])
    X, y, p = X.to_numpy(float), gap.astype(int), np.zeros(len(gap))
    ranks = []
    for tr, te in StratifiedKFold(5, shuffle=True, random_state=seed).split(X, y):
        m = HistGradientBoostingClassifier(max_iter=60, learning_rate=0.08, max_leaf_nodes=15, min_samples_leaf=20, l2_regularization=1.0, random_state=seed)
        p[te] = m.fit(X[tr], y[tr]).predict_proba(X[te])[:, 1]
        ranks.append((roc_auc_score(y[te], p[te]), len(te)))
    auc = float(np.average([a for a, _ in ranks], weights=[w for _, w in ranks]))
    se = np.sqrt((len(gap) + 5) / (12 * n1 * n0)) * 1.1  # Mann-Whitney spread when there is no signal, slightly widened for folds
    return auc, float(stats.norm.sf((auc - 0.5) / se)), p


def find_rule(others: pd.DataFrame, gap: np.ndarray) -> dict | None:
    """Is the column empty exactly when another column has certain values? Then it is empty by design."""
    share = gap.mean()
    best = None
    for c in others.columns:
        s = others[c]
        k = kind(s)
        if k == "text" or s.isna().mean() > 0.02:
            continue
        if k == "category" or (s.nunique() <= 12):
            if s.nunique() > 200:
                continue
            v = s.astype(object).where(s.notna(), "(empty)").astype(str)
            t = pd.DataFrame({"v": v.to_numpy(), "g": gap}).groupby("v").g.agg(["mean", "size"])
            empty = t.index[t["mean"] >= 0.5]
            hit = float((v.isin(empty).to_numpy() == gap).mean())
            words = {"values": [str(i) for i in t.loc[empty].sort_values("size", ascending=False).index]}
        else:
            v = as_numbers(s)
            ok = ~np.isnan(v)
            tree = DecisionTreeClassifier(max_leaf_nodes=2, min_samples_leaf=10).fit(v[ok, None], gap[ok])
            if tree.tree_.node_count < 3:
                continue
            cut = float(tree.tree_.threshold[0])
            above = bool(gap[ok][v[ok] > cut].mean() > 0.5)
            hit = float((((v > cut) == above) == gap)[ok].mean())
            words = {"cut": cut, "above": above, "date": k == "date"}
        # The rule must explain nearly all of the gaps, not just nearly all of the rows.
        wrong = (1 - hit) / max(min(share, 1 - share), 1e-9)
        if wrong <= 0.03 and (best is None or hit > best["accuracy"]):
            best = {"column": c, "accuracy": hit, **words}
    return best


def explain_rule(r: dict) -> str:
    if "values" in r:
        v = r["values"]
        names = ", ".join(v[:4]) + (f" and {len(v) - 4} more" if len(v) > 4 else "")
        return f"Empty when {r['column']} is {names}."
    at = str((pd.Timestamp("2000-01-01") + pd.Timedelta(days=r["cut"])).date()) if r["date"] else f"{r['cut']:,.4g}"
    return f"Empty when {r['column']} is {'after' if r['date'] and r['above'] else 'before' if r['date'] else 'above' if r['above'] else 'at most'} {at}."


def diagnose(df: pd.DataFrame, column: str, predictors: list[str], answer: str = "unsure") -> dict:
    """Everything we can say about why one column has gaps. `answer`: could the value itself be the reason?"""
    gap = df[column].isna().to_numpy()
    n = int(gap.sum())
    others = df[[c for c in predictors if c != column]]
    out = {"name": column, "kind": kind(df[column]), "gaps": n, "pct": round(n / len(df) * 100, 2), "answer": answer,
           "tests": [], "auc": None, "auc_p": None, "rule": None, "chance": None}
    if min(n, len(df) - n) < MIN_GAPS:
        out.update(verdict="unclear", strength=None, reason=f"Only {n if n < len(df) - n else len(df) - n} {'gaps' if n < len(df) - n else 'filled cells'}. That is too few to test." )
        if answer == "yes":
            out.update(verdict="mnar", reason="You said the value itself can be the reason. There are too few gaps to test anything else.")
        return out

    tests = []
    for c in others.columns:
        t = compare(others[c], gap)
        if t:
            tests.append({"column": c, **t})
    if tests:
        for t, p in zip(tests, holm(np.array([t["p"] for t in tests]))):
            t["p_adjusted"] = float(p)
        tests.sort(key=lambda t: (t["p_adjusted"], -t["effect"]))
    out["tests"] = tests
    m = predictability(others, gap)
    if m:
        out["auc"], out["auc_p"], out["chance"] = round(m[0], 4), m[1], m[2]
    rule = find_rule(others, gap)
    drivers = [t for t in tests if t["p_adjusted"] < ALPHA]
    drivers.sort(key=lambda t: -t["effect"])
    linked = bool(drivers) or (m is not None and m[1] < 0.001 and m[0] >= 0.55)
    auc = m[0] if m else 0.5
    strength = None if not linked else "strong" if auc >= 0.75 else "moderate" if auc >= 0.6 else "weak"
    names = [d["column"] for d in drivers[:3]]
    if rule:
        out.update(verdict="rule", strength="strong", rule={**rule, "text": explain_rule(rule)}, reason=explain_rule(rule) + " There is nothing to find out, and often nothing to fill.")
    elif m and m[0] >= 0.995 and drivers:
        out.update(verdict="rule", strength="strong", reason=f"Other columns decide almost perfectly when this cell is empty, mostly {drivers[0]['column']}.")
    elif linked:
        what = f"The gaps follow {' and '.join([', '.join(names[:-1]), names[-1]] if len(names) > 1 else names)}." if names else "No single column explains the gaps, but together the other columns do."
        out.update(verdict="mar", strength=strength, reason=what)
    else:
        out.update(verdict="mcar", strength=None, reason="No other column is different where this one is empty.")
    if answer == "yes" and not rule:
        out["seen_as"] = out["verdict"]
        out.update(verdict="mnar", reason=("You said the value itself can be the reason. " + (out["reason"] if linked else "The other columns show no pattern, which fits.")))
    return out
