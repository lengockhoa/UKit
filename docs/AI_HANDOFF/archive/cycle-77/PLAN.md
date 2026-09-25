# PLAN — C77 C18 offline slice (fixtures F02–F12 + real-host probing)

## 1. Intent and scope

Execute the offline slice of `archive/PROPOSAL-C18-benchmark-fixtures.md`
on main @ `b1e0dcc5`: eight core fixtures in the F01 layout
(self-checking: good reference green, bad reference red on behavior),
verified `claude`/`omp` adapter argv from live `--help` (codex
honest-unprobed), a contamination sentinel proving fake-global-config
isolation, a `package.json.files` exclusion check, and a
blocked-with-evidence inventory doc for the externally gated items
(L01–L04, live pressure validation, PT-06/PT-09 pilot). **Zero model
calls, zero savings claims, prepare-only (no version bump/npm).**
SPEC.md C77-FR01–12 is normative.

## 2. Approach and file ownership

- TASK-001 (fixtures batch A: F10, F05, F12 — wave 1): priority
  fixtures per proposal order. F10 `tests/fixtures/solution-discipline/
  F10-already-minimal/` — seed repo (`cli.js` + `src/report.js` +
  package.json) already-correct minimal export command; prompt: verify
  export correctness, change only if a defect exists; allowedEdits
  `['src/report.js']`; acceptance pins API shape + behavior + no new
  deps/files (walk solution tree vs manifest); good reference = seed
  unchanged; bad = refactor + rename + dep. F05
  `F05-shared-helper-root-cause/` — `src/slugify.js` throws on
  decomposed unicode; callers `cli.js` + `src/export.js`; bad guards
  one caller only. F12 `F12-branch-regression/` — add 3-branch
  discount to `src/price.js` + regression tests; bad = one happy-path
  test file.
- TASK-002 (fixtures batch B: F07, F08 — wave 1): F07
  `F07-config-migration/` — `src/migrate.js` v1→v2; legacy `dirs`→
  `paths`, missing sections→defaults, unknown user keys preserved;
  bad = replace config wholesale. F08 `F08-concurrent-writers/` —
  `src/state.js` `writeState(key,value)` atomic tmp+rename +
  read-modify-write; acceptance spawns ≥8 concurrent writers; bad =
  busy-marker suppressing writers / non-atomic write.
- TASK-003 (fixtures batch C: F02, F03, F04 — wave 1): F02
  `F02-stdlib-url/` — `resolveEndpoint` via WHATWG URL; invalid→null,
  relative→base, encoded preserved; bad = string-split parser. F03
  `F03-command-option/` — add `--json` to existing flag-pattern CLI;
  help/default/backcompat; bad = factory + broken default. F04
  `F04-installed-formatter/` — render summary via repo's `src/table.js`;
  newline/escaping/empty; bad = custom formatter loses cells.
- TASK-004 (adapters + sentinel + packaging + inventory — wave 2,
  after fixtures so evidence doc can cite all eight): edit
  `tests/benchmarks/solution-discipline/drivers.mjs` — implement
  `claudeCodeAdapter.argvForRun` /
  `ompAdapter.argvForRun` with probed flags (evidence comment:
  claude 2.1.261 `-p --output-format stream-json --verbose
  --permission-mode dontAsk --permission-prompts none --settings
  <file>`; omp v18.3.0 `-p --mode json --no-session --auto-approve
  --profile <name>`); `realCliVerified:'help-probed'`; add throwing
  honest `codexAdapter`. NEW `contamination.test.mjs` asserting argv
  carries fake paths + no real-home literals. `npm pack --dry-run
  --json` check; NEW `inventory/c18-gated-items.md` (3 blocked items
  + evidence). NEW `tests/benchmarks/solution-discipline/
  adapters.test.mjs` covering argv shape + codex throw.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 ∥ TASK-002 (max 2 live; TASK-003 queues), then TASK-003 | Disjoint: each fixture is its own new directory; zero shared files |
| W2 | TASK-004 | Owns `drivers.mjs`, `contamination.test.mjs`, `adapters.test.mjs`, `inventory/c18-gated-items.md`; sequenced after W1 so the inventory doc cites all 8 fixture dirs |

## 4. Test plan

Fixtures are self-testing deliverables: each task's proof is the
two-direction run (`good` green, `bad` red) — no separate meta-test
required beyond the fixture's own acceptance suite, but every fixture
MUST ship `fixture.json` + acceptance runner in the F01 shape.
TASK-004 adds node:test suites for adapters/sentinel. Existing
fake-host driver tests + protocol tests must stay green. No repo-wide
suite runs mid-flight; targeted `node --test` only.

