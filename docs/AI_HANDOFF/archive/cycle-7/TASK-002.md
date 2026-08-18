# TASK-002 — Deterministic worktree provisioner

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 F2/F3, §6 A5–A7

## Goal

Ship one entrypoint that provisions a freshly created worktree with everything `git worktree add`
cannot bring across, so no spawned agent ever again discovers the gap mid-task and improvises its
own workaround. Three archived tasks improvised three *different* fixes for this
(`archive/cycle-4/TASK-001.md:200` full `yarn install` + hand-seeded config;
`archive/cycle-4/TASK-004.md:203-205` `node_modules` symlink; `archive/cycle-5/TASK-004.md:187` hit
it again). This task delivers the script only — TASK-005 wires it into the orchestration commands.

## Target Files

- `templates/.claude/ukit/index/provision-worktree.mjs` **(new)** — shipping source of truth.
- `.claude/ukit/index/provision-worktree.mjs` **(new)** — dev mirror, byte-identical.
- `manifests/platform.full.yaml` — add one item so `ukit install` actually copies the new script.
  Follow the shape of the existing `ukit-index-stale-spec-check-script` item (`manifests/platform.full.yaml:1241-1244`):
  `sourceTemplate: .claude/ukit/index/provision-worktree.mjs`,
  `targetPath: .claude/ukit/index/provision-worktree.mjs`. Without this, the script ships to nobody
  — that exact omission is the documented v2.0.2 bug class (WORKLOG 2026-08-11).
- `tests/handoff/cycle7/provision-worktree.test.mjs` **(new)**.
- `tests/manifest/settingsHookCoverage.test.js` — case 9 is appended here (existing vitest spec, it
  already parses `manifests/platform.full.yaml`). Listed as a Target File because PLAN §2's
  wave-collision analysis is performed against Target Files; an edited-but-unlisted file is exactly
  the hole that constraint exists to close. No other wave-1 task touches it (re-verified).

**Do NOT modify** `templates/.claude/commands/ukit/handoff-implement.md` or `handoff-fullstack.md` —
those belong exclusively to TASK-005 (PLAN §2 collision table). This task ships a callable script;
wiring it into the commands is TASK-005's job.

### What must be provisioned (measured gap, PLAN §3 F2)

`.gitignore` ignores `node_modules/` (:2), `.cache/` (:49), `.claude/` (:51) and `.ukit/` (:53), so a
new worktree has none of them:

| Item | Method | Why |
|---|---|---|
| `node_modules` | **symlink** to the main tree | 28M; up to N concurrent `yarn install` runs otherwise. Proven to work with vitest at `archive/cycle-4/TASK-004.md:203-205`. |
| `.claude/` | **copy, preserving file modes** (not symlink) | A symlink would let a worktree edit write through into the live main-tree mirror, destroying worktree isolation and polluting main even when a task FAILs. **The copy MUST preserve the exec bit**: every `.claude/hooks/*.sh` is mode `755` and `tests/handoff/cycle4/vision-gate.test.mjs:310-318` (test 20) asserts byte-identity **and** `(mode & 0o777) === 0o755` on the live hook. A mode-dropping copy (e.g. `fs.copyFileSync` after an `fs.writeFileSync` round-trip) passes byte-identity and still fails case 8. Use `fs.cpSync(src, dst, { recursive: true })` or an explicit `fs.chmodSync` from the source `stat.mode`. |
| `.ukit/storage/config.json` | **copy** | Hand-seeded manually at `archive/cycle-4/TASK-001.md:200`. |
| `.cache/index/` | **copy** | Index artifacts the router/resolver read; regenerating per worktree is wasted work. |

### CLI contract (TASK-005 depends on this exact shape — do not change it)

```
node .claude/ukit/index/provision-worktree.mjs <worktree-path> [--main-root <path>]
```
- `<worktree-path>` — required, relative or absolute.
- `--main-root` — defaults to `process.cwd()`.
- exit `0` on success (including a no-op second run), non-zero with a one-line stderr reason
  otherwise. Prints one summary line per provisioned item.

### Dependency-change edge case (PLAN §3, must be handled explicitly)

