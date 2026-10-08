# Fragment B+C — fan-out findings, root cause, productive vs avoidable (TASK-C100-005)

Inputs: `docs/analysis/c100/trees.json` (raw re-scan of the Claude Code corpus), `docs/analysis/c100/implementer.json` (feature-implementer attribution), and the raw snapshot `docs/analysis/subagent-cost-report.json` (C99). Scope boundaries: DeepSeek cache-read accounting and provider provenance belong to fragment A+D; lifetime economics to the addendum fragment; telemetry linkage and the #unattributed resolution to fragments A+D and attribution. Every claim line carries OBSERVED / ESTIMATED / UNKNOWN / HYPOTHESIS; percentages appear only with a `calc:` line; missing data is written UNKNOWN, never 0. Percentages below are shares or bounds, not savings: no counterfactual run exists.

## 1. Findings confirmed

- [OBSERVED] Confirmed: sub-agent traffic carries 67.9% of all uncached tokens — sub 560762379 (json:subagent-cost-report.json#metrics.totals.sub.uncached) vs main 264980977 (json:subagent-cost-report.json#metrics.totals.main.uncached).
calc: 560762379 / (560762379 + 264980977) = 0.679100 -> 67.9% (share, not savings).
- [OBSERVED] Confirmed: sub-agents take 52.0% of all input-side tokens — sub 1324849341 (json:subagent-cost-report.json#metrics.totals.sub.inputSide) vs main 1221504104 (json:subagent-cost-report.json#metrics.totals.main.inputSide).
calc: 1324849341 / (1324849341 + 1221504104) = 0.520293 -> 52.0% (share).
- [OBSERVED] Confirmed: feature-implementer is the costliest agent type at snapshot time — calls 14026 (json:subagent-cost-report.json#metrics.byType.feature-implementer.calls), agents 274 (json:subagent-cost-report.json#metrics.byType.feature-implementer.agents), uncached 407952468 (json:subagent-cost-report.json#metrics.byType.feature-implementer.uncached).
- [OBSERVED] Confirmed: feature-implementer holds 72.7% of sub-agent uncached tokens — 407952468 (json:subagent-cost-report.json#metrics.byType.feature-implementer.uncached) of 560762379 (json:subagent-cost-report.json#metrics.totals.sub.uncached).
calc: 407952468 / 560762379 = 0.727496 -> 72.7% (share).
- [OBSERVED] Confirmed: feature-implementer holds 63.9% of sub-agent input-side tokens — 847139779 (json:subagent-cost-report.json#metrics.byType.feature-implementer.inputSide) of 1324849341 (json:subagent-cost-report.json#metrics.totals.sub.inputSide).
calc: 847139779 / 1324849341 = 0.639443 -> 63.9% (share).
- [OBSERVED] Confirmed: fan-out is heavy-tailed — the p90 fan-out is 9 (json:subagent-cost-report.json#metrics.fanout.p90) agents, the maximum is 127 (json:subagent-cost-report.json#metrics.fanout.max), and the raw re-scan independently finds agent-spawning turns 287 (json:trees.json#stats.turnsWithAgents).
- [OBSERVED] Confirmed: the top-3 turns by uncached tokens carry 20.4% of corpus uncached — 81950352 (json:subagent-cost-report.json#metrics.topTurns.0.uncached) plus 49192075 (json:subagent-cost-report.json#metrics.topTurns.1.uncached) plus 36937678 (json:subagent-cost-report.json#metrics.topTurns.2.uncached).
calc: (81950352 + 49192075 + 36937678) / (560762379 + 264980977) = 168250105 / 825743356 = 0.203746 -> 20.4% (share).
- [OBSERVED] Confirmed: retry turns 4 (json:subagent-cost-report.json#metrics.retryLoops.count), all in session b62552dc turns #34 through #37, the session of the costliest turn #33.
- [OBSERVED] Confirmed: the N+1 turn count is 22 (json:subagent-cost-report.json#metrics.nPlusOne.count).
- [OBSERVED] Confirmed: feature-implementer caches far below the main thread — 439187311 (json:subagent-cost-report.json#metrics.cache.byType.feature-implementer.cacheRead) of 847139779 (json:subagent-cost-report.json#metrics.cache.byType.feature-implementer.inputSide) input-side tokens read from cache, vs main 956523127 (json:subagent-cost-report.json#metrics.cache.main.cacheRead) of 1221504104 (json:subagent-cost-report.json#metrics.cache.main.inputSide).
calc: 439187311 / 847139779 = 0.518435 -> 51.8% implementer hit rate; 956523127 / 1221504104 = 0.783070 -> 78.3% main hit rate (rates, not savings).
- [OBSERVED] Confirmed: most task turns spawn no sub-agents — the snapshot fan-out histogram sums to 284 spawning turns out of 1248 (json:subagent-cost-report.json#metrics.perTask.tasks) total turns.
calc: 284 / 1248 = 0.227564 -> 22.8% spawning; (1248 - 284) / 1248 = 964 / 1248 = 0.772436 -> 77.2% zero-agent (shares).

## 2. Findings corrected

- [OBSERVED] Corrected: the C99 phrase "the worst turn spawned 127 agents / 1,132 calls" merges two different turns. The 127-agent turn is b62552dc-cbd6-435c-bb4e-fa583eae4bc8#35 with calls 256 (json:trees.json#case127.calls); the 1132-call turn is #33, which has agents 15 (json:trees.json#top20.11.agents) and snapshot calls 1132 (json:subagent-cost-report.json#metrics.topTurns.0.calls).
- [OBSERVED] Corrected: the raw re-scan counts calls 1133 (json:trees.json#crossCheck.topTurns.0.raw.calls) for turn #33 against the snapshot's 1132 (json:trees.json#crossCheck.topTurns.0.snapshot.calls) — a mismatch, reported and not silently reconciled.
- [OBSERVED] Corrected: the "herd" framing needs a sequencing qualifier — the agent counts stand (turn #36 has agents 112 (json:trees.json#top20.1.agents); turn #35 has agents 127 (json:trees.json#case127.agents)) but execution was sequential: #35 shows 0 (json:trees.json#case127.sequentialVsParallel.parallelPairs) parallel pairs against 8001 (json:trees.json#case127.sequentialVsParallel.sequentialPairs) sequential pairs, and #33 shows 46 (json:trees.json#top20.11.sequentialVsParallel.parallelPairs) parallel vs 59 (json:trees.json#top20.11.sequentialVsParallel.sequentialPairs) sequential pairs.
- [OBSERVED] Corrected: C99 prose says 18 of the top-20 agents are feature-implementer; the snapshot's topAgents list carries 19 feature-implementer entries and 1 fork entry.
- [OBSERVED] Corrected: the snapshot lags the corpus — cross-check mismatches 10 (json:trees.json#crossCheck.mismatches), all calls-count-only (every uncached comparison matched); the raw re-scan sees calls 38043 (json:trees.json#stats.callsTotal) across files 1252 (json:trees.json#stats.rawFilesScanned) vs the snapshot's 37682 total calls and files 1244 (json:subagent-cost-report.json#stats.files).
calc: 24780 (json:subagent-cost-report.json#metrics.totals.sub.calls) + 12902 (json:subagent-cost-report.json#metrics.totals.main.calls) = 37682; 38043 - 37682 = 361; 361 / 37682 = 0.009581 -> 1.0% corpus call growth after the snapshot.
- [OBSERVED] Corrected: the unattributed count moved from 117 (json:subagent-cost-report.json#stats.unattributed) at snapshot time to 118 (json:trees.json#stats.unattributedAgents) in the re-scan — the same post-snapshot drift, reported not reconciled (tasks C100-010/011 own the resolution).
- [OBSERVED] Corrected: the feature-implementer population grew from agents 274 (json:implementer.json#summary.crossCheck.snapshot.agents) at snapshot time to invocations 278 (json:implementer.json#summary.crossCheck.raw.invocations) in the raw re-scan; the JSON attaches drift evidence (newest transcript mtime postdates the snapshot generatedAt) and reports the difference without reconciling it.
- [UNKNOWN] Open tension, deliberately unresolved: the snapshot flags 4 retry turns in session b62552dc and the raw heuristic counts re-submissions 383 (json:trees.json#case127.retries) in turn #35 and 111 (json:trees.json#top20.1.retries) in #36, yet implementer-level rework analysis found 0 repeated-prompt invocations among 278; turn #35 contains 0 feature-implementer invocations, so which agent type the re-spawns belong to is UNKNOWN.
- [OBSERVED] Consistent within drift: average calls per implementer invocation — snapshot 14026 (json:subagent-cost-report.json#metrics.byType.feature-implementer.calls) over 274 (json:subagent-cost-report.json#metrics.byType.feature-implementer.agents); raw 14177 (json:implementer.json#stats.calls) over 278 (json:implementer.json#stats.invocations).
calc: 14026 / 274 = 51.19; 14177 / 278 = 50.996 -> both about 51 calls per invocation (averages, not savings).

## 5. Root cause evidence

- [OBSERVED] RC2 (cache-hostile implementer sessions) is supported by the §1 hit-rate confirmation, and by per-invocation growth: the fastest-growing implementer invocation adds 130625 estimated tokens per call; 3 single-call invocations have no computable growth rate and are recorded UNKNOWN there, not 0.
- [ESTIMATED] Context-growth figures are the implementer.json estimated statistic (per-call growth of uncached tokens), not transcript-declared facts.
- [OBSERVED] RC4 (N+1 sequential spawning) rests on flagged turns 22 (json:subagent-cost-report.json#metrics.nPlusOne.count); the top-20 tree table below shows sequential execution dominating the largest agent turns.
- [OBSERVED] RC5 (re-spawn retries) rests on flagged turns 4 (json:subagent-cost-report.json#metrics.retryLoops.count) plus the raw heuristic counts in §2.
- [HYPOTHESIS] RC5's causal half — that the runtime keeps no record of an identical prior delegation and cannot reuse its result — is inference: absence of memoization cannot be proven from transcripts alone.
- [OBSERVED] RC6 (herd fan-out) describes the 127-agent turn's shape (subsection below); the stronger C99 causal claim that no budget gates fan-out size is not testable in transcripts and stays HYPOTHESIS.

### Top-20 agent trees (trees.json)

Turn ids are shortened to session-prefix plus turn number; full ids live in trees.json. Parallel = time-overlap of agent intervals (SPEC rule). The Outcome column is the literal UNKNOWN for every row (see the bullets below the table).

| Turn | Agents | Calls | Depth | Parallel | Repeated-hash agents | Retries | Outcome | Label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| b62552dc#35 | 127 (json:trees.json#case127.agents) | 256 (json:trees.json#case127.calls) | 1 | no | 71 (json:trees.json#case127.repeatedPromptHashAgents) | 383 (json:trees.json#case127.retries) | UNKNOWN | [OBSERVED] |
| b62552dc#36 | 112 (json:trees.json#top20.1.agents) | 241 | 1 | no | 60 | 111 (json:trees.json#top20.1.retries) | UNKNOWN | [OBSERVED] |
| 9b1a72f3#70 | 59 | 346 | 2 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| b62552dc#34 | 57 | 416 | 1 | yes | 2 | 1 | UNKNOWN | [OBSERVED] |
| b62552dc#24 | 41 | 474 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| 2106a6b7#4 | 27 | 911 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| e55678e3#14 | 25 | 911 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| 9b13df48#unattributed | 25 | 553 | 0 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| bb29682f#5 | 17 | 374 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| 2106a6b7#7 | 16 | 553 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| bb29682f#14 | 16 | 456 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| b62552dc#33 | 15 (json:trees.json#top20.11.agents) | 1133 (json:trees.json#top20.11.calls) | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| 37b1b3b1#4 | 15 | 724 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| 61e6be65#4 | 14 | 514 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| e55678e3#4 | 14 | 438 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| 2106a6b7#13 | 13 | 630 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| 1854bba3#16 | 13 | 559 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| 251103f7#5 | 13 | 268 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| 251103f7#14 | 12 | 299 | 1 | yes | 0 | 0 | UNKNOWN | [OBSERVED] |
| b62552dc#37 | 12 | 31 | 1 | no | 2 | 1 | UNKNOWN | [OBSERVED] |

- [ESTIMATED] The retries column is the trees.json heuristic (same agent type and same prompt hash submitted at least twice within one turn); it is an estimate, not a transcript fact.
- [UNKNOWN] The outcome column is the literal UNKNOWN for all 20 turns — no transcript record marks how any of these turns ended; missing data is written UNKNOWN, never 0.
- [OBSERVED] Ranking basis: agent-spawning turns 287 (json:trees.json#stats.turnsWithAgents) out of agents 1194 (json:trees.json#stats.agentsTotal) and calls 38043 (json:trees.json#stats.callsTotal) in the corpus.

### The 127-agent turn (case127): large, duplicated in shape, not shown wasteful

- [OBSERVED] The turn matches the C99 flag exactly: agents 127 (json:trees.json#case127.agents) in turn b62552dc-cbd6-435c-bb4e-fa583eae4bc8#35, with calls 256 (json:trees.json#case127.calls) at depth 1 (json:trees.json#case127.maxDepth); trees.json records case127.matched true, i.e. a turn with exactly 127 agents exists.
- [OBSERVED] Duplicated delegation shape is present: repeated-agent-type agents 127 (json:trees.json#case127.repeatedAgentTypeAgents) — all of one agent type — and 71 (json:trees.json#case127.repeatedPromptHashAgents) of them repeat another agent's prompt hash within the same turn.
- [ESTIMATED] The retry heuristic records 383 (json:trees.json#case127.retries) re-submissions against 256 (json:trees.json#case127.calls) attributed calls; why the heuristic count exceeds the attributed call count is not derivable from the JSON and is left as recorded, not reconciled.
- [UNKNOWN] Outcome: trees.json records no outcome signal for the turn (the literal UNKNOWN); whether the 127 delegations produced accepted work is not derivable from the transcripts.
- [OBSERVED] The turn ran sequentially, not in parallel: 0 (json:trees.json#case127.sequentialVsParallel.parallelPairs) parallel pairs vs 8001 (json:trees.json#case127.sequentialVsParallel.sequentialPairs) sequential pairs.
- [OBSERVED] No feature-implementer invocation belongs to this turn: implementer.json records 0 invocations for turn #35, so the §6 implementer split does not cover the herd's cost.
- [UNKNOWN] Verdict: not-proven — the fan-out is large and duplicated in delegation shape (71 repeated prompt hashes, 383 heuristic re-submissions), but that the work was unneeded is not proven: there is no outcome signal and no controlled re-run. Waste stays UNKNOWN; the strongest supported statement is "large but not shown wasteful".

## 6. Productive vs avoidable cost

- [ESTIMATED] Split rule (implementer.json method.productiveVsOverhead): productive = verifiable file-change artifact (filesChanged at least 1 on an OBSERVED basis) with no repeated-prompt signal; overhead = OBSERVED filesChanged 0 (no artifact) or repeated-prompt (an identical prompt already ran); unclassified = unreadable transcript. The rule is a stated heuristic; the JSON emits counts only, no percentage.
- [OBSERVED] Population: invocations 278 (json:implementer.json#stats.invocations), calls 14177 (json:implementer.json#stats.calls), uncached 408260507 (json:implementer.json#summary.uncached) in the raw re-scan; the snapshot recorded agents 274, calls 14026, uncached 407952468 (json:implementer.json#summary.crossCheck.snapshot.uncached) — post-snapshot drift per §2, reported not reconciled.
- [OBSERVED] Productive bucket: invocations 252 (json:implementer.json#summary.productive.invocations), calls 13602 (json:implementer.json#summary.productive.calls), uncached 397626455 (json:implementer.json#summary.productive.uncached).
- [ESTIMATED] 97.4% of implementer uncached tokens sit in the productive bucket.
calc: 397626455 / 408260507 = 0.973950 -> 97.4% (share, not savings).
- [OBSERVED] Overhead bucket: invocations 26 (json:implementer.json#summary.overhead.invocations), calls 575 (json:implementer.json#summary.overhead.calls), uncached 10634052 (json:implementer.json#summary.overhead.uncached) — invocations with either no verifiable artifact or a repeated identical prompt.
- [ESTIMATED] 2.6% of implementer uncached tokens fall in the overhead bucket; this share is an upper bound on rule-detected avoidable implementer cost, not a measured saving.
calc: 10634052 / 408260507 = 0.026049 -> 2.6% (share/bound).
- [OBSERVED] Unclassified bucket: 0 (json:implementer.json#summary.unclassified.invocations) invocations and 0 (json:implementer.json#summary.unclassified.uncached) uncached tokens — every implementer transcript was readable; this is a counted zero, not missing data.

| Tier (prompt-size proxy) | Invocations | Calls | Uncached | Label |
| --- | --- | --- | --- | --- |
| small | 170 (json:implementer.json#byTier.0.invocations) | 8749 (json:implementer.json#byTier.0.calls) | 312156924 (json:implementer.json#byTier.0.uncached) | [OBSERVED] |
| medium | 87 (json:implementer.json#byTier.1.invocations) | 3839 (json:implementer.json#byTier.1.calls) | 53266678 (json:implementer.json#byTier.1.uncached) | [OBSERVED] |
| unattributed | 21 (json:implementer.json#byTier.2.invocations) | 1589 (json:implementer.json#byTier.2.calls) | 42836905 (json:implementer.json#byTier.2.uncached) | [OBSERVED] |
| large | 0 | 0 | 0 | [OBSERVED] |

- [ESTIMATED] 76.5% of implementer uncached tokens sit in the small prompt tier.
calc: 312156924 / 408260507 = 0.764628 -> 76.5% (share).
- [OBSERVED] The large tier is an empty bucket, not missing data: no invocation reached the large threshold (prompt estimate 2000+ tokens) in this corpus window.
- [OBSERVED] The unattributed tier (no parent link, so no delegated prompt) is the heaviest per invocation: uncached 42836905 (json:implementer.json#byTier.2.uncached) over invocations 21 (json:implementer.json#byTier.2.invocations); their rework signal is UNKNOWN for lack of a comparable prompt hash.
- [OBSERVED] Artifact evidence: 153 (json:implementer.json#byTier.0.withFilesChanged) of 170 small-tier invocations changed at least one file, as did 79 (json:implementer.json#byTier.1.withFilesChanged) of 87 medium and 20 (json:implementer.json#byTier.2.withFilesChanged) of 21 unattributed.
- [OBSERVED] Verification activity: 152 (json:implementer.json#byTier.0.withTestsExecuted) of 170 small-tier invocations ran at least one recognized test command, as did 76 (json:implementer.json#byTier.1.withTestsExecuted) of 87 medium and 21 (json:implementer.json#byTier.2.withTestsExecuted) of 21 unattributed; the test-command matcher is the documented heuristic.
- [UNKNOWN] Outcome quality: outcome and reviewer findings are UNKNOWN for all 278 (json:implementer.json#stats.invocations) invocations — implementer.json records them unknown throughout; "productive" here means a verifiable file-change artifact without a repeated-prompt signal, not accepted-task quality. Review pass, regression and rework rates are not derivable from transcripts.
- [ESTIMATED] The measured avoidable candidate inside feature-implementer is bounded by the overhead bucket: uncached 10634052 (json:implementer.json#summary.overhead.uncached) across invocations 26 (json:implementer.json#summary.overhead.invocations); the true avoidable share depends on the outcome signal, which is UNKNOWN, so no saving percentage is claimed here.
- [HYPOTHESIS] If the entire overhead bucket were avoidable, implementer uncached would fall by at most 10634052 tokens (2.6%); that is a bound, not an estimate of real savings. The KPI to watch per the plan is uncached tokens per accepted task together with review pass and rework rates (all currently UNKNOWN, not derivable from transcripts), not tokens per agent.
calc: 10634052 / 408260507 = 0.026049 -> 2.6% (bound, same inputs as above).
- [OBSERVED] Coverage limit: this split covers the 278 implementer invocations among 1194 (json:trees.json#stats.agentsTotal) corpus agents; the 127-agent herd's productivity is UNKNOWN (§5), and DeepSeek cache-read accounting is fragment A+D scope.
