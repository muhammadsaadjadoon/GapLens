# Missing Data Mechanism Analysis: report

This report covers the case study that is built into GapLens. The same steps run on any table a user uploads.

## 1. Problem

Values go missing for different reasons, and the right repair depends on the reason.

| Mechanism | Meaning | Name in the app |
|---|---|---|
| MCAR | The gap has nothing to do with any value | By chance |
| MAR | Other columns show who has the gap | Follows other columns |
| MNAR | The missing value itself is the reason | Hides its own value |
| Structural | The question does not apply to this row | Empty on purpose |

**Data:** 150,000 real US banking complaints with 14 columns, 2018-01-01 to 2026-10-31. 243,592 cells are empty (11.6%), and only 15.0% of the rows have no gap.

**Downstream task:** predict whether the customer gets money back.

## 2. Statistical tests

1. **Little's MCAR test** for the whole table. Means and covariances come from an EM algorithm. Columns are first turned into normal scores, because the test expects normal data.
2. **Pairwise tests.** For each column with gaps, every other column is compared between the rows with and without a gap: Welch's t and Kolmogorov-Smirnov for numbers, chi-square or Fisher for text. Holm's correction, significance level 0.01.
3. **Predictability.** A gradient boosting model tries to predict the gap. Its AUC on unseen rows catches patterns that need several columns.
4. **Rules.** If other columns decide almost perfectly when a cell is empty, the gap is structural.
5. **MNAR** is never claimed from data alone. The app asks the user whether the value itself could be the reason.

Little's test on a sample of 30,000 rows: χ² = 4,472.9, 28 degrees of freedom, p < 0.001. The gaps are not completely random.

## 3. Mechanism of each column

| Column | Empty | Mechanism | Evidence | Suggested repair |
|---|---|---|---|---|
| `narrative_max_amount_usd` | 79.1% | Follows other columns | The gaps follow narrative_words, sub_issue and issue. | Median with a gap flag |
| `narrative_words` | 51.3% | Follows other columns | The gaps follow submitted_via, date_received and issue. | Median with a gap flag |
| `sub_issue` | 25.8% | Empty on purpose | Other columns decide almost perfectly when this cell is empty, mostly issue. | Write “Missing” |
| `zip3` | 3.0% | Follows other columns | The gaps follow date_received, issue and state. | Write “Missing” |
| `state` | 2.1% | Follows other columns | The gaps follow date_received, submitted_via and issue. | Write “Missing” |
| `company_hist_relief_rate` | 0.5% | Follows other columns | The gaps follow company_complaints_30d, product_group and days_to_route. | Similar rows (KNN) |
| `company_hist_untimely_rate` | 0.5% | Follows other columns | The gaps follow company_complaints_30d, product_group and days_to_route. | Median with a gap flag |

**Main finding:** the missing texts are not random. Complaints by phone, post or referral never show a text, because only the website asks for one. On the website a text is published only when the customer agrees, and 42% have none.

| Channel | Complaints | No text |
|---|---|---|
| Web | 126,269 | 42.2% |
| Referral | 11,919 | 100.0% |
| Phone | 9,582 | 100.0% |
| Postal mail | 2,011 | 100.0% |
| Fax | 213 | 100.0% |
| Email | 6 | 100.0% |

The bureau also stopped publishing texts in August 2026, which is visible as a step in the time chart.

## 4. Visual diagnostics

- **Gap map:** 260 rows and all columns, coloured by mechanism, with a lens that shows the real values.
- **Gap rate charts:** share of empty cells for each group of another column.
- **Patterns:** which columns are empty in the same rows.
- **Time chart:** when the gaps began.
- **Fill chart:** filled values stacked on the real ones.

![Gap map and verdict](screenshots/07-overview.png)

## 5. Repair methods

The task asks for two. GapLens compares five repairs and two baselines.

| Method | How it works |
|---|---|
| Median or most common | One value for every gap |
| Median with a gap flag | The same, plus a column that marks the gaps |
| Similar rows (KNN) | Weighted average of the nearest training rows |
| MICE | Chained models with predictive mean matching, so every filled value is a real one from a similar row |
| Suggested plan | The best choice for each column |
| Baselines | Rows with gaps deleted, and gaps left empty |

### Does it find hidden cells?

Known cells were emptied where gaps are likely, then filled. For numbers the error is in standard deviations, and 1.00 is what always answering the average gives. Lower is better.

