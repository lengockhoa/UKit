# TASK-010 — Ship it: manifest entries, hook wiring, CLAUDE.md documentation

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.7

## Goal

Wave 1-3 build components that are **inert** until they are installed and invoked. This task wires
them in: register the five new files in the install manifest, attach the two hooks in
`settings.json`, and document the UNIC four-model set in `CLAUDE.md` so the routing rules are
discoverable. Sole owner of every shared/config file in the cycle — that is why it is alone in Wave 4.

## Target Files

- `manifests/platform.full.yaml` — 5 new entries.
- `templates/.claude/settings.json` — hook wiring.
- `.claude/settings.json` — same wiring in the live copy.
- `templates/CLAUDE.md` — UNIC model section.
- `CLAUDE.md` — same section in the live copy.
- `tests/handoff/cycle4/install-wiring.test.mjs` — **NEW**.
- `tests/handoff/cycle4/claudemd-unic.test.mjs` — **NEW**.

No other task touches any of these. Do **not** modify the component files themselves — if one is
broken, comment on its task rather than patching here.

### 1. Manifest entries (5)

Follow the verified block shape (e.g. `hook-handoff-model-guard`, lines 1016-1025):

```yaml
  - id: <id>
    type: <hook|agent|script>
    sourceTemplate: <path>
    targetPath: <path>
    requires: []
    mergeStrategy: overwrite_with_backup
    variables: []
    enabledByDefault: true
    packs:
      - core
```

| id | type | path |
|---|---|---|
| `ukit-index-extract-image-script` | script | `.claude/ukit/index/extract-image.mjs` |
| `ukit-index-unic-gateway-script` | script | `.claude/ukit/index/unic-gateway.mjs` |
| `agent-ukit-vision-analyst` | agent | `.claude/agents/ukit-vision-analyst.md` |
| `hook-vision-router` | hook | `.claude/hooks/vision-router.sh` |
| `hook-vision-gate` | hook | `.claude/hooks/vision-gate.sh` |

`hook-vision-router` and `hook-vision-gate` must declare `requires: [ukit-index-extract-image-script,
ukit-index-unic-gateway-script]` — an installed hook whose helper is missing degrades badly, and in
the gate's case could block writes with no way to clear the marker. Mirror how `hook-skill-router`
declares `requires: [ukit-index-route-catalog-script]`.

### 2. settings.json wiring (both copies)

Verified structure: `hooks.PreToolUse` is an array of `{matcher, hooks:[{type:"command", command, timeout}]}`;
`hooks.UserPromptSubmit` currently holds a single entry running `skill-router.sh` with no matcher.

- **`UserPromptSubmit`** — append `vision-router.sh`, timeout `8`, **after** `skill-router.sh`.
- **`PreToolUse` `Edit|Write` group** — append `vision-gate.sh`, timeout `8`, as the **last** entry
  after `handoff-model-guard.sh`. Ordering matters: cheap/local guards run first; the gate is the
  final word on the write path.
- Use the same `"\"$CLAUDE_PROJECT_DIR/.claude/hooks/<name>.sh\""` quoting as every existing entry.
- **Do not** add the gate to the `Read|Grep|Glob` or `Bash` groups (PLAN §3.2, TASK-008 #7-#9).
- Preserve all existing hooks, key order, and the file's formatting/indentation.

### 3. CLAUDE.md (both copies)

Extend the existing "3-Tier Model Routing" section rather than replacing it — it currently documents
a 3-row tier table plus an escalation rule. Required additions:

- A **vision lane** row/subsection making explicit that `unic-vision` is a *capability* lane, not a
  fourth cost tier, and that `unic-code`/`unic-smart` **cannot read images on the UNIC gateway**.
- The UNIC gateway rule: seeing `unicjsc.com` in **any** tool's base URL (Claude Code env, Claude
  settings, Codex config, Kilo, `OPENAI_BASE_URL`) activates UNIC routing.
- The enforcement statement: every image must be analysed by `ukit-vision-analyst` on `unic-vision`;
  `Edit`/`Write` are **hard-blocked** until an analysis receipt exists; `Read`/`Grep`/`Glob`/`Bash`
  stay unblocked.
- The escalation rule pointed at real config (`orchestration.escalation.debugLoopThreshold`,
  TASK-009) instead of describing behaviour that did not exist.
- Keep the "internal orchestration only — end users still just use natural language, no new
  commands" framing that the section already carries.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|---|---|---|---|
