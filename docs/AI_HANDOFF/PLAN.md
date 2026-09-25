# PLAN — C74 data-foundation W4 G4 (DF-08/09 support)

## 1. Intent and scope

Close the W4 G4 gate on main @ `96f23ade`: cross-platform path/ownership
semantics, multi-project isolation, disable-and-invalidate, real
one-folder zip import, and real hostile-zip coverage — over the existing
C54 support stack (`support/{paths,projector,retention,manifest,renderer,
import}.js`, 49 tests already green). Audit + gap-close + proof, not
re-implementation. **Recorder flag stays `off`; zero producer migration;
zero `template_project/` changes; no network anywhere in `support/`.**
SPEC.md G4-FR01–12 is normative; gaps GAP-a…f are the work items.
Carried answers: quality > speed > tokens; unknown stays UNKNOWN, never
invented identity; per-project layout uses the DF-08 unlinked fallback.

## 2. Approach and file ownership

- TASK-001 (path semantics + per-project layout + disable/invalidation —
  wave 1):
  - `src/core/observability/support/paths.js` — join/resolve per injected
    platform (`path.win32` vs `path.posix`); same candidates, same typed
    reasons. FS checks still host-bound (correct — lstat is host state),
    but returned path strings/separators are target-platform correct.
  - `src/core/observability/support/projector.js` — (a) project into
    `<dir>/proj-<sha256(projectKey).slice(0,12)>`; key precedence
    `options.projectKey` > `snapshot.project_key` > `options.projectRoot`
    > `'unknown'`; declare `project_id_source` in manifest (additive
    manifest field, `ukit-support/1` unchanged); all existing ownership/
    caps/invalidation logic applies inside the project dir; (b) export
    `invalidateSupportView(dir) → {ok, removed[], reason?}` — deletes only
    names owned per `retention.js` + manifest; (c) `stage off` →
    best-effort `invalidateSupportView` on prior owned material before
    returning `stage_off` (never blocks, never touches foreign files).
  - `tests/core/observability/support.test.js` — extend: win32 separator/
    drive semantics via injected platform; two-project isolation +
    rename/same-basename distinct pseudonyms; stage-off invalidation
    (owned gone, foreign survives); `invalidateSupportView` unit cases.
- TASK-002 (one-folder zip UX + hostile-zip coverage — wave 1, parallel):
  - `src/core/observability/support/import.js` — unwrap exactly one
    shared top-level directory prefix before name-safety checks (members
    only; a prefix-only or mixed-root archive keeps current reject);
    reject `symlink_entry` when external-attr mode = `0o120000`; pin
    nested-archive `.zip` member → `unsupported_entry_type`; trailing-
    garbage-after-EOCD edge already handled (`findEocd` scans tail) —
    pin with test.
  - `tests/core/observability/import.test.js` — extend: real one-folder
    zip (`proj-xxx/README.md` …) accepted with checksums verified;
    two-prefix archive rejected `mixed_root`; traversal-under-prefix
    rejected; symlink-entry zip rejected `symlink_entry`; `.zip` member
    rejected `unsupported_entry_type`; oversized/truncated stay green.
- TASK-003 (W4 contract doc + consistency proof — wave 2, depends on
  TASK-001 + TASK-002):
  - `docs/AI_HANDOFF/inventory/w4-support-contract.md` — NEW: per-
    platform resolver semantics, per-project layout + `project_id_source`,
    ownership + stage-off invalidation rules, import unwrap + reason map,
    no-upload guarantee, unknowns carried from SPEC §6.
  - `tests/consistency/w4Support.test.js` — NEW: doc claims only what
    tests prove (cited test names exist verbatim); no auto-upload claim
    anywhere beyond the zero-network audit (assert no `http|fetch|socket`
    imports in `src/core/observability/support/`); no zero-loss/
    raw-path-allowed claims; reason codes cited match source literals.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 ∥ TASK-002 | Disjoint: TASK-001 owns `paths.js`, `projector.js`, `support.test.js`; TASK-002 owns `import.js`, `import.test.js` |
| W2 | TASK-003 | Depends on both W1 tasks (doc names implemented semantics); disjoint files |

## 4. Test plan

