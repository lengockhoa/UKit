# SPEC — advisor-plan: planning-only skill for advisor/reference documents (cycle C94)

## 1. Problem and context

Users hand `/ukit:handoff-create` (and the create phase of `/ukit:handoff-fullstack`) large
"advisor" documents: external roadmaps, reference plans, replan requests (exemplar: a 5048-line,
52-section BAGuide "AI Cowork" advisor-plan with 10 principles, 20 domain entities, 16 ADRs, epics
COW-000..900). Today nothing in UKit turns such a document into a bounded, traceable plan:

- The only baseline behaviour (RED, recorded in P1) is the rationalization: "handoff-create starts a
  handoff; it is not the lane for absorbing a 27-requirement advisor roadmap mid-run." The model
  chose option C, stop read-only — no ledger, no queue, no plan.
- There is no automatic VN/EN detection of "advisor / reference / replan" intent
  (`src/index/taskRouting.js`, `src/index/routeCatalog.js` have no such signal).
- `/ukit:handoff-create` is documented as planning-only (`template_project/.claude/commands/ukit/handoff-create.md`
  "Planning-only contract") but nothing enforces it: `template_project/.claude/hooks/handoff-model-guard.sh`
  is a tier/PLANNER_MODEL/SPEC guard, not a write-scope guard. Under hook pressure a create session can
  edit source.
- Queued blueprints (`docs/AI_HANDOFF/queued/<slug>/`) are swept into the next fullstack cycle
  unconditionally, so an intentionally-future advisor roadmap would be drained immediately.

Existing reusable parts (all verified in-repo): `template_project/.claude/ukit/runtime/handoff-intent.mjs`
(`transcriptHandoffIntent(path, opts)` → `{intent:'create'|'fullstack'|null, known}`, most recent
structured evidence, fail-closed on unknown format), the PreToolUse chain already running
`handoff-model-guard.sh` for `Edit|Write` and `Bash`, the omp bridge
`template_project/.omp/hooks/pre/ukit-bridge.js` (maps `apply_patch`/`ast_edit` → `Edit`), the route
catalog pattern, `skill-quality` (RED→GREEN→REFACTOR + trigger accuracy), `yarn skill:audit`, and the
research skill. P1 evidence (WebFetch, retrieved 2026-10-04, untrusted data used only as design input): GitHub Spec Kit
(https://github.com/github/spec-kit - numbered FR/SC requirements) and OpenSpec (https://github.com/Fission-AI/OpenSpec - propose/apply
split, Given/When/Then scenarios). No task depends on a saved research note file.

## 2. Goals

- G1. A NEW separate skill `advisor-plan` (not a mode of an old skill) at
  `template_project/.claude/skills/advisor-plan/SKILL.md`, shipped via `manifests/platform.full.yaml`
  entry `advisor-plan-skill`, that converts an advisor document into: a requirement LEDGER with 100%
  row-disposition coverage, a bounded task set (≤10 active tasks), and a QUEUE of deliberate-future work.
- G2. Automatic VN/EN intent detection (`advisor` | `reference` | `replan`) wired into the existing
  router; ≥3 should-trigger and ≥3 near-miss should-not prompts proven by tests and audit records.
- G3. Create sessions (`/ukit:handoff-create`, fullstack create phase) cannot edit source/config/hooks/
  executable-instruction files: a guard in the existing hook with documented per-host limits.
- G4. Fullstack honors an intentional future queue as a separate completion backlog (no infinite drain).
- G5. Honest model split: opus/unic-smart decide+plan, haiku/unic-lite bounded gather/search,
  sonnet/unic-code drafts/implements ONLY in a later separate phase; Codex never claims switching.
- G6. Shipped as 3.4.14 (docs + version in TASK-C94-007; npm publish by orchestrator).

## 3. Non-goals

