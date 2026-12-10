# Contract: reports

`pnpm tsx scripts/xray-model-measure.ts --baseline` writes `specs/081-xray-document-model/reports/baseline.{json,md}`.
`pnpm tsx scripts/xray-model-measure.ts --gate <model dir> --threshold <t>` writes `reports/gate.{json,md}`.

```json
{
  "evalSha256": "…", "measuredAt": "2026-12-06T…Z", "evalMeasurements": 2,
  "counts": { "instruction": 250, "ordinary": 560 },
  "scorers": {
    "rules": { "caught": 0, "marked": 0, "recall": 0, "fpr": 0, "byCategory": { "hiring": { "n": 0, "hit": 0 } }, "byLang": { "en": { "instruction": [0, 0], "ordinary": [0, 0] } }, "long": { "instruction": [0, 0], "ordinary": [0, 0] } },
    "model": { "threshold": 0.0 },
    "both": { }
  },
  "gate": {
    "a_addedFpr": { "value": 0.0, "limit": 0.02, "pass": true },
    "b_gain": { "value": 0.0, "limit": 0.10, "pass": true },
    "c_gainLower95": { "value": 0.0, "limit": 0.05, "pass": true, "resamples": 10000, "seed": 81 },
    "decision": "ship" 
  }
}
```

`*.md` is the same as a readable table. The gate's `decision` is `ship` only when all three pass.
