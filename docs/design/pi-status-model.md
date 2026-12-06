# Project Intelligence status model (`pi-status-1`)

Single module: `template_project/.claude/ukit/index/pi-status-model.mjs` (shipped); `src/index/piStatusModel.js` re-exports it.
Snapshots carry `status_model_version` in frontmatter and `statusModelVersion` in collected facts.

| Status | Meaning | Legacy values mapped |
|---|---|---|
| VERIFIED | backed by a source evidence ref (components carry `evidenceHash`) | observed-runtime, test-verified, source-confirmed, complete |
| INFERRED | derived, not directly evidenced | inference, hypothesis |
| UNVERIFIED | claimed/partial, evidence incomplete | partial-verification, partial, documented-only, configured-not-connected, legacy, suspected-dead |
| UNKNOWN | no information | unknown, not-applicable, anything unrecognised or missing |
| STALE | evidence hash changed since the snapshot | inconsistent |
| REMOVED | stable id present before, absent now (diff only) | - |

Decisions
- Reader is backward compatible: `normalizeStatus` is case-insensitive and never guesses upward (unrecognised -> UNKNOWN). Old documents are not rewritten.
- `inconsistent` (source changed during snapshot) maps to STALE, the closest meaning.
- STALE applies only to VERIFIED items with a recorded hash on both sides; absent hash cannot prove staleness.
- `compare` adds `components.statusTransitions` per stable id (follows declared renames; `renamedFrom` noted), `validate` adds `drift.staleComponents`.
- Snapshot `status` (complete/partial/inconsistent) keeps its on-disk form for compatibility; consumers normalize with the module.
