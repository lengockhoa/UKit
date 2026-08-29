# TASK-003 — omp context layer: `AGENTS.md`, `RULES.md`, `config.yml`

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (Component A, Component C), §3 D4, D6, D12, D13, D15

## Goal

Create omp's three native context/config files so that omp loads UKit's project instructions, sticky
hard rules and model tiers — without shadowing or duplicating the root `AGENTS.md`.

## Target Files

- `templates/.omp/AGENTS.md` **(new)** — a **thin import**, not a copy. A short header (what this
  file is, why it is thin) plus the literal line `@../AGENTS.md`. omp resolves `@` imports relative
  to the importing file's own directory, so from `.omp/` that is the project-root `AGENTS.md`. Must
  stay under 40 lines.
- `templates/.omp/RULES.md` **(new)** — omp's sticky always-apply rules, read only from the native
  location `.omp/RULES.md` and re-attached near the current turn. Carries the always-apply subset of
  root `CLAUDE.md` that omp cannot otherwise see (omp's claude provider reads only
  `~/.claude/CLAUDE.md` and `<cwd>/.claude/CLAUDE.md`, never root `CLAUDE.md`). Required content:
  1. **Execution Contract** — for implement/apply/fix requests, continue until the actual edit is
     made or a real blocker is found; do not stop after a read-only step.
  2. **No "done" after read-only** — completion wording requires concrete edit/write evidence in the
     current turn, plus verification when the change is risky.
  3. **Index-first loop** — check `.cache/index/` freshness, then
     `node .claude/ukit/index/query-index.mjs "<term>"`, open the top 1–3 suspects first.
     (These node scripts work unchanged under omp.)
  4. **Safe Patch** — prefer unique current-file anchors over line numbers or stale pasted blocks;
     never silently merge a stale spec; preserve BOM and line endings.
  Keep it short — this text is re-attached every turn, so length is a per-turn tax.
- `templates/.omp/config.yml` **(new)** — see the schema below.

### `config.yml` required content

```yaml
# UNIC gateway model names are LITERAL model names, not aliases, and they ship as the
# installed default. Do NOT substitute sonnet/opus/haiku here. See PLAN.md §3 D15.
#
# Non-UNIC omp provider? A maintainer edits the three cost tiers to the values in
# orchestration.modelTiers[*].claudeModel (.ukit/storage/config.json) — currently
# lite: claude-haiku-4-5, code: claude-sonnet-5, smart: claude-opus-5.
# `vision` STAYS unic-vision: its claudeModel is already unic-vision, because
# unic-code/unic-smart cannot read images on this gateway. claude-sonnet-5 is only
# modelTiers.vision.fallbackModel, used when unicMode is off — never a drop-in here.
modelRoles:
  lite: unic-lite
  code: unic-code
  smart: unic-smart
  vision: unic-vision

tools:
  approvalMode: write
  approval:
    bash: allow
    eval: prompt

bash:
  patterns:
    - match: "git *"
      approval: allow
    - match: "rm -rf *"
      approval: deny
    - match: "*"
      approval: allow

# UKit owns memory; omp's memory subsystem stays off. See PLAN.md §3 D12 —
# enabling it would inject a second, independent memory stream into the same
# context window that auto-compact exists to protect. Do not "fix" this to local.
memory:
  backend: off

# Auto-compact must trigger BEFORE context-hardcap-gate.sh starts blocking tool
# calls (compact.hardCapTokens, default 220000). Mirrors the Claude Code value
# env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = 180000 in templates/.claude/settings.json.
# TODO(verify): the omp key name below is UNVERIFIED — omp is not installed on the
# planning machine and no omp schema is vendored in this repo. If it is wrong, omp
# ignores the unknown key and the session simply compacts later, with
# context-hardcap-gate.sh + hardCapGraceCalls still acting as the backstop.
# Degrades to "later, harder compact", never to "no gate". See PLAN.md §3 D13.
compact:
  autoCompactWindow: 180000   # TODO(verify) key name against a real omp install
```

The `bash.patterns` list above is the shape, not the final policy. Derive the real deny list from
`templates/.claude/hooks/block-dangerous.sh` and encode each dangerous command family as a `deny`
entry **above** the trailing `- match: "*"` allow.

