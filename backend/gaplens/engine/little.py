"""Little's test: is the whole table consistent with MCAR?

Little, R. J. A. (1988). A Test of Missing Completely at Random for Multivariate Data with Missing Values.
Journal of the American Statistical Association, 83(404), 1198-1202.

Rows are grouped by which columns are missing. If nothing but chance decides what is missing, the
average of each column should be the same in every group.
"""
from __future__ import annotations

import numpy as np
from scipy.stats import chi2, norm, rankdata


def _patterns(x: np.ndarray) -> list[tuple[np.ndarray, np.ndarray]]:
    """(observed columns, row numbers) for every pattern that has something observed."""
    seen = ~np.isnan(x)
    keys, group = np.unique(seen, axis=0, return_inverse=True)
    group = group.ravel()
    return [(np.flatnonzero(k), np.flatnonzero(group == i)) for i, k in enumerate(keys) if k.any()]


def em_normal(x: np.ndarray, max_iter: int = 500, tol: float = 1e-6) -> tuple[np.ndarray, np.ndarray]:
    """Maximum likelihood mean and covariance of a normal table with gaps (EM algorithm)."""
    n, p = x.shape
    parts = _patterns(x)
    n = sum(len(r) for _, r in parts)
    mu = np.nanmean(x, axis=0)
    cov = np.diag(np.nanvar(x, axis=0))
    for _ in range(max_iter):
        s1, s2 = np.zeros(p), np.zeros((p, p))
        for o, rows in parts:
            m = np.setdiff1d(np.arange(p), o)
            full = np.empty((len(rows), p))
            full[:, o] = x[np.ix_(rows, o)]
            if len(m):
                b = np.linalg.lstsq(cov[np.ix_(o, o)], cov[np.ix_(o, m)], rcond=None)[0]
                full[:, m] = mu[m] + (full[:, o] - mu[o]) @ b
                s2[np.ix_(m, m)] += len(rows) * (cov[np.ix_(m, m)] - cov[np.ix_(m, o)] @ b)
            s1 += full.sum(axis=0)
            s2 += full.T @ full
        new_mu = s1 / n
        new_cov = s2 / n - np.outer(new_mu, new_mu)
        new_cov = (new_cov + new_cov.T) / 2
        move = max(np.abs(new_mu - mu).max(), np.abs(new_cov - cov).max())
        mu, cov = new_mu, new_cov
        if move < tol:
            break
    return mu, cov


def normal_scores(x: np.ndarray) -> np.ndarray:
    """Ranks turned into a bell curve, column by column. Keeps the test honest for skewed data."""
    out = np.full_like(x, np.nan, dtype=float)
    for j in range(x.shape[1]):
        ok = ~np.isnan(x[:, j])
        out[ok, j] = norm.ppf((rankdata(x[ok, j]) - 0.375) / (ok.sum() + 0.25))
    return out


def little_test(x: np.ndarray, scores: bool = True) -> dict | None:
    """Chi-square statistic, degrees of freedom and p-value. None when there is nothing to test."""
    x = np.asarray(x, dtype=float)
    keep = [j for j in range(x.shape[1]) if np.unique(x[~np.isnan(x[:, j]), j]).size > 1]
    x = x[:, keep]
    if x.shape[1] < 2 or not np.isnan(x).any():
        return None
    x = normal_scores(x) if scores else x
    spread = np.nanstd(x, axis=0)
    x = (x - np.nanmean(x, axis=0)) / spread
    parts = _patterns(x)
    if len(parts) < 2:
        return None
    n = sum(len(r) for _, r in parts)
    if n <= x.shape[1] + 1:
        return None
    mu, cov = em_normal(x)
    stat, df = 0.0, 0
    for o, rows in parts:
        gap = x[np.ix_(rows, o)].mean(axis=0) - mu[o]
        c = cov[np.ix_(o, o)]
        stat += len(rows) * float(gap @ np.linalg.pinv(c, rcond=1e-8, hermitian=True) @ gap)
        df += int(np.linalg.matrix_rank(c, tol=1e-7, hermitian=True))
    df -= int(np.linalg.matrix_rank(cov, tol=1e-7, hermitian=True))
    if df < 1:
        return None
    return {"statistic": round(stat, 3), "df": df, "p": float(chi2.sf(stat, df)), "patterns": len(parts), "columns": x.shape[1], "rows": n}
