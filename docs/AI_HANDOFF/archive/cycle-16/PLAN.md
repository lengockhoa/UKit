# PLAN — Cycle C16: prompt-caching research + unified prompt-assembly rules, applied to UKit

## §1 Intent

User request (translated from Vietnamese): research prompt-caching techniques across LLM
providers and UNIFY the rules for how UKit assembles/sends prompt content upstream, so caching
is optimal. Rationale: prompt structure/ordering determines cache-hit quality; cache reads cost
far less than uncached input; cached processing is faster; and a well-structured prompt reduces
tool-call count (fewer round trips = less spend).

User research roadmap persisted verbatim at `docs/UNIC-CACHING-ROADMAP.md` (810 lines, 25
sections, v1.0 dated 2026-09-13). User steering, recorded verbatim: **"the roadmap is PROPOSAL
ONLY and may not fit UKit's current state — the orchestrator decides what to adopt/reject/defer;
UKit already has foundations (hooks, skill-router, compact plumbing, templates pipeline, release
flow), so be selective and push back where unfitting."** This plan encodes the orchestrator's
adopt/reject/defer decisions (§2) and pushes back where the roadmap proposes runtime the HOST
harness owns.

Hard constraints (roadmap + user, binding for all C16 work):

1. UKit sessions call **UNIC exclusively** (gateway unicjsc.com; aliases `unic-lite` /
   `unic-code` / `unic-smart`). NO vendor whitelist, NO direct-vendor adapters, NO new router.
2. Upstream vendor docs (roadmap §2) are **hypothesis/reference sources only** — never UNIC
   guarantees. No UNIC contract URL/schema exists; passthrough of cache params, pricing
   pass-through, route affinity are all UNKNOWN.
3. Every claim in the research doc carries an evidence label per roadmap §2.6 —
   `documented | measured | inferred | unknown | conflicting` — plus a checked date;
   `documented ≠ integration_verified`; unknown stays unknown (never filled with guesses).
4. Research provider list REPLACED by roadmap §2 (supersedes the earlier P0 "big3 + Gemini/Kimi"
   decision): **Anthropic, OpenAI, DeepSeek, GLM, MiniMax**. Gemini is dropped as a separate
   research item (mentioned only as a non-item note, roadmap intro); Moonshot Kimi likewise
   leaves the list.

Success = (a) `docs/PROMPT_CACHING.md` exists as the UKit-canonical rules doc — DISTILLED from
the roadmap (not written from scratch), with web-verified evidence-labeled specs for the 5
reference vendors and an explicit "roadmap → UKit adopt/adapt/reject" matrix; (b) UKit's own
context-injecting surfaces are audited against the adopted CTX-01..10 ruleset and every violation
is fixed (deterministic, stable-ordered output; no volatile data injected mid-prefix), mirrored
`templates/.claude/` ↔ `.claude/` byte-identical; (c) the distilled ruleset — including the short
§10.1 tool-call policy and §6.3 never-do list — ships with UKit installs; (d) release 2.3.21 is
prepared, dry-run-verified, and published by the orchestrator post-R5 (Release Policy: same-cycle
publish, repo-only rule — never ask).

Context grounding verified in-repo 2026-09-13: hook event wiring in `.claude/settings.json` —
`SessionStart` (context-window-guard, handoff-resume, reset-compact-pressure, auto-prune-bash,
session-start.md) injects EARLY (must be maximally stable); `UserPromptSubmit`
(skill-router.sh, sensitive-data-guard.sh, vision-router.sh) appends AFTER the user prompt
(dynamic-last position — naturally cache-friendly, but its content must still be deterministic
within a cache-TTL window); `PostToolUse` (record-execution.sh, post-edit-verify.sh,
compress-output.sh) and `PreCompact` (reinject-context.sh) inject mid-conversation. Known
volatility suspects: `templates/.claude/hooks/skill-router.sh` memory-recall block orders entries
by `updatedAt`/timestamps (`:910-1039` region) — a cache-buster when injected mid-context; any
hook emitting `$(date)`, counters, or unsorted glob results. This is exactly roadmap P2 /
hypothesis H01 ("static rules mutated by metadata each turn") — the roadmap's own
high-controllability, do-it-even-without-UNIC-telemetry bucket (§4.1: H01–H06).

