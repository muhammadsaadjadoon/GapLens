import io
import subprocess
import sys

import numpy as np
import pandas as pd
import pytest

from gaplens.case_study.run import hide, people
from gaplens.config import SAMPLES
from gaplens.engine.codegen import write_script
from gaplens.engine.data import DataError, apply_stand_ins, describe, read_table, stand_ins
from gaplens.engine.filler import GapFiller
from gaplens.engine.little import little_test
from gaplens.engine.mechanism import diagnose
from gaplens.engine.study import fill_table, run_study


def sample(name):
    return read_table(f"{name}.csv", (SAMPLES / f"{name}.csv").read_bytes())


@pytest.fixture(scope="module")
def survey():
    df = sample("survey")
    setup = {"target": "left_company", "time": None, "hidden": {"stress_score": ["-999"]}, "answers": {"monthly_salary": "yes"}}
    return df, setup, run_study(df, setup["target"], None, setup["hidden"], setup["answers"])


def test_little_test_keeps_its_promise():
    """With random gaps, about 5 in 100 tests should raise a false alarm at the 5% level. With planted gaps, all should."""
    r = np.random.default_rng(1)
    cov = np.full((4, 4), .5) + np.eye(4) * .5
    p = []
    for _ in range(200):
        x = r.multivariate_normal(np.zeros(4), cov, 300)
        x[r.random((300, 4)) < .1] = np.nan
        p.append(little_test(x)["p"])
    assert 0.01 <= np.mean(np.array(p) < .05) <= 0.11
    for _ in range(10):
        x = r.multivariate_normal(np.zeros(4), cov, 300)
        x[r.random(300) < 1 / (1 + np.exp(1 - 1.5 * x[:, 0])), 1] = np.nan
        assert little_test(x)["p"] < .001


def test_little_test_counts_degrees_of_freedom():
    """New York air data: four patterns over six numbers give 14, which follows from the formula."""
    a = sample("air")
    x = a.assign(month=pd.to_datetime(a["date"]).dt.month, day=pd.to_datetime(a["date"]).dt.day).select_dtypes("number").to_numpy(float)
    t = little_test(x, scores=False)
    assert (t["df"], t["patterns"]) == (14, 4) and t["p"] < .05


@pytest.mark.parametrize("truth", ["mcar", "mar"])
def test_finds_the_planted_reason(truth):
    r = np.random.default_rng(5)
    right = [diagnose(hide(people(r, 1500), "income", truth, r, .25, "age"), "income", ["age", "education", "hours", "city"])["verdict"] == truth for _ in range(20)]
    assert sum(right) >= 18


def test_hidden_by_its_own_value_needs_the_user():
    r = np.random.default_rng(6)
    d = hide(people(r, 2000), "income", "mnar", r, .25, "age")
    assert diagnose(d, "income", ["age", "education", "city"])["verdict"] == "mar"
    assert diagnose(d, "income", ["age", "education", "city"], "yes")["verdict"] == "mnar"


def test_few_gaps_are_not_judged():
    d = people(np.random.default_rng(0), 400)
    d.loc[:5, "income"] = np.nan
    assert diagnose(d, "income", ["age"])["verdict"] == "unclear"


@pytest.mark.parametrize("method", ["simple", "flag", "knn", "chain"])
def test_filling_changes_only_gaps(method):
    r = np.random.default_rng(3)
    d = hide(people(r, 600), "income", "mar", r, .3, "age")
    d.loc[r.random(600) < .2, "education"] = None
    a = GapFiller({"income": method, "education": method}).fit_transform(d)
    for c in d:
        seen = d[c].notna()
        pd.testing.assert_series_equal(a.loc[seen, c], d.loc[seen, c], check_dtype=False)
        assert a[c].notna().all()
    pd.testing.assert_frame_equal(a, GapFiller({"income": method, "education": method}).fit_transform(d))
    assert a["income"].between(d.income.min(), d.income.max()).all()


def test_filling_learns_only_from_training_rows():
    d = pd.DataFrame({"x": [1., 2., 3., np.nan], "z": [1., 2., 3., 4.]})
    f = GapFiller({"x": "simple"}).fit(d)
    assert f.transform(pd.DataFrame({"x": [np.nan, 1e6], "z": [1., 1.]}))["x"][0] == 2


def test_mice_repairs_the_average_and_the_median_does_not():
    r = np.random.default_rng(8)
    gap = {"simple": [], "chain": []}
    for i in range(8):
        full = people(r, 1500)
        d = hide(full, "income", "mar", r, .3, "age")
        for m, v in gap.items():
            v.append(GapFiller({"income": m}, seed=i).fit_transform(d)["income"].mean() / full.income.mean() - 1)
    assert abs(np.mean(gap["chain"])) < .02 and np.mean(gap["simple"]) < -.04