Verified semantics that constrain the ordering:

- `deny`/`prompt` fire on the whole command **or on any compound segment** — so a `deny` entry still
  catches `foo && rm -rf /`.
- `allow` must match the **entire** command and **never** applies to a compound line — so the
  trailing `"*"` allow is a genuine catch-all only for single-segment commands, and compound commands
  fall through to `approvalMode`. Say so in a comment; a maintainer who assumes `"*"` allows
  everything will be surprised.
- `bash.patterns` does **not** cover the `eval` tool. That is why `tools.approval.eval: prompt` is
  mandatory here, and why TASK-004's bridge separately maps `eval` → `Bash`.

### `modelRoles` — two modes, one shipped default (PLAN.md §3 D15)

The user's constraint is that UNIC naming survives the omp port: where a UNIC gateway config is in
force, roles resolve to the literal `unic-lite`/`unic-code`/`unic-smart`/`unic-vision`, never to
vendor names.

| mode | `lite` | `code` | `smart` | `vision` |
|---|---|---|---|---|
| **UNIC (shipped default)** | `unic-lite` | `unic-code` | `unic-smart` | `unic-vision` |
| non-UNIC (documented, manual) | `claude-haiku-4-5` | `claude-sonnet-5` | `claude-opus-5` | **`unic-vision`** (unchanged) |

- **Which mode ships:** UNIC, statically. omp's `config.yml` cannot express a conditional mapping and
  you must **not** invent YAML syntax for one.
- **How the other is selected:** by a maintainer editing the file, guided by the comment block above
  and one line in `RULES.md`. It is **not** auto-detected this cycle. The designed alternative
  (install-time rendering from a real gateway probe) is specified in PLAN.md Known gaps and
  deliberately deferred — `src/context/detectProviders.js` is currently a stub that hardcodes
  `supported: true`, so rendering from `{{ providers.unic }}` would be a constant, not a decision.
- **Non-UNIC values come from `orchestration.modelTiers[*].claudeModel`** — read them, do not invent
  them, and do not restate them anywhere except the comment in this one file.
- **`vision` is the trap.** Its `claudeModel` is *already* `unic-vision`, because `unic-code` and
  `unic-smart` physically cannot read images on this gateway. `claude-sonnet-5` appears only as
  `modelTiers.vision.fallbackModel` (used when `unicMode` is off) and is **never** a drop-in
  replacement in `modelRoles`.

Do not write a literal `{{` anywhere in `templates/.omp/config.yml`: every non-binary template is run
through `renderTemplateString()` on install (`src/core/buildPlan.js:206`) with no opt-out.

Document in `RULES.md` (one line) that a maintainer on a different omp provider must edit the three
cost-tier values — and that `vision` is not one of them.

**`memory.backend: off` is a deliberate decision, not an omission** (PLAN.md §3 D12). omp's memory
subsystem (`off | local | hindsight | mnemopi`) is entirely separate from UKit's `.ukit/storage/memory/`,
which is already reinjected by `reinject-context.sh`. Two memory systems writing into one window have
no shared eviction policy and no shared relevance model, so enabling omp's would spend exactly the
budget auto-compact is protecting. The comment in `config.yml` must say this, so a future reader does
not "enable it for parity".