## §2 Scope

ADOPT / ADAPT / REJECT-DEFER decisions (orchestrator, binding for C16):

| Roadmap item | Decision | C16 vehicle |
|---|---|---|
| §6 CTX-01..10 MUST rules (+§6.2 SHOULD, §6.3 never-do) | **ADOPT** as the ruleset core (canonical IDs verbatim) | TASK-026 (canonical doc), TASK-027 (audit criteria), TASK-028 (shipped) |
| §2 vendor evidence + §2.6 evidence labels | **ADAPT** — distill + web-verify 5 vendors; label every claim; upstream ≠ UNIC guarantee | TASK-026 |
| §3 Track A/B/C | **ADOPT** verdict: Track A/B — UKit owns skill/markdown/hooks/templates, NOT the transport/runtime; no new runtime modules | This plan; TASK-027 scope boundary |
| P2 / H01 stable-context fixes (deterministic render, no clock/random IDs, stable ordering) | **ADOPT** | TASK-027 |
| §10.1 short tool-call prompt policy + §6.3 never-do list in guidance | **ADOPT** (short form only; §10.1 itself says A/B before defaults — shipped as guidance, not behavior change) | TASK-028 |
| §6.4 role/chronology boundary (never reorder history) + §6.5 correctness > prefix | **ADOPT** as audit constraints | TASK-027 |
| §20 DoD (research part) | **ADAPT** into TASK-026 acceptance | TASK-026 |
| Roadmap §17.1 new CLI commands (`ukit context audit` etc.) | **REJECT** — UKit policy: no new commands | §2 out-of-scope |
| Usage normalizer/UsageRecord, cost engine, transport observer, capability registry, UNIC adapter (§5, §7, §8, §11) | **DEFER** — Track B/C runtime the HOST harness owns; "không tạo module giả" (roadmap §14) | out-of-scope, queued in `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` |
| Benchmark runner/suites (§12), compaction threshold retuning (§9.4) | **DEFER** — UKit already has compact plumbing; roadmap itself forbids retuning without measured data | same PROPOSAL file |

In-scope:

- `docs/PROMPT_CACHING.md` (new, repo-local evidence + rules doc): distilled from the roadmap,
  web-verified specs for Anthropic, OpenAI, DeepSeek, GLM, MiniMax (evidence-labeled, dated),
  CTX-01..10 + SHOULD + never-do as the canonical ruleset, and the adopt/adapt/reject matrix.
- Audit + fix of UKit prompt-assembly surfaces: `templates/.claude/hooks/*.sh` (+ gitignored
  live twins under `.claude/hooks/`, same ownership unit); hook-output ordering fixes locked by
  tests in `tests/hooks/`.
- Shipped guidance: `templates/docs/PROMPT_CACHING.md` (new, distilled CTX ruleset + never-do
  list + short tool-call policy + per-vendor cheat sheet with links), registered in
  `manifests/platform.full.yaml` with `mergeStrategy: overwrite_with_backup` (so `ukit update`
  refreshes it — NOT in `docs/PROJECT.md`, which is `mergeStrategy: skip`); short pointer
  section added to the parity-enforced pair `templates/CLAUDE.md` + `templates/AGENTS.md`;
  2-3-line pointer in repo-local `CLAUDE.md` + `AGENTS.md` (kept minimal; repo CLAUDE.md content
  is NEVER copied into templates/).
- Release record 2.3.21: `package.json` bump + the two '2.3.20' literals in
  `tests/core/packageVersion.test.js` + `.ukit/storage/config.json` `version` (all three carry
  2.3.20 today, verified), CHANGELOG.md entry, `yarn test`, `npm publish --dry-run`;
  real publish = orchestrator post-R5.
