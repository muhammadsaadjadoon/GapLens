<div align="center">

<img src="frontend/public/logo.svg" alt="GapLens logo" width="116">

# GapLens

### Find out why your data is missing

**Upload a table, learn why each column has gaps, compare the ways to repair it, and download repaired data with code that does the same on the next file.**

[![CI](https://github.com/muhammadsaadjadoon/GapLens/actions/workflows/ci.yml/badge.svg)](https://github.com/muhammadsaadjadoon/GapLens/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?style=flat-square&logo=fastapi&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-ML-F7931E?style=flat-square&logo=scikitlearn&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=111)
![TypeScript](https://img.shields.io/badge/TypeScript-Web%20app-3178C6?style=flat-square&logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Storage-003B57?style=flat-square&logo=sqlite&logoColor=white)

[Overview](#overview) · [Product tour](#product-tour) · [How it works](#how-it-works) · [Case study](#case-study) · [Quick start](#quick-start) · [Tests](#tests)

<img src="docs/screenshots/readme-studies.png" alt="GapLens studies page with a study card over a table of cells" width="100%">

**Your studies:** every table you checked, with its gap rate and the question it asks.

</div>

---

## Overview

Most people fill empty cells with the average and move on. That is fine when the cells are empty by chance. When they are not, the averages move, the data loses its spread, and nobody notices.

GapLens checks the gaps before you repair them. Upload a table and it tells you:

1. **Why each column has gaps:** by chance, because of other columns, because of the value itself, or on purpose.
2. **Which repair works best**, tested on cells it hid on purpose and on models it trained.
3. **What the repaired table looks like**, with a Python script that repeats the same repair on the next file.

It reads CSV, Excel and Parquet files. A target column is optional. It also finds hidden codes that stand for no answer, such as `-999`, `?` or `unknown`.

## What You Get

| Area | What it does |
|---|---|
| **Gap map** | Every column at a glance, with a lens that shows the real cells under the pointer |
| **Reasons** | A verdict for each column, with its tests, charts and limits |
| **Comparison** | Five repairs against deleting rows and doing nothing, on two kinds of models |
| **Repair studio** | Choose a method for each column and see the filled values among the real ones |
| **Downloads** | Repaired CSV, a standalone Python script, and a printable report |
| **Lab** | Hide the incomes of invented people and watch which repair finds the truth |
| **Methods** | Every reason and repair explained in plain words |
| **Accounts** | Sign up, sign in, profile, password change and guest mode |
| **Themes** | Dark and light layouts for desktop and phone |

---

## Product Tour

### The verdict and the gap map

![GapLens study overview: the gaps are not random](docs/screenshots/readme-overview.png)

One clear verdict first, then the evidence. The gap map shows every column, oldest rows on the left.

### Real cells under the lens

![GapLens gap map with a lens over the real cells](docs/screenshots/readme-gap-map.png)

Move the lens over the map to read the actual values, including which cells are empty and why.

### Which gaps arrive together

![GapLens patterns of empty cells and the test of the whole table](docs/screenshots/readme-patterns.png)

GapLens shows which columns go empty together, and tests the whole table with Little's test.

### The lab

![GapLens lab with invented people and hidden incomes](docs/screenshots/readme-lab.png)

Invented people with a known average income. Hide some answers for each reason and see which repair gets it right.

### Methods in plain words

![GapLens methods page explaining the reasons for a gap](docs/screenshots/readme-methods.png)

By chance, follows other columns, hides its own value, or empty on purpose. Each reason is explained before it is used.

---

## How It Works

```mermaid
flowchart LR
  A[Your table] --> B[Find no-answer codes]
  B --> C[Test the whole table]
  C --> D[Reason for each column]
  D --> E[Hide and refill known cells]
  E --> F[Train models on each version]
  F --> G[Verdict and repair plan]
  G --> H[Repaired data, script, report]
```

### Four reasons for a gap

| Reason | Plain meaning | What GapLens does |
|---|---|---|
| **By chance** | Any row could have lost the value | Little's test for the whole table, then column tests |
| **Follows other columns** | Other columns show who has the gap | Compares rows with and without gaps, and predicts the gap itself |
| **Hides its own value** | The missing value is the reason it is missing | Asks you, because no test can see the part that is missing |
| **Empty on purpose** | The question does not apply to those rows | Detects near perfect separation and records it instead of inventing a value |

### Five repairs, compared fairly

Median or most common, median with a gap flag, writing "Missing", similar rows with KNN, and MICE with predictive mean matching. Filling rules are learned from the training rows of each fold only, cells are hidden where gaps are likely, and a clever method is only suggested when it earns its place. Otherwise you get the simple one.

On invented tables where the true reason is known, GapLens called gaps that follow other columns correctly in 100 of 100 tables at 500 rows and 10% empty, and gaps by chance in 98 of 100. Gaps that hide their own value cannot be recognised from the table alone, by GapLens or by any other test. That is why it asks.

---

## Case Study

![GapLens case study on 150,000 bank complaints](docs/screenshots/readme-case-study.png)

GapLens includes a study of **150,000 real US banking complaints** from the Consumer Financial Protection Bureau, January 2018 to October 2026. Only 15% of the rows have no gap, and 51% have no written story, because only the website asks for one. Deleting every row with a gap would throw away 127,446 complaints.

For the question "will the customer get money back?", deleting rows scored an AUC of 0.747 with boosted trees, while a median repair reached 0.793 and the suggested plan 0.792. The honest result: for this model a simple repair is enough, and deleting rows is the worst choice. For averages, the method matters a lot.

![GapLens case study gap map in light theme](docs/screenshots/readme-light-theme.png)

Read the full study in [docs/REPORT.md](docs/REPORT.md). Data notes are in [data/README.md](data/README.md).

---

## Technology Stack

| Layer | Tools |
|---|---|
| **Frontend** | React 19, TypeScript, Vite, WebGL lens |
| **Backend** | Python, FastAPI, Pydantic, Uvicorn |
| **Machine learning** | scikit-learn, pandas, NumPy, PyArrow |
| **Storage** | SQLite through SQLAlchemy |
| **Deployment** | Docker, or one local Python command |

## Quick Start

You need [Python 3.11 or newer](https://www.python.org/downloads/) and [Node.js LTS](https://nodejs.org) 22.22 or newer.

```bash
git clone https://github.com/muhammadsaadjadoon/GapLens.git
cd GapLens
python run.py
```

On Windows, you can also double-click `start_windows.bat`.

The first start creates its own Python environment, installs the packages and builds the web app. After that, GapLens opens at **http://localhost:8000**.

No dataset at hand? Choose **Try it without an account** and open one of the three samples. API documentation runs at http://localhost:8000/docs.

| Command | Purpose |
|---|---|
| `python run.py` | Start the app |
| `python run.py --port 8001` | Use another port |
| `python run.py --no-browser` | Start without opening the browser |
| `docker build -t gaplens .` | Build the Docker image |
| `docker run -p 8000:8000 -v gaplens:/data gaplens` | Run it in Docker |

## Project Structure

```text
GapLens/
├── run.py                  start everything with one command
├── backend/
│   ├── gaplens/
│   │   ├── engine/         reasons, tests, repairs, model comparison
│   │   ├── case_study/     bank complaints study
│   │   ├── api.py          FastAPI routes
│   │   ├── db.py           database tables
│   │   └── security.py     passwords and sessions
│   ├── samples/            three sample tables
│   └── tests/
├── frontend/
│   └── src/                React pages, components and styles
├── data/                   case study dataset
├── docs/                   report and screenshots
└── scripts/                dataset preparation scripts
```

## Tests

```bash
cd backend && python -m pytest
cd frontend && npm test
```

The tests plant a known reason and check the verdict, count false alarms from Little's test, make sure real values are never changed, and run every generated script to compare it with the app. GitHub Actions runs the checks on Windows and Linux.

## Privacy and Limits

- Files, accounts and studies stay in `backend/storage` on your computer. Nothing is sent anywhere.
- A table needs at least 100 rows. Columns with very few gaps are called too few to tell.
- MICE is weak on text columns with many different values.
- Tests use at most 30,000 rows and models 6,000, so large files stay fast. Filling always covers the whole table.
- There is no email check and no password reset. Read [SECURITY.md](SECURITY.md) before putting it online.

---

## Author

**Muhammad Saad Jadoon**

[GitHub](https://github.com/muhammadsaadjadoon) · [LinkedIn](https://www.linkedin.com/in/muhammad-saad-jadoon) · [Portfolio](https://muhammadsaadjadoon.netlify.app)

## Rights

© 2027 Muhammad Saad Jadoon. All rights reserved. This project is not open source. The complaint data comes from the US Consumer Financial Protection Bureau.
