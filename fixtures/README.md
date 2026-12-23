# Test data and research provenance

The repository includes four synthetic CSV inputs, three expected CSV outputs, synthetic UI scenarios and a static export of observed CSV research aggregates. The test inputs exercise successful processing, repeat execution with a different input, empty results and invalid input. Expected output bytes are used as independent test references.

The research export is the BE-11 aggregate evaluation and calibration dataset; it is not live research data and does not contain individual experimental trial records. UI scenario detail records are synthetic. No real credentials or personal data are required.

SHA-256 (copied bytes; verified against the source files):

| File | SHA-256 |
| --- | --- |
| `be11-csv-observed.json` | `ca86a8005ae8434c86a330011fffa9ef50f4489c05e836be89a1d4b5f3ceb805` |
| `expected-empty-output.csv` | `b644cc6c3f9e1516ffa3b600bcac2b01d6aa83ddae2a414c662f450ec7d9d28f` |
| `expected-output.csv` | `3eda158206cd0cf9d253a2bcc3d6f1bcdf884b1dd5df93f0bde100f05b68c37d` |
| `expected-repeat.csv` | `959a834ed139a3b2ebef886ea0c589ef397d7de282b787ad4277a32b35b1a7d3` |
| `input-empty-result.csv` | `e7e47c9391ac969c596747db88934a99ed0a996e693d232a853e6d4ea56b5a28` |
| `input-invalid.csv` | `c7618e3b0c83d9979c4c258937152d72e39a566c670d6e116afe597754b14092` |
| `input-repeat.csv` | `fb1c8af7d69856ec6329e03bcd2685e1f3f5d20acc3cce0ac4ffe0f91ec17afa` |
| `input-valid.csv` | `a525cbd15b147e1eaf0593df52e2fec376715a0f6c3496d77428fb1868735467` |
| `ui-scenarios.json` | `066e4b72cbb57fcdc28fd3c37ed0311fca42884c2fbd05e1fcfa4070594dbf12` |
