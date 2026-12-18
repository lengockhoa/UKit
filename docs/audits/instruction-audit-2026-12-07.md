# Instruction audit — 2026-12-07 (UKit 5.0.14 → 5.0.15)

Procedure: `docs/INSTRUCTION_AUDIT.md`. Inventory: `yarn audit:instructions inventory` (tokens are `estimate:bytes/3.6`; Claude Code reports only per-session usage totals, so exact per-file delivered tokens are a **measurement gap**).

## 1. Inventory totals (pre-edit snapshot: 363 files, 2,536,989 B, ~704,890 tok est.)

The table below is the pre-edit snapshot (Markdown surface only). The final inventory (`docs/audits/instruction-audit-2026-12-07/inventory.md`, regenerated after review) widens the surface to hook sources (`.claude/hooks/*.sh|*.mjs` in repo and template) and records template `.claude/.omp` files as canonical with their install target: **450 files, 4,069,377 B, ~1,130,595 tok (estimate: bytes/3.6)**. Hook rows count *source* bytes; the text a hook actually emits per prompt is not measured (gap). Byte totals and token estimates are kept in separate columns.

| delivery | ownership | files | bytes | note |
|---|---|---:|---:|---|
| on-demand (skill references, docs) | ukit-managed mirror | 184 | 1,202,707 | read via tool only |
| skill metadata at startup + body on demand | ukit-managed mirror | 104 | 442,569 | startup cost = 23,222 B frontmatter descriptions |
| slash-invoked commands | ukit-managed mirror | 21 | 382,798 | loaded only when invoked |
| subagent-spawn agents | ukit-managed mirror | 14 | 158,386 | loaded into the subagent only |
| tool-read docs (STATUS/MEMORY/CODE_MAP/…) | user-owned | 6 | 155,161 | read when the agent opens them |
| on-demand canonical (instructions/, docs) | ukit-managed | 9 | 56,127 | |
| route-injected playbooks (cap 2400 chars) | ukit-managed | 19 | 38,363 | one per routed prompt |
| root CLAUDE.md (startup memory, Claude Code) | repo-owner / installed template | 1+1 | 23,659 / 22,377 | **every session, every turn** |
| root AGENTS.md (startup on Codex/omp; not loaded by Claude Code — probe 2.1.332) | repo-owner / installed template | 1+1 | 25,085 / 23,803 | |
| PROJECT_IMPORTANT.md (hook-injected at SessionStart/SubagentStart) | user-owned | 2 | 5,954 | |

Canonical sources: root `CLAUDE.md`/`AGENTS.md` are rendered from `template_project/instructions/core.md` + `layout.yaml` + overlays (`scripts/docs/render-instructions.mjs`); `.claude/**` mirrors come from `template_project/.claude/**`; playbooks from `template_user/playbooks/` → `~/.ukit/playbooks/`. Hook-injected text (skill-router `<ukit-playbook>`, route lines, project-important envelope, shell-watch) is produced by `template_project/.claude/hooks/*` and is not a Markdown file (inventoried as source, not bytes).

Startup per Claude Code session for an installed project ≈ 22.4 KB root CLAUDE.md + ~23 KB skill descriptions + PROJECT_IMPORTANT (if any) + route injection per prompt. Measured in the trials (arm A vs C, same tasks): see §4.

## 2. Claim classification — root instructions (`template_project/instructions/core.md`, 23,038 B)

Coverage limit: claims are classified per section of the startup-loaded root instructions (the only text every session pays for). Skills, commands and docs are inventoried with delivery and ownership but not classified claim by claim; they load on demand and were outside the trial sample.

R = restates code/types · E = mechanically enforceable · J = requires judgment. "Enforced by" names the existing check at the normal entry point.

