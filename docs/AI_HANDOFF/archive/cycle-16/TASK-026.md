# TASK-026 — Canonical caching rules doc: distill UNIC-CACHING-ROADMAP + verify 5 vendor specs

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §2 (adopt/adapt table), §3.1-3.2, §4 (TASK-026 rows)

## Goal

Produce `docs/PROMPT_CACHING.md`, the UKit-canonical prompt-caching rules doc, by DISTILLING
`docs/UNIC-CACHING-ROADMAP.md` (810 lines, 25 sections — the input is already written; do not
start from scratch): adopt CTX-01..10 + §6.2 SHOULD + §6.3 never-do as the ruleset core,
web-verify the current spec areas the roadmap flags for its 5 reference vendors (Anthropic,
OpenAI, DeepSeek, GLM, MiniMax), label every claim with the roadmap §2.6 evidence scheme
(`documented | measured | inferred | unknown | conflicting` + checked date), and add the
"roadmap → UKit adopt/adapt/reject" matrix from PLAN §2. Upstream vendor docs are
hypothesis/reference ONLY — never UNIC guarantees (UNIC contract is unknown).

## Target Files

- `docs/PROMPT_CACHING.md` — (new) the canonical rules doc. Repo-local only; NOT shipped to
  installed projects (TASK-028 distills it into the shipped guidance).
- (read-only input: `docs/UNIC-CACHING-ROADMAP.md` — never edit it)

## Progress

<!-- Append milestone entries per the fixed format (see template comment). -->

## Test Cases (REQUIRED — TDD)

Doc-structure checks (falsifiable greps — the executor's "tests"; no unit tests apply to a
research doc):

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy (coverage) | `vendor + framework sections complete` | `grep -c '^## ' docs/PROMPT_CACHING.md` ≥ 9: overview + `## Anthropic`, `## OpenAI`, `## DeepSeek`, `## GLM`, `## MiniMax` + `## Unified ruleset` + adoption matrix + non-item note (Gemini and Kimi explicitly recorded as out-of-list, per roadmap intro and PLAN §1 constraint 4) | file does not exist yet |
| 2 | happy (ruleset) | `CTX-01..10 adopted as core` | `grep -cE 'CTX-(0[1-9]|10)\b' docs/PROMPT_CACHING.md` ≥ 10 distinct IDs; `## Unified ruleset` carries the §6.1 MUST table, the §6.2 SHOULD set, and the §6.3 never-do list, each with a one-line UKit application note; IDs match the roadmap verbatim | — |
| 3 | happy (matrix) | `adopt/adapt/reject matrix present` | matrix section maps the major roadmap blocks (§2 evidence, §5 architecture, §6 rules, §9.4 compaction, §10 tools, §11 accounting, §12 benchmarks, §17.1 commands) to adopt/adapt/reject/defer with one-line reasons; REJECT/DEFER rows match PLAN §2 (no new commands; no Track B/C runtime) | — |
| 4 | edge (provenance) | `evidence labels + citations` | every vendor claim carries a §2.6 evidence label + checked date `2026-09-13`; each vendor section has ≥2 `https://` citations to that vendor's OFFICIAL docs; every statement about UNIC behavior is labeled `unknown` or `inferred` — zero UNIC-guarantee phrasing (no "UNIC supports/passes through" without an unknown/inferred qualifier) | — |
| 5 | edge (staleness) | `no undated claims` | `grep -nE '(as of|currently)' docs/PROMPT_CACHING.md` returns only lines carrying a `2026` date; header carries `Retrieved: 2026-09-13`; zero undated hits | — |
| 6 | edge (fidelity) | `unknown stays unknown` | no pricing/token number appears that is absent from BOTH the roadmap §2 and a cited fetched doc; unverifiable gaps are recorded `unknown`, never estimated; `documented` and `integration-verified` are kept distinct (roadmap §2.6 rule) | — |

Regression: N/A — research deliverable, no code behavior changed (justified: nothing executable
ships in this task; TASK-027 carries the code regression tests).

## Test Files

- (none — the checks above are grep/structure assertions recorded in the Executor Report; this
  task creates no test files)

## Verification Commands

```bash
# coverage: 5 vendor sections + ruleset + matrix + overview + non-items; ruleset IDs
grep -c '^## ' docs/PROMPT_CACHING.md ; grep -n '^## ' docs/PROMPT_CACHING.md
# expect: >= 9 sections; eyeball shows 5 vendor names + Unified ruleset + matrix

grep -cE 'CTX-(0[1-9]|10)\b' docs/PROMPT_CACHING.md   # expect >= 10 distinct rule IDs

# provenance: citations + checked date + evidence labels (expect counts >= 10 / >= 1 / >= 10)
grep -c 'https://docs.' docs/PROMPT_CACHING.md ; grep -c '2026-09-13' docs/PROMPT_CACHING.md ; grep -cE 'documented|measured|inferred|unknown|conflicting' docs/PROMPT_CACHING.md

# staleness guard: every "as of"/"currently" line must carry a date (manual eyeball)
grep -nE '(as of|currently)' docs/PROMPT_CACHING.md
```