A symlinked `node_modules` is **wrong** for a task that legitimately changes dependencies. Detect it:
if the worktree's `package.json` `dependencies`/`devDependencies` differ from the main tree's, do
**not** symlink — exit non-zero with a message telling the caller to run a real install in that
worktree. Silently symlinking there would make the task test against the wrong dependency tree.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `provisions all four items` | exit `0`; `<wt>/node_modules` is a symlink resolving to `<main>/node_modules`; `<wt>/.claude/hooks/skill-router.sh`, `<wt>/.ukit/storage/config.json`, `<wt>/.cache/index/meta.json` all exist as regular files | mktemp `main` root containing all four, plus empty mktemp `wt` |
| 2 | happy | `.claude is a real copy, not a symlink` | `fs.lstatSync('<wt>/.claude').isSymbolicLink() === false`; writing to `<wt>/.claude/hooks/x.sh` leaves `<main>/.claude/hooks/x.sh` unchanged | after case 1 |
| 3 | happy | `prints one summary line per provisioned item` | stdout has ≥4 lines, each naming one of `node_modules`, `.claude`, `.ukit`, `.cache` | after case 1 |
| 4 | edge — idempotency/duplicate | `second run is a clean no-op` | exit `0` both runs; `node_modules` symlink target identical; no nested `.claude/.claude` created | run the provisioner twice on the same worktree |
| 5 | edge — boundary/dependency drift | `refuses to symlink when deps differ` | exit non-zero; stderr names `package.json`; `<wt>/node_modules` is NOT created | `wt/package.json` has an extra `dependencies` key vs `main/package.json` |
| 6 | edge — permission denied | `clear error on unwritable worktree dir` | exit non-zero, one-line stderr reason, and **no partial symlink left behind** (`<wt>/node_modules` absent) | `chmod 0555` the worktree root before running |
| 7 | edge — missing source | `fails loudly when main tree has no node_modules` | exit non-zero naming `node_modules`; does not create a dangling symlink | main root without `node_modules` |
| 8 | regression (PLAN §3 F3) | `provisioned worktree can run the existing mirror-parity test` | `node tests/handoff/cycle4/vision-gate.test.mjs` exits `0` when run with cwd = a provisioned worktree — that test's case 20 asserts the live hook is byte-identical to the template **and** mode `755`, so this also proves exec-bit preservation | real `git worktree add` into an `fs.mkdtempSync`-derived path, e.g. `.worktrees/prov-test-<mkdtemp suffix>` with branch `handoff/prov-test-<same suffix>` — **never a fixed name**, so two concurrent runs cannot collide; today this FAILS at `vision-gate.test.mjs:312` because `.claude/hooks/vision-gate.sh` is absent |
| 8b | edge — mode preservation | `copied hooks keep mode 755` | for every `<wt>/.claude/hooks/*.sh`, `(fs.statSync(f).mode & 0o777).toString(8) === '755'` | after case 1 — isolates the exec-bit requirement from case 8's heavier worktree setup, so a mode-dropping copy fails fast with a clear message |
| 9 | happy | `manifest ships the script` | `manifests/platform.full.yaml` contains an item whose `targetPath` is `.claude/ukit/index/provision-worktree.mjs` and whose `sourceTemplate` resolves to an existing file under `templates/` | parse the YAML |

10 cases total (1–8, 8b, 9). Cases 1–8b are RED before implementation (the script does not exist);
case 8 is RED **for a second, independent reason** — the pre-existing live-hook assertion cannot pass
in a worktree today.

## Test Files

- `tests/handoff/cycle7/provision-worktree.test.mjs` **(new)** — cases 1–8b. Plain
  `node:assert/strict` script per `tests/handoff/cycle4/vision-gate.test.mjs`; every case gets its
  own `fs.mkdtempSync` root so the real repo is never touched. Case 8 creates a real throwaway
  worktree at an `fs.mkdtempSync`-derived, per-run-unique path (never a fixed
  `.worktrees/task-xxx`) and **must remove it** (`git worktree remove --force` + `git branch -D` on
  its unique branch) in a `finally` block.