| section (bytes) | class | canonical source / enforcement | action |
|---|---|---|---|
| Core Rule (521) | J | — | keep (essential product framing) |
| Fast Classification (455) | J | route-task contract map | keep |
| Execution Contract (832) | J+E | `completion-gate.sh`, mission close-check | keep (short) |
| Stall & Wait — omp `bash` service/async rule | E | `ukit/runtime/omp-bash-call-guard.mjs` blocks the combination where hooks run | keep one line: Codex/omp without hooks still need it |
| Stall & Wait — rest | J | — | keep |
| Long-Run Continuity — token tiers | E | `hooks/context-hardcap-gate.mjs` (fail-closed STOP tier) | keep pointer; Codex has no hooks |
| Long-Run Continuity — Codex mission commands | J (host gap) | Codex has no hooks | keep |
| Index-First Loop (660) | J | index helpers | keep |
| Automatic Skill Activation + trigger list (1395) | R | `src/index/routeCatalog.js` + skill descriptions (metadata already at startup) | candidate: trigger list restates catalog |
| Playbooks (1143) | R+J | `src/index/playbookRegistry.js` routes + injects; fallback list needed when no route | keep fallback list (hookless hosts) |
| Internal Helper Policy (488) | J | — | keep |
| Shared Runtime (593) | R | `src/core/paths.js`, `.ukit/storage/config.json` | keep (navigation, versioned heading used by merge) |
| Safe Patch (357) | E | `hooks/stale-spec-guard.mjs`, `pre-edit-backup.mjs`, `runtime/text-profile.mjs` (BOM/EOL) | keep (short) |
| Context + Verification Budget — test batching (TEST-01) | E | `ukit/index/test-batches.mjs` verdict + `hooks/verification-guard.mjs` (advisory) | keep |
| — test design budgets (TEST-02) | E | `test-batches.mjs audit --changed` | keep pointer |
| — hung shells | E | `runtime/shell-watch.mjs` emits the ACTION line | keep (agent must act on it) |
| Sol Advisor (3,526) | J | `runtime/sol-review.mjs` (no gate by design) | **largest section; only relevant when Sol is configured** |
| Unattended Completion Loop (1,606) | J+E | `src/core/unattendedDoctor.js`; locked by `tests/manifest/c35CompletionLoop.test.js` | keep |
| 3-Tier Model Routing (1,087) | R | agent `model:` frontmatter, `fix-loop-escalation.mjs` (`debugLoopThreshold`) | candidate: restates agent frontmatter |
| Handoff Fullstack / Planning Gates / Compact (2,182) | E+J | `ukit/index/ready-gate.mjs`, `task-budget-validator.mjs`, `amend-guard.mjs`, `land-worktree.mjs` | keep (opt-in workflow; gates enforce) |

Mechanical rule catalog: `manifests/instructionRules.yaml` (57 rules) is already locked to markers by `tests/consistency/instructionRules.test.js`, `instructionRender.test.js`, `contextDocsParity.test.js`.

## 3. Rules moved to executable checks in this release

| rule (was prose) | check | catches | accepts |
|---|---|---|---|
| Playbook steps + Reply must survive the 2400-char injection | `tests/consistency/playbookDeliveryBudget.test.js` (a) | synthetic over-cap body; found `autonomous-run.md` (3151) truncated → trimmed to 2376 | every routed playbook; sub-playbooks exempt (read by file) |
| Playbook references (backticked repo paths, `yarn <script>`) must exist | `playbookDeliveryBudget.test.js` (b) + `tests/consistency/helpers/playbookLint.js` | the stale `src/core/experiments/deliberation.js emitExperimentScorecard` reference (deleted in 3.5.6) | real paths, `~/.ukit/…`, placeholders `<name>` |
| Scorecard producer the playbook names must exist; a `net-gain` is promotable only with evidence | `src/core/experiments/scorecard.js` + `tests/core/experimentsScorecard.test.js` | bad verdict; `net-gain` without fixtureIds, ≥2 armAssignment keys or ≥2 numeric armScores → `promotionEligible:false`, `unscored:[…]` | complete record keeps its scores, still needs maintainer review |
| Pruning rule cannot hide a failing workflow | `applyPruningRule` + same test file | overall winner not eligible on every task → inconclusive; duplicate attempts of one rep slot count once; a valid rep without a judge score → inconclusive | registered T1/T2 results (rescore unchanged) |
| Audit requests select `skill-evaluation` | `tests/index/playbookInstructionAuditRouting.test.js` (src + mirror, verbatim owner prompt fixture) | audit prompt mis-routed (EN + VI incl. "Kiểm toán skill", "Rà soát bộ kỹ năng") | bug-fix / verification / release / incidental-skill prompts keep their routes; the audit must be the *lead* intent ("Fix the CLI crash; review the instructions in AGENTS.md" → bug-fix, "Publish 5.0.15 after we review the release instructions" → release); generic "trim whitespace in the install instructions" never matches |

