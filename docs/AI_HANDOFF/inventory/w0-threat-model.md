# W0 privacy threat model — data-foundation evidence streams (C70 G0-FR03)

Baseline: `4e5dcdef`. Covers the privacy boundary around every evidence
stream inventoried in `w0-owners-inventory.md`, with emphasis on the
surfaces landed since C54: memory records (incl. the user layer),
agentRuntime journals/`safePayload`, and runtimeSupport records.
Evidence-only audit — no runtime changes.

## Privacy contract in force

- Shareable artifacts carry **paths, codes, counts, timings** — never raw
  prompt text, secrets, or user content (SPEC §5).
- `sanitizeForSupport` (`src/core/observability/privacy/sanitizeForSupport.js:89`)
  is the second, user-facing boundary: it does not repair — it **rejects**
  unknown envelope fields, non-allowlisted payload fields (default-deny,
  recursive), residual forbidden content, oversize values, and records never
  stamped by the observed gate. Rejection reasons are static codes that never
  echo matched content.
- `sanitizeObserved` + `ALLOWED_FIELDS` (`df-redact-3`,
  `privacy/allowlist.js:14`) is the first boundary, at record ingest.
- Leak corpus `tests/fixtures/observability/leak-corpus.json`
  (`df-leak-1`, 20 entries): forbidden-string fixtures; every `forbidden`
  substring must never appear in sanitized bytes nor in rejection `reason`
  strings. Exercised by `tests/core/observability/privacy.test.js` and
  `support.test.js`.
- Fixtures remain synthetic (seed=42 convention); the golden corpus carries
  no real user content.

## Data-flow map

| # | Surface | Producer → consumer path | Passes `sanitizeForSupport`? | Boundary status |
|---|---|---|---|---|
| F1 | DF semantic records | `emit/recorder.js` (validate+sanitizeObserved) → `segments/retention.js` → `support/projector.js:290` | **Yes** — hard gate at projector; rejects drop out with `coverage.rejection_reasons` counts | Covered: two-boundary pipeline, leak-corpus tested |
| F2 | DF support bundle | `support/projector.js` → `renderer.js` / `manifest.js` → bundle files | Yes — every record in the bundle passed F1's gate; `ukit-support/1` caps via `DEFAULT_CAPS` | Covered |
| F3 | agentRuntime journal | `eventStore.js:157 appendEvent` ← `supervisor.js:173`/`recovery.js:88`/`vmEngine.js:114` `makeEvent` → `diagnostics.js` readers | **Partially** — journals are internal; `diagnostics.js:11` contract: `safePayload` text NEVER copied into rendered output | Internal-only; no shareable projection of raw journals exists — see G2 |
| F4 | runtimeSupport records | `runtimeSupport.js:158 buildRuntimeSupportRecords` → `runtimeSupport.js:169` per-record `sanitizeForSupport(rec)` | **Yes** — gated per record; pseudonymized ids (salted), static rejection codes, `coverage` counters report reads/rejects/drops | Covered — the only agentRuntime shareable view |
| F5 | memory project records | `memory/storeV2.js`/`recordStore.js` → `.ukit/storage/memory/v2/records.json` → retrieval/CLI/hygiene | **No** — memory records have no support projection; no `sanitizeForSupport` caller touches them | Gap G1 — unprotected only if a shareable view is added later |
| F6 | memory user-layer records | `userMemory.js` → `~/.ukit/storage/memory/v2/records.json` | **No** — same as F5, plus user-global scope: the file lives outside the repo; a leak here crosses every project boundary | Gap G1 + elevated blast radius |
| F7 | hook-telemetry / execution-ledger / resumable-run | `.claude/ukit/runtime/*` → `.ukit/storage/{cache,exec-ledger}/` → `src/diagnostics/*` readers | **No** — internal artifacts; diagnostics output is host-local | Internal; risk is indirect (derived rows feeding DF adapters — those records DO pass F1) |
| F8 | feedbackEvents | `diagnostics/feedbackEvents.js:114` → derived rows → `observability/adapters` | Downstream yes — adapted rows pass sanitizeObserved+sanitizeForSupport; raw feedback text can exist pre-adapt | Sensitive upstream; protected at the DF boundary |
| F9 | decision runtime receipts | `decision/runtimeDecide.js`/`runtimeFilter.js` consume `SemanticEvent`/`safePayload` → typed receipts | Receipts are allowlist-shaped; registry is metadata-only | Covered by construction (bounded decision vocabulary) |
| F10 | DF bench baseline | `scripts/bench/data-foundation.mjs` → `inventory/w0-baseline-report.*` (TASK-002) | N/A — synthetic corpus only; outputs are counts/timings | Covered by synthetic-fixture rule |