- `tests/manifest/settingsHookCoverage.test.js` — extend with case 9. This is a vitest spec (it
  already parses `manifests/platform.full.yaml` with the `yaml` package); keep its existing tests
  intact and append one `it(...)`.

## Verification Commands

```bash
node tests/handoff/cycle7/provision-worktree.test.mjs
yarn test tests/manifest/settingsHookCoverage.test.js
mkdir -p .claude/ukit/index
cp templates/.claude/ukit/index/provision-worktree.mjs .claude/ukit/index/provision-worktree.mjs
diff templates/.claude/ukit/index/provision-worktree.mjs .claude/ukit/index/provision-worktree.mjs
node -e "const y=require('yaml');const fs=require('fs');const m=y.parse(fs.readFileSync('manifests/platform.full.yaml','utf8'));const hit=(m.items||[]).find(i=>i.targetPath==='.claude/ukit/index/provision-worktree.mjs');if(!hit)throw new Error('manifest entry missing');if(!fs.existsSync('templates/'+hit.sourceTemplate))throw new Error('sourceTemplate missing on disk');console.log('manifest OK')"
git worktree list
```

Lint/typecheck: **N/A — this project has no `lint` or `typecheck` script** (PLAN §5).
`git worktree list` is the cleanup assertion for case 8 — it must show only the main worktree.

## Acceptance Criteria

- [ ] All 9 cases in `provision-worktree.test.mjs` (1–8b) pass; `RED_OUTPUT` shows them failing first.
- [ ] Case 8 demonstrates the PLAN §3 F3 unblock: the pre-existing `vision-gate.test.mjs` live-hook
      assertion now passes inside a provisioned worktree, on a per-run-unique worktree path that is
      removed in a `finally` block.
- [ ] Case 8b proves the `.claude/` copy preserves mode `755` on every hook.
- [ ] `node_modules` is a symlink; `.claude/` is a real copy (case 2 proves isolation is preserved).
- [ ] The dependency-drift case exits non-zero rather than silently symlinking (case 5).
- [ ] Manifest entry exists and `yarn test tests/manifest/settingsHookCoverage.test.js` passes.
- [ ] `diff` on the dev mirror returns 0 (PLAN §7.1).
- [ ] `git worktree list` shows only the main worktree — no leaked test worktrees.
- [ ] `handoff-implement.md` / `handoff-fullstack.md` are **unmodified** (owned by TASK-005).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- none

## Interfaces

- Consumes: `(none)`
- Produces — TASK-005 calls exactly this, do not rename or reorder:
  ```
  node .claude/ukit/index/provision-worktree.mjs <worktree-path> [--main-root <path>]
  # exit 0 = provisioned (or already provisioned); non-zero = one-line reason on stderr
  ```

---

## Discussion

### 2026-08-17 · planner · claude-opus-5

The brief scoped this as "symlink node_modules + seed config". Measurement widened it: `.gitignore`
ignores **four** things a worktree needs (`node_modules/`, `.cache/`, `.claude/`, `.ukit/`), and the
missing `.claude/` is why `tests/handoff/cycle4/vision-gate.test.mjs:312` cannot pass in a worktree
at all today. That is why case 8 exists — it turns an invisible pipeline defect into a regression
test. → @executor

`.claude/` must be a **copy, not a symlink**. Symlinking is tempting and cheaper, but a worktree edit
would then write straight into the live main-tree mirror, which breaks isolation and would leave
main polluted even when the task FAILs and its worktree is discarded. → @reviewer please check this
specifically; case 2 is the guard.

Round-1 plan review added three things: `tests/manifest/settingsHookCoverage.test.js` is now listed
under Target Files (it was edited but unlisted, which defeats the collision check); the `.claude/`
copy must **preserve mode 755** or case 8 fails on `vision-gate.test.mjs` test 20's exec-bit
assertion; and case 8's throwaway worktree must have an `mkdtemp`-derived unique name so two
concurrent runs cannot collide on a fixed path. → @executor

Note you cannot verify this task by editing `.claude/` in your worktree — that path is gitignored and
copy-back drops it (PLAN §3 F1). Author in `templates/`, then use the `cp` + `diff` pair. → @executor

---