- `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` (new, 1 paragraph): the deferred/rejected
  Track B/C queue, so the next cycle can pick it up without re-litigating.

Out-of-scope (queued, NOT tasks this cycle): usage normalizer/UsageRecord; cost engine;
transport observer; capability registry; UNIC adapter; benchmark runner/suites; new CLI commands
(§17.1 — rejected outright, UKit policy: no new commands); compaction threshold retuning. Also
out: response caches (roadmap §1.2 excludes from MVP), model routing (roadmap §8.5/ADR-10 — UNIC
owns routing), omp bridge prompt surfaces (`templates/.omp/**` — same ruleset, follow-up cycle).
Full rationale: `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md`.

CONSTRAINT — file ownership (no two same-wave tasks share a file):
TASK-026 owns `docs/PROMPT_CACHING.md`; TASK-027 owns `templates/.claude/hooks/**`, `.claude/hooks/**`
(live twins), `.claude/settings.json` + `templates/.claude/settings.json`, `tests/hooks/**`;
TASK-028 owns `templates/docs/PROMPT_CACHING.md`, `manifests/platform.full.yaml`,
`templates/CLAUDE.md`, `templates/AGENTS.md`, `CLAUDE.md`, `AGENTS.md`; TASK-029 owns
`package.json`, `tests/core/packageVersion.test.js`, `.ukit/storage/config.json`, `CHANGELOG.md`,
`docs/WORKLOG.md`, `docs/STATUS.md`. Zero overlap inside every wave.

## §3 Approach

1. **Distill, don't rewrite (TASK-026)**: the roadmap already contains the ruleset (§6), the
   vendor evidence map (§2), and the evidence discipline (§2.6). TASK-026 converts it into the
   UKit-canonical doc: web-verify the current spec areas §2.1-§2.5 flag for each of the 5
   reference vendors (Anthropic cache_control/TTL/min-tokens/pricing mechanics; OpenAI
   per-generation cache behavior + `prompt_cache_key` semantics; DeepSeek best-effort hit/miss
   usage fields; GLM implicit-cache usage + per-model cached pricing; MiniMax passive vs
   explicit modes) — every claim labeled `documented/measured/inferred/unknown/conflicting` +
   checked date, upstream framed as hypothesis about UNIC behavior, never as UNIC guarantees.
   Include the "roadmap → UKit adopt/adapt/reject" matrix (mirrors §2 of this plan, with
   one-line rationale each). Gemini + Kimi covered only by a non-item note.
2. **Ruleset = CTX-01..10 (adopted verbatim)**: CTX-01 determinism (same logical input+config →
   same segment bytes); CTX-02 role/chronology preserved; CTX-03 native continuation state
   intact; CTX-04 no clock/random IDs in static instructions; CTX-05 compaction → new context
   epoch; CTX-06 never change content to fit cache; CTX-07 don't send unverified optional
   fields; CTX-08 tool-result reuse needs valid freshness; CTX-09 missing usage ≠ zero;
   CTX-10 never bypass instructions/permissions to cut calls. Plus §6.3 never-do (never sort
   history/reasoning alphabetically, never trim whitespace-meaningful content, never move user
   asks into system, never add timestamps just for logs, ...) and §6.2 SHOULD items where they
   map to UKit-owned surfaces. The earlier draft R1..R12 is superseded; downstream tasks consume
   CTX IDs.
3. **Audit-then-fix hooks (TASK-027)**: classify each injection hook by event position (§1),
   check CTX-01/CTX-04 (determinism, no volatile metadata in UKit-owned static blocks) and the
   §6.3 never-do list, fix by sorting/ordering output deterministically and moving volatile
   values to the tail of the injected block (or dropping them). Boundary (roadmap §6.4): the
   audit touches ONLY blocks UKit owns — it never reorders conversation history, never edits
   code/whitespace-meaningful content (CTX-06). Every edit lands in BOTH
   `templates/.claude/hooks/<file>` and the gitignored live twin `.claude/hooks/<file>`
   (byte-identical per the configDocsSync invariant; preserve `{{variables}}` placeholders).
   `templates/.claude/settings.json` hook registration order is in scope only if reordering is
   needed for stability. Fixes locked by tests in `tests/hooks/` (determinism: same stdin+state →
   byte-identical output; ordering: memory entries with shuffled `updatedAt` still yield stable
   order; missing/corrupt state → deterministic empty-safe output).