## Residual-risk table

| Risk | Severity | Surface | Mitigation in place | Residual |
|---|---|---|---|---|
| R1: forbidden content in a shareable bundle | High | F1/F2 | `sanitizeForSupport` default-deny allowlist + `containsForbiddenContent` + `df-leak-1` corpus tests | Low — corpus is finite; new forbidden shapes need corpus entries |
| R2: user-layer memory leaking across projects | High | F6 | User layer is `~/.ukit`-scoped, project code only reads it through `loadMergedRecords`; no shareable view exists | **Medium** — nothing gates it if a future export/share feature touches userMemory; no leak-corpus case covers memory records |
| R3: `safePayload` text in agentRuntime output | Medium | F3/F4 | `diagnostics.js` never copies safePayload into output; runtimeSupport re-gates through `sanitizeForSupport` | Low — journals themselves remain raw on disk (internal class) |
| R4: feedback text reaching a bundle | Medium | F8 | Adapter pipeline re-validates + sanitizes before any record exists | Low — upstream file itself stays internal |
| R5: over-cap bundle via flood of valid records | Low | F2/F4 | `DEFAULT_CAPS` maxRecords/maxBytes in both projector and runtimeSupport; drop-and-count | Low |
| R6: pseudonymization reversal | Low | F4 | Salted `pseudonymizer`; salt generated per build unless caller-pinned | Low — pinned salt would weaken it (caller-controlled) |
| R7: ledger/telemetry files as leak vector if repo is shared verbatim | Medium | F7 | Artifacts live under `.ukit/storage/` (gitignored runtime dir) | **Medium** — a manual `.ukit/` tar-up shares internal-class data unsanitized |

## Explicit gaps (leak-corpus coverage missing)

- **G1 — memory records (project + user layers):** no `sanitizeForSupport`
  path exists for memory records and no `df-leak-1` entry models a memory
  record shape (record `text`, `evidence.locator`, `provenance`). If any
  future shareable/export view touches `storeV2`/`userMemory`, a new gate +
  corpus entries are prerequisites — not covered today.
- **G2 — agentRuntime journal direct export:** `buildRuntimeSupportRecords`
  is the only sanitized projection; there is no leak-corpus case for a raw
  journal line (`safePayload`, `artifactRefs`). Safe today only because no
  export path exists.
- **G3 — ledger/telemetry internal artifacts:** `df-leak-1` covers the DF
  record shape, not exec-ledger receipt fields or hook-telemetry rows.
  Diagnostics readers assume files stay internal (gitignored).
- **G4 — token-source provenance:** provider usage is `unknown` on all
  engines; any future PROVIDER-source integration must extend the corpus
  for usage-event shapes before marking those cells non-`unknown`.

## Summary

Every stream that currently produces a shareable artifact (F1, F2, F4)
passes through `sanitizeForSupport` with corpus-tested rejection. The
residual exposure is concentrated in streams with **no shareable path yet**
— memory records, raw journals, ledger files — which are protected by
absence-of-path, not by a gate. Any future export feature must add the gate
*and* the corpus entries first.