| 1 | integration (happy) | `manifest parses` | `yaml.parse` succeeds; entry count = baseline + 5 | `manifests/platform.full.yaml` |
| 2 | integration (happy) | `5 new ids present with correct type/paths` | each id exists; `sourceTemplate === targetPath`; `packs` includes `core` | manifest |
| 3 | integration (happy) | `every sourceTemplate exists on disk` | all 5 template files resolve under `templates/` | manifest + fs |
| 4 | integration (happy) | `hook requires are declared` | both vision hooks require the extractor and gateway scripts | manifest |
| 5 | integration (happy) | `vision-router wired to UserPromptSubmit` | present in `hooks.UserPromptSubmit`, in **both** settings copies | settings.json ×2 |
| 6 | integration (happy) | `vision-gate wired to PreToolUse Edit\|Write` | present in the `Edit\|Write` matcher group, **both** copies | settings.json ×2 |
| 7 | edge (CRITICAL) | `vision-gate NOT wired to Read\|Grep\|Glob` | absent from that matcher group | settings.json ×2 |
| 8 | edge (CRITICAL) | `vision-gate NOT wired to Bash` | absent from the Bash group | settings.json ×2 |
| 9 | edge | `vision-gate is the LAST hook in Edit\|Write` | its index > `handoff-model-guard.sh`'s | settings.json ×2 |
| 10 | edge | `existing hooks preserved` | every hook command present before the change is still present | settings.json ×2 |
| 11 | edge | `no manifest id collisions` | all ids unique across the manifest | manifest |
| 12 | edge | `settings.json copies agree on hooks` | `hooks` subtree deep-equal across both files | settings.json ×2 |
| 13 | integration (happy) | `CLAUDE.md documents all four models` | both copies mention `unic-vision`, `unic-lite`, `unic-code`, `unic-smart` | CLAUDE.md ×2 |
| 14 | integration (happy) | `CLAUDE.md documents the gateway rule` | both mention `unicjsc.com` | CLAUDE.md ×2 |
| 15 | edge (CRITICAL) | `CLAUDE.md states vision is a lane, not a tier` | text asserts vision is not a fourth tier; the tier table still lists exactly lite/code/smart | CLAUDE.md ×2 |
| 16 | edge | `CLAUDE.md documents the hard block` | mentions `Edit`/`Write` blocking and `ukit-vision-analyst` | CLAUDE.md ×2 |
| 17 | edge | `CLAUDE.md escalation points at real config` | mentions `debugLoopThreshold` | CLAUDE.md ×2 |
| 18 | edge | `no new end-user command introduced` | no new `ukit <verb>` command documented beyond the existing set | CLAUDE.md ×2 |
| 19 | regression | `cycle-3 claudemd test still passes` | `node tests/handoff/cycle3/claudemd-tiers.test.mjs` exits 0 | existing suite |
| 20 | regression | `every cycle-4 suite passes together` | all 9 cycle-4 scripts exit 0 | full cycle |
| 21 | regression | `installer smoke` | `yarn test` green; existing manifest/installer tests unaffected | repo |

## Test Files

- `tests/handoff/cycle4/install-wiring.test.mjs` — cases 1-12, 21.
- `tests/handoff/cycle4/claudemd-unic.test.mjs` — cases 13-19.
- Case 20 is the verification command block below.

Plain Node scripts, `node:assert/strict`, printing `install-wiring OK` / `claudemd-unic OK`. Parse
YAML with the existing `yaml` dependency. **Not** vitest specs.

## Verification Commands

```bash
node tests/handoff/cycle4/install-wiring.test.mjs
node tests/handoff/cycle4/claudemd-unic.test.mjs
node tests/handoff/cycle3/claudemd-tiers.test.mjs
node tests/handoff/cycle3/config-tiers.test.mjs
node tests/handoff/cycle3/route-tier.test.mjs

for t in extract-image unic-gateway vision-agent model-guard-tier vision-hook route-vision vision-gate route-escalation config-repair; do
  node "tests/handoff/cycle4/$t.test.mjs" || echo "FAIL: $t"
done

node -e "require('yaml').parse(require('fs').readFileSync('manifests/platform.full.yaml','utf8')); console.log('manifest parses OK')"
node -e "const a=require('./.claude/settings.json').hooks,b=require('./templates/.claude/settings.json').hooks; const assert=require('assert'); assert.deepStrictEqual(a,b); console.log('hooks subtree in sync OK')"
grep -n "unic-vision" CLAUDE.md templates/CLAUDE.md
yarn test
```

