"""Write a script that fills the gaps the same way as the app, without the app."""
from __future__ import annotations

import re
from pathlib import Path

FILLER = Path(__file__).with_name("filler.py")

TOP = '''"""Fill the gaps in {data} the way you chose in GapLens.

Put this file next to your data and run:
    pip install pandas scikit-learn
    python fill_gaps.py

It writes {out} and, if there is a target, tests a model with honest cross-validation:
the filling rules are learned from the training rows of each fold only.
"""
import re
import warnings

import numpy as np
import pandas as pd
from sklearn.exceptions import ConvergenceWarning
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics.pairwise import nan_euclidean_distances

DATA_FILE = {data!r}
OUT_FILE = {out!r}
TARGET = {target!r}

# How each column is filled. Change a word here to try another method:
# leave, simple, flag, label (text only), knn, chain (MICE), drop
PLAN = {{
{plan}
}}

# Values that stand for an empty cell in this file.
STAND_INS = {hidden!r}

# Used to guess the gaps, but not filled themselves.
INPUTS = {inputs!r}
DATES = {dates!r}
CODES = {codes!r}  # labels made of digits, such as postcodes

'''

END = '''

def load(path):
    empty = ["", "NA", "N/A", "n/a", "#N/A", "NaN", "nan", "null", "NULL", "<NA>", "#NA"]
    if path.lower().endswith((".xlsx", ".xlsm")):
        df = pd.read_excel(path, keep_default_na=False, na_values=empty)
    elif path.lower().endswith((".parquet", ".pq")):
        df = pd.read_parquet(path)
    else:
        with open(path, encoding="utf-8-sig", errors="replace") as f:
            header = re.sub(r'"[^"]*"', "", f.readline())
        df = pd.read_csv(path, sep=max(",;\\t|", key=header.count), encoding_errors="replace", low_memory=False, keep_default_na=False, na_values=empty)
    df.columns = [str(c).strip() for c in df.columns]
    for c, values in STAND_INS.items():
        words = {str(v).strip().lower() for v in values}
        text = df[c].map(lambda v: str(v).strip().lower().removesuffix(".0") if pd.notna(v) else "")
        df[c] = df[c].where(~text.isin(words))
        number = pd.to_numeric(df[c], errors="coerce")
        if number.notna().sum() == df[c].notna().sum():
            df[c] = number
    for c in DATES:
        df[c] = pd.to_datetime(df[c], errors="coerce", format="mixed", utc=True).dt.tz_localize(None)
    for c in CODES:
        df[c] = df[c].map(lambda v: str(int(v)) if isinstance(v, (int, float)) else v, na_action="ignore")
    for c in INPUTS:
        if not pd.api.types.is_numeric_dtype(df[c]) and c not in DATES:
            df[c] = df[c].map(str, na_action="ignore").astype(object).where(df[c].notna(), None)
        elif pd.api.types.is_bool_dtype(df[c]):
            df[c] = df[c].astype(float)
    return df


def model_score(df):
    from sklearn.compose import make_column_transformer
    from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
    from sklearn.metrics import r2_score, roc_auc_score
    from sklearn.model_selection import KFold, StratifiedKFold
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import OrdinalEncoder

    df = df[df[TARGET].notna()].reset_index(drop=True)
    numbers = pd.api.types.is_numeric_dtype(df[TARGET]) and df[TARGET].nunique() > 20
    y = df[TARGET] if numbers else pd.Series(pd.factorize(df[TARGET], sort=True)[0])
    if not numbers:
        keep = y.groupby(y).transform("size") >= 10
        df, y = df[keep].reset_index(drop=True), pd.Series(pd.factorize(y[keep], sort=True)[0])
    if len(df) > 6000:
        rows = df.sample(6000, random_state=42).index
        df, y = df.loc[rows].reset_index(drop=True), y.loc[rows].reset_index(drop=True)
    scores = []
    for train, test in (KFold if numbers else StratifiedKFold)(5, shuffle=True, random_state=42).split(df, y):
        filler = GapFiller(PLAN).fit(df[INPUTS].iloc[train])
        A, B = filler.transform(df[INPUTS].iloc[train]), filler.transform(df[INPUTS].iloc[test])
        for c in A:
            if pd.api.types.is_datetime64_any_dtype(A[c]):
                A[c], B[c] = (x[c].astype("int64") / 8.64e13 for x in (A, B))
        text = [c for c in A if not pd.api.types.is_numeric_dtype(A[c])]
        est = HistGradientBoostingRegressor if numbers else HistGradientBoostingClassifier
        model = make_pipeline(
            make_column_transformer((OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=np.nan, encoded_missing_value=np.nan), text), remainder="passthrough"),
            est(max_iter=80, learning_rate=0.08, max_leaf_nodes=15, random_state=42)).fit(A, y.iloc[train])
        if numbers:
            scores.append(r2_score(y.iloc[test], model.predict(B)))
        else:
            p, t = model.predict_proba(B), y.iloc[test].to_numpy()
            scores.append(roc_auc_score(t, p[:, 1]) if p.shape[1] == 2 else np.mean([roc_auc_score(t == k, p[:, k]) for k in range(p.shape[1])]))
    return ("R2" if numbers else "AUC"), float(np.mean(scores))


if __name__ == "__main__":
    table = load(DATA_FILE)
    print(f"{table[list(PLAN)].isna().sum().sum():,} gaps in {len(PLAN)} columns")
    filled = GapFiller(PLAN).fit_transform(table[INPUTS])
    result = table.drop(columns=[c for c, m in PLAN.items() if m == "drop"])
    for c in filled:
        result[c] = filled[c]
    result.to_csv(OUT_FILE, index=False)
    print(f"Saved {OUT_FILE}, {result[[c for c in PLAN if c in result]].isna().sum().sum():,} gaps left")
    if TARGET:
        name, value = model_score(table)
        print(f"Model test, {name}: {value:.3f}")
'''


def write_script(result: dict, setup: dict, plan: dict[str, str], file_name: str) -> str:
    source = FILLER.read_text(encoding="utf-8")
    body = source[source.index("EPOCH = "):]
    # The class refers to itself in a type hint, which needs quotes outside this package.
    body = body.replace("-> GapFiller:", '-> "GapFiller":')
    return TOP.format(
        data=file_name, out=f"{Path(file_name).stem}_filled.csv", target=result["target"], plan="\n".join(f"    {c!r}: {m!r}," for c, m in plan.items()),
        hidden={c: v for c, v in (setup.get("hidden") or {}).items() if v}, inputs=result["inputs"], dates=result["dates"], codes=result["codes"]) + re.sub(r"\n{3,}$", "\n", body) + END