<!--
Phase 3 executor: append the executor-report section below this separator.
Phase 4 reviewer: append the reviewer-verdict section below that.
Exact heading names are in docs/AI_HANDOFF/RULES.md — the literal strings are omitted here on
purpose, because handoff-model-guard.sh pattern-matches them and blocks a fresh task file that
contains them before any executor has actually run.
-->

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: unic-code (claude-sonnet)
EXECUTOR_SUBAGENT: feature-implementer
SUMMARY: Implemented `provision-worktree.mjs` (template + dev mirror) per the CLI contract, added the `ukit-index-provision-worktree-script` manifest item, and shipped all 10 test cases (1–8b in the new .mjs script; case 9 appended to the vitest spec).
TEST_PLAN_FOLLOWED: task §Test Cases (all 10 cases).
FILES_CHANGED:
  - templates/.claude/ukit/index/provision-worktree.mjs (new)
  - .claude/ukit/index/provision-worktree.mjs (new, dev mirror, diff-identical)
  - manifests/platform.full.yaml (new item `ukit-index-provision-worktree-script`)
  - tests/handoff/cycle7/provision-worktree.test.mjs (new)
  - tests/manifest/settingsHookCoverage.test.js (appended case 9)
TESTS_ADDED:
  - tests/handoff/cycle7/provision-worktree.test.mjs: cases 1,2,3,4,5,6,7,8,8b
  - tests/manifest/settingsHookCoverage.test.js: "manifest ships the worktree provisioner script (TASK-002 case 9)"
RED_OUTPUT:
  All 9 cases RED before implementation (script did not exist), e.g.:
  ```
  FAIL - 1: provisions all four items ... Error: Cannot find module '.../.claude/ukit/index/provision-worktree.mjs' ... 1 !== 0
  FAIL - 2: .claude is a real copy, not a symlink ... ENOENT ... /.claude
  FAIL - 3: prints one summary line per provisioned item ... expected >=4 summary lines, got 0
  FAIL - 4: second run is a clean no-op ... ENOENT readlink ... /node_modules
  FAIL - 5: refuses to symlink when deps differ ... did not match /package\.json/
  FAIL - 6: clear error on unwritable worktree dir ... stderr must be one line, got 12
  FAIL - 7: fails loudly when main tree has no node_modules (fixture ENOENT pre-implementation)
  FAIL - 8: provisioned worktree can run the existing mirror-parity test ... 1 !== 0 (Cannot find module)
  FAIL - 8b: copied hooks keep mode 755 ... ENOENT scandir ... /.claude/hooks
  9 test(s) failed. EXIT=1
  ```
  Note: case 7's first RED was caused by a fixture gap (main root had no package.json); fixed the fixture before implementation; its intended RED reason (Cannot find module → stderr not naming node_modules) remained.
Verification Output:
  ```
  $ node tests/handoff/cycle7/provision-worktree.test.mjs
    ok - 1: provisions all four items
    ok - 2: .claude is a real copy, not a symlink
    ok - 3: prints one summary line per provisioned item
    ok - 4: second run is a clean no-op
    ok - 5: refuses to symlink when deps differ
    ok - 6: clear error on unwritable worktree dir
    ok - 7: fails loudly when main tree has no node_modules
    ok - 8: provisioned worktree can run the existing mirror-parity test
    ok - 8b: copied hooks keep mode 755
  provision-worktree OK
  EXIT=0

  $ yarn test tests/manifest/settingsHookCoverage.test.js
   ✓ tests/manifest/settingsHookCoverage.test.js (4 tests) 3ms
   Test Files  1 passed (1) / Tests  4 passed (4) — Done in 1.15s. EXIT=0

  $ mkdir -p .claude/ukit/index && cp templates/.claude/ukit/index/provision-worktree.mjs .claude/ukit/index/provision-worktree.mjs && diff templates/... .claude/...
  DIFF OK

  $ node -e "...manifest check..."
  manifest OK

  $ git worktree list
  /Users/lenk/DATA/WORKING/AI PROJECT/UKit  829fa9d [main]
  ... (task-001..task-004 worktrees only; no leaked prov-test worktrees)
  ```