## Acceptance Criteria

- [ ] Both new test scripts PASS; print `install-wiring OK` / `claudemd-unic OK`.
- [ ] All 5 manifest entries added, unique ids, `sourceTemplate === targetPath`, `packs: [core]`, and every `sourceTemplate` exists on disk.
- [ ] Both vision hooks declare `requires` on the extractor and gateway scripts.
- [ ] `vision-router.sh` wired to `UserPromptSubmit`; `vision-gate.sh` wired to `PreToolUse` `Edit|Write` as the **last** hook — in **both** settings copies.
- [ ] `vision-gate.sh` is **absent** from the `Read|Grep|Glob` and `Bash` groups (#7, #8).
- [ ] Every pre-existing hook still present; `hooks` subtree deep-equal across both settings files.
- [ ] `CLAUDE.md` (both copies) documents all four UNIC models, the `unicjsc.com` gateway rule, the hard Edit/Write block with the `ukit-vision-analyst` remedy, and `debugLoopThreshold`.
- [ ] `CLAUDE.md` explicitly states vision is a **capability lane, not a fourth tier**; the tier table still lists exactly lite/code/smart.
- [ ] No new end-user command is introduced — `ukit install` plus natural language remains the whole surface.
- [ ] All three cycle-3 tests and all nine cycle-4 tests exit 0.
- [ ] `yarn test` green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- `TASK-002`, `TASK-003`, `TASK-004`, `TASK-006`, `TASK-008` — the files being registered must exist.
- `TASK-009` — `CLAUDE.md`'s escalation wording must match the shipped config keys.

(`TASK-001`, `TASK-005`, `TASK-007` are transitively required via the above.)

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

→ @executor This is the **activation** task. Until it lands, the gate does not run and the whole
enforcement requirement is unmet — but equally, the moment it lands the gate is live for every
`Edit`/`Write` in the repo. Run the full cycle-4 suite (case 20) **before** editing `settings.json`,
not after. If TASK-008's tests are not green, stop and comment on TASK-008 rather than wiring a
half-working blocker into your own editing environment.

→ @executor Hook order in the `Edit|Write` group is a real decision, not cosmetic. `protect-files`,
`stale-spec-guard`, `pre-edit-backup`, `skill-router`, and `handoff-model-guard` all run first;
`vision-gate` goes last so cheaper, more specific guards report first and the vision block is the
final word.

→ @executor Cases #7 and #8 are the balance the user asked to preserve: strict on the write path,
cheap on the read path. Wiring the gate into `Read|Grep|Glob` would deadlock the only lane that can
clear it — `ukit-vision-analyst` needs `Read` to see the image and `Bash` to write its receipt.

→ @executor For `templates/ukit/storage/config.json` vs the live copy (TASK-001's file, referenced
here only): never assert byte-parity — the template carries `"version": "{{ukit.version}}"`. Compare
the relevant subtree with `deepStrictEqual` instead. The same caution applies to any parity check you
add for CLAUDE.md, which also carries a rendered project snapshot.

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer

### Deviations from the task doc's literal wording (both discovered before editing, and adapted deliberately)

1. **Manifest "5 new entries" → actually 3 new.** `ukit-index-extract-image-script` and
   `ukit-index-unic-gateway-script` already existed in `manifests/platform.full.yaml` (added in
   Cycle4 Wave 2, `type: config` — there is no `type: script` in the manifest schema; see
   `VALID_ITEM_TYPES` in `src/manifest/validateManifest.js`, which only allows
   command/skill/agent/hook/config/link). Verified via `yaml.parse` before touching anything. This
   task added only the remaining 3: `agent-ukit-vision-analyst`, `hook-vision-router`,
   `hook-vision-gate`. `install-wiring.test.mjs` documents and asserts this reality (baseline 124
   items + 3 = 127), not the doc's literal "+5".
2. **`CLAUDE.md` (live/root copy) did not exist in this worktree.** It is gitignored
   (`.gitignore:56`) and generated by `ukit install` from `templates/CLAUDE.md` — it was removed
   from git tracking long before this handoff cycle forked (commit `b0e65ed`, an ancestor of this
   branch's HEAD) and was never re-seeded into this worktree (unlike `.claude/**`, which the
   orchestrator explicitly seeded). I copied the real installed `CLAUDE.md` from the main tree at
   the same commit (`64f4759`) into the worktree root, verified structurally it is exactly
   `templates/CLAUDE.md` with `{{placeholder}}` tokens rendered, then applied the identical vision-lane
   addition to both copies. This is the same "gitignore trap" the task calls out for `.claude/**`,
   extended to the root `CLAUDE.md`.
3. **Verification command `config-repair.test.mjs` does not exist.** The actual Cycle4 file for
   that lane is `tests/handoff/cycle4/config-orchestration.test.mjs` (TASK-001's repair-cycle-3-config
   test). Ran the real file; it passes (`config-orchestration OK`). Likely a stale rename in the
   task doc's Verification Commands block — flagging rather than silently guessing.

### FULL PATH LISTING — every file created/modified under `.claude/**` or `templates/.claude/**`
(GITIGNORE TRAP: none of these show up in plain `git status` for the root-level copies; only the
`templates/.claude/**` ones are git-tracked)

- `templates/.claude/settings.json` — MODIFIED (git-tracked). Added `vision-router.sh` to
  `hooks.UserPromptSubmit` (after `skill-router.sh`) and `vision-gate.sh` to `hooks.PreToolUse`
  `"Edit|Write"` group (last entry, after `handoff-model-guard.sh`). All pre-existing hooks and
  key order preserved.
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/.worktrees/task-010/.claude/settings.json` — MODIFIED
  (gitignored, NOT in `git status`). Byte-identical copy of the template above (verified with
  `diff` — hooks subtree is deep-equal).
- `.claude/agents/ukit-vision-analyst.md` — UNCHANGED (pre-seeded dependency from TASK-004; only
  registered in the manifest, not edited).
- `.claude/hooks/vision-router.sh`, `.claude/hooks/vision-gate.sh` — UNCHANGED (pre-seeded
  dependencies from TASK-006/TASK-008; only registered/wired, not edited).
- `templates/.claude/agents/ukit-vision-analyst.md`, `templates/.claude/hooks/vision-router.sh`,
  `templates/.claude/hooks/vision-gate.sh` — UNCHANGED (already present, verified byte-identical to
  their `.claude/**` mirrors before this task started).

### Other files changed (git-tracked unless noted)

- `manifests/platform.full.yaml` — MODIFIED. Added `agent-ukit-vision-analyst` (after
  `agent-ukit-small-task-maintainer`), `hook-vision-router` and `hook-vision-gate` (after
  `hook-skill-router`), each with `requires: [ukit-index-extract-image-script,
  ukit-index-unic-gateway-script]` for the two hooks, `packs: [core]`, `enabledByDefault: true`.
  124 → 127 items.
- `templates/CLAUDE.md` — MODIFIED. Added a `### Vision lane (capability, not a cost tier)`
  subsection inside the existing `## 3-Tier Model Routing` section (kept the 3-row tier table and
  "no new commands" framing unchanged).
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/.worktrees/task-010/CLAUDE.md` — CREATED then MODIFIED
  (gitignored, NOT in `git status`). Seeded from the main tree's installed copy at the same
  commit, then given the identical vision-lane subsection as `templates/CLAUDE.md`.
- `tests/handoff/cycle4/install-wiring.test.mjs` — NEW. Cases 1-12, 21.
- `tests/handoff/cycle4/claudemd-unic.test.mjs` — NEW. Cases 13-19.

### Hook matchers used (exact)

- `UserPromptSubmit`: `vision-router.sh` appended after `skill-router.sh` (no matcher key on that
  block, matches every prompt — matches the existing convention).
- `PreToolUse` `"Edit|Write"`: `vision-gate.sh` appended as the **last** entry, after
  `handoff-model-guard.sh`.
- Confirmed absent from `PreToolUse` `"Read|Grep|Glob"` and `PreToolUse` `"Bash"` groups (cases
  #7/#8, both settings copies) — both by test assertion and by installing into a scratch
  directory and inspecting the installed `.claude/settings.json` directly.

### Verification Output (fresh re-run, this turn)

```
$ node tests/handoff/cycle4/install-wiring.test.mjs
install-wiring OK

$ node tests/handoff/cycle4/claudemd-unic.test.mjs
claudemd-unic OK

$ node tests/handoff/cycle3/claudemd-tiers.test.mjs
claudemd-tiers OK

$ node tests/handoff/cycle3/config-tiers.test.mjs
config-tiers OK

$ node tests/handoff/cycle3/route-tier.test.mjs
Test 1 PASS: route-emits-modelTier
Test 2 PASS: route-tier-tiny-fix-is-lite
Test 3 PASS: route-tier-debug-is-code
Test 4 PASS: route-no-crash-non-code-lane
route-tier OK

$ for t in extract-image unic-gateway vision-agent model-guard-tier vision-hook route-vision vision-gate route-escalation config-repair; do
    node "tests/handoff/cycle4/$t.test.mjs" || echo "FAIL: $t"
  done
extract-image OK
unic-gateway OK
vision-agent OK
model-guard-tier OK
vision-hook OK
route-vision OK
vision-gate OK
route-escalation OK
FAIL: config-repair   # <-- file does not exist; see Deviation #3. The real file
                       #     (config-orchestration.test.mjs) was run separately and passes:
                       #     "config-orchestration OK"

$ node -e "require('yaml').parse(require('fs').readFileSync('manifests/platform.full.yaml','utf8')); console.log('manifest parses OK')"
manifest parses OK

$ node -e "const a=require('./.claude/settings.json').hooks,b=require('./templates/.claude/settings.json').hooks; const assert=require('assert'); assert.deepStrictEqual(a,b); console.log('hooks subtree in sync OK')"
hooks subtree in sync OK

$ grep -n "unic-vision" CLAUDE.md templates/CLAUDE.md
templates/CLAUDE.md:167: `unic-vision` is a **capability lane**, not a fourth cost tier — ...
templates/CLAUDE.md:170: - **Enforcement**: every image ... must be analysed by the `ukit-vision-analyst` agent running on `unic-vision` ...
CLAUDE.md:167: `unic-vision` is a **capability lane**, not a fourth cost tier — ...
CLAUDE.md:170: - **Enforcement**: every image ... must be analysed by the `ukit-vision-analyst` agent running on `unic-vision` ...

$ yarn test
 Test Files  49 passed (49)
      Tests  736 passed (736)
   Start at  19:12:42
   Duration  27.13s
Done in 27.99s.
```

(`yarn test` includes `tests/integration/packageArtifact.test.js`, 6/6 passed — the size-budget test
was not exceeded: `packMeta.size` stayed under `1_680_000` and `packMeta.unpackedSize` under
`5_250_000`, as anticipated by that test's own comment: "Cycle4 wave 2 ... Raised once for the rest
of the cycle (vision-gate.sh + hook wiring)." No budget change was needed or made.)

### `node bin/ukit install` proof (fresh scratch dir, this turn)

Installed into `/tmp/ukit-task010-install-proof-2` (empty git repo) with
`node ".../ukit" install`. Confirmed:
- `.claude/hooks/vision-router.sh`, `.claude/hooks/vision-gate.sh`,
  `.claude/agents/ukit-vision-analyst.md` all land on disk (plus pre-existing
  `.claude/ukit/index/extract-image.mjs` / `unic-gateway.mjs`).
- Installed `.claude/settings.json`: `vision-router.sh` present in `hooks.UserPromptSubmit`;
  `vision-gate.sh` present as the last entry in `hooks.PreToolUse["Edit|Write"]`, after
  `handoff-model-guard.sh`; absent from `hooks.PreToolUse["Read|Grep|Glob"]` and
  `hooks.PreToolUse["Bash"]`.
- Installed `CLAUDE.md` contains the vision-lane subsection (`unic-vision`, `unicjsc.com`,
  `debugLoopThreshold`, `ukit-vision-analyst`, hard-block language) verbatim.

Status: PASS
Note: One verification-command typo in the task doc (`config-repair` → actual file is
`config-orchestration.test.mjs`; see Deviation #3) — not a code defect, flagged for the reviewer/
planner to correct in the task doc. Everything else matches the spec exactly.

## Reviewer Verdict

VERDICT: approved
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS (14/14 cycle3+cycle4 suites; yarn test 49 files / 736 tests)
FINDINGS:
  critical: none
  important: none
  minor: manifests/platform.full.yaml registers all four new artifacts with correct `requires` edges (hooks depend on both scripts; route-task depends on unic-gateway + extract-image), and all 8 installed .claude/ copies are byte-identical to their templates/ source.
NEXT_STATUS_FOR_INDEX: approved
