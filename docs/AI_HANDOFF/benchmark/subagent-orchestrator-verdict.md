# Subagent Orchestrator — Golden Eval Verdict (TASK-C89-007)

> 2026-09-28 · corpus `so-corpus-r1` · baseline sha `d86c0be7` · rubric `so-rubric-v1`
> arms: `A-current-handoff`, `B-single-strong`, `C-no-pruning` — compared baseline `A-current-handoff` vs candidate `C-no-pruning`

## Verdict: **INCOMPARABLE**

Evidence-backed, not automatic promotion: the evaluator publishes a
verdict and reasons only — it never writes config or flips a stage.

## Per-class quality gate

| class | fixtures | baseline runs | candidate runs | gate | comparable | candidate critical | savings |
|---|---|---|---|---|---|---|---|
| trivial | 1 | 0 | 0 | unknown | false | 0 | — (usage_tokens_missing) |
| retrieval | 2 | 0 | 0 | unknown | false | 0 | — (usage_tokens_missing) |
| debug | 2 | 0 | 0 | unknown | false | 0 | — (usage_tokens_missing) |
| review | 1 | 0 | 0 | unknown | false | 0 | — (usage_tokens_missing) |
| continuation | 2 | 0 | 0 | unknown | false | 0 | — (usage_tokens_missing) |
| constraint | 1 | 0 | 0 | unknown | false | 0 | — (usage_tokens_missing) |
| failure | 3 | 0 | 0 | unknown | false | 0 | — (usage_tokens_missing) |

## Savings (provenance-gated)

No reportable savings — `usage_tokens_missing`. Unknown usage is never reported as zero, never a fabricated number.

## Independent reviewer (seeded defect)

No reviewer evidence recorded (1 review fixture(s)) — evidence missing, not assumed.

## VM-lane promotion (advisory)

Sampled runs: 8 (floor 9).
promote() verdict verbatim: stage=`shadow` promoted=`false` reason=`evidence:runs:8<9`.
Replay comparison artifact: none recorded.

## Stage & rollout

- Stage grammar: `off → shadow → canary → default` — unchanged by this evaluation (true).
- Rollback route: promote(config,{rollback:true}) resolves stage "off" instantly — deterministic owners authoritative, zero VM calls.
- The operator, not the evaluator, chooses any rollout. Live `ukit vm run` evidence at canary/default is input, not license.

## Context & deferred work

Verdict is INCOMPARABLE: no scored fixture runs were recorded on this host
(all lanes remain `unsupported-probe` — live in-host E2E not yet proven),
and the VM evidence store holds fewer than the COMPARABLE_RUNS floor. This is
an evidence verdict, not a failure: quality claims, savings and rollout are all
held pending real runs.

SO-008/009 (budget checkpoints, small-model retrieval/extraction, adaptive
policies) remain deferred: SPEC §10 FR-08 requires good evidence from this
eval before any follow-on task set — INCOMPARABLE provides none, so no
follow-on promotion, rollback or adaptive policy work is licensed by this run.

## Reasons

- class:trivial:coverage_missing
- class:retrieval:coverage_missing
- class:debug:coverage_missing
- class:review:coverage_missing
- class:continuation:coverage_missing
- class:constraint:coverage_missing
- class:failure:coverage_missing
- savings:usage_tokens_missing

Dropped runs (non-comparable coordinates): 0.