Status: PASS
Note: Implementation decision: a fresh git worktree already carries a partial, git-tracked `.claude/` (commands), so the provisioner now ALWAYS (re)copies `.claude/` into the existing dir instead of skipping when present — skipping silently left hooks missing (caught by case 8). `templates/.gitignore` ignores `templates/.claude/`, so the new template script needs `git add -f` at commit time (same as existing tracked siblings). No git add/commit run per constraints; `handoff-implement.md` / `handoff-fullstack.md` untouched.

## Reviewer Verdict
VERDICT: changes_requested
REVIEWER_MODEL: claude-opus-5 (unic-smart)
EXECUTOR_MODEL: unic-code (claude-sonnet)
VERIFICATION_RERUN: PASS
  - `node tests/handoff/cycle7/provision-worktree.test.mjs` -> 9 pass / 0 fail, EXIT=0
  - `yarn test tests/manifest/settingsHookCoverage.test.js` -> 4 pass / 0 fail
  - mirror `diff` -> 0; manifest node check -> `manifest OK`
  - `git worktree list` -> no leaked prov-test worktrees
TEST_PLAN_COVERAGE: all-followed (cases 1-8, 8b, 9 all present and non-vacuous; RED_OUTPUT contains real assertion text)
FINDINGS:
  critical: none
  important:
    - templates/.claude/ukit/index/provision-worktree.mjs:87 — the `node_modules` symlink is
      reported by git as UNTRACKED inside a provisioned worktree. Reproduced: `git worktree add`
      -> run the provisioner -> `git status --porcelain` prints `?? node_modules`. Cause: `.gitignore:2`
      is `node_modules/` (trailing slash), which matches a directory but NOT a symlink. The pipeline
      that TASK-005 wires this into runs `git add -A` (templates/.claude/commands/ukit/handoff-implement.md:217,
      handoff-fullstack.md:334/475), so a handoff commit would stage a symlink whose target is the
      absolute machine-local path `/Users/<user>/.../node_modules`. Correct behaviour: the provisioner
      must make the symlink invisible to git in that worktree — e.g. append `node_modules` (no slash)
      to the worktree's `.git/info/exclude` — and a test must assert `git status --porcelain` is empty
      in a provisioned worktree.
    - templates/.claude/ukit/index/provision-worktree.mjs:110 — `fs.cpSync(srcClaude, dstClaude,
      {recursive:true})` is unconditional and overwrites the one git-TRACKED file under `.claude/`:
      `git ls-files .claude` returns `.claude/commands/ukit/handoff-fullstack.md`. Today main's
      gitignored dev mirror is byte-identical to the committed copy, so nothing shows dirty; the moment
      the mirror drifts (the reason PLAN §7.1 exists), every provisioned worktree gets that tracked
      file modified in place and `git add -A` commits main's unreviewed local mirror state — the exact
      file this task's Acceptance Criteria declare off-limits (owned by TASK-005). Correct behaviour:
      pass a `filter` to `cpSync` that skips paths returned by `git ls-files .claude`, or copy only
      the gitignored subtrees (`hooks/`, `skills/`, `ukit/`, `agents/`).
  minor:
    - templates/.claude/ukit/index/provision-worktree.mjs:68 — the dependency-drift guard only runs
      when BOTH package.json files parse; `readPkg` swallows a parse error and returns `null`, so a
      malformed worktree `package.json` silently falls through to the symlink instead of the required
      loud refusal (task §Dependency-change edge case).
    - templates/.claude/ukit/index/provision-worktree.mjs:87-100 vs :110 — the symlink is created
      before the `.claude` copy, so a failure at :110 exits non-zero having already left a
      half-provisioned worktree. Recoverable by rerun, but the task's case-6 contract ("no partial
      state") only covers the pre-check path.
    - §Verification Commands:99-102 — the test resolves `SCRIPT` from the dev mirror
      (`.claude/ukit/index/provision-worktree.mjs`, tests/handoff/cycle7/provision-worktree.test.mjs:21)
      but the `cp` that creates that mirror is listed AFTER the test run, so on a fresh clone the first
      command fails. Reorder the cp/diff pair above the test invocation.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Implementation is otherwise sound — no destructive operations at all (zero rm/unlink/rmSync),
