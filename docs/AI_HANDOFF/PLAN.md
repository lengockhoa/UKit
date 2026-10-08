# C100 — Validate sub-agent cost causes (analysis only) + Agent Lifetime Economics

## §1 Intent
C99 (docs/analysis/SUBAGENT-COST-AUDIT.md, subagent-cost-report.json) measured 37,682 calls from Claude Code transcripts and produced findings and R1–R8 recommendations. Several headline findings rest on unverified premises: DeepSeek `cache_read=0` may be a reader artefact (`reader.mjs makeCall` does `Number(x) || 0`, so a MISSING field becomes 0); the 127-agent/1,132-call tree is not shown to be waste; feature-implementer cost is not split into productive vs avoidable; UKit telemetry cannot link invocation to task. Success = one deliverable, `docs/analysis/SUBAGENT-COST-C100-VALIDATION.md` (10 requested sections + 11 Agent Lifetime Economics + 12 Model/Provider Cache-Accounting Confidence Matrix + 13 Attribution Gap Analysis), in which every claim is labelled OBSERVED / ESTIMATED / UNKNOWN / HYPOTHESIS, savings % appear only with a calculation, and at most 3 controlled experiments are specified. Framing: measure "Uncached Tokens per Accepted Task" alongside review pass / regression / rework rate, not tokens per agent. Quality > token savings. No optimisation, routing, schema, or product-code change; no LLM calls.

## §2 Scope
In scope: read-only analysis scripts under `scripts/audit/c100/` (new, analysis-only; reuse `scripts/audit/subagent-cost/reader.mjs` and its fixtures `tests/fixtures/subagent-cost/buildTree.js`), JSON outputs and report fragments under `docs/analysis/c100/`, the final report, their tests under `tests/scripts/c100/`.
Out of scope: anything in `template_project/`, `src/`, `.claude/` runtime; DB/schema changes; telemetry implementation (only a proposal); Codex/omp transcript parsing (UNKNOWN, recorded as gap); price/currency cost; running any proposed experiment.
Phase 0 sweep: INDEX has only done/cancelled_superseded history (C97/C98/C99) and no stale task files; `docs/TASKS.md` Ready-for-AI and `git status` (only RUN.md modified by orchestrator) add nothing. Queued modules: none.
Same-wave file constraint: each task owns distinct files (see task Target Files); no two same-wave tasks share one.

## §3 Approach
Decomposition (4 waves; maxParallelAgents=2 so wave 1 and 2 execute in batches of 2):
- Wave 1 — four independent extractors (script + JSON each), all reading BOTH the raw snapshot docs/analysis/subagent-cost-report.json and raw transcripts (FR-012): 001 usage provenance + model/provider/gateway cache accounting incl. SWE-2 family (Task A), 002 execution trees + lifetime profiles from raw transcripts (Task B + addendum), 003 feature-implementer attribution (Task C), 010 #unattributed resolution + invocation-field coverage.
- Wave 2 — five report fragments in distinct files: 011 (§13 attribution gap, deps 001,010), 004 (A+D: sections 3,4,12 matrix + provenance trace Provider→Gateway→Adapter→Transcript→Analyzer from real source), 005 (B+C: sections 1,2,5,6 parts), 006 (Agent Lifetime Economics), 007 (E+F: sections 7,8,9,10 + KPI framing; deps 001,002,003,010 JSON only, not other fragments). Wave 2 is 5 wide (batches of 2).
- Wave 3 — 008 (deps 004-007, 011) assembles the single deliverable and reconciles contradictions between fragments.
- Wave 4 — 009 evidence-label / no-%-without-calc / numbers-vs-JSON checker (script + run) and fixes.
Rejected: one giant analyzer (mega-task, fails budget); a shared lib task (adds a wave; scripts instead import existing `reader.mjs` or are self-contained). Rejected: letting the planner pre-choose experiments; 007 chooses from evidence, candidates: (a) offline cache-prefix replay for DeepSeek route, (b) offline tenure/checkpoint replay on lifetime curves, (c) shadow telemetry-linkage dry run. Ambiguity default: if raw transcripts lack a signal (compaction marker, milestone, outcome), report UNKNOWN, never infer zero.
Evidence discipline: `usage` key absent ≠ 0; reader's `|| 0` coercion is a known C99 limitation to be quantified in 001, not fixed in `reader.mjs` (out of scope).
Privacy: outputs carry ids, sha1-12 hashes, counts only; no prompt text.

