"""Fill gaps column by column. This file only needs numpy, pandas and scikit-learn,
so it is also copied into every script a user downloads.

Methods
    leave    keep the gap
    simple   median for numbers, most common value for text
    flag     simple, plus a yes/no column that remembers where the gap was
    label    text only: write "Missing" as its own value
    knn      average of the 10 most similar rows
    chain    MICE: every column is predicted from the others, round after round, and a real
             value from a similar row is used (predictive mean matching)
    drop     remove the column
"""
from __future__ import annotations

import warnings

import numpy as np
import pandas as pd
from sklearn.exceptions import ConvergenceWarning
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics.pairwise import nan_euclidean_distances

EPOCH = pd.Timestamp("2000-01-01")


class GapFiller:
    """Learns from the training rows only. `plan` maps a column to one of the methods above."""

    def __init__(self, plan: dict[str, str], seed: int = 42, neighbours: int = 10, rounds: int = 5, donors: int = 3000, top: int = 20,
                 bootstrap: bool = False):
        self.plan, self.seed, self.neighbours, self.rounds = plan, seed, neighbours, rounds
        self.donors, self.top, self.bootstrap = donors, top, bootstrap

    # Columns as numbers ------------------------------------------------------

    @staticmethod
    def _numeric(s: pd.Series) -> bool:
        return pd.api.types.is_numeric_dtype(s) or pd.api.types.is_datetime64_any_dtype(s)

    @staticmethod
    def _float(s: pd.Series) -> np.ndarray:
        if pd.api.types.is_datetime64_any_dtype(s):
            return ((s - EPOCH).dt.total_seconds() / 86400).to_numpy(float)
        return s.to_numpy(float)

    def _encode(self, df: pd.DataFrame) -> np.ndarray:
        """Scaled numbers and one-hot text. Gaps stay NaN."""
        out = np.empty((len(df), self.width_))
        for c, (a, b) in self.span_.items():
            if c in self.scale_:
                mid, spread = self.scale_[c]
                out[:, a] = np.clip((self._float(df[c]) - mid) / spread, -8, 8)
            else:
                v = df[c].to_numpy(object)
                for i, level in enumerate(self.levels_[c]):
                    out[:, a + i] = (v == level) * 0.7071
                out[pd.isna(v), a:b] = np.nan
        return out

    def fit(self, df: pd.DataFrame) -> GapFiller:
        self.rng_ = np.random.default_rng(self.seed)
        self.simple_, self.scale_, self.levels_, self.span_, self.whole_ = {}, {}, {}, {}, {}
        at = 0
        for c in df.columns:
            s = df[c].dropna()
            if self._numeric(df[c]):
                v = self._float(s)
                self.simple_[c] = s.median() if len(s) else 0.0
                self.scale_[c] = (float(v.mean()), float(v.std()) or 1.0) if len(v) else (0.0, 1.0)
                self.whole_[c] = bool(len(v)) and bool((v % 1 == 0).all())
                width = 1
            else:
                n = s.value_counts()
                n = n[sorted(n.index, key=lambda k: (-n[k], str(k)))]
                self.simple_[c] = n.index[0] if len(n) else "Missing"
                self.levels_[c] = list(n.index[:self.top])
                width = max(len(self.levels_[c]), 1)
            if self._numeric(df[c]) or df[c].dropna().astype(str).str.len().mean() <= 40:
                self.span_[c] = (at, at + width)
                at += width
        self.width_ = at
        used = {m for c, m in self.plan.items() if c in df.columns}
        if used & {"knn", "chain"}:
            pool = df if len(df) <= self.donors else df.sample(self.donors, random_state=self.seed)
            self.pool_ = pool.reset_index(drop=True)
            self.code_ = self._encode(self.pool_)
            if "chain" in used:
                self._fit_chain()
        return self

    # Similar rows --------------------------------------------------------------

    def _knn(self, df: pd.DataFrame, c: str, code: np.ndarray) -> np.ndarray:
        rows = np.flatnonzero(df[c].isna().to_numpy())
        have = np.flatnonzero(self.pool_[c].notna().to_numpy())
        numeric = c in self.scale_
        out = np.empty(len(rows), dtype=float if numeric else object)
        if not len(have):
            out[:] = self._float(pd.Series([self.simple_[c]]))[0] if numeric else self.simple_[c]
            return out
        a, b = self.span_.get(c, (0, 0))
        cols = [j for j in range(self.width_) if not a <= j < b]
        value = self._float(self.pool_[c])[have] if numeric else self.pool_[c].to_numpy(object)[have]
        plain = np.nanmedian(value) if numeric else self.simple_[c]
        k = min(self.neighbours, len(have))
        for start in range(0, len(rows), 1000):
            part = rows[start:start + 1000]
            d = nan_euclidean_distances(code[np.ix_(part, cols)], self.code_[np.ix_(have, cols)]) if cols else np.full((len(part), len(have)), np.nan)
            d = np.where(np.isnan(d), np.inf, d)
            near = np.argpartition(d, k - 1, axis=1)[:, :k]
            for i, n in enumerate(near):
                n = n[np.isfinite(d[i, n])]
                if not len(n):
                    out[start + i] = plain
                elif numeric:
                    out[start + i] = value[n].mean()
                else:
                    names, count = np.unique(value[n].astype(str), return_counts=True)
                    best = names[count.argmax()]
                    out[start + i] = next(v for v in value[n] if str(v) == best)
        return out

    # MICE ------------------------------------------------------------------------

    def _start(self, code: np.ndarray) -> np.ndarray:
        return np.where(np.isnan(code), self.mean_, code)

    def _fit_chain(self) -> None:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            self.mean_ = np.nan_to_num(np.nanmean(self.code_, axis=0)) if len(self.code_) else np.zeros(self.width_)
        holes = {c: self.pool_[c].isna().to_numpy() for c in self.span_}
        wanted = [c for c in self.span_ if holes[c].any() or self.plan.get(c) == "chain"]
        self.order_ = sorted((c for c in wanted if (~holes[c]).sum() >= 10), key=lambda c: holes[c].sum())
        X = self._start(self.code_)
        rounds = self.rounds if any(holes[c].any() for c in self.order_) else 1
        for _ in range(rounds):
            self.models_ = {}
            for c in self.order_:
                self.models_[c] = self._fit_one(c, X, holes[c])
                self._step(c, X, holes[c], self.rng_)

    def _fit_one(self, c: str, X: np.ndarray, hole: np.ndarray):
        a, b = self.span_[c]
        cols = [j for j in range(self.width_) if not a <= j < b]
        rows = np.flatnonzero(~hole)
        if c not in self.scale_:
            code = {v: i for i, v in enumerate(self.levels_[c])}
            label = np.array([code.get(v, -1) for v in self.pool_[c].to_numpy(object)[rows]], dtype=int)
            rows, label = rows[label >= 0], label[label >= 0]
        learn = self.rng_.integers(0, len(rows), len(rows)) if self.bootstrap else np.arange(len(rows))
        if c not in self.scale_ and len(learn) > 1500:
            learn = self.rng_.choice(learn, 1500, replace=False)  # enough for text columns, and much faster
        if not cols:
            return None
        if c in self.scale_:
            m = Ridge(alpha=1.0).fit(X[np.ix_(rows[learn], cols)], X[rows[learn], a])
            guess = m.predict(X[np.ix_(rows, cols)])
            order = np.argsort(guess, kind="stable")
            return cols, m, guess[order], X[rows[order], a]
        if len(np.unique(label[learn])) < 2:
            return None
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", ConvergenceWarning)
            return cols, LogisticRegression(max_iter=100, tol=1e-2).fit(X[np.ix_(rows[learn], cols)], label[learn]), None, None

    def _step(self, c: str, X: np.ndarray, hole: np.ndarray, rng: np.random.Generator) -> None:
        got = self.models_.get(c)
        rows = np.flatnonzero(hole)
        if got is None or not len(rows):
            return
        cols, m, guess, value = got
        a, b = self.span_[c]
        if guess is not None:
            # Predictive mean matching: take the real value of one of the 5 rows with the closest prediction.
            g = m.predict(X[np.ix_(rows, cols)])
            at = np.searchsorted(guess, g)
            k = min(5, len(guess))
            first = np.clip(at - k, 0, max(len(guess) - 2 * k, 0))
            window = np.minimum(first[:, None] + np.arange(min(2 * k, len(guess))), len(guess) - 1)
            near = np.argsort(np.abs(guess[window] - g[:, None]), axis=1, kind="stable")[:, :k]
            pick = near[np.arange(len(rows)), rng.integers(0, k, len(rows))]
            X[rows, a] = value[window[np.arange(len(rows)), pick]]
        else:
            p = m.predict_proba(X[np.ix_(rows, cols)]).cumsum(axis=1)
            pick = m.classes_[np.minimum((p < rng.random((len(rows), 1))).sum(axis=1), len(m.classes_) - 1)]
            X[np.ix_(rows, range(a, b))] = 0.0
            X[rows, a + pick] = 0.7071

    def _chain(self, df: pd.DataFrame, code: np.ndarray) -> np.ndarray:
        rng = np.random.default_rng(self.seed + 1)
        X = self._start(code)
        holes = {c: df[c].isna().to_numpy() for c in self.order_}
        for _ in range(self.rounds if sum(h.any() for h in holes.values()) > 1 else 1):
            for c in self.order_:
                self._step(c, X, holes[c], rng)
        return X

    # Fill ------------------------------------------------------------------------

    def transform(self, df: pd.DataFrame) -> pd.DataFrame:
        out = df.copy()
        need = {c: m for c, m in self.plan.items() if c in df.columns}
        code = self._encode(df) if set(need.values()) & {"knn", "chain"} else None
        X = self._chain(df, code) if "chain" in need.values() else None
        for c, m in need.items():
            hole = df[c].isna().to_numpy()
            if m == "drop":
                out = out.drop(columns=c)
                continue
            if m == "flag":
                out[f"{c}_was_missing"] = hole.astype(int)
            if m == "leave" or not hole.any():
                continue
            date = pd.api.types.is_datetime64_any_dtype(df[c])
            if m == "label" and not self._numeric(df[c]):
                new = np.full(hole.sum(), "Missing", dtype=object)
            elif m == "knn":
                new = self._knn(df, c, code)
            elif m == "chain" and self.models_.get(c) is not None:
                a, b = self.span_[c]
                if c in self.scale_:
                    mid, spread = self.scale_[c]
                    new = X[hole, a] * spread + mid
                else:
                    new = np.array(self.levels_[c], dtype=object)[X[np.ix_(hole, range(a, b))].argmax(axis=1)]
            else:
                new = np.full(hole.sum(), self.simple_[c], dtype=None if self._numeric(df[c]) else object)
                date = False
            if c in self.scale_ and m in {"knn", "chain"} and self.whole_[c]:
                new = np.round(new.astype(float))
            if date:
                new = (EPOCH + pd.to_timedelta(new.astype(float), unit="D")).to_numpy()
            s = out[c].copy()
            s = s.astype(float) if pd.api.types.is_numeric_dtype(s) else s
            s.loc[hole] = new
            out[c] = s
        return out

    def fit_transform(self, df: pd.DataFrame) -> pd.DataFrame:
        return self.fit(df).transform(df)
