# TASK-004 — CLI output + shipped mirror freshness labels (M05-01)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, FR-008; §6; §9; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Surface the MemoryHit provenance contract to users: CLI `search`/`expand`
print freshness tags + citation locators, and both shipped mirrors
(`reinject-context.mjs`, `route-task.mjs`) label v2 record snippets
`[stale]`/`[unknown]` through a new self-contained
`runtime/memory-freshness.mjs` — identical verdicts to the src resolver,
parity-tested, no `src/` import.

## Target Files

- `template_project/.claude/ukit/runtime/memory-freshness.mjs` (new) —
  self-contained mirror of `resolveRecordFreshness` (fs fingerprints only:
  `fs:<mtime>:<size>` match/mismatch/missing; `sha1:` honored via bounded
  hash; escaping locators → `unknown`; non-file evidence → `unknown` —
  no watermarks in shipped runtime). Same verdict strings as
  `src/core/memory/memoryFreshness.js`.
- `template_project/.claude/ukit/runtime/reinject-context.mjs` — v2 record
  snippet (`buildPreviousContextSnippet` record branch) appends ` [stale]`
  or ` [unknown]` via the mirror; resolve only for the ≤2 rendered items;
  pool limit/eligibility/dedup unchanged.
- `template_project/.claude/ukit/index/route-task.mjs` — same label on the
  record branch of `buildPreviousContextSnippet`; same ≤2-rendered bound.
- `src/cli/commands/memory.js` — `search` prints
  `<id> — <snippet> [<freshness≠fresh>] (<kind>:<locator>)` (tag only when
  state ≠ fresh; citation only when present); `expand` prints the `hit`
  block (citation/freshness/reasons) alongside existing output. Ids,
  locators, labels only — never meta/bodies/secrets.
- `tests/cli/memoryCommand.test.js` — extend: cases 5–6.
- `tests/consistency/memoryFreshnessParity.test.js` (new) — cases 7–9.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | mirror resolver: file evidence + matching `fs:` fingerprint | `{state:'fresh'}` | tmpdir file + record |
| 2 | edge (missing) | mirror: file deleted | `stale`/`file-missing` | absent path |
| 3 | edge (changed) | mirror: file modified | `stale`/`file-changed` | fingerprint then modify |
| 4 | edge (non-file) | mirror: `kind:'command'` evidence | `unknown` (no watermarks shipped) | command-evidence record |
| 5 | integration | `ukit memory search` on evidenced store | output lines `id — snippet [tag] (kind:locator)`; no meta/secret | fixture repo + CLI run |
| 6 | integration | `ukit memory expand <id>` | hit block with citation/freshness/reasons | fixture repo + CLI run |
| 7 | edge (parity) | mirror vs src resolver on shared fixture matrix | identical `{state, detail}` for every case (fresh/stale/unknown/escape/no-evidence) | fixture matrix imported by both |
| 8 | edge (mirror never-throw) | mirror on EACCES/malformed record | resolves `unknown`; never rejects | chmod-0 / malformed record |
| 9 | regression | reinject/route snippet label | `[stale]` appears on record line when evidence file deleted; absent otherwise | shipped-runtime fixture |

## Test Files

- `tests/cli/memoryCommand.test.js` — cases 5–6.
- `tests/consistency/memoryFreshnessParity.test.js` (new) — cases 1–4, 7–9
  (imports BOTH `src/core/memory/memoryFreshness.js` and the shipped
  `.mjs` mirror — parity-test pattern like `memoryPolicyParity.test.js`).

## Verification Commands

```bash
yarn vitest run tests/cli/memoryCommand.test.js tests/consistency/memoryFreshnessParity.test.js tests/consistency/memoryPolicyParity.test.js tests/consistency/installedMirrorSync.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: `src/cli/commands/memory.js` → `tests/cli/memoryCommand.test.js`
(+ `tests/audit/memory.test.js` if it asserts search output shape);
`template_project/.claude/**` → path convention: runtime `.mjs` mirrors →
`tests/consistency/*Parity*` + `tests/consistency/installedMirrorSync.test.js`.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] CLI output: ids/snippets/labels/locators only — no record meta,
      bodies, or secrets (SPEC FR-007).
- [ ] Mirror verdicts identical to src resolver on the shared matrix;
      mirror is self-contained (no `src/` import — asserted).
- [ ] Freshness resolution in mirrors bounded to rendered items only
      (≤2 per snapshot); pool/eligibility/dedup unchanged.
- [ ] `installedMirrorSync` + `memoryPolicyParity` still green.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (verdict strings + fingerprint scheme the mirror replicates).
- TASK-003 (`search`/`expand` MemoryHit shapes the CLI prints).

## Interfaces

- Consumes: `MemoryHit` shape (SPEC §8) from `search`/`expand`; verdict
  contract `{state:'fresh'|'stale'|'unknown', detail}` + `fs:`/`sha1:`
  fingerprint formats from TASK-001.
- Produces: `template_project/.claude/ukit/runtime/memory-freshness.mjs`
  exporting `resolveRecordFreshness(record, {projectRoot, now?}) →
  Promise<{state, detail}>` (watermark-free); labeled snippets in
  reinject/route previous-context lines; CLI output format per SPEC §9.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Mirror intentionally drops watermarks — shipped runtime has no cheap
ledger/head accessor on the hook path, and `unknown` is the safe verdict.
Parity test must therefore restrict the shared matrix to fs-fingerprint
cases + assert non-file evidence → `unknown` on the mirror. Keep label
rendering identical in both mirrors (` [stale]` / ` [unknown]` suffix on
the record snippet) so hook output is engine-agnostic.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