Raw-snapshot addendum decisions: extractors cross-check the JSON snapshot against raw transcripts (mismatch = finding); provider/gateway never inferred from model name; the two largest uncached groups (79.6%) judged real-cost vs recording-difference only on provenance evidence else UNKNOWN; #unattributed never assigned by guess; each R1–R8 audited for unverified cache assumption; go/no-go per optimization; no lifetime threshold without outcome evidence; cache-read ratio is not quota-savings ratio.

## §4 Test Plan
| Type | Test Name | Expected |
|------|-----------|----------|
| happy | provenance classifies fixture models into absent/zero/positive buckets | per-model counts exactly match fixture (e.g. model A 2 absent, 1 zero, 3 positive) |
| happy | trees script ranks fixture trees by agents then calls | rank order and agent/call/depth counts equal fixture truth |
| happy | implementer attribution counts calls per agent and uncached per invocation | numbers equal fixture truth |
| edge (missing data) | usage object lacking cache keys | counted `absent`, never added to `zero` bucket |
| edge (malformed) | malformed JSONL line / missing meta.json | counted in stats, script exits 0 |
| edge (boundary) | corpus with <20 trees / agent with 1 call / empty root dir | outputs fewer rows, no crash, cumulative curve length 1 |
| edge (privacy) | output grep for fixture prompt text | 0 hits |
| doc | each fragment test: required headings present, every claim line carries a label, UNKNOWN used where signal absent | grep/vitest checks pass |
| doc | assembled report has all 13 sections in order | section checker exits 0 |
| doc | checker verifies matrix rows per model, `#unattributed` subsection, go/no-go row per R1–R8 | exit 1 when any is removed from a seeded copy |
| edge | FR-012: fixture snapshot byModel disagrees with raw transcripts | snapshotCrossCheck lists model with both values |
| edge | FR-013: record whose only provider hint is the model name string | providerSignals "unknown"; verdict for largest groups defaults UNKNOWN |
| edge | streaming chunks, same message.id, differing cache_read | streamingChunkDisagreement=1, last chunk wins |
| happy | case127: fixture with a 127-agent-equivalent max turn / no turn with exactly 127 | case127 filled, or matched:false with the max-agents turn |
| edge | knee rule: call 6 = 5x median of calls 1-5; and a flat curve | knee index 6 labelled ESTIMATED; flat curve no knee; knee never emitted as a threshold/policy field |
| doc | checker claim-line and json: citation rules (SPEC FR-009) | seeded unlabeled bullet exits 1; mismatching `(json:...)` exits 1; matching passes |
| edge (concurrent/ordering) | attribution orphan agent overlapping two turns | stays unresolved, not assigned |
| doc | checker flags a seeded unlabeled % line and numbers disagreeing with JSON | non-zero exit on seeded bad doc, 0 on real doc |
Bugfix regression: N/A (no bugfix); the reader `|| 0` coercion is documented not fixed.

## §5 Verification
Project has no `lint`/`typecheck` script in package.json (verified: scripts include test, test:release-core, test:handoff, skill:audit only); stated explicitly, `node --check` is used on new `.mjs` files instead.
```
node --check scripts/audit/c100/*.mjs
yarn test tests/scripts/c100
node scripts/audit/c100/check-report.mjs docs/analysis/SUBAGENT-COST-C100-VALIDATION.md
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-C100-00N.md
```
Release gate if any `src/`/`template_project` file were touched (they must not be): `yarn test:release-core`. `git diff --stat -- src template_project .claude` must be empty.

## §6 Acceptance
- [ ] Report has sections 1–13 incl. Agent Lifetime Economics, cache-accounting confidence matrix, attribution gap (TASK-C100-004..008, 011).
- [ ] #unattributed resolved or explicitly unresolved, invocation-level attribution design (010, 011).
- [ ] Per-optimization go/no-go and R1–R8 cache-assumption audit (007).
- [ ] Task A answered with per-provider/model usage-field provenance and UNKNOWN where undeterminable (001, 004).
- [ ] Top-20 trees + separate 127-agent analysis, no waste claim without proof of duplicated work (002, 005).
- [ ] feature-implementer attribution productive vs avoidable (003, 005).
- [ ] Telemetry linkage gaps + minimal backward-compatible proposal, no schema change (004).
- [ ] R1–R8 ranked on 7 axes; ≤3 experiments with all required fields; go/no-go (007).
- [ ] Top-20 lifetime profiles, cumulative curves, marginal-cost, cache-metadata confidence (002, 006).
- [ ] Every claim labelled; no savings % without calculation; checker passes (009).
- [ ] No change under src/, template_project/, .claude/ (all tasks).

