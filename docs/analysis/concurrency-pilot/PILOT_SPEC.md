# Frozen pilot execution specification

One sequential pair, child caps 2 then 4. Main outside cap; all model roles, including main and retries, included in usage/time. Same host binary/version, model identifiers and effort high. Main/review: CLI alias opus, configured mapping unic-opus. Implementation/fix: CLI alias sonnet, configured mapping unic-sonnet. Pin inherited mapping and endpoint; no fallback or credential transport change. Record requested/init/assistant identifiers; hidden provider backend identity remains UNKNOWN. This corrects agent-selected full IDs before either arm ran; owner required same models/tiers across arms, not those unverified IDs. No fallback. No development conversation, previous arm solution, review, transcript or cache files supplied to an arm.

## Work

Implement four independent modules against immutable acceptance tests in fixtures/:

- F1 owns fixtures/a/slug.py. slugify(text): lowercase, ASCII accent folding, separator collapse/trim, empty/symbol-only -> empty. Reviewer checks Unicode normalization and input-dependent exceptions.
- F2 owns fixtures/b/ratelimit.py. TokenBucket(rate, capacity, clock): initially full; allow consumes one if available; elapsed-time refill, fractional tokens, capacity clamp. Use injected deterministic clock, no sleeps. Define and test invalid parameters and backward-clock behavior explicitly.
- F3 owns fixtures/c/parse.py. parse_kv(text): newline records, blank lines ignored, split first equals, duplicate raises ValueError naming key. Define/test malformed records; preserve additional equals in values.
- F4 owns fixtures/d/merge.py. merge(left, right): recursively merge dictionaries; right wins; lists replace; neither input mutated. Reviewer tests nested alias isolation and scalar/dict replacement.

No frozen acceptance-test edits. Review may add scoped tests in the owned task's tests directory. No cross-task writes. No tool that executes commands, starts nested agents or reaches external services is exposed to model workers. The external harness runs tests and passes exact results to reviewers/main; inability to run a shell is not permission to claim tests were run.

## Dispatch and acceptance

Main first acknowledges the fixed plan and quality floor. Rolling dispatch uses ready reviews before new implementations, then F1..F4 order, with a single shared active-child cap across implementation, review and fix/re-review. Review only starts after implementation and its deterministic test result. One fix/re-review reserve across the whole arm. No extra arm or whole-benchmark retry. Final main receives integrated test results, scoped diffs/hashes and reviewer verdicts. Acceptance requires all frozen and reviewer-added tests passing, four explicit current approvals, unchanged frozen tests, no ownership conflicts and final main acceptance. Interrupted/failed work stays INCOMPLETE; never lower quality to obtain PASS.

## Measurement

Per arm maximum 45 minutes, pair 90 minutes, monotonic elapsed time including main, all worker roles, tests and retries. At observed 600000 non-cache input+output, 4000000 cache-read or 200000 cache-write: close dispatch and request termination of owned CLI process groups, bounded grace then kill. Cancellation is not a refund. Collect late local output; remote usage may remain UNKNOWN. Missing required usage fields closes dispatch and makes comparison inconclusive. Report raw fields and coverage; provider input/cache disjointness is an explicit unresolved normalization assumption, not billing proof. Do not sum cumulative result counters with per-message counters.

Usage observation for this host is delayed final-result-only per independently supervised CLI session: genuine assistant messages omit cache fields and may contain placeholder zeros; final result provides all four numeric fields. Count each final result once, never add message/modelUsage. Missing final fields stop dispatch with UNKNOWN. Host aggregate is observed usage, not independently verified provider billing or hidden-attempt coverage. Full request input below 100000 is a context-sizing target and post-hoc check, not a pre-send guarantee; actual per-request usage is UNKNOWN on the probed stream. Keep prompts scoped and short; no automatic retries by the harness. Host/provider-internal attempts not exposed in usage remain UNKNOWN. Record worker lifecycle, peak, queue delay, test counts, rework, errors/retries/conflicts, usage coverage, observed overshoot and context evidence. A 20% speed improvement is a preliminary criterion, not statistical proof or authority to change defaults/BAGuide.
