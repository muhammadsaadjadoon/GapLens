"""Create the three sample tables in backend/samples.

air.csv        real   Daily air quality in New York, May to September 1973 (the "airquality" table that ships with R)
complaints.csv real   6,000 bank complaints from the CFPB database, with their original gaps
survey.csv     made up, with known reasons for every gap, so the answers of GapLens can be checked

Usage: python scripts/make_samples.py airquality.csv
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "backend" / "samples"


def air(path: str) -> pd.DataFrame:
    a = pd.read_csv(path)
    day = pd.to_datetime(dict(year=1973, month=a.Month, day=a.Day)).dt.strftime("%Y-%m-%d")
    return pd.DataFrame({"date": day, "ozone_ppb": a.Ozone, "solar_radiation": a["Solar.R"], "wind_mph": a.Wind, "temperature_f": a.Temp})


def complaints() -> pd.DataFrame:
    d = pd.read_parquet(ROOT / "data" / "complaints.parquet").sample(6000, random_state=3).sort_values("date_received")
    return d[["date_received", "product_group", "issue", "sub_issue", "submitted_via", "state", "zip3", "narrative_words", "narrative_max_amount_usd",
              "company_hist_relief_rate", "company_complaints_30d", "got_money_back"]]


def chance(z: np.ndarray, share: float) -> np.ndarray:
    """Logistic chances that average to the wanted share."""
    low, high = -30.0, 30.0
    for _ in range(80):
        mid = (low + high) / 2
        p = 1 / (1 + np.exp(-(mid + z)))
        low, high = (mid, high) if p.mean() < share else (low, mid)
    return p


def survey(n: int = 4000) -> pd.DataFrame:
    r = np.random.default_rng(21)
    def scale(v): return (v - v.mean()) / v.std()
    age = np.clip(r.normal(41, 12, n), 18, 70).round().astype(int)
    role = r.choice(["Staff", "Specialist", "Manager"], n, p=[.55, .3, .15])
    years = np.clip((age - 20) * r.uniform(.05, .6, n), 0, None).round(1)
    salary = np.exp(7.3 + .011 * age + .016 * years + pd.Series(role).map({"Staff": 0, "Specialist": .22, "Manager": .5}).to_numpy() + r.normal(0, .17, n)).round(-1)
    commute = r.gamma(3.2, 11, n).round()
    sleep = np.clip(7.3 - .012 * commute + r.normal(0, .8, n), 3, 11).round(1)
    steps = np.clip(8200 - 62 * (age - 40) + 420 * (sleep - 7) + r.normal(0, 1700, n), 500, None).round(-1)
    stress = np.clip(5 + .9 * (7 - sleep) + .018 * commute + r.normal(0, 1.3, n), 0, 10).round(1)
    team = pd.Series(np.where(role == "Manager", r.integers(2, 25, n), np.nan))
    z = -1.2 + .55 * scale(stress) - .75 * scale(np.log(salary)) + .35 * scale(commute) - .35 * scale(years) + r.normal(0, .5, n)
    left = np.where(r.random(n) < 1 / (1 + np.exp(-z)), "Yes", "No")
    d = pd.DataFrame({"employee_id": 1000 + np.arange(n), "age": age, "role": role, "years_at_company": years, "monthly_salary": salary, "commute_minutes": commute,
                      "sleep_hours": sleep, "daily_steps": steps, "stress_score": stress, "team_size": team, "left_company": left})
    d.loc[r.random(n) < .12, "commute_minutes"] = np.nan                                   # by chance
    watch = r.random(n) < chance(1.5 * scale(age), .28)                                    # older people did not wear the watch
    d.loc[watch, ["sleep_hours", "daily_steps"]] = np.nan
    d.loc[r.random(n) < chance(2.0 * scale(np.log(salary)), .25), "monthly_salary"] = np.nan  # high earners did not say
    d["stress_score"] = d.stress_score.where(r.random(n) >= .05, -999)                     # a code for "no answer"
    return d                                                                                # team_size: only managers have a team


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, t in (("air", air(sys.argv[1])), ("complaints", complaints()), ("survey", survey())):
        t.to_csv(OUT / f"{name}.csv", index=False)
        print(name, t.shape, t.isna().sum().to_dict())