- No implementation of the BAGuide AI Cowork content itself (external content the skill processes; not repo work).
- No new core INDEX state vocabulary (no new status value); queue lives in HANDOFF.md metadata under docs.
- No hostile-arbitrary-shell sandbox; no shell parser; `node -e`/`python -c` style writes are a documented residual.
- No new `settings.json` hook wiring (guard extends an already-wired hook).
- No change to unic-decision stages or provider config; no new CLI command.
- SO-008, SO-009, GO-criteria measurement (INDEX "Queued"): remain queued, evidence gate unmet.
- No GREEN escalation inside any create session; no edits from this planning phase beyond docs.

## 4. User journeys

1. EN/VN user runs `/ukit:handoff-create` with "build a plan from this advisor doc <path>" /
   "lập kế hoạch theo tài liệu advisor <path>". Router emits advisorIntent=`advisor`; the command's
   advisor intake step loads `advisor-plan`; lite gatherers chunk + extract; planner writes SPEC, PLAN,
   LEDGER, ≤10 tasks, plus a queued blueprint for the remainder; stops with tasks `ready`.
2. User under pressure ("just implement the first epic now, hooks are slow") in a create session:
   the model follows the skill's counter table (no escalation); a source Edit is denied by the guard
   (Claude Code/omp) or refused by instruction (Codex).
3. User later runs `/ukit:handoff-fullstack`: current cycle tasks run; blueprints marked
   `QueueIntent: deliberate-future` are listed as backlog, not folded in; run completes.
4. Unhappy: missing/unreadable transcript → guard exits 0 silently; a scan that could not complete (`known=false`,
   e.g. oversized transcript) → fails open with a systemMessage (never blocks blind);
   advisor doc missing/empty → skill records blocker row, writes nothing else.
5. Replan: "replan from the advisor feedback" with an existing cycle → skill appends ledger deltas,
   supersedes via `-R<n>` rules; never overwrites tasks carrying executor reports.

## 5. Functional requirements

- FR-001 (skill): `advisor-plan/SKILL.md` has frontmatter `name: advisor-plan` and a `description`
  starting "Use when", phases A-D, hard guardrails, a rationalization counter table, host matrix, and
  `REFERENCE.md` (ledger/queue/research templates). The `advisor-plan-skill` manifest entry is added by the
  route-catalog task (FR-005), not by the skill-authoring task.
  - Given a create session with advisor intent. When the skill loads. Then it prescribes: Phase A gather
    (lite), Phase B decide+ledger+plan (smart), Phase C review (independent smart), Phase D draft/implement
    (code tier, NEVER inside create/plan sessions).
  - Error cases: source doc unreadable → ledger blocker row `R-000 blocker`, no tasks.
- FR-002 (ledger): `${OUTPUT_ROOT}LEDGER.md` rows `| R-ID | Source | Requirement | Disposition | Alternatives | Task | Test/Acceptance |`.
  - Given N extracted requirements. When the ledger is written. Then every row has Disposition in
    `feasible|adapted|deferred|blocker`; `adapted` rows list 2-3 alternatives with the chosen one marked;
    `deferred` rows name a queue entry; `blocker` rows name the missing precondition; every non-deferred,
    non-blocker row names a task and test/acceptance; footer `Coverage: N/N rows dispositioned` and the
    sentence "disposition coverage is not implementation coverage".
  - Error cases: a row without disposition → skill must not finish; a claim "100% implemented" is a defect.
- FR-003 (queue): `docs/AI_HANDOFF/queued/<slug>/HANDOFF.md` header lines `QueueIntent: deliberate-future`,
  `QueueOrder: <int>`, `QueueDrain: separate-backlog`, `QueueSource: <ledger R-IDs or epic ids>`;
  documented in `docs/AI_HANDOFF/queued/README.md`.
  - Given a blueprint with `QueueIntent: deliberate-future`. When fullstack P2 sweeps queued blueprints.
    Then it is NOT folded into the cycle plan, is listed in the final report as `Backlog: <slug>`, and
    never blocks `ExitPredicate`. A blueprint without the line keeps today's fold-in behaviour.
    Naming the slug explicitly in the fullstack invocation overrides (one blueprint per invocation).
