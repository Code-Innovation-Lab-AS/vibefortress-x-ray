# Contract: the page's experimental model (D-773, FR-016..FR-018)

- Worker input/output unchanged (`load` with engine files, `score` with passages → `{findingId, score}`); scoring = `cutPassage` → content ids → `windowSplit(ids, window)` → `[CLS] w [SEP]` (no padding) → pooled (`poolMax` or `poolSmoothmax` per `window.json`).
- Merge: `withScore` sets `instruction.model = { score, name, flagged: score >= threshold }`; never changes `likely` or `countsInHeadline`.
- UI: a finding with `model.flagged` shows a chip "Experimental model: reads like an instruction" in its own style; the engine card carries the label "Experimental" and the disclaimer text from `core/strings.ts`; nothing is requested before the click; every file comes from the engine folder with its SHA-256 in the lock; the request counter counts each.
- Availability: `experimental-default` → offered in the default build (opt-in click); `behind-switch` → only with `XRAY_MODEL=on`.