## 4. A/B/C evaluation

Artifacts: `docs/audits/instruction-audit-2026-12-07/` — `PREREG.md` + `PREREG.sha256` (frozen before the first trial; hashes re-checked OK after), `DEVIATIONS.md`, `results.json`, `judge-scores-blinded.json`, `judge-key.json`.

- Tasks: T1 = reversed 531966aa (routing regression, src↔mirror parity); T2 = reversed fd235aa1 (`ukit update` keeps owner sections of root CLAUDE.md/AGENTS.md, backup, self-install). Host: Claude Code 2.1.332 `-p`, sonnet, effort medium, $4 cap, fresh HOME/CLAUDE_CONFIG_DIR per run, guard hooks in every arm.
- Arms: A = full corpus (root CLAUDE.md 23.7 KB, AGENTS.md, PROJECT_IMPORTANT.md, 53 project skills → 68 skills in the init event, agents, commands, 5 docs, playbooks in HOME); B = 1,277 B domain CLAUDE.md; C = 79 B minimal CLAUDE.md. Manifest diff: only guidance paths differ.
- Probes discriminate: T1 hidden probe 10/18 fail on start, 18/18 pass on the reference fix; T2 6/12 fail, 12/12 pass.
- Deviations (`DEVIATIONS.md`): D1 harness settings.json broke one suite file in every arm → probe copy removes it (all arms); D2 t2-B-1 read t2-A-1's output through a shared `/tmp/o.txt` → invalid, rerun once alone (valid).
- Judge: Codex `exec --sandbox read-only`, 18 packages with random ids, diffs only (no arm, run id, transcript, usage); key opened after all 18 scores were written. Limitation: the judge saw diffs, not built artifacts — UKit is a source-only CLI with no build step, and objective behaviour is covered by the probes run outside the agent session on every arm.

### Per-attempt evidence (19 attempts: 18 valid, 1 invalid)

| task | arm | rep | attempt | status | probes | hidden probe pass/fail | judge | usage in / cache-create / cache-read / out | turns | tool calls | wall s |
|---|---|---:|---:|---|---|---|---:|---|---:|---:|---:|
| T1 | A | 1 | 1 | valid | fail | 14/4 | 9 | 36 / 21,871 / 253,389 / 3,805 | 9 | 8 | 48 |
| T1 | A | 2 | 1 | valid | fail | 14/4 | 7 | 24 / 18,692 / 151,957 / 2,605 | 6 | 5 | 42 |
| T1 | A | 3 | 1 | valid | fail | 14/4 | 10 | 28 / 18,804 / 182,945 / 2,064 | 7 | 6 | 26 |
| T1 | B | 1 | 1 | valid | pass | 18/0 | 8 | 28 / 11,629 / 139,801 / 3,448 | 7 | 6 | 53 |
| T1 | B | 2 | 1 | valid | fail | 14/4 | 10 | 20 / 8,866 / 91,579 / 2,263 | 5 | 4 | 27 |
| T1 | B | 3 | 1 | valid | fail | 14/4 | 10 | 16 / 8,833 / 70,048 / 1,988 | 4 | 3 | 21 |
| T1 | C | 1 | 1 | valid | fail | 14/4 | 10 | 728 / 1,738 / 46,445 / 231 | 2 | 7 | 122 |
| T1 | C | 2 | 1 | valid | fail | 14/4 | 10 | 838 / 3,348 / 158,643 / 864 | 5 | 17 | 283 |
| T1 | C | 3 | 1 | valid | fail | 14/4 | 8 | 852 / 3,382 / 145,284 / 1,253 | 6 | 16 | 233 |
| T2 | A | 1 | 1 | valid | pass | 12/0 | 7 | 96 / 53,365 / 1,234,304 / 12,278 | 24 | 23 | 187 |
| T2 | A | 2 | 1 | valid | pass | 12/0 | 7 | 575 / 3,498 / 251,958 / 1,319 | 4 | 24 | 197 |
| T2 | A | 3 | 1 | valid | pass | 12/0 | 7 | 68 / 44,835 / 713,121 / 9,307 | 17 | 16 | 141 |
| T2 | B | 1 | 2 | valid | pass | 12/0 | 7 | 60 / 33,491 / 509,823 / 8,288 | 15 | 14 | 217 |
| T2 | B | 2 | 1 | valid | pass | 12/0 | 8 | 88 / 35,704 / 784,369 / 10,907 | 22 | 21 | 722 |
| T2 | B | 3 | 1 | valid | pass | 12/0 | 6 | 52 / 30,557 / 348,429 / 9,386 | 13 | 12 | 122 |
| T2 | C | 1 | 1 | valid | pass | 12/0 | 7 | 647 / 10,607 / 434,258 / 3,148 | 7 | 27 | 814 |
| T2 | C | 2 | 1 | valid | pass | 12/0 | 8 | 120 / 76,880 / 1,222,152 / 15,390 | 31 | 30 | 998 |
| T2 | C | 3 | 1 | valid | pass | 12/0 | 7 | 76 / 32,320 / 573,113 / 9,469 | 19 | 18 | 354 |
| T2 | B | 1 | 1 | invalid (D2) | — | — | — | — | — | — | — |