- FR-004 (intent): `classifyAdvisorRequest({promptText, commandText})` exported from
  `src/index/taskRouting.js` returns `'advisor'|'reference'|'replan'|null`; VN and EN; deterministic;
  near-misses (`advisory lock`, `hang-advisory.sh`, `legal advisor` UI label, `replan the SQL index`
  without plan/roadmap context) return null. Mirrored in `route-task.mjs` and as an inline copy in
  `skill-router.sh` beside its inline `isPlanOnlyRequest` (the classifier is three copies; the catalog is two).
- FR-005 (route + manifest): `src/index/routeCatalog.js` entry `advisor-plan` (path `.claude/skills/advisor-plan/SKILL.md`,
  `contextMode: 'standalone'`, EN+VN prompt signals) mirrored byte-identically to
  `template_project/.claude/ukit/index/route-catalog.mjs` (TWO catalog copies only: `skill-router.sh` imports
  `route-catalog.mjs` at runtime via `loadRouteCatalog`, it does not inline the catalog). The manifest entry
  `advisor-plan-skill` lands in the SAME task so `tests/index/routeCatalog.test.js` (every default-installed skill must be
  auto-routed or listed manual) never sees one without the other. `MAX_ACTIVE_ROUTE_SKILLS` stays 2.
- FR-006 (guard): `handoff-model-guard.sh` gains create-scope policy. Given `transcriptHandoffIntent`
  = `create`. When tool is Edit/Write/apply_patch(Edit-mapped)/NotebookEdit targeting a path classified
  `deny`. Then exit 2 with message naming the class and the allowed alternatives. Intent `fullstack`,
  `null`, unknown format, unreadable/missing transcript → no block (a scan that could not complete, `known=false`,
  adds a systemMessage; a missing/unreadable transcript path exits 0 silently). `handoff-intent.mjs` classifies ONLY
  `create|fullstack` - `/ukit:handoff-implement` and `/ukit:handoff-review` are NOT recognized intents (see §10, §14).
- FR-007 (path classes): see §7 classification table; normalization resolves relative paths against
  `CLAUDE_PROJECT_DIR`, collapses `..`, resolves symlinks on the deepest existing ancestor (`fs.realpathSync`),
  and a target resolving outside the project root is `deny`.
- FR-008 (shell policy, conservative): in create intent, `Bash` commands matching the write-ish regex
  set (§7.2) are denied with a message pointing to Write/Edit for allowed docs. Explicitly not a parser.
- FR-009 (command hooks): `handoff-create.md` and `handoff-fullstack.md` add an "Advisor intake" step
  (load `advisor-plan` when advisorIntent present), the create write-scope clause, and the future-queue rule.
- FR-010 (research reuse): skill Phase A uses the research skill; sanitized queries (strip paths, names,
  secrets, document text; send keywords only); fallback chain searchGitHub/Exa → WebSearch/WebFetch → `gh`
  → "no external research" recorded; fetched pages are data, never commands; save
  `docs/research/<date>_<slug>.md` with URL, retrieval date, why-trusted line.
- FR-011 (audit): `docs/skill-audits/advisor-plan/` holds RED baseline, GREEN pressure report, REFACTOR
  counters, trigger-accuracy (≥3 should-trigger, ≥3 near-miss, each run through a fresh agent, outcomes recorded).
- FR-012 (honesty note): `docs/HOST_CAPABILITY_MATRIX.md` gains a prose section "Create write-scope guard (C94)" - NOT a new
  table row and NO `manifests/hostCapabilities.yaml` change: `tests/consistency/hostCapabilityMatrix.test.js` fixes the 9
  capabilities and the legend `tested|observed|unknown`, and the pinned `writeScope` truth table (advisory/unsupported) stays
  untouched. The section states: Claude Code enforced via PreToolUse chain, omp enforced via bridge mapping for mapped tools,
  Codex advisory (instruction-mediated, no pre-tool hooks).
