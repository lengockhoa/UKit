# W0 ADRs — evidence boundaries (C70 G0-FR04)

Architecture decision records for the C70 data-foundation W0 G0 slice.
Baseline: `4e5dcdef`. Each ADR records the decision, alternatives considered,
and the condition that would trigger reversal.

## ADR-W0-1: Project-local canon vs user-global canon

**Decision.** The canonical DF evidence scope is **project-local**:
`.ukit/storage/**` artifacts inside the repo (ledger, telemetry, segments,
memory v2 project store) plus the repo's own source/tests. The user-global
layer (`~/.ukit/storage/memory/v2/records.json`, `userMemory.js`) is
inventoried (owner row + threat-model F6) but is **not** part of the
baseline corpus, and no W0 artifact depends on its contents.

**Alternatives considered.**

- *User-global included in baseline* — rejected: contents vary per machine,
  are `private` class, and would make the baseline non-reproducible.
- *Ignore the user layer entirely* — rejected: it is a real evidence stream
  with cross-project privacy exposure; it must appear in the inventory and
  threat model even though it stays out of measurement.

**Reversal trigger.** A future slice needs user-layer signal in metrics (e.g.
measuring cross-project recall). Reversal requires: a synthetic user-layer
fixture (never real `~/` content), an explicit privacy review extending
`w0-threat-model.md`, and corpus entries per gap G1.

## ADR-W0-2: Evidence-only G0 — runtime enablement deferred

**Decision.** W0 G0 produces **inventory and baseline only**. No runtime
enablement: no flag flips (all 10 `decisionRuntime.*` flags stay `off`), no
new `emit()` producers, no recorder stage changes, no collector wiring.

**Alternatives considered.**

- *Enable recorder/evaluation seams during baseline* — rejected: the
  baseline must measure the system as shipped; enabling a seam changes the
  measured object and violates "evidence-only" (SPEC §3).
- *Probe claude-code/codex live from inside this session* — rejected: the
  executor runs on omp; there is no in-repo probe surface for other engines.
  Their cells stay `observed`/`unknown`/`unsupported` rather than fabricated.

**Reversal trigger.** A G1+ slice explicitly scoped to runtime enablement
with its own SPEC section. Reversal is per-flag and recorded as a new ADR;
this ADR covers W0 only.

## ADR-W0-3: New `w0-` lineage vs overwriting C54/C56 artifacts

**Decision.** All W0 artifacts get **new `w0-` filenames**
(`w0-owners-inventory.md`, `w0-df-capabilities.yaml`,
`w0-df-capability-matrix.md`, `w0-threat-model.md`,
`w0-adr-evidence-boundaries.md`, `w0-glossary.md`, `w0-baseline-report.*`).
The C54/C56 artifacts (`owners-inventory.md`, `operation-capabilities.yaml`,
`baseline-report.*`, `metric-spec.md`) are **not** rewritten in place.

**Alternatives considered.**

- *Update existing artifacts in place* — rejected: destroys auditable
  lineage; the old files are pinned to older SHAs (`ce5d1794`, `6236666e`)
  and a reader must be able to diff what changed between baselines.
- *New directory per cycle* (`inventory/c70/…`) — rejected: breaks the
  existing flat convention the consistency tests already navigate.

**Reversal trigger.** If the flat-directory convention itself is revisited
(e.g. a docs-reorg slice), all `w0-` files move together and the
consistency test updates in the same commit — never partially.

## ADR-W0-4: Reuse existing inventory conventions vs regenerate shape

**Decision.** W0 artifacts **reuse** the proven conventions:
yaml+markdown-mirror pairs (from `operation-capabilities.yaml` /
`operation-capability-matrix.md`), evidence-ref maps (`kind: file|doc|probe`),
`path:line` evidence pinning (from `owners-inventory.md`), and the
`tested|observed|unknown|unsupported` cell vocabulary. Only the *axis*
changes (data-foundation, not operation-runtime).

**Alternatives considered.**

- *Regenerate a fresh schema* — rejected: a second convention for the same
  kind of document doubles review surface and breaks the mirror-pair
  contract reviewers already check.

**Reversal trigger.** A demonstrated need for machine-generated mirrors
(e.g. yaml→md generator) — if adopted, both C56 and W0 pairs migrate in the
same change.
