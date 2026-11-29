# Fonts for signed offer PDFs

`lib/offer-pdf.ts` embeds these fonts so names and places in Latin and Devanagari script print correctly.

| File                                                            | Source                                                                              | License                                        |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------- |
| `NotoSans-Regular.ttf`, `NotoSans-Bold.ttf`                     | [notofonts/latin-greek-cyrillic](https://github.com/notofonts/latin-greek-cyrillic) | SIL Open Font License 1.1 ([OFL.txt](OFL.txt)) |
| `NotoSansDevanagari-Regular.ttf`, `NotoSansDevanagari-Bold.ttf` | [notofonts/devanagari](https://github.com/notofonts/devanagari)                     | SIL Open Font License 1.1 ([OFL.txt](OFL.txt)) |

Copyright 2022 The Noto Project Authors. To support another script, add its Noto font here, add its Unicode
range to `scriptRuns` in `lib/offer-pdf.ts`, and add a case to `tests/offer-pdf.test.ts`.
