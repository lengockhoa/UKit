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