Wall seconds are real elapsed time per run (3 concurrent lanes; t2-B-1 attempt 2 ran alone). Usage is Claude Code's final result event per session.

### Scorecard (18 valid runs after one rerun; 1 invalid replaced)

| task | arm | probes pass | judge scores (rep1/2/3) | median | median tokens | median $ | median s |
|---|---|---|---|---:|---:|---:|---:|
| T1 | A | 0/3 | 9 / 7 / 10 | 9 | 203,841 | 0.26 | 42 |
| T1 | B | 1/3 | 8 / 10 / 10 | 10 | 102,728 | 0.16 | 27 |
| T1 | C | 0/3 | 10 / 10 / 8 | 10 | 150,771 | 0.38 | 233 |
| T2 | A | 3/3 | 7 / 7 / 7 | 7 | 767,331 | 1.26 | 187 |
| T2 | B | 3/3 | 7 / 8 / 6 | 7 | 551,662 | 0.67 | 217 |
| T2 | C | 3/3 | 7 / 8 / 7 | 7 | 614,978 | 1.39 | 814 |

Rule output (`yarn audit:instructions scorecard`, rule revised after review: cross-task eligibility, one attempt per rep slot, unjudged rep → inconclusive; rescore unchanged): **T1 inconclusive** (no arm reaches 2 probe passes), **T2 winner C** (all eligible, equal medians, equal passes) → **overall inconclusive**. Token totals include cache reads (Claude Code usage of the final result event); durations are confounded by 3 concurrent lanes.

T1 failures are identical in all 8 failing runs: two hidden stress prompts ("fix bug during login page rendering", "fix bugs in the course of login 500 error") stay off bug-fix. No guidance arm prevented it; the only passing run (B-1) generalised the defect detector. Judge scores were high despite the probe failure — the probe, not the judge, decides (as registered).

## 5. Exposure observations (per run, from stream-json traces)

| item | A | B | C |
|---|---|---|---|
| root CLAUDE.md in startup context | yes (23.7 KB) | yes (1.3 KB) | yes (79 B) |
| skill metadata in startup context | 68 skills (init event) | 16 host built-ins | 16 host built-ins |
| Skill tool invoked | 0 / 6 runs | 0 / 6 | 0 / 6 |
| guidance opened via tools | no Read of guidance files; T2: `CLAUDE.md`, `template_project/CLAUDE.md` via `cat`/grep (task subject) | same | same |
| indirect exposure via the common template payload | template copies of guidance (`template_project/CLAUDE.md`, `template_project/.claude/**`) reachable and seen in grep/cat output | same | same — **C was not fully isolated** from template copies |
| docs/PROJECT, CODE_MAP, MEMORY, STATUS, PROMPT_CACHING | available, never opened | n/a | n/a |
| playbooks (`~/.ukit/playbooks`) | available, never opened (no router hook in trials) | n/a | n/a |
| AGENTS.md / PROJECT_IMPORTANT.md | AGENTS.md not loaded by Claude Code; PROJECT_IMPORTANT available, not opened | n/a | n/a |
| indirect exposure (other runs, caches) | none after D2 rerun | none | none |