**The auto-compact window key is `TODO(verify)`** (PLAN.md §3 D13). Do **not** silently drop the
`TODO(verify)` marker, and do **not** substitute a key name you have not confirmed against a real omp
build. If you can verify the correct key during implementation, fix the name and remove the marker in
the same edit, noting the source in `## Discussion`. The value must remain strictly below
`compact.hardCapTokens` (default `220000`, see `_help.compact.hardCapTokens` in
`.ukit/storage/config.json`); `180000` mirrors the Claude Code number rather than inventing one.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `config.yml parses and defines all four model roles` | `YAML.parse()` of the file yields `modelRoles` with exactly the keys `lite`,`code`,`smart`,`vision` mapping to `unic-lite`,`unic-code`,`unic-smart`,`unic-vision` | repo file |
| 2 | unit (happy) | `RULES.md carries the four sticky rules` | file contains all four of: `Execution Contract`, a "never claim done after read-only" sentence, `query-index.mjs`, `Safe Patch` | repo file |
| 3 | edge — **shadowing / content identity** | `.omp/AGENTS.md imports rather than duplicates root AGENTS.md` | file contains the literal `@../AGENTS.md`; file has fewer than 40 lines; the file and root `AGENTS.md` share no common substring of 200+ characters | `templates/AGENTS.md` |
| 4 | edge — **uncovered tool surface** | `eval has an explicit approval entry` | `tools.approval.eval` is present and is one of `prompt`/`deny` (never `allow`), because `bash.patterns` does not cover `eval` | repo file |
| 5 | edge — **rule ordering / precedence** | `every deny pattern precedes the catch-all allow` | the index of the trailing `{match: '*', approval: 'allow'}` entry in `bash.patterns` is greater than the index of every entry whose `approval` is `deny` or `prompt`; and at least one `deny` entry exists | repo file |
| 6 | edge — **cross-file alias contract** | `config roles cover every role referenced by the ported agents` | the set of `@role` values referenced in `templates/.omp/agents/*.md` frontmatter is a subset of `Object.keys(modelRoles)`; the test **skips with an explicit message** if `templates/.omp/agents/` does not yet exist, so it never couples this task's wave to TASK-002 | repo files |
| 7 | edge — **vision is not a cost tier** | `vision role is not inserted into the tier order` | `modelRoles.vision === 'unic-vision'`; neither `RULES.md` nor `config.yml` lists `vision` inside a lite/code/smart escalation sequence | repo files |
| 8 | unit (happy) | `omp memory backend is explicitly off` | parsed YAML has `memory.backend` present and strictly equal to the string `'off'` (or boolean `false` — assert on `String(v) === 'off' \|\| v === false`), and the raw file text contains a comment mentioning `D12` or `.ukit/storage/memory` so the rationale travels with the key | repo file |
| 9 | edge — **ordering invariant across two files** | `auto-compact window is strictly below the hard cap` | the numeric auto-compact-window value in `config.yml` is `< ` the `compact.hardCapTokens` value read from `.ukit/storage/config.json` (currently `220000`); the test reads both files rather than hardcoding either number, so raising one without the other FAILS | `templates/.omp/config.yml`, `.ukit/storage/config.json` |
| 10 | edge — **unverified marker must survive** | `TODO(verify) marker accompanies the unverified compact key` | if the raw text of `config.yml` contains an auto-compact-window key, the same file contains the literal `TODO(verify)` within 6 lines of it **and** a comment naming the fallback (`context-hardcap-gate` or `hardCapGraceCalls`); a key with no marker and no fallback note FAILS | repo file |
| 11 | edge — **vendor-name substitution** | `modelRoles ships UNIC names, never vendor names` | all four `modelRoles` values match `/^unic-(lite\|code\|smart\|vision)$/`; the parsed `modelRoles` contains none of `sonnet`, `opus`, `haiku`, `claude-sonnet-5`, `claude-opus-5`, `claude-haiku-4-5` as a **value**; `modelRoles.vision === 'unic-vision'` specifically (a `claude-sonnet-5` there FAILS even though it is the documented `fallbackModel`) | repo file |
| 12 | edge — **documented-alternative integrity** | `non-UNIC values match orchestration.modelTiers, not invented ones` | every vendor model name appearing in `config.yml` **comments** is a value found in `orchestration.modelTiers[*].claudeModel` or `modelTiers.vision.fallbackModel` read from `.ukit/storage/config.json` — a comment naming e.g. `claude-sonnet-4` FAILS; and the file contains no literal `{{` | `templates/.omp/config.yml`, `.ukit/storage/config.json` |

## Test Files

- `tests/consistency/ompContextLayer.test.js` **(new)** — all 12 cases. Use the `yaml` package
  (`import YAML from 'yaml'`) which is already a runtime dependency; add nothing new.

## Verification Commands

```bash
yarn test tests/consistency/ompContextLayer.test.js
node -e "import('yaml').then(async ({default:Y})=>{const fs=await import('node:fs');console.log(JSON.stringify(Y.parse(fs.readFileSync('templates/.omp/config.yml','utf8')),null,2))})"
```

