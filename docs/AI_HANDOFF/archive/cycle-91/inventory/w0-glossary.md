# W0 glossary — provenance layers, coverage, UNKNOWN semantics (C70 G0-FR04)

Vocabulary for the C70 W0 G0 artifacts. Terms are normative within the
`w0-*` documents and the `tests/consistency/w0Inventory.test.js` contract.

## Provenance layers

Evidence in the W0 artifacts is tagged to exactly one layer; a claim's
strength is bounded by its layer.

| Layer | Meaning | Example |
|---|---|---|
| **observed** | Directly read from the working tree or installed config at write time: source code, settings files, repo docs, on-disk artifacts. No inference about behavior beyond what the artifact literally contains. | `observed` capability cell; `path:line` evidence refs; `kind: file` entries |
| **derived** | Computed from observed artifacts by a deterministic transform whose code is also in-repo (aggregations, counts, rollups). Reproducible by re-running the transform at the same SHA. | diagnostics rows (`routeOutcomes`, `laneStats`), analytics `rebuildIndex` output, baseline coverage percentages |
| **evaluated** | Produced by running a defined policy/metric over a corpus — includes replay and scorecard output. Carries the corpus + policy version as part of the claim. | `replayCase` results (`REPLAY_TAGS`), `df-m1` scorecard, golden-corpus verdicts |
| **decision** | Output of a nondeterministic local model call (`unic-decision`) or any AI judgment. Weakest provenance for measurement; usable for classification, never for baseline numbers. | `createRuntimeDecider` outcomes, `DECISION_REGISTRY` entries |

Rule: a derived/evaluated claim must cite the observed layer it was computed
from. A claim may never cite a layer weaker than its own.

## Coverage vs completeness

- **Coverage** = the fraction of *enumerated* cells/rows filled with a
  known state (`tested`/`observed`/`unsupported`). `unknown` cells count as
  *not covered*.
- **Completeness** = every producer/consumer/row required by the task
  contract has a row at all — including rows whose value is `unknown`.

A document is **complete** when nothing required is missing, and **covered**
to the degree cells are non-`unknown`. W0 is required to be complete; it is
explicitly *not* required to be fully covered — low coverage is honest
output, not a defect.

## UNKNOWN semantics

- `unknown` (capability cell): no evidence found. Reported **verbatim** —
  the string `unknown`, never `0`, `N/A`, empty, `false`, or `supported`.
  A map that rounds `unknown → 0` or `unknown → supported` fails the
  consistency gate.
- `UNKNOWN` (token source): `tokens_to_success` vocabulary
  (`PROVIDE​R|LOCAL_TOKENIZER|ESTIMATED|UNKNOWN` per
  `benchmark/w0-metric-definitions.md`). `UNKNOWN` means the token count's
  source cannot be attributed — distinct from a `0` count and from a low
  count. Provider-reported usage is `UNKNOWN` on all three engines today.
- `UNKNOWN_CLASS` (diagnostics): `classifyHang.js:43` — an unclassified
  hang stays `unknown`, never coerced into a named class.
- `not-probed`: an engine/cell no live probe could reach inside this repo.
  Synonym of `unknown` for rationale text; the cell value itself stays
  `unknown`.

`unknown` ≠ `0` ≠ `unsupported`. `unsupported` is a *positive* claim (repo
evidence states the surface is absent); `unknown` makes no claim at all.

## Capability cell vocabulary

| Cell | Meaning | Who may hold it |
|---|---|---|
| `tested` | live-probed on this host with recorded probe evidence | omp only (it is the executor host) |
| `observed` | settings/hook files or repo docs evidence the surface; not live-probed | any engine; ceiling for claude-code/codex |
| `unsupported` | repo evidence states the host lacks the surface (honest negative) | any engine |
| `unknown` | no evidence found; verbatim, never rendered as support | any engine |

## Other W0 terms

- **baseline_sha** — `4e5dcdef`; the main-line SHA all W0 evidence is
  pinned to. Recorded in `w0-df-capabilities.yaml` and
  `w0-baseline-report.json`.
- **proxy metric** — `writeOk_rate` measures receipt/write success, never
  answer correctness. It is *named* a proxy so no downstream consumer
  upgrades it to a correctness claim.
- **golden corpus** — `tests/fixtures/observability/golden/cases.json`;
  synthetic only (seed=42). "Golden" means deterministic expected output,
  not real user traces.
- **leak corpus** — `tests/fixtures/observability/leak-corpus.json`
  (`df-leak-1`, 20 entries); forbidden-string fixtures for the privacy
  gates.
- **shareable view** — any artifact intended to leave the local machine
  (support bundle, runtimeSupport records). Reachable only through
  `sanitizeForSupport`.
- **evidence-only** — the W0 constraint: inventory and baseline from
  artifacts already on disk plus documented probes; no runtime enablement,
  flag changes, or new collectors.