## Acceptance Criteria

- [ ] `docs/PROMPT_CACHING.md` exists: 5 vendor sections + `## Unified ruleset` (CTX-01..10 + SHOULD + never-do) + adoption matrix + non-item note.
- [ ] Every vendor claim evidence-labeled + dated; zero UNIC-guarantee phrasing; unknown gaps stay unknown.
- [ ] Adoption matrix matches PLAN §2 decisions (ADOPT: CTX rules, P2/H01 stable-context, short §10.1 policy; REJECT: new commands; DEFER: Track B/C runtime).
- [ ] Roadmap provenance stated in the doc header (distilled from `docs/UNIC-CACHING-ROADMAP.md`, v1.0 2026-09-13).
- [ ] No repo-local absolute paths or handoff config values in the doc.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 1.

## Interfaces

<!-- Executor thường chỉ thấy task này — block này khai báo tên/ID mà task khác kỳ vọng. -->

- Consumes: `docs/UNIC-CACHING-ROADMAP.md` (verbatim input — ruleset §6, vendor evidence §2,
  labels §2.6, DoD §20.1) + web access. The executor for this task is a general-purpose agent
  WITH web tools (WebSearch/WebFetch), arranged by the orchestrator at I3. Anthropic specifics
  may additionally use the `claude-api` skill when present, but public pricing/limits pages
  remain the citation source.
- Produces: `docs/PROMPT_CACHING.md` containing:
  - section headings exactly `## Anthropic`, `## OpenAI`, `## DeepSeek`, `## GLM`, `## MiniMax`,
    `## Unified ruleset`;
  - ruleset IDs exactly `CTX-01`..`CTX-10` (adopted verbatim from roadmap §6.1) + §6.2 SHOULD
    set + §6.3 never-do list — TASK-027 audits against these IDs, TASK-028 ships them;
  - the adoption matrix (roadmap block → adopt/adapt/reject/defer + reason) for TASK-028's
    cheat-sheet scope and future cycles.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Scope delta applied (coordinator, post-P2-report): this task was originally "research from
scratch, 6 providers, ruleset R1..R12". Per the user's roadmap + steering, it is now DISTILL
`docs/UNIC-CACHING-ROADMAP.md` + web-verify 5 vendors (Anthropic, OpenAI, DeepSeek, GLM,
MiniMax; Gemini/Kimi non-items) + adoption matrix; ruleset IDs are the roadmap's CTX-01..10.
The earlier P0 provider list is explicitly superseded (recorded in PLAN §1 constraint 4).

### 2026-09-13 · planner · bao-opus
→ @executor: numbers (minimum tokens, multipliers, TTLs) MUST come from the vendor's current
official docs fetched during this cycle or from the roadmap — do NOT write values from memory.
If a docs page is unreachable, cite the archived snapshot URL and note it here; if neither
source has a number, record `unknown`. A section whose key numbers cannot be verified is a
`blocked` trigger only if the whole section is unverifiable — individual unknowns are fine and
expected (that is what the label scheme is for). Never phrase upstream vendor facts as UNIC
capabilities.

### 2026-09-13 · planner · bao-opus
Scope guard: this doc is repo-local on purpose (dated research goes stale inside user installs).
The SHIPPED distillation is TASK-028's file — do not create `templates/docs/` here, and do not
touch hooks/CLAUDE.md (TASK-027/028 own those).

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. -->
<!-- Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report. -->

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet (runtime alias; unic-code / claude-sonnet tier)
EXECUTOR_SUBAGENT: general-purpose
RED_OUTPUT:
```
=== RED RUN: all Verification Commands against not-yet-written doc ===
--- [1] grep -c '^## ' docs/PROMPT_CACHING.md ---
ugrep: warning: docs/PROMPT_CACHING.md: No such file or directory
exit=2
--- [2] grep -n '^## ' ---
ugrep: warning: docs/PROMPT_CACHING.md: No such file or directory
exit=2
--- [3] grep -cE CTX IDs ---
ugrep: warning: docs/PROMPT_CACHING.md: No such file or directory
exit=2
--- [4] https://docs. count ---
ugrep: warning: docs/PROMPT_CACHING.md: No such file or directory
exit=2
--- [5] 2026-09-13 count ---
ugrep: warning: docs/PROMPT_CACHING.md: No such file or directory
exit=2
--- [6] evidence labels count ---
ugrep: warning: docs/PROMPT_CACHING.md: No such file or directory
exit=2
--- [7] as of/currently ---
ugrep: warning: docs/PROMPT_CACHING.md: No such file or directory
exit=2
```
(7/7 commands RED — file absent, exit 2. Expected failure per §Test Cases pre-state.)