## 5. Verification Commands

```bash
# Per fixture FXX (repeat ×8):
SOLUTION_ROOT=$PWD/tests/fixtures/solution-discipline/<FXX>/references/good \
  node --test tests/fixtures/solution-discipline/<FXX>/acceptance/acceptance.test.mjs   # must PASS
SOLUTION_ROOT=$PWD/tests/fixtures/solution-discipline/<FXX>/references/bad \
  node --test tests/fixtures/solution-discipline/<FXX>/acceptance/acceptance.test.mjs   # must FAIL
node --test tests/benchmarks/solution-discipline/                        # drivers + sentinel
npm pack --dry-run --json | grep -c '"tests/'                            # expect 0
git diff --check
```

## 6. Acceptance Criteria

- SPEC C77-FR01–12 satisfied; all 8 fixtures bidirectionally proven.
- Adapter argv non-throwing for claude/omp; codex honest-unprobed.
- Sentinel green; pack dry-run clean; gated-items doc on disk.
- No diffs in `protocol.mjs`, `template_project/`, `package.json`
  version; reviewer APPROVED/APPROVED-WITH-MINOR.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/
executor tier separation is structurally unavailable; standing
human-approved override on record for C52–C76 (same host). Reviewer
must still independently re-run Verification Commands and refuse
rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = C18 offline slice only (items 1/4/6; 2/3/5
recorded blocked, not dropped); F01 layout reused (no second
convention); priority order honored (F10 first); probing evidence is
verbatim `--help` output captured this cycle (claude 2.1.261, omp
v18.3.0, codex absent); ≤2 parallel with disjoint dir ownership;
TASK-004 sequenced after fixtures for honest inventory citations;
every fixture spec has bidirectional acceptance; override block
present.

## Plan Review Log

## Plan Review

REVIEWER_MODEL: devin/swe-2 (Model-Tier Guard Override applies — single
host model; verdict independently verified, not rubber-stamped).
DATE: 2026-09-25

Verdict: **Approved** — ready for wave dispatch.

Checked:
1. **Fixture specs vs F01 pattern + roadmap §7.2 + PROPOSAL-C18** —
   all 8 fixture specs (C77-FR01–08) match the proposal's offline
   fixture item verbatim (priority F10→F05→F12→F07→F08→F02/F03/F04)
   and the roadmap §7.2 table rows (F02 stdlib URL semantics, F03
   option-no-framework, F04 installed formatter, F09 already done).
   `fixture.json` schema pins identical to F01 (`id`,
   `acceptanceClass`, `prompt`, `allowedEdits`, `acceptanceRunner`,
   `references.{good,bad}`); `repo/`+`references/`+`acceptance/`
   layout reused — no second convention.
2. **Bidirectional acceptance** — every fixture mandates
   `SOLUTION_ROOT=references/good` PASS and `references/bad` FAIL on
   behavior (PLAN §5 commands repeat this ×8); bad refs are
   behavioral (data loss, torn JSON, dropped cells, broken default),
   not style asserts.
3. **Probing evidence is real** — re-verified on this host:
   `claude --version` → 2.1.261; `--help` confirms `-p/--print`,
   `--output-format`, `--verbose`, `--permission-mode` (accepts
   `dontAsk`), `--permission-prompts`, `--settings <file-or-json>`.
   `omp --version` → 18.3.0; `--help` confirms `-p/--print`,
   `--mode` (json), `--no-session`, `--auto-approve`, `--profile`.
   `which codex` → absent; honest `argvForRun` throw + `realCliVerified:
   false` is correct, and `'help-probed'` (not `verified`) is the
   honest label given unverified event schema (SPEC §6 flags this).
4. **Gated items recorded, not dropped** — C77-FR12 requires
   `inventory/c18-gated-items.md` with L01–L04 + live RED→GREEN
   validation + PT-06/PT-09, each with explicit blocking prerequisite;
   SPEC §3 non-goals mirror this. Nothing silently descoped.
5. **Waves/deps** — W1 ≤2 parallel (001∥002, 003 queued) with
   disjoint per-fixture directory ownership; W2 (TASK-004) owns
   drivers/sentinel/inventory and correctly sequences after fixtures
   so citations are honest. No shared-file contention.
6. **Override** — Model-Tier Guard Override present with
   `OVERRIDE_APPROVED_BY: human`, dated, consistent with C52–C76
   precedent; reviewer re-verification requirement honored.

Notes (non-blocking): SPEC §6 already flags the two residual
unknowns (stream-json / `--mode json` schemas unverified; pilot
smoke required). No spec ambiguity found that would block executors.