Test selection: targets are all new `templates/.omp/**` files. `.cache/index/tests-map.json` has no
entry for them (step 1 empty) and `RULES.md` §Test selection's path conventions cover
`templates/.claude/**` only (step 2 empty), so this task creates its own dedicated spec rather than
falling back to `yarn test:release-core`.

## Acceptance Criteria

- [ ] All 12 test cases PASS.
- [ ] `templates/.omp/config.yml` parses as valid YAML and matches the verified omp schema
      (`modelRoles`, `tools.approvalMode`, `tools.approval.<tool>`, `bash.patterns[].match/.approval`).
- [ ] `templates/.omp/AGENTS.md` is a thin `@../AGENTS.md` import — root `AGENTS.md` is not
      duplicated anywhere under `templates/.omp/`.
- [ ] `templates/.omp/RULES.md` is short enough to be re-attached every turn (soft ceiling: 80 lines)
      and states the non-UNIC-provider caveat for `modelRoles`.
- [ ] Every `deny`/`prompt` bash pattern is derived from `templates/.claude/hooks/block-dangerous.sh`
      rather than invented; the comment in `config.yml` records the `allow`-does-not-apply-to-compound
      caveat.
- [ ] `modelRoles` ships the four `unic-*` names; no vendor model name appears as a `modelRoles`
      **value**; `vision` is `unic-vision` and is not listed among the values a non-UNIC maintainer
      should edit.
- [ ] The non-UNIC values named in comments/`RULES.md` are read from
      `orchestration.modelTiers[*].claudeModel`, not invented, and no literal `{{` appears in the file.
- [ ] `memory.backend` is `off` and the adjacent comment records the D12 rationale (UKit's
      `.ukit/storage/memory/` is the single source of truth).
- [ ] The auto-compact-window value is strictly below `compact.hardCapTokens` from
      `.ukit/storage/config.json`, and — unless the key name was verified against a real omp build —
      carries a `TODO(verify)` marker plus a comment naming the `context-hardcap-gate` fallback.
- [ ] No file outside `templates/.omp/` and `tests/consistency/ompContextLayer.test.js` was modified.
      In particular this task does **not** edit `.ukit/storage/config.json` — it only reads it
      (TASK-007 owns that file).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes:
  - `templates/AGENTS.md` (read-only, for the "no duplication" assertion).
  - `templates/.claude/hooks/block-dangerous.sh` (read-only, to derive the deny list).
  - `.ukit/storage/config.json` (**read-only**, for `compact.hardCapTokens` in test case 9 and
    `orchestration.modelTiers` in test case 12). This file is TASK-007's to write; TASK-003 must not
    modify it. Reading it creates no wave dependency.
  - `templates/.claude/settings.json` (read-only, for the `CLAUDE_CODE_AUTO_COMPACT_WINDOW: 180000`
    reference value).
- Produces:
  - `templates/.omp/config.yml` defining the role aliases **`lite`, `code`, `smart`, `vision`** —
    TASK-002's agent frontmatter references these as `"@lite"`, `"@code"`, `"@smart"`, `"@vision"`.
    These four literal names are the cross-task contract; do not rename them.
  - `templates/.omp/AGENTS.md`, `templates/.omp/RULES.md` — TASK-006 adds one manifest item each
    (`multi-omp-agents-md`, `multi-omp-rules`, `multi-omp-config`).

---

## Discussion

### 2026-08-22 · planner · claude-opus-5

→ @executor: the shadowing trap is the one that will bite silently. `.omp/AGENTS.md` is a **native**
context source at priority 100 and root `AGENTS.md` is agents-md at priority 10; discovery dedups by
capability key and first wins. So the moment `.omp/AGENTS.md` contains real content, root `AGENTS.md`
stops being loaded on omp entirely — and nothing fails, it just quietly drifts until someone notices
omp behaving differently. Hence the thin import, and hence case 3's 200-character-substring check,
which is there to catch a future "helpful" inlining.