`.claude` is a real copy with modes preserved, manifest entry + template are both committed so the
script actually ships, and the forbidden TASK-005 files are untouched. Both important findings are
latent-in-isolation but fire as soon as TASK-005 wires this into the `git add -A` pipeline.

## Executor Report (fix round 1)
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: -
SUMMARY: Fixed both `important` findings in `templates/.claude/ukit/index/provision-worktree.mjs`
(dev mirror kept byte-identical): the `node_modules` symlink is now made invisible to git via
`.git/info/exclude` (best-effort, idempotent, skipped gracefully when the worktree isn't a git repo),
and the `.claude` copy now skips any path returned by `git ls-files -- .claude` in the main tree so it
never overwrites a git-tracked file (today only `handoff-fullstack.md`) even if the main tree's dev
mirror has locally drifted. Also fixed the `minor` finding at line 68 (`readPkg` now fails loudly on a
malformed-but-present `package.json` instead of silently skipping the dependency-drift guard) since it
was trivially safe and directly strengthens a guard already being touched. Left the other two `minor`
findings (symlink-before-copy ordering; Verification Commands cp/diff ordering) untouched per
instructions.
TEST_PLAN_FOLLOWED: task §Test Cases, extended with two new regression cases for the two important
findings (8c, 8d), inserted next to case 8 since they share its real-worktree setup style.
FILES_CHANGED:
  - templates/.claude/ukit/index/provision-worktree.mjs: added `excludeNodeModulesFromGit()` (appends
    `node_modules` to the git common dir's `info/exclude`, idempotent, non-fatal on failure) called
    right after the symlink step; added `trackedClaudeFiles()` (via `git ls-files -- .claude` in
    mainRoot) and passed it as a `cpSync` `filter` on the `.claude` copy so tracked files are left
    alone; `readPkg` now calls `fail()` (one-line stderr, exit 1) instead of returning `null` when an
    existing `package.json` fails to parse.
  - .claude/ukit/index/provision-worktree.mjs: dev mirror, re-synced byte-identical (`diff` exits 0).
  - tests/handoff/cycle7/provision-worktree.test.mjs: added case 8c (`git status --porcelain` must be
    empty in a provisioned real worktree) and case 8d (synthetic throwaway git repo proves the
    `.claude` copy never overwrites a git-tracked file even when the main tree's mirror has drifted
    from the committed content).
TESTS_ADDED:
  - tests/handoff/cycle7/provision-worktree.test.mjs: "8c: provisioned worktree has a clean git status
    (node_modules invisible to git)"; "8d: .claude copy never overwrites a git-tracked file, even if
    the main mirror drifted"
RED_CONFIRMATION: Reran both new cases against the pre-fix script (`git show HEAD:templates/...`
copied into the dev mirror, with `.git/info/exclude`'s `node_modules` line temporarily stripped for
8c's check): both failed for the expected reason —
  ```
  FAIL - 8c ... git status must be clean, got:
  ?? node_modules
  FAIL - 8d ... the tracked file must stay at its committed content, not the drifted mirror
  + 'DRIFTED-LOCAL-CONTENT\n'
  - 'TRACKED-V1\n'
  ```
  Restored the fixed dev mirror and the `.git/info/exclude` line afterward (mirror diff-identical
  again; `.git/info/exclude` back to the state the fixed script itself produces — a local, untracked,
  idempotent git-metadata file, not part of any commit).
VERIFICATION:
  command: node tests/handoff/cycle7/provision-worktree.test.mjs
  result: 11 pass / 0 fail, EXIT=0
  output_excerpt: |
    ok - 8: provisioned worktree can run the existing mirror-parity test
    ok - 8c: provisioned worktree has a clean git status (node_modules invisible to git)
    ok - 8d: .claude copy never overwrites a git-tracked file, even if the main mirror drifted
    ok - 8b: copied hooks keep mode 755
    provision-worktree OK
  command: yarn test tests/manifest/settingsHookCoverage.test.js
  result: 4 pass / 0 fail
  command: mkdir -p .claude/ukit/index && cp templates/.claude/ukit/index/provision-worktree.mjs .claude/ukit/index/provision-worktree.mjs && diff templates/... .claude/...
  result: exit 0 (no diff)
  command: node -e "...manifest node check..."
  result: manifest OK
  command: git worktree list
  result: only the main worktree and one unrelated pre-existing sibling worktree (`.codex/worktrees/f65b`) — no leaked prov-test worktrees
ISSUES: none — all real throwaway worktrees/branches created during manual repro and during the test
suite itself were removed in `finally` blocks; no worktree of the actual UKit repo was ever touched by
a destructive operation.
HANDOFF_TO_REVIEWER: yes — file will be moved to `pending_review` per the orchestrator's handoff flow
NEXT: ready for reviewer re-verification of the two important findings and the new regression tests.

## Reviewer Verdict (round 2)
VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5 (unic-smart)
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS
  - `node tests/handoff/cycle7/provision-worktree.test.mjs` -> 11 pass / 0 fail, EXIT=0
  - `yarn test tests/manifest/settingsHookCoverage.test.js` -> 4 pass / 0 fail
  - mirror `diff templates/... .claude/...` -> exit 0 (byte-identical); manifest node check -> `manifest OK`
  - `git worktree list` -> main + one unrelated pre-existing `.codex/worktrees/f65b` sibling; no leaked prov-test worktrees
ROUND-1 FINDINGS RE-CHECKED (independent repro in throwaway /tmp git repos, real repo untouched):
  - important 1 (node_modules untracked) RESOLVED. Pre-fix script in a fresh synthetic worktree -> `?? node_modules`;
    fixed script -> empty `git status --porcelain`, symlink present. Append is idempotent (1 line after 2 runs) and
    non-destructive (pre-seeded `# keep me` / `*.log` with no trailing newline survived, newline inserted correctly).
    The write goes to the git COMMON dir (= main repo `.git/info/exclude`); verified this is the ONLY workable target —
    a per-worktree `.git/worktrees/<n>/info/exclude` is ignored by git (reproduced). Correct as implemented.
  - important 2 (cpSync clobbering the tracked file) RESOLVED. Pre-fix -> ` M .claude/commands/ukit/handoff-fullstack.md`
    with main's `DRIFTED-LOCAL` content; fixed -> file stays at committed content, hooks still copied, stdout reports
    `skipped 1 git-tracked file(s)`. Case 8d is non-vacuous (a no-op script fails its `hooks must still be provisioned` assert).
  - minor 1 (readPkg swallowing parse errors) RESOLVED at :60-68.
  - minor 3/4 from round 1 (symlink-before-copy ordering; Verification Commands cp/diff ordering) left open by design.
DESTRUCTIVE-OP AUDIT: provisioner still contains zero rm/unlink/rmSync. Test removals target only `fs.mkdtempSync`
  paths under os.tmpdir(); worktree/branch removal uses mkdtemp-derived unique names (8c) or a synthetic throwaway repo (8d).
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/handoff/cycle7/provision-worktree.test.mjs:192 — 8c asserts only "git status is clean"; it never asserts the
      symlink exists nor that the exclude line was written. `info/exclude` lives in the shared common dir and persists,
      so on any machine that already ran the provisioner once (this repo's `.git/info/exclude` now ends with `node_modules`)
      deleting `excludeNodeModulesFromGit()` would leave 8c green — reproduced with a no-op provisioner. Add
      `assert.ok(fs.lstatSync(<wt>/node_modules).isSymbolicLink())` + assert the exclude file contains `node_modules`.
    - templates/.claude/ukit/index/provision-worktree.mjs:113 — `trackedClaudeFiles` fails OPEN: any `git ls-files` failure
      (non-zero status or empty stdout) returns an empty Set and restores the exact unconditional-overwrite behaviour of
      finding 2. Needed for the non-git unit fixtures, but "git broken" and "nothing tracked" are indistinguishable and untested.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Side effect worth knowing: provisioning appends `node_modules` to the MAIN repo's `.git/info/exclude` and it persists
after the worktree is removed. Unavoidable (git has no per-worktree exclude) and already documented at the function's comment.