TDD where behavior is new: win32 semantics, per-project dirs, stage-off
invalidation, `invalidateSupportView`, prefix unwrap, `mixed_root`,
`symlink_entry`, `unsupported_entry_type` — all RED-before-code.
Existing 49 cases must stay green; audit-justified edits only where a
failing test demands. Multi-project tests MUST prove isolation (both
dirs populated after alternating projections), not just distinct names.
Hostile-zip tests MUST use real zip buffers (STORED/DEFLATE members
built with correct EOCD/CD/local headers, crafted external-attr mode for
the symlink case) — not mocked parsers. `tests-map.json` coverage is
sparse for observability; Verification Commands name suite files
directly. Full `yarn test` at wave boundary. Lint/typecheck: N/A (no
scripts). Cross-platform claim is semantic (injected platform) — a real
Windows run is recorded as future evidence, not blocked on.

## 5. Verification Commands

```bash
yarn vitest run tests/core/observability/support.test.js
yarn vitest run tests/core/observability/import.test.js
yarn vitest run tests/consistency/w4Support.test.js
yarn vitest run tests/core/observability/           # slice sweep
yarn test                                           # wave boundary
git diff --check
```

## 6. Acceptance Criteria

- SPEC G4-FR01–12 satisfied; all six gate evidences in SPEC §4 proven by
  named tests: 1-folder zip accepted, zero-forbidden-bytes scan green,
  size/age/lag coverage green, multi-project isolation green, hostile
  zip (traversal/symlink/oversized/nested) rejects typed, stage-off
  invalidates owned snapshots while foreign files survive.
- Existing support/import/runtimeSupport tests unchanged-green.
- No diffs in `template_project/`, `emit/`, `segments/`, `privacy/`,
  `analytics/`, `evaluation/`, flags, or producer call sites.
- `yarn test` clean at boundary; reviewer APPROVED / APPROVED-WITH-MINOR.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C73 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = W4 G4 only (DF-08/09; no W5 evaluation/W6 rollout
work); flag-off honored, stage-off *strengthened* (invalidate, never
write); audit-first framing verified against on-disk code (paths.js
host-`path` join → GAP-a real; single shared support dir + manifest-
loses-ownership → GAP-b real; stage-off returns without invalidation →
GAP-c real; flat-namespace-only zip → GAP-d real; no symlink-entry/
nested-archive tests → GAP-e real; no w4 contract doc → GAP-f real);
no-upload asserted as source-scan, not promise; ≤2 parallel disjoint
ownership; TASK-003 depends on both W1; each task has exact files,
signatures, test files, commands, ≥1 happy + ≥2 edge; override block
present.

## Plan Review Log

## Plan Review

REVIEWER_MODEL: devin/swe-2 · REVIEW_TARGET_TYPE: plan · DATE: 2026-09-25
VERDICT: **APPROVED-WITH-MINOR**

Audit claims independently verified against source on main:
- GAP-a real — `paths.js` uses bare `path.join` for candidates and final
  dir; injected `platform:'win32'` yields `/` separators and posix joins.
- GAP-b real — `projector.js:245` projects into the shared resolved dir;
  `proj-` exists only as a salt-keyed manifest pseudonym (16-hex), not a
  directory; a second project's manifest loses ownership of the first's
  files → skipped/blocked exactly as spec describes.
- GAP-c real — `projector.js:233` returns `stage_off` before Documents
  resolution; no `invalidateSupportView` exists. NOTE for executor:
  stage-off must derive the same proj key without projecting (key
  derivation order is stage-independent in the task — correct).
- GAP-d real — `manifest.js` `ENTRY_NAME_RE` rejects any `/`; real
  OS-zipped `FolderName/…` bundles fail `unsafe_entry_name`. Unwrap must
  occur before `isSafeEntryName`, inside `unzip`'s CD loop or on `entries`.
- GAP-e real — no symlink-entry, nested-archive, or offset-EOCD tests.
  CORRECTION: actual extension reject reason is `unsupported_file_type`
  (import.js:354), not `unsupported_entry_type` — SPEC FR11 and TASK-003's
  reason map must use the real literal (TASK-002 correctly says "pin the
  real one"). Also: prepended-junk (self-extracting) archives fail today —
  `cdOffset` is absolute, not EOCD-relative; only trailing junk parses.
  TASK-002(d) already hedges ("whichever is real") — keep it.
- GAP-f real — `inventory/` has no w4 contract; `w3Measurement.test.js`
  convention exists as stated.
- FR08 verified — zero network refs in `support/`; source-scan pin apt.
- Minor inconsistencies (non-blocking): SPEC says 24 support tests,
  actual 21 (`it(` count); manifest `proj-` pseudonym is 16-hex vs dir
  `proj-<12-hex>` — different artifacts, doc must not conflate them.

Coverage: all six SPEC §4 gate evidences map to named tests; waves ≤2
with disjoint ownership; TASK-003 deps correct; Override block honored —
this review re-verified claims against source rather than rubber-stamping.