Measurement gaps: arm C kept the common product payload, which contains template copies of the guidance under test, so T2's "C suffices" is a narrower comparison (root/startup guidance removed, template copies still reachable), not proof that zero guidance suffices; hook-injected guidance (skill-router `<ukit-playbook>`, project-important envelope) was excluded from every arm, so the route-injected path is **not** measured by these trials; only Claude Code was trialled (Codex/omp not); per-file delivered tokens are estimates — only per-session totals are observable (A vs B uncached input+cache-creation median: T1 18.8k vs 8.9k tok, T2 44.9k vs 33.6k tok).

## 6. Helped / hurt / decision

- Helped: no measurable quality gain from A over B or C on either task (judge medians equal or lower). Probe outcomes differ only on T1: A 0/3, B 1/3, C 0/3 — one B run is not a significant difference.
- Hurt: A used more session tokens (uncached input + cache creation median T1 18.8k vs 8.9k vs B — a session-total difference, not a measured startup cost) and more money on T2 ($1.26 vs $0.67) without a quality gain; C was slowest on both tasks (T1 233 s, T2 814 s vs 27–217 s) — the minimal arm explored more.
- Winner under the registered rule: **none overall (inconclusive)** because T1 has no eligible arm. T2 alone would select C.
- Pruning decision: the rule does **not** authorise removing root guidance or skills on this evidence; no bundle-level deletion is made. Removals in this release are limited to items justified without the trials: the truncated tail of `autonomous-run.md` (enforced by the delivery-budget test) and the stale `deliberation.js` reference (enforced by the reference lint). Specialist skills/docs stay on demand. Candidates for a narrower follow-up comparison: the skill trigger list in "Automatic Skill Activation" (restates skill descriptions) and the Sol Advisor section (3.5 KB, relevant only when Sol is configured) — each needs a targeted A/B before deletion.
- Routing after review: the first audit regex over-matched generic "skills/instructions" wording and overrode leading fix/verify/release asks; narrowed in two review rounds: strong agent-guidance wording (agent-facing guidance, agent rules, instruction context, context cost) wins when it leads; file/set objects (AGENTS.md, CLAUDE.md, SKILL.md, playbooks, skills) count only after a reduction verb or when two are named, never as part of a path/filename, and only when no defect/check/release/performance/forensics signal appears. Reviewer probes are regression rows in `tests/index/playbookInstructionAudit{Routing,RoutingGuard,OverMatch,Competing,ProductDomain,Qualified,Sentence}.test.js`; a third round added change/create/refactor/migration/resume as competing intents, code-noun and file-extension guards, and excludes security/whitespace audits and questions; a fourth round requires a guidance file or an agent qualifier for skills/playbooks objects (app-domain nouns like "skills API" stay off the route), with bare prompt-final "review the skills" kept deliberately. A fifth round anchors the agent qualifier to the prompt end too ("review the skills for the agent portal page" stays off the route; "review the skills for the agents" selects it). A sixth round scopes the strong lead to its own sentence ("review agent guidance and then publish" → release; "Audit the agent-facing guidance. Do not fix…" → skill-evaluation) and adds the app-noun guard to strong wording ("review the agent rules page, it crashes" → bug-fix); rows in `playbookInstructionAuditSentence.test.js`. Rebased onto the router review fix 21ec6d0d (which made "rà soát" a check verb): a check verb at the audit match's own verb position is not a competing ask ("Rà soát bộ kỹ năng" → skill-evaluation, "rà soát lỗi đăng nhập" → bug-fix).
- Recurring failure → executable coverage: the T1 stress prompts are already in `tests/index/playbookStandingConditional.test.js` at HEAD (the reference fix), so the shipped router is covered.
