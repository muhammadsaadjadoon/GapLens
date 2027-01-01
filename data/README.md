# Data

`complaints.parquet`: 150,000 real US banking complaints, January 2018 to October 2026.

**Source:** Consumer Financial Protection Bureau (CFPB), [Consumer Complaint Database](https://www.consumerfinance.gov/data-research/consumer-complaints/), file dated 31 December 2026, with text facts taken from the CFPB [narratives archive](https://www.consumerfinance.gov/foia-requests/foia-electronic-reading-room/cfpb-consumer-complaint-database-narratives-archive/).

It is a random sample of 1,298,803 complaints about cards, bank accounts, mortgages and money transfers. The complaint text is left out. `narrative_words` holds its length and `narrative_max_amount_usd` the largest dollar amount in it, and both are empty when no text was published. Every gap in the table is original. `scripts/prepare_data.py` creates this file from the full BankPulse dataset.

## Samples in the app

| File | What it is |
|---|---|
| `backend/samples/complaints.csv` | 6,000 rows of the table above |
| `backend/samples/air.csv` | Daily air measurements in New York, May to September 1973 (the classic `airquality` data) |
| `backend/samples/survey.csv` | An invented employee survey. `scripts/make_samples.py` shows the planted reason for every gap |

## Limits

- Complaints are not a random sample of bank customers.
- What customers write is not verified.
