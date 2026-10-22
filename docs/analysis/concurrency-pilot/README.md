# Independent concurrency pilot — proposal, NOT executed

Owner approval is required for paid model calls. The mock semaphore probe is free and is NOT a paid 2-vs-4 result.

## Frozen workload

Freeze this directory with `git archive <release-tag> docs/analysis/concurrency-pilot` and record SHA256. Extract twice to new empty directories outside any live project. Both arms start with exactly these tests and missing implementations; never copy solutions, review text, caches, or agent transcripts between arms. Test dependencies/environment are identical (Python + pytest). Do not change the acceptance tests to obtain PASS.

| Task | Owned implementation | Scope / acceptance | Independent review |
|---|---|---|---|
| F1 | fixtures/a/slug.py | `slugify`: lowercase, ASCII accent folding, separator collapse/trim, empty/symbol-only -> empty; pass test_slug.py | Unicode normalization, no input-dependent exception, additional edge checks |
| F2 | fixtures/b/ratelimit.py | `TokenBucket(rate,capacity,clock)`, initially full, consume one/allow, refill elapsed time, clamp capacity; pass test_bucket.py | deterministic injected clock, fractional refill, no real sleeps, invalid parameters and backward-clock behavior explicitly defined/tested |
| F3 | fixtures/c/parse.py | `parse_kv`: newline records, blank lines ignored, split first equals only, duplicate raises ValueError naming key; pass test_parse.py | malformed record handling explicitly defined/tested, duplicate and value-equals preservation |
| F4 | fixtures/d/merge.py | recursive dict merge, right value wins, list replacement, neither argument mutated; pass test_merge.py | nested alias isolation tested, scalar/dict replacement consistent |

Reviewers may add scoped tests, not weaken frozen AC. Implementers must document unspecified edge behavior consistently; same written spec goes to both arms. Four scopes are disjoint. Main integrates all four and runs all tests, checks diff/ownership, and accepts only explicit reviewer approval on the latest implementation. One fix/re-review reserve across the set; otherwise mark incomplete, never lower review quality.

## Controls and dispatch

- Sequential arms A cap=2 and B cap=4; one pair is preliminary, not statistical evidence. Same rolling dispatch policy and task order F1..F4, reviews become ready after implementation. Main outside cap; all child roles and retries inside cap.
- Pin identical host/model versions: main and review `claude-opus-5-5`, implementation `claude-sonnet-5-5`, high reasoning effort in both arms. If unavailable, do not substitute silently: record a revised proposal before any paid run.
- Every child is a separate supervised host process with nested task spawning disabled. External process admission must use the probe's semaphore abstraction; a prompt/config alone is not enforcement. Log real process spawn/close and role/id. A separate negative-control mock saturates the cap before releasing slots; queued jobs must not start early.
- `node run-probe.mjs` demonstrates only mock process admission. It is NOT the paid harness. Before a paid run, connect actual host processes to the same admission boundary, test spawn failure/cancellation, and prove there is no alternate/nested spawn path. No claim that omp's native task cap is verified.

## Whole-workflow budget proposal

Per arm non-cache ceiling: main 100k + implementation 4×50k + review 4×50k + retry reserve 100k = **600k input+output**. Both arms **1.2M non-cache tokens**. These are allocations, not historical job-size predictions. Review and verification quality never shrink to fit: ceiling exhaustion yields INCOMPLETE.

Also propose cache-read ceiling **4M/arm (8M pair)** and cache-write **200k/arm (400k pair)**, separately accounted. Hence a conservative sum-of-fields upper budget is 4.8M/arm, 9.6M/pair *only if provider schema confirms the four fields are disjoint*. No dollar ceiling inferred from provider-reported cost. At most 45 minutes/arm, 90 minutes/pair, including review/retries/main.

Admission/stop is a required preflight, not a claim about existing host token controls:
1. All requests (main included) go through a supervised request boundary. Before sending, use provider-supported token counting for the **entire** serialized request including system, tools, conversation, cache read/write input. Full input must be <100,000 tokens; use a smaller routine context rather than approaching that limit. Cumulative job usage is not per-request input.
2. Reserve the worst-case new request input plus configured maximum output against its role and arm budgets, and conservatively reserve all input against each applicable cache category until usage is reconciled. Never dispatch if reservation exceeds remaining capacity. If provider cannot count full requests or expose reliable disjoint usage, **do not start**; a post-hoc usage report is not a hard token cap.
3. Stream/provider usage settles each reservation once per unique request/message id. Determine whether input includes cache fields from the provider schema: never sum `totalTokens` with component fields; never assume `input` is exclusive without evidence. Report raw input/output/cacheRead/cacheWrite, normalized disjoint values, request count and maximum full prompt. Missing fields are UNKNOWN, not zero. Host cumulative job counters must not be added again to message usage.
4. On exhaustion/time limit/collision/stale approval: close admission, cancel in-flight requests, terminate supervised process groups (TERM, bounded grace then KILL), await close, retain partial evidence. Reservation includes in-flight maxima so stop is not merely reactive. Prove this with mock requests before owner-approved paid execution. Do not kill real BAGuide sessions.

Historical ~145k per-review-job figure was cumulative, not evidence of a request above 100k. BAGuide aggregates cannot alone establish provider input/cache semantics or a dollar cap. The prepared fixture does not depend on live backlog readiness.

## Result acceptance

Both arms: all four AC suites + integrated suite pass; reviewer approval is current, no ownership conflicts, same quality floor; budgets and enforced peaks recorded. Compare wall-clock, input/output/cache fields, rework, review queue time vs execution time. B is provisionally favorable only if ≥20% faster without extra rework or quality loss. Failure, cap hit, unsupported metering, or enforcement failure -> inconclusive. No pilot has been run.