Verification Output:
```
=== GREEN: Verification Commands ===
--- [1] grep -c '^## ' ---
11
--- [1b] grep -n '^## ' ---
19:## Overview
41:## Evidence labels
59:## Anthropic
100:## OpenAI
140:## DeepSeek
172:## GLM
208:## MiniMax
247:## Non-items
255:## Unified ruleset
317:## Runtime tool-call policy
338:## Adoption matrix
--- [2] grep -cE CTX IDs (>=10) ---
13
--- [3a] https://docs. (>=10) ---
10
--- [3b] 2026-09-13 (>=1) ---
12
--- [3c] evidence labels (>=10) ---
62
--- [4] as of/currently (must all carry 2026 date; expect no undated hits) ---
grep-exit=1   (zero undated hits)

=== Acceptance-criteria greps ===
no absolute paths:            exit 1 (no matches)
no handoff config/keys:       exit 1 (no matches)
UNIC-guarantee phrasing:      2 lines, both negations/qualified ("never statements of what UNIC
                              guarantees"; "whether UNIC forwards ... is `unknown`") — 0 real
                              guarantee claims
header provenance:            docs/UNIC-CACHING-ROADMAP.md present; "Retrieved: 2026-09-13" present
exact section headings:       6/6 match (Anthropic, OpenAI, DeepSeek, GLM, MiniMax, Unified ruleset)
never-do list:                7 items present
SHOULD list:                  §6.2 present
PROPOSAL-C17 queue path:      cited 5x
```
Status: PASS
Note: All 5 vendor sections web-verified 2026-09-13 against official docs (Anthropic, OpenAI,
DeepSeek, GLM/Z.ai, MiniMax); each carries exact numbers + source URLs + evidence label.
Evidence labels: mostly `documented`; two genuine `conflicting` (OpenAI usage field path
`input_tokens_details` vs `prompt_tokens_details`; GLM 50% example vs per-model rate card) and
recorded residues (`unknown`) where docs were silent (GLM/cache min-size+TTL, DeepSeek min-size+
TTL, MiniMax passive TTL). Every UNIC-behavior statement labeled `unknown`/`inferred`; zero
UNIC-guarantee phrasing. Deferred/rejected Track B/C rows point to
docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md. Repo-local only — no templates/docs/ created.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: bao-opus (config handoff.reviewer.model = unic-smart / claude-opus tier)
EXECUTOR_MODEL: bao-sonnet (unic-code / claude-sonnet tier) — differs from reviewer ✓
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: docs/PROMPT_CACHING.md:34 — "Three distinct counts must never be conflated:" then lists FOUR items (logical model turn, client HTTP attempt, tool execution, internal UNIC attempt). Count-word mismatch; the shipped TASK-028 file lists exactly three. Fix wording to "Four (three observable + internal UNIC attempt, unknown from outside)" or split the sentence. Non-blocking for this cycle; cosmetic cleanup next time the file is touched.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: All 7 Verification Commands re-run fresh in the main tree — PASS (11 sections ≥9; 10 distinct CTX IDs; exactly 10 `https://docs.` lines ≥10; 12 dated hits; 62 label hits; zero undated as-of/currently). CTX-01..10 meanings match roadmap §6.1 verbatim; adoption matrix matches PLAN §2 row-for-row including the PROPOSAL-C17 DEFER queue (file exists); shipped templates/docs/PROMPT_CACHING.md (TASK-028) is consistent with this canonical doc. Spot-checked stable provider facts against my own knowledge (Anthropic 4-breakpoint limit, 1.25×/2×/0.1× multipliers, tools→system→messages order, usage field names, 1024/2048 min-token tiers; OpenAI implicit caching + 1024-token floor + prompt_cache_key; DeepSeek hit/miss usage fields + best-effort + reasoning_content-with-tools 400; MiniMax 512-token floor + 5-min explicit TTL + 4 breakpoints + 20-block lookahead) — all consistent. Post-cutoff 2026 specifics (new model names, GPT-5.6 explicit mode, 0.1× OpenAI reads) carry documented labels + same-day URLs and cannot be independently re-fetched from here; the two genuine conflicts (OpenAI usage-field path, GLM 50% vs rate card) are correctly recorded `conflicting`, not silently resolved. RED_OUTPUT is a genuine failing run (exit 2, file absent). No lint/typecheck script in package.json → lint gate N/A is legitimate for this docs-only research task.