def test_survey_reasons(survey):
    _, _, r = survey
    v = {d["name"]: d["verdict"] for d in r["gaps"]}
    assert v == {"commute_minutes": "mcar", "stress_score": "mcar", "sleep_hours": "mar", "daily_steps": "mar", "monthly_salary": "mnar", "team_size": "rule"}
    assert r["hidden_found"] == 193 and not r["whole"]["random"] and r["skipped"] == ["employee_id"]
    top = r["together"][0]
    assert {top["a"], top["b"]} == {"sleep_hours", "daily_steps"} and top["link"] == 1


def test_filled_table(survey):
    df, setup, r = survey
    out = fill_table(df, setup, {**r["plan"], "commute_minutes": "chain"})
    clean = apply_stand_ins(df, setup["hidden"])
    assert len(out) == len(df) and out["commute_minutes"].notna().all() and "-999" not in set(out["stress_score"].astype(str))
    for c in df:
        seen = clean[c].notna()
        assert (out.loc[seen, c].astype(str).str.removesuffix(".0") == clean.loc[seen, c].astype(str).str.removesuffix(".0")).all(), c


@pytest.mark.parametrize("name,target", [("survey", "left_company"), ("air", "temperature_f"), ("air", None)])
def test_downloaded_script_runs_and_agrees(name, target, tmp_path):
    df = sample(name)
    hidden = {"stress_score": ["-999"]} if name == "survey" else {}
    r = run_study(df, target, None, hidden)
    plan = {**r["plan"], ("commute_minutes" if name == "survey" else "ozone_ppb"): "chain"}
    (tmp_path / "data.csv").write_bytes((SAMPLES / f"{name}.csv").read_bytes())
    (tmp_path / "fill_gaps.py").write_text(write_script(r, {"hidden": hidden, "target": target}, plan, "data.csv"), encoding="utf-8")
    done = subprocess.run([sys.executable, "-W", "error::DeprecationWarning", "fill_gaps.py"], cwd=tmp_path, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
    ours = fill_table(df, {"hidden": hidden, "target": target}, plan)
    theirs = pd.read_csv(tmp_path / "data_filled.csv", keep_default_na=False)
    back = read_table("x.csv", ours.to_csv(index=False).encode())
    for c in plan:
        a, b = pd.to_numeric(theirs[c]), pd.to_numeric(back[c])
        assert np.allclose(a, b), c
    if target:
        from gaplens.engine.study import score_plan
        assert abs(float(done.stdout.split()[-1]) - score_plan(df, {"hidden": hidden}, r, plan)["trees"]["score"]) < .03


def test_stand_ins():
    d = pd.DataFrame({"a": ["?", "x", "y", "?"] * 20, "b": [-999, 1, 2, 3] * 20, "c": [0, 1, 2, 3] * 20})
    assert {(h["column"], h["value"]) for h in stand_ins(d) if h["sure"]} == {("a", "?"), ("b", "-999")}
    assert apply_stand_ins(d, {"b": ["-999"]})["b"].isna().sum() == 20


def test_bad_files():
    for raw in (b"", b"a,b\n1,2\n", b"\x00\x01\x02"):
        with pytest.raises(DataError):
            read_table("x.csv", raw)
    full = pd.DataFrame({"a": range(50), "b": range(50)})
    with pytest.raises(DataError, match="no empty cells"):
        run_study(full)
    with pytest.raises(DataError):
        read_table("x.pdf", b"abc")


def test_awkward_tables():
    r = np.random.default_rng(2)
    n = 200
    d = pd.DataFrame({"all_empty": [None] * n, "flag": r.random(n) > .5, "same": ["a"] * n, "when": pd.date_range("2024-01-01", periods=n).astype(str), "zip_code": r.integers(1000, 9999, n).astype(float),
                      "text": [f"a long note number {i} about something" for i in range(n)], "big": r.normal(0, 1e12, n), "y": r.integers(0, 2, n)})
    for c in ("when", "zip_code", "big", "same"):
        d.loc[r.random(n) < .2, c] = np.nan
    raw = d.to_csv(index=False).encode()
    df = read_table("x.csv", raw)
    info = describe(df)
    assert info["suggested"]["time"] == "when"
    for target, time in (("y", "when"), (None, None), ("big", None)):
        res = run_study(df, target, time)
        for m in ("simple", "knn", "chain", "flag"):
            fill_table(df, {"target": target}, {g["name"]: m for g in res["gaps"] if g["role"] == "input"})


def test_separators_and_excel(tmp_path):
    d = pd.DataFrame({"a": [1, None, 3] * 40, "b": ["x", "y", None] * 40})
    for sep in ",;\t|":
        assert read_table("t.csv", d.to_csv(index=False, sep=sep).encode()).isna().sum().tolist() == [40, 40]
    b = io.BytesIO()
    d.to_excel(b, index=False)
    assert read_table("t.xlsx", b.getvalue()).isna().sum().tolist() == [40, 40]
