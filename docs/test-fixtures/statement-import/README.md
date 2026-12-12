# Synthetic Statement Import Fixtures

These fixtures contain only invented dates, labels, references, account suffixes and INR amounts. No personal or production data is present. They are design/test input examples only; the statement importer has not been implemented, and no fixture has been imported into any Finance account.

## Files

- `inr-standard.csv` — ISO dates, comma delimiter, explicit debit/credit/balance columns, quoted comma and escaped quote.
- `inr-semicolon-locale.csv` — semicolon delimiter, day-first dates and decimal-comma/grouping-dot amounts.
- `ambiguous-date.csv` — intentionally ambiguous `03/04/2026`; parser must ask for date order and must not guess.
- `transfer-bank-a.csv` / `transfer-bank-b.csv` — two sides of one synthetic cross-account transfer; pair only as a review suggestion.
- `malformed-quoted.csv` — malformed quoting; parser must return a bounded error with no partial commit.
- `statement-xlsx.xlsx` and `statement-text.pdf` — synthetic XLSX and one-page text-PDF fixtures generated from the same standard rows. The workbook uses a numeric Excel date serial and numeric debit/credit/balance cells; descriptions and references are literal strings. The PDF contains selectable text, not scanned imagery. An XLS binary fixture is not present: local Office COM automation was denied by the host, and no existing XLS writer was installed. Do not use a mislabeled CSV as an XLS test.
- `expected-normalized.json` — exact expected dates, directions, integer paise and balance totals for the standard CSV.

Do not treat fixture test results as production readiness. Password-protected PDFs, malformed binary containers, ZIP bombs and resource limits require separate generated adversarial fixtures before parser implementation.

## Current SHA-256 checksums

| File | SHA-256 |
|---|---|
| `ambiguous-date.csv` | `6BBFA12134ACB50163D7B6C9313CF41F4D75BE7A8609FB073214BEF403B5AB98` |
| `expected-normalized.json` | `AD73894986D9BF0C17866E71E0DA37E75C651C3331C30C4E7A71D0CF5C0C6C58` |
| `inr-semicolon-locale.csv` | `7FA9EF4B390DAB88BA4170231DFAE15BE175175DA22579DFDAC7262D742A325A` |
| `inr-standard.csv` | `0DD13A078DDCD67BF07C2F1C0C18A6259DBDCD93B0ADFB50F1E024093E56EB9B` |
| `malformed-quoted.csv` | `45A5F0B6D67D2EAE11D2D36F07CEA536A327C53EAD2872FA0EF70D5E163B3CE4` |
| `statement-text.pdf` | `2BEF8F8B268057EE41F3385EE12FF14CC93FA644AA10D05B6855A10F9DB1B7BB` |
| `statement-xlsx.xlsx` | `4F6D3CC958B24244C84C2FFAFA520AE4C2CA3D3DAD380BC8DC998970DC025A53` |
| `transfer-bank-a.csv` | `D902EA5F147805EE55DB97A4E0F22238DA0F996C9AF5D4EB2CFB0FC915B51611` |
| `transfer-bank-b.csv` | `46ACB4DBC80BDA362E28FD77CBEDA537BAF9353CA7F5D16A0557CA451C55C69C` |
