# Synthetic Digital Vault test fixtures

These fixtures contain no personal data. Use them only with a dedicated synthetic Vault account. Do not upload real documents during this test. The PNG/JPEG are small 64 x 48 color grids; the PDF is one page; the note text includes a Unicode sample.

| File | Intended use | Bytes | SHA-256 |
|---|---|---:|---|
| `vault-synthetic-note.txt` | Copy the text into a Secure Note | 203 | `109DB6F01A032BAFDFF5DF3F1791F426DDFA54A09E243004BDE312CC3EC33084` |
| `vault-synthetic-one-page.pdf` | Encrypted file upload, retrieval, preview and explicit export | 769 | `C8D6910DF7A81DC0087541541A0779FBC7B14D539B95BAA7FF7D3D47305C980A` |
| `vault-synthetic-color-grid.png` | Encrypted file upload, retrieval, preview and explicit export | 178 | `6707DE3994D65172C8CAAB857E1FC39F1C2D01D26108109297AEF294CDA30425` |
| `vault-synthetic-color-grid.jpg` | Encrypted file upload, retrieval, preview and explicit export | 752 | `9A727FA0A159D6B49CC36DD5E08D7FACC2B8432029DF53D1514E8F28679538CB` |

To verify an exported copy in Windows PowerShell, run `Get-FileHash -Algorithm SHA256 -LiteralPath <path>` and compare with the fixture hash above. The JPEG export may differ if an image viewer recompresses it; download the original before previewing when comparing exact bytes.