| Column | Median or most common | KNN | MICE |
|---|---|---|---|
| `narrative_max_amount_usd` | 0.86 | 0.88 | 1.14 |
| `narrative_words` | 1.15 | 1.14 | 1.40 |
| `sub_issue` | 91% wrong | 58% wrong | 91% wrong |
| `zip3` | 99% wrong | 97% wrong | 95% wrong |
| `state` | 85% wrong | 87% wrong | 86% wrong |
| `company_hist_relief_rate` | 1.01 | 0.94 | 1.24 |
| `company_hist_untimely_rate` | 1.15 | 1.12 | 1.33 |

### Does it find the true average?

`company_hist_relief_rate` is almost complete. 30% of it was hidden in three ways and repaired, 30 times each. The table shows how far the average moved, as a share of the standard deviation.

| Method | MCAR | MAR | MNAR | Spread kept (MAR) |
|---|---|---|---|---|
| Delete rows | 0.0% | −3.6% | −26.0% | 101% |
| Median | −3.0% | −7.2% | −28.6% | 84% |
| Similar rows (KNN) | +0.1% | −0.3% | −18.3% | 91% |
| MICE | −0.1% | +0.9% | −20.3% | 100% |

Under MAR, MICE stays within 1% and keeps the spread. The median is off by 7% and shrinks it. Under MNAR every method fails.

## 6. Effect on the model

Five-fold cross-validation on 6,000 rows. Every filling rule is learned from the training folds only. Mean AUC, with the lowest and highest fold.

| Version of the data | Boosted trees | Linear model |
|---|---|---|
| Rows with gaps deleted | 0.747 (0.700 to 0.801) | 0.738 (0.692 to 0.791) |
| Median or most common | 0.793 (0.773 to 0.826) | 0.792 (0.781 to 0.814) |
| Median with a gap flag | 0.788 (0.765 to 0.821) | 0.793 (0.780 to 0.817) |
| Similar rows (KNN) | 0.788 (0.768 to 0.820) | 0.790 (0.778 to 0.812) |
| MICE | 0.789 (0.760 to 0.831) | 0.790 (0.779 to 0.816) |
| Suggested plan | 0.792 (0.766 to 0.815) | 0.793 (0.780 to 0.817) |
| Gaps left empty | 0.795 (0.771 to 0.826) | not possible |

- Deleting rows costs 0.046 AUC with trees (p = 0.061) and 0.054 with the linear model (p = 0.045), and throws away 85% of the data.
- No repair beats the plain median by more than chance would explain.

p-values use the Nadeau-Bengio correction for overlapping folds.

## 7. How reliable is the verdict?

Invented tables with a known reason, 100 for each line. The app got no hint.

| True reason | Rows | Empty | Said MCAR | Said MAR |
|---|---|---|---|---|
| By chance | 500 | 10% | 98 | 2 |
| Follows other columns | 500 | 10% | 0 | 100 |
| Hides its own value | 500 | 10% | 36 | 64 |
| By chance | 500 | 30% | 98 | 2 |
| Follows other columns | 500 | 30% | 0 | 100 |
| Hides its own value | 500 | 30% | 2 | 98 |
| By chance | 2,000 | 10% | 100 | 0 |
| Follows other columns | 2,000 | 10% | 0 | 100 |
| Hides its own value | 2,000 | 10% | 0 | 100 |
| By chance | 2,000 | 30% | 100 | 0 |
| Follows other columns | 2,000 | 30% | 0 | 100 |
| Hides its own value | 2,000 | 30% | 0 | 100 |

MCAR and MAR are recognised almost every time. MNAR looks like MAR, or even like chance in a small table. This is a limit of the data, not of the test, and it is why the app asks.

## 8. Conclusion

- The gaps in this table follow the channel, the issue and the date. Treating them as random would be wrong.
- For **averages**, the method matters a lot. Use MICE when gaps follow other columns.
- For **this prediction**, the method hardly matters, but deleting rows is the worst choice.
- Ask how the data was collected. No test can replace that.

## 9. Limits

- Little's test and the pairwise tests use at most 30,000 rows, and the models 6,000.
- The invented tables have clear, smooth reasons. Real gaps can be harder.
- MICE is weak on text columns with many values, such as `sub_issue`.

To repeat the study: `cd backend && python -m gaplens.case_study.run`
