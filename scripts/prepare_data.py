"""Create data/complaints.parquet from the full BankPulse dataset.

Keeps every row and only the columns this project studies.
Usage: python scripts/prepare_data.py path/to/bankpulse_dataset/data/complaints.parquet
"""
import sys
from pathlib import Path

import pandas as pd

KEEP = ["date_received", "product_group", "issue", "sub_issue", "submitted_via", "state", "zip3", "days_to_route", "company_complaints_30d", "company_hist_relief_rate",
        "company_hist_untimely_rate", "narrative_words", "narrative_max_amount_usd", "target_monetary_relief"]

if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    out = Path(__file__).resolve().parents[1] / "data" / "complaints.parquet"
    d = pd.read_parquet(sys.argv[1])[KEEP].rename(columns={"target_monetary_relief": "got_money_back"})
    d["narrative_words"] = d.narrative_words.astype("float64")
    d.to_parquet(out, compression="zstd", index=False)
    print(f"{len(d):,} rows, {d.shape[1]} columns, {out.stat().st_size / 1e6:.1f} MB")