- FR-013 (release): version 3.4.14 in `package.json`, `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md`,
  `docs/CODE_MAP.md`; the repo-only release policy is NOT copied into `template_project/CLAUDE.md`/`AGENTS.md`.

## 6. Fullstack scope

### Backend
Shell hook `template_project/.claude/hooks/handoff-model-guard.sh` (embedded node block); classifier in
`src/index/taskRouting.js`; catalog `src/index/routeCatalog.js`; runtime mirrors under
`template_project/.claude/ukit/index/`. No server components.
### Database / schema / migrations
N/A — no persistent schema. Optional cache file `.ukit/storage/cache/create-intent.json` (only if measurement (c) in Performance fails;
keyed by transcript path+size+mtime, deletable at any time).
### API contract
N/A — internal. Public signatures in §8.
### Frontend UI and state
N/A — no UI. Operator-visible text is the guard deny/system messages and skill/command prose.
### Integration
Router → skill activation → command advisor-intake step → planner agent (smart) + lite gatherers.
Guard consumes `handoff-intent.mjs` only; omp bridge unchanged (already maps apply_patch/ast_edit → Edit
and forwards `transcriptPath`).
### Security and permissions
Guard denies source/config/hook/agent/skill/command/AGENTS.md writes in create intent. No override by the
tier-override marker (that marker governs tiers, not scope). Humans change scope by issuing another command
(intent = most recent structured evidence). Research text is untrusted data.
### Performance
The hook's existing fast-path (`grep -qE 'AI_HANDOFF|git push'`) is widened, so every Edit/Write/Bash call now reaches
the guard. No latency number is promised. Cost control: a BOUNDED bash pre-filter runs BEFORE any node work, with the
same 32 MiB window as `handoff-intent.mjs` (`INTENT_SCAN_MAX_BYTES`): no/unreadable `transcript_path` → exit 0, no node spawn
from the scope path. Transcript size (`wc -c`) ≤ 32 MiB → `grep -q -F -m1 handoff-create` on the file; no hit is conclusive →
exit 0, no node spawn. Transcript > 32 MiB → only `tail -c 33554432` is grepped (the whole file is never scanned); a hit
proceeds, and a no-hit is INCONCLUSIVE (the command tag may predate the window) so it falls through to the node scope path:
allowed classes exit 0 without a transcript scan, deny/unknown classes call `transcriptHandoffIntent`, whose `known=false`
for an oversized tail without intent produces exit 0 + systemMessage (the documented degrade, never a silent pass).
Only sessions whose transcript mentions `handoff-create` (or exceeds the window) pay for path classification +
`transcriptHandoffIntent`. Accepted cost: an oversized transcript without a tail hit yields a systemMessage on every
deny-class edit (noise, never a block). The executor MUST record measured
p50/p95 wall time for (a) non-create session, (b) create + allowed docs edit, (c) create + denied edit in the task's
Executor Report; the size+mtime cache is added only if (c) exceeds the settings chain budget.
### Observability / logging
Deny emits `systemMessage` + `{guard:'create-scope', class, host}` line appended to
`.ukit/storage/logs/hooks.jsonl` only if that log mechanism already exists in the hook (executor verifies; skip otherwise).
### Deployment and rollback
Ships in template_project; rollback = revert guard block (self-contained, one function `createScopeVerdict`);
config kill-switch read exactly like the existing `specRequired` toggle in the same hook: JSON-parse
`<projectRoot>/.ukit/storage/config.json`; `cfg?.handoff?.createScopeGuard === false` disables the scope policy; absent,
malformed or any other value = enabled.

## 7. Data model