4. **Ship guidance + manifest (TASK-028)**: `templates/docs/PROMPT_CACHING.md` = distilled
   CTX-01..10 + §6.3 never-do list + short §10.1 tool-call policy (9 steps, guidance-only — the
   roadmap itself requires A/B before any default behavior change, so this ships as reference,
   not as a hooks/runtime change) + per-vendor cheat sheet linking official docs; manifest item
   `docs-prompt-caching` (`overwrite_with_backup`); pointer section `## Prompt Caching` added
   byte-identically to BOTH `templates/CLAUDE.md` and `templates/AGENTS.md` (heading-name parity
   enforced by `tests/consistency/contextDocsParity.test.js`); minimal mirror pointer in repo
   `CLAUDE.md` + `AGENTS.md`. Keep the pointer short — it loads into every installed session's
   system prompt, and token discipline is the point of the cycle.
5. **Release (TASK-029)**: bump 2.3.20 → 2.3.21 in `package.json`, both literals in
   `tests/core/packageVersion.test.js`, and `.ukit/storage/config.json` (runtimeConfig derives
   from package.json — `src/core/runtimeConfig.js:9,66` — no source edit needed); CHANGELOG
   section in the existing `## X.Y.Z - date` + bold-bullet format; `yarn test` full suite;
   `yarn release:verify` (npm pack --dry-run inside); `npm publish --dry-run`; real publish =
   orchestrator post-R5, then `yarn release:verify --post-publish` (flag verified in
   `scripts/release/verify-release.mjs:12`).