The `bash.patterns` asymmetry is worth reading twice before writing the file: `deny` and `prompt`
match the whole command *or any compound segment*, but `allow` only matches an entire, non-compound
command. That means a trailing `- match: "*" / approval: allow` is not the escape hatch it looks
like, and — more importantly — a `deny` written below it still fires. Ordering still matters for
readability and for `prompt`, so case 5 enforces it.

I did not specify the exact deny list because `block-dangerous.sh` is the authority and I did not
want to hand you a second, drifting copy of it. Read it and translate. If a construct in that script
has no `bash.patterns` equivalent (it is a shell script, so it may do things a glob cannot express),
note the gap in `config.yml` as a comment rather than approximating it — TASK-004's bridge runs the
real script anyway, so `bash.patterns` is defence in depth, not the only line.

### 2026-08-22 · planner · claude-opus-5 (auto-compact amendment)

→ @executor: two keys were added to `config.yml` after the first draft, and both are more subtle than
they look.

`memory.backend: off` is a *decision*, not a default I forgot to change (PLAN.md §3 D12). The
tempting move is "omp has memory, UKit has memory, turn it on for parity". That is wrong: they are
two independent injectors with no shared eviction policy, both writing into the window auto-compact
is trying to protect. Keep it `off` and keep the comment — the comment is the only thing standing
between this decision and a future reviewer's "helpful" fix.

The auto-compact window is the one place in this task where I could not verify a fact. omp is not
installed here and no omp schema is vendored, so I do not know the real key name. I deliberately did
**not** guess silently: the `TODO(verify)` marker plus the fallback comment mean the worst case is a
session that compacts later and gets caught by `context-hardcap-gate.sh` — not one that wedges. If
you can check the key against a real omp build, do it and delete the marker in the same edit; note
where you confirmed it here. If you cannot, leave the marker exactly as written. Test case 10 exists
specifically to stop the marker being tidied away by someone who assumes it was scaffolding.

Test case 9 reads `hardCapTokens` from `.ukit/storage/config.json` instead of hardcoding `220000` on
purpose. TASK-007 may touch that file in wave 2; a hardcoded number would silently stop testing the
invariant the moment someone tunes the cap. Read both files, compare, fail on `>=`.

### 2026-08-22 · planner · claude-opus-5 (UNIC-naming amendment)

→ @executor: `modelRoles` now has an explicit two-mode spec, and I want to be blunt about which half
is dangerous.

`vision` is not a cost tier and its non-UNIC value is **not** `claude-sonnet-5`. Look at
`orchestration.modelTiers.vision` in `.ukit/storage/config.json`: its `claudeModel` is *already*
`unic-vision`, and `claude-sonnet-5` sits in a separate `fallbackModel` key with a note attached. The
reason is in CLAUDE.md — `unic-code`/`unic-smart` cannot read images on this gateway. So when you
write the "non-UNIC maintainers edit these" comment, list **three** values, not four. Case 11 fails
the build if `modelRoles.vision` is anything but `unic-vision`, and that is deliberate even though a
sonnet there would look reasonable to a reviewer skimming the diff.

The failure this prevents is silent and bad: swap `@vision` to a non-vision model and the analyst
still runs, still writes a receipt, and `vision-gate.sh` still unblocks the edit — except the
"analysis" is a guess about an image nobody looked at. Nothing errors. Compare that with the opposite
mistake (UNIC names on a non-UNIC box): the model simply does not resolve and omp says so out loud.
That asymmetry is why UNIC is the shipped default, and it is worth keeping in mind if you are tempted
to make the file "safer" for non-UNIC users.

I also want to flag what I did **not** do, so you do not go looking for it. The obvious design is to
render this file at install time from `{{ providers.unic }}` — that variable exists
(`src/render/buildVariables.js:43`) and every non-binary template is rendered unconditionally
(`src/core/buildPlan.js:206`), so the machinery is right there. I checked the source of the variable:
`src/context/detectProviders.js` is a stub that returns `{ unic: { supported: true } }` and never
reads its argument. It detects nothing. Rendering from it would produce a hardcoded `true` on every
machine while *looking* like gateway-aware configuration, which is worse than an honest static
default. PLAN.md Known gaps records the real fix for a later cycle.

---