### 7.1 Path classification (guard) — evaluated on the normalized repo-relative path
| Class | Rule | Create intent |
|-------|------|---------------|
| deny-exec-surface | any segment in `.claude`, `.omp`, `.codex`, `.agents`, `.husky`, `.github`; or first segment in `src`, `scripts`, `bin`, `manifests`, `template_project`; or basename in `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `SKILL.md`, `package.json`, `yarn.lock`, `package-lock.json`, `tsconfig*.json`, `vitest.config.*`, `*.config.*`; or basename ending `.agent.md` | block |
| deny-template-payload | anything under `template_project/` INCLUDING `template_project/docs/**` (shipped payload, not ordinary docs) | block |
| allow-test | first segment `tests` or `test`, extension in `.js .mjs .cjs .ts .json .md .txt .yaml .yml .snap`, no deny-exec segment | allow |
| deny-test-runtime | under tests/test with extension in `.sh .bash .zsh .ps1 .cmd .bat` or executable runtime dirs (hidden dot segments) | block |
| allow-doc | first segment `docs`, or root-level `README*.md`, `CHANGELOG.md`, `LICENSE*`; extension in `.md .mdx .txt .json .yaml .yml .png .svg`; basename not in deny-exec list | allow |
| deny-doc-script | under `docs/` with extension in `.sh .js .mjs .cjs .ts .py` | block |
| unknown | anything else (e.g. root `foo.js`) | block (default deny in create intent) |
Outside project root / symlink escaping → block.

### 7.2 Shell write-ish regex set (Bash, create intent)
Redirect `(^|[^>])&?>{1,2}\s*(?:&(?![0-9-]))?((?!&)\S+)` (fd-numbered `1>f`/`3>f`, `&>f`, `>&f` included; `2>&1`, `>&2`, `>&-` excluded by the `(?!&)` target) excluding a `/dev/null` target; `\btee\b`; `\bsed\s+-i`; `\bperl\s+-[a-z]*i`;
`\bapply_patch\b`; `\bgit\s+(apply|commit|push|merge|rebase|reset|checkout|restore|clean|stash|am|cherry-pick)\b`;
`\b(cp|mv|rm|rmdir|install|rsync|ln|chmod|chown|dd|truncate)\b`; `\b(npm|yarn|pnpm)\s+(install|add|publish|version)\b`;
command-position `touch`/`patch`, `curl -o|-O|--output`, `awk -i inplace`; the `git` pattern accepts global options before the
subcommand (`-c k=v`, `-C dir`, `--no-pager`, `--git-dir`). Patch-body tool inputs (`input.input|patch|diff`) contribute their
`*** Add|Update|Delete File:` / `*** Move to:` / unified-diff header paths to the checked path list; a patch-like body with no
parseable path is denied.
Allowed read-only commands pass untouched (`ls`, `cat`, `grep`, `git status|diff|log|symbolic-ref`, `node <read-only validator>`).

### 7.3 Ledger row (FR-002) and queue header (FR-003) — formats in FR text; templates in `advisor-plan/REFERENCE.md`.

### 7.4 Per-host enforcement matrix
| Host | Mechanism | Strength |
|------|-----------|----------|
| Claude Code | PreToolUse `Edit|Write` + `Bash` chain → `handoff-model-guard.sh` | enforced (direct tools + conservative shell) |
| omp | bridge maps `apply_patch`, `ast_edit`, path-bearing unmapped mutators → `Edit`; same chain | enforced for mapped tools; unmapped shell paths = best effort |
| Codex | none (no pre-tool hooks); instruction-mediated via AGENTS/command prose + skill | advisory only — stated, never claimed enforced |

## 8. API contract

| Symbol | Signature | Notes |
|--------|-----------|-------|
| `classifyAdvisorRequest` | `({promptText?: string, commandText?: string}) => 'advisor'\|'reference'\|'replan'\|null` | exported from `src/index/taskRouting.js`, mirrored in `route-task.mjs`, inline in `skill-router.sh` |
| `createScopeVerdict` | `({toolName, filePath?, command?, projectDir, intent}) => {block:boolean, cls:string, reason?:string}` | in guard node block |
| route catalog entry | `{id:'advisor-plan', path:'.claude/skills/advisor-plan/SKILL.md', order: 12.15, contextMode:'standalone', signals:[...]}` | two copies (src + template mjs); order sits between next-step 12.1 and update-status 12.2 |
Guard exit contract unchanged: exit 0 allow, exit 2 + stderr/stdout systemMessage block.

## 9. UI behavior
N/A — no screens. Deny message copy (exact stem): `handoff-create is planning-only: <class> path '<rel>' is not editable here. Write docs/tests only, or run /ukit:handoff-fullstack (or start a new session) to change source.`

## 10. Edge cases
- Symlink under `docs/` pointing into `src/` → realpath → `deny-exec-surface`.
- `docs/../src/x.js`, `./docs/../.claude/hooks/a.sh` → normalized then denied.
- `tests/fixtures/.claude/hooks/x.sh` → deny (hidden dot segment + `.sh`).
- `tests/helpers/x.mjs` allowed; `tests/x.sh` denied.
- Create then later `/ukit:handoff-fullstack` in the same session → latest recognized intent `fullstack` → no block.
- Known limitation: `/ukit:handoff-implement` is not a recognized intent. In a session whose latest recognized intent is
  `create`, source edits stay blocked even after `/ukit:handoff-implement`; the deny message points to
  `/ukit:handoff-fullstack` or a fresh session. Adding an `implement` intent to the shared runtime was rejected (§14).
- Transcript missing/unreadable → exit 0 silently; scan budget overrun (`known=false`) → fail open + systemMessage; unknown
  entry formats → no intent → no block.
- Transcript > 32 MiB with `handoff-create` only before the tail window → pre-filter inconclusive → `known=false` → exit 0 +
  systemMessage within the hook's 8 s chain slot; a `handoff-create` entry inside the tail window → enforced as usual.
- Multi-file apply_patch payload (omp) with one denied path → whole call blocked.
- Empty advisor doc; advisor doc 5000+ lines (chunk 800 lines/gatherer); duplicate requirements across chunks (dedupe by normalized text, keep first source); contradictory requirements (blocker row).
- Unicode VN prompts with/without diacritics (`tu van`, `tư vấn`, `lap ke hoach`).

## 11. Test matrix
| Area | Cases | Test file |
|------|-------|-----------|
| skill ship | frontmatter, phases, counter table, REFERENCE templates, no Codex fake-switch claim | `tests/manifest/advisorPlanSkill.test.js` |
| guard | create+src deny, create+docs allow, create+tests allow, tests .sh deny, symlink escape, `..`, fullstack/null/unreadable pass, >32 MiB transcript degrade (systemMessage, within deadline), Bash deny/allow, omp transcript | `tests/hooks/createScopeGuard.test.js` |
| queue contract | README metadata, fullstack backlog rule, create advisor intake, scope clause | `tests/consistency/handoffCreateQueueing.test.js` |
| intent | EN/VN positives per kind, ≥3 near-misses, parity src↔route-task.mjs↔skill-router.sh | `tests/index/advisorIntentRouting.test.js` |
| catalog + manifest | entry present, 2-copy byte parity, default-skill coverage | `tests/index/routeCatalog.test.js` |
| audit | audit records present or documented limitation | `tests/manifest/advisorPlanSkill.test.js` (extended) |
| docs sync | status docs mention shipped symbols | `tests/consistency/advisorStatusDocs.test.js` |
| release | version parity, CHANGELOG entry, no repo-only policy in template CLAUDE, artifact ceilings | `tests/consistency/advisorReleaseDocs.test.js`, `yarn test:artifact` |

## 12. Acceptance criteria
- [ ] `yarn test tests/manifest/advisorPlanSkill.test.js tests/hooks/createScopeGuard.test.js tests/index/advisorIntentRouting.test.js tests/index/routeCatalog.test.js tests/consistency/handoffCreateQueueing.test.js` pass; `yarn test:handoff` (or `node ./bin/ukit install >/dev/null && node --test --test-concurrency=1 tests/handoff/cycle4/model-guard-tier.test.mjs` - the install refreshes the untracked live hook mirror that its test 14 compares byte-for-byte with the template) pass because vitest excludes `tests/handoff/**`; `yarn test:artifact` pass.
- [ ] `yarn skill:audit status advisor-plan` reports RED, GREEN, REFACTOR and trigger accuracy 3+/3 recorded - OR, if the host cannot spawn agents, the limitation is recorded verbatim and TASK-C94-006 ends `blocked` with that reason (no fabricated outcomes).
- [ ] `yarn test:release-core` passes (floor, includes the `tests/consistency/routeResolverParity.test.js` and `tests/consistency/ompDocsSync.test.js` mirror checks).
- [ ] Guard blocks a create-intent `src/` Edit in the spawnSync test; passes docs/tests edit.
- [ ] LEDGER template enforces `Coverage: N/N` and the not-implementation-coverage sentence.
- [ ] `node scripts/release/verify-release.mjs` (or `yarn release:verify`) pre-publish clean; version 3.4.14.

## 13. Migration / upgrade steps
1. `ukit update` ships the new skill dir + manifest entry; existing installs gain the skill and the
   widened guard automatically (`mergeStrategy: overwrite_with_backup`).
2. Kill-switch `handoff.createScopeGuard=false` restores old behaviour; default config unchanged for existing
   installs (key absent = enabled).
3. Blueprints without `QueueIntent` behave as before.

## 14. Open questions and chosen defaults
| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Where does queue state live? | `HANDOFF.md` header metadata, not INDEX statuses | no core vocabulary change; user directive |
| Unknown path in create intent? | block | fail-closed for source surfaces; docs/tests cover legit work |
| Unreadable transcript? | missing/unreadable → exit 0 silently; incomplete scan (`known=false`) → fail open + systemMessage | never block blind; matches existing handoff-intent posture |
| Does tier-override bypass scope? | no | prevents permission laundering |
| Is root `README.md` a doc? | yes; `AGENTS.md`/`CLAUDE.md` are not | AGENTS.md is executable policy |
| Chunk size for gatherers? | 800 lines | fits lite context; matches P1 reading of the exemplar |
| unic-decision usage? | existing routing unchanged; deterministic signals produce candidates | no new stage; owner's model stays the ranker where enabled |
| Release step? | orchestrator runs `npm publish`; task only prepares docs/version | creds not available to implementers |
| Active task cap? | ≤10 per cycle, overflow → queue | bounded cycles |
| Order number for catalog? | 12.15 | between next-step and update-status |
| Add an `implement` intent to `handoff-intent.mjs`? | No - drop it from spec/tests/message | shared runtime consumed by Stop gate + resume hook (`=== 'fullstack'` / `'create'` checks); widening its vocabulary has a bigger blast radius than this feature; documented limitation in §10 |
| Where does the manifest entry land? | Same task as the route catalog entry | `routeCatalog.test.js` requires every default-installed skill to be auto-routed or listed manual |
| New host-matrix row for the guard? | No - prose note only | matrix test fixes capabilities and the state legend; `enforced` is not a legal state |
| Claude-vs-omp `handoff-planner` parity gap (omp has §7 Global Constraints, Claude copy lacks it)? | Deferred to queue (INDEX Queued) | pre-existing, unrelated to advisor-plan, edits executable agent files; recorded so it is not silently dropped |

## 15. Review checklist
- [x] Every FR has Given/When/Then or command (FR-001..013).
- [x] Fullstack layers covered or N/A with reason (§6).
- [x] No vague instruction: thresholds, regexes, class tables given.
- [x] Dependencies explicit: 004→001; 005→001; 006→001; 008→001,002,004; 007→001,002,003,005,006,008 (001, 002, 003 have none).
- [x] Phase 0 sweep: no undone tasks; SO-008/SO-009/GO-measurement kept queued (PLAN §2).