## Planner Report
PLANNER_MODEL: unic-opus
PLAN_REVIEW: Findings applied (round 2, no re-review)

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: made 007 depend only on JSON (not fragments) to keep the graph wide (wave 2 later grew to 5 tasks after TASK-C100-011 was added); moved checker script creation into 009 to keep files disjoint.
Revision 2 (coordinator addendum): added TASK-C100-010, -011; 001/002/003/004/006/007/008/009 amended; 001/002 trimmed to pass budget validator.
Known gaps: cannot pre-verify the transcripts contain compaction markers or the DeepSeek raw usage shape (stated as UNKNOWN-capable in tasks); Codex/omp not auditable.

## Plan Review Log

### Round 1 — 2026-10-08 · unic-opus
Status: Issues Found

COMPLETENESS:
  - Test Plan (PLAN §4) has no test for FR-012 snapshot-vs-raw mismatch reporting, FR-013 providerSignals "unknown" when model name is the only signal (model name != provider proof), streaming-chunk disagreement count (SPEC §10), the case127 entry, or the 2x-median knee rule. Add rows; these are core C100 guarantees currently untested.
  - SPEC FR-013 lacks an explicit rule that the real-cost vs recording-difference verdict defaults to UNKNOWN without provenance evidence (only in PLAN §3). Add to FR-013.
  - SPEC does not define Task A-F; PLAN uses "A+D", "B+C", "E+F" without a mapping in either doc. Add a one-line A-F legend to SPEC §2 so coverage is verifiable.
  - SPEC §8 experiments need "all required fields" (PLAN §6) but the field list is not enumerated anywhere (hypothesis, metric, abort, rollback, sample, etc.). Enumerate.
CONSISTENCY:
  - PLAN §3 says wave 2 is "5 wide"; Self-Audit says 007 dependence was changed "to keep the graph wide (wave 2 later grew to 5 tasks after TASK-C100-011 was added)". Reconcile.
  - FR-004 fragment covers only §3, §4 + trace/proposal, while PLAN §3 assigns §12 matrix to 004 too. Add §12 to FR-004.
  - PLAN §1 labels section 13 as "Attribution Gap Analysis" (the latter is §11). Fix wording.
  - Knee rule (SPEC §14, 2x median) vs "no lifetime threshold without outcome evidence": state that the knee is descriptive/ESTIMATED only and never a tenure/policy threshold.
CLARITY:
  - FR-009 "claim line", "numbers not matching JSON" are undefined; checker cannot be built deterministically. Define claim-line syntax (e.g. bullet/table row with [OBSERVED|ESTIMATED|UNKNOWN|HYPOTHESIS]) and the number-binding convention (e.g. `json:path`).
  - FR-004..008, 011 have no Given/When/Then; testability rests solely on FR-009 and heading checks. Acceptable if FR-009 is made precise.
  - FR-010 hardcodes "117"; state it is the snapshot count and the script must report the actual count.
SCOPE:
  - Focused, analysis-only; no src/template_project/.claude change, git-diff guard present. Honors missing != zero, #unattributed never guessed, cache-read ratio != quota savings, go/no-go per optimization, both addenda. No issue.
YAGNI:
  - none (8 tasks of fragments is heavy but justified by the deliverable structure).

NOTES: Honoring checks pass in the spec text; fix the test-plan gaps and checker definitions before task execution.

### Round 2 — findings applied without re-review
- Completeness: added PLAN §4 rows for FR-012 snapshot mismatch, FR-013 provider unknown (model-name-only), streaming-chunk disagreement, case127, knee rule; FR-013 now states default UNKNOWN verdict; SPEC §2 has Task A–F legend and fragment mapping; SPEC §8 enumerates the 11 required experiment fields.
- Consistency: wave-2 wording reconciled (5 tasks, self-audit note updated); §12 matrix added to FR-004; section 13 wording fixed (Agent Lifetime Economics is §11); SPEC §14 states knee is descriptive only, never a lifetime/tenure threshold.
- Clarity: FR-009 defines claim line, label token form, `%`-savings/calc rule and `(json:<file>#<path>)` number citation; FR-010 no longer hardcodes 117 (observed-at-planning value; script reports actual).
- Task files updated: 001 (provider/streaming/snapshot tests), 002 (case127, knee descriptive), 009 (checker rules), 004 (FR-004 headings).