6. **Push-back record**: the deferred Track B/C runtime (normalizer, cost engine, observer,
   registry, adapter, benchmarks) is queued — not silently dropped — in
   `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md`, with the roadmap §14 rule ("Track A →
   chuyển ticket runtime không khả thi thành host integration requirements, không tạo module
   giả") as the reason. Revisit when UNIC publishes a contract or the host exposes new
   extension points.

## §4 Test Plan

| Type | Test Name | Expected |
|------|-----------|----------|
| happy | TASK-026 vendor coverage | `docs/PROMPT_CACHING.md` has `##` sections for all 5 reference vendors (Anthropic, OpenAI, DeepSeek, GLM, MiniMax) + `## Unified ruleset` + adoption matrix + non-item note (Gemini/Kimi) — grep-count and section-name check |
| happy | TASK-026 ruleset present | `## Unified ruleset` lists CTX-01..CTX-10 with the §6.2 SHOULD set and §6.3 never-do list; each entry keeps its roadmap ID and a UKit-specific application note — grep finds all 10 CTX IDs |
| happy | TASK-026 adoption matrix | matrix section maps every major roadmap block (§2, §5-§12, §17.1, §9.4) to adopt/adapt/reject/defer + one-line reason; REJECT/DEFER rows match §2 of this plan |
| edge (provenance) | TASK-026 evidence labels | every vendor claim carries an evidence label (`documented/measured/inferred/unknown/conflicting`) + checked date 2026-09-13; each vendor section has ≥2 official-docs `https://` citations; statements about UNIC behavior are labeled unknown/inferred (zero UNIC-guarantee phrasing) |
| edge (staleness) | TASK-026 no undated claims | no "as of"/"currently" claim without an explicit date on the same line; header carries `Retrieved: 2026-09-13`; zero undated hits |
| edge (fidelity) | TASK-026 unknown stays unknown | no pricing/token number appears that is absent from BOTH the roadmap and a cited fetched doc; gaps recorded as `unknown`, not estimated (spot-check against roadmap §2) |
| happy | TASK-027 hook determinism | for each fixed hook, a test in `tests/hooks/` asserting two runs with identical stdin+state produce byte-identical stdout |
| edge (ordering variance) | TASK-027 memory-order stability | memory/state entries with deliberately shuffled `updatedAt` values still produce the SAME output ordering across two runs (fails against current time-ordered code) |
| edge (missing input) | TASK-027 empty/corrupt state | missing or corrupt state file → hook exits 0 with deterministic (possibly empty) output, no crash, no timestamp fallback injected |
| regression | TASK-027 volatility lock | the new ordering test fails when run against the pre-fix hook code (verified by the executor before fixing) |
| boundary (CTX-02/06) | TASK-027 history untouched | diff of hook changes shows no message/history reordering and no content-semantic edits — only UKit-owned injected blocks changed |
| happy | TASK-028 install wiring | `manifests/platform.full.yaml` contains `docs-prompt-caching`; `yarn vitest run tests/manifest/validateManifest.test.js tests/manifest/selectItems.test.js` pass |
| edge (parity drift) | TASK-028 CLAUDE/AGENTS parity | new `## Prompt Caching` section body is byte-identical in `templates/CLAUDE.md` and `templates/AGENTS.md`; `yarn vitest run tests/consistency/contextDocsParity.test.js` passes |
| edge (content invariant) | TASK-028 no repo leakage / guidance complete | shipped doc has zero repo-absolute paths, handoff config values, or dated pricing claims; contains the CTX-01..10 set, the §6.3 never-do list, and the short §10.1 tool-call policy — grep checks |
| happy | TASK-029 release gate | `yarn test` green with `packageVersion.test.js` asserting 2.3.21; CHANGELOG has `## 2.3.21 - 2026-09-13`; `yarn release:verify` reports pack dry-run OK |
| edge (version parity) | TASK-029 runtime version parity | `.ukit/storage/config.json` `version` equals `package.json` `version` (packageVersion.test.js third test) |
| edge (registry) | TASK-029 post-publish parity | after orchestrator publish: `yarn release:verify --post-publish` exits 0 (registry version == package.json) |

## §5 Verification

No `lint` or `typecheck` script exists in `package.json` (verified 2026-09-13 — scripts: start,
doctor, diff, index:*, bug:triage, skill:audit, test:artifact, test:release-core, release:verify,
test, test:watch); the project has no standalone lint/typecheck gate, so tasks rely on the vitest
suites below. Per task (all commands verified to exist):

- TASK-026: grep-based doc structure checks (commands in the task file), e.g.
  `grep -c '^## ' docs/PROMPT_CACHING.md` ≥ 9 (5 vendors + ruleset + matrix + overview + non-items).
- TASK-027: `yarn vitest run tests/hooks/promptAssemblyDeterminism.test.js tests/hooks/skillRouterHook.test.js tests/hooks/contextWindowGuard.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/outputCompressionHook.test.js tests/hooks/sessionPressureState.test.js` (+ `tests/manifest/settingsHookCoverage.test.js` if settings.json changed); full `tests/hooks/` if other hooks change.
- TASK-028: `yarn vitest run tests/manifest/validateManifest.test.js tests/manifest/selectItems.test.js tests/consistency/contextDocsParity.test.js tests/consistency/configDocsSync.test.js` + doc grep checks.
- TASK-029: `yarn test` (full suite incl. packageArtifact), `yarn release:verify`, `npm publish --dry-run`; post-publish `yarn release:verify --post-publish` (orchestrator).

## §6 Acceptance

- [ ] `docs/PROMPT_CACHING.md` distills the roadmap: 5 evidence-labeled vendor sections, CTX-01..10 + SHOULD + never-do, adoption matrix, non-item note (TASK-026)
- [ ] Every context-injecting hook audited against CTX rules; findings recorded in TASK-027 Discussion; violations fixed with template↔twin byte-identical edits; history untouched (TASK-027)
- [ ] Determinism/ordering tests exist and pass in `tests/hooks/`; regression demonstrated against pre-fix code (TASK-027)
- [ ] `templates/docs/PROMPT_CACHING.md` ships via a valid manifest item with `overwrite_with_backup`, carrying CTX rules + never-do list + short tool-call policy (TASK-028)
- [ ] `templates/CLAUDE.md` + `templates/AGENTS.md` carry the identical `## Prompt Caching` section; parity test green (TASK-028)
- [ ] `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` records the deferred/rejected Track B/C queue (TASK-028 deliverable, planning-adjacent)
- [ ] 2.3.21 bumped in package.json + packageVersion.test.js + `.ukit/storage/config.json`; CHANGELOG updated; `yarn test` + `yarn release:verify` green; publish dry-run clean (TASK-029)
- [ ] Real `npm publish` executed by orchestrator post-R5; `npm view @ngockhoale/ukit version` == package.json (orchestrator)
- [ ] C15 rotated: `archive/cycle-15/` populated, HISTORY.md row added (planner, done at planning time)

## §7 Global Constraints

- UNIC exclusivity: UKit sessions call UNIC only (unicjsc.com; unic-lite/code/smart). No vendor whitelist, no direct-vendor adapters, no router. Upstream vendor docs = hypothesis/reference, never UNIC guarantees; claims evidence-labeled + dated; `documented ≠ integration_verified`.
- Release Policy (repo CLAUDE.md, mandatory): version bump + npm publish in the SAME cycle; real publish = orchestrator post-R5 only; implementers run `npm publish --dry-run` only; npm and git must hold the same latest version.
- Templates hygiene: repo `CLAUDE.md`/`AGENTS.md` content NEVER copied into `templates/`; `docs/PROJECT.md` stays `mergeStrategy: skip` (no mandatory-refresh content there).
- Mirror invariant: edits to shipped runtime files land byte-identical in `templates/.claude/**` and the gitignored live twin `.claude/**`; preserve `{{variables}}` render placeholders.
- CTX boundaries: never reorder history/messages, never trim whitespace-meaningful content, never edit content to fit cache (roadmap §6.3/§6.4/CTX-02/CTX-06) — optimization touches only UKit-owned injected blocks.
- Provider specs MUST come from current official docs (web-fetched during the cycle) or the roadmap, never from memory; unknown stays unknown.
- No new runtime dependencies, no new CLI commands, no behavior/threshold changes — ordering/stability and docs/guidance only (tool-call policy ships as guidance, not enforcement).
- Node ≥20, yarn as package manager, vitest as the only test runner.

## Planner Self-Audit

Checklist: 12/12 pass (re-audited after scope delta)

- Coverage: §6 criteria → TASK-026 (distilled research+ruleset+matrix), TASK-027 (audit+fix+tests),
  TASK-028 (ship guidance incl. never-do + tool policy + PROPOSAL-C17 file), TASK-029 (release);
  every task traces to §1 success (a)-(d); unhappy paths planned (corrupt/missing hook state
  027, unverifiable vendor docs → label unknown/blocked-not-guessed 026, version-parity mismatch
  029, pack completeness 029).
- Correctness: all Target Files verified on disk 2026-09-13 (hooks dir listing, manifest `:174`
  docs-bugfix pattern, packageVersion.test.js `:14-15` pins, verify-release `--post-publish`
  flag, settings.json hook wiring, `docs/UNIC-CACHING-ROADMAP.md` present at 810 lines); new
  files marked `(new)`; zero same-wave file overlap (wave 2 = 027 hooks+tests vs 028
  docs+manifest+CLAUDE/AGENTS); no task consumes a symbol no earlier wave creates (CTX-01..10
  born in wave-1 TASK-026; the IDs themselves already exist in the roadmap, so the interface is
  anchored twice).
- Test quality: every task ≥1 happy + ≥2 edge cases of different kinds (provenance/staleness/
  fidelity; ordering-variance/missing-input/position-stability/history-boundary;
  parity-drift/leakage+completeness; version-parity/artifact-completeness); 027 carries the
  RED-before-fix volatility lock; none of the happy-path checks pass against an empty
  implementation (grep-counted sections, manifest item presence, version-pin sweep).

Fixed during audit (revision round): replaced drafted R1..R12 with roadmap-adopted CTX-01..10
across PLAN + TASK-026/027/028 interfaces; TASK-026 changed from write-from-scratch to
distill+verify (executor = general-purpose agent WITH web tools, arranged by orchestrator at I3);
provider list updated (5 vendors; Gemini/Kimi non-item note); TASK-028 scope widened with §6.3
never-do + short §10.1 tool-call policy (guidance-only); DEFER/REJECT queue documented in
PROPOSAL-C17 file instead of silent drop; INDEX.md/ACTIVE.md provider lists surgically corrected.

Known gaps: omp bridge prompt surfaces (`templates/.omp/**`) NOT audited this cycle (follow-up);
Track B/C runtime deferred, not designed — PROPOSAL-C17 is a queue, not a plan; TASK-027's fix
surface unknown until the audit runs (expected 1-4 hooks) — determinism tests mandatory
regardless; UNIC contract remains unknown end-to-end, so all caching benefit claims in shipped
docs are framed as hypothesis, never guarantees.

## Planner Report
PLANNER_MODEL: bao-opus
PLAN_REVIEW: Approved by bao-opus

## Plan Review Log

### Round 1 — 2026-09-13
STATUS: Approved
REVIEWER_MODEL: bao-opus (smart-tier binding per .ukit/storage/config.json handoff.reviewer.model=unic-smart)
FINDINGS:
  1. PLAN.md §1 "Context grounding verified in-repo 2026-09-13" (lines ~44-55): the hook-event map is stale. Actual .claude/settings.json: SessionStart = auto-prune-bash.sh, reset-compact-pressure.sh, handoff-resume.sh only; context-window-guard.sh fires on UserPromptSubmit (not SessionStart); session-start.md is present in .claude/hooks/ but referenced by no hook registration. Risk: TASK-027\x27s required per-hook event-position classification, if seeded from this list, misclassifies context-window-guard.sh\x27s injection position (early-stable vs dynamic-last). Fix: correct the §1 sentence or state that classification MUST come from the live settings.json (fixes themselves are position-independent determinism fixes, so scope/tests/acceptance are unaffected).
  2. PLAN.md §2 CONSTRAINT file-ownership block (lines 103-109): omits docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md from TASK-028\x27s list, while §6 acceptance assigns it to TASK-028 and INDEX.md (line 52) + TASK-028.md both list it correctly. Cosmetic internal inconsistency; no overlap risk since no other task claims the file.
  3. PLAN.md §5 (line 195): "(all commands verified to exist)" is inaccurate for TASK-027\x27s tests/hooks/promptAssemblyDeterminism.test.js — the file does not exist yet; it is the task\x27s new deliverable (INDEX marks it "(new)"), so its command failing-then-passing is the intended TDD shape. Wording nit only.
NOTES: All spot-checked repo claims verified true (810-line roadmap dated 2026-09-13; no lint/typecheck script; three 2.3.20 pins; runtimeConfig reads package.json version; verify-release --post-publish flag; parity/manifest/hooks test files; skill-router updatedAt ordering ~:910; manifest docs-bugfix pattern; INDEX waves 1/2/3 and dependency graph; TASK-028 deliverables incl. PROPOSAL-C17). 6/6 required sections + Planner Report footer present. Planner self-reports bao-opus — same model as this reviewer, but a separate fresh-context agent per the orchestrator (plan review has no executor-report isolation gate; flagging for human awareness). Findings are non-blocking doc-accuracy items; user steering, ADOPT/ADAPT/REJECT/DEFER table, provider list (5 vendors, Gemini/Kimi non-items), UNIC-exclusive constraint, and Track B/C deferral are all coherent and YAGNI-clean.