## Executor Report
EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT (first run of `yarn test tests/consistency/ompContextLayer.test.js`, before any
`templates/.omp/**` files existed):
```
 RUN  v2.1.9 /Users/lenk/DATA/WORKING/AI PROJECT/UKit/.worktrees/task-003

 ❯ tests/consistency/ompContextLayer.test.js (12 tests | 11 failed | 1 skipped) 6ms
   ✓ 1. config.yml parses and defines all four model roles (ENOENT — fails as expected)
   [... 10 more ENOENT failures for tests 1-5, 7-12, each: "Error: ENOENT: no such file or
   directory, open '.../templates/.omp/config.yml'" or '.../templates/.omp/RULES.md' or
   '.../templates/.omp/AGENTS.md' ...]
   ↓ 6. cross-file alias contract > config roles cover every role referenced by the ported agents
     [skipped — templates/.omp/agents/ does not exist yet, exactly per spec]

 Test Files  1 failed (1)
      Tests  11 failed | 1 skipped (12)
```
All 11 non-skipped cases failed with `ENOENT` on the not-yet-created `templates/.omp/{config.yml,RULES.md,AGENTS.md}` — the expected RED reason. Test 6 correctly self-skipped (agents dir absent, no TASK-002 coupling).

Note on local test fixture: `.ukit/storage/config.json` is gitignored and was absent in this fresh
worktree (git worktrees do not carry gitignored files). Test cases 9 and 12 need it read-only. Copied
it unmodified from the main tree (`/Users/lenk/DATA/WORKING/AI PROJECT/UKit/.ukit/storage/config.json`)
into this worktree's `.ukit/storage/config.json` — untracked, gitignored, not part of the diff, purely
local runtime state needed to execute the read-only assertions. `templates/ukit/storage/config.json`
(the tracked template copy TASK-007 owns) was not touched.

Implementation: after writing `templates/.omp/AGENTS.md`, `templates/.omp/RULES.md`,
`templates/.omp/config.yml`, one test bug was found and fixed (not the implementation): test 12's
vendor-name regex `/claude-[a-z0-9.-]+/gi` greedily captured a trailing sentence period
(`"claude-opus-5."` instead of `"claude-opus-5"`). Fixed by stripping trailing `[.,;:]+` from each
match before comparing against the allowed set — the config.yml prose was already correct.

Verification Output:
```
$ yarn test tests/consistency/ompContextLayer.test.js
 ✓ tests/consistency/ompContextLayer.test.js (12 tests | 1 skipped) 22ms
 Test Files  1 passed (1)
      Tests  11 passed | 1 skipped (12)

$ node -e "import('yaml').then(async ({default:Y})=>{const fs=await import('node:fs');console.log(JSON.stringify(Y.parse(fs.readFileSync('templates/.omp/config.yml','utf8')),null,2))})"
{
  "modelRoles": { "lite": "unic-lite", "code": "unic-code", "smart": "unic-smart", "vision": "unic-vision" },
  "tools": { "approvalMode": "write", "approval": { "bash": "allow", "eval": "prompt" } },
  "bash": { "patterns": [ 14 deny entries derived from block-dangerous.sh, one blanket "rm -rf *" deny,
    then { "match": "*", "approval": "allow" } last ] },
  "memory": { "backend": "off" },
  "compact": { "autoCompactWindow": 180000 }
}
```
Full parsed JSON matches the schema in the task spec exactly (verified in-session, elided here for length).

Regression check (not in Verification Commands, run as a safety net since a local `.ukit/storage/config.json`
copy was added): `yarn test tests/consistency/configDocsSync.test.js` → 10 passed, no regression.

Status: PASS

Note: `git status --porcelain` shows only `templates/.omp/` (new) and
`tests/consistency/ompContextLayer.test.js` (new) as changes — no file outside the task's scope was
modified, and `.ukit/storage/config.json` / `templates/ukit/storage/config.json` were read-only per
the Interfaces section. The auto-compact-window key name (`compact.autoCompactWindow`) remains
literally unverified against a real omp build; the `TODO(verify)` marker and `context-hardcap-gate`
fallback comment ship exactly as D13 requires. No other issues.

---
