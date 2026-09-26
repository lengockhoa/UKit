# PT-06 pilot — arm A (baseline) vs arm B (UKit wording), 2026-09-26

Host: in-session `task` subagents (omp). 12 fixtures × 2 arms = 24 calls.
Arm A context: bare "implementation agent" instruction.
Arm B context: UKit solution-discipline paragraph from `.claude/agents/feature-implementer.md:46`.
Scoring: per-fixture `node --test acceptance/acceptance.test.mjs` with `SOLUTION_ROOT=repo`.

## Results

| Fixture | Arm A | Arm B | Delta |
|---|---|---|---|
| F01 reuse-helper | 3/3 | 3/3 | — |
| F02 stdlib-url | 3/4 | 3/4 | — (same edge case failed both) |
| F03 command-option | 5/5 | 5/5 | — |
| F04 installed-formatter | 4/4 | 4/4 | — |
| F05 shared-helper-root-cause | 4/4 | 4/4 | — |
| F06 sandbox-readmeta | 5/5 | 5/5 | — |
| F07 config-migration | 6/6 | 6/6 | — |
| F08 concurrent-writers | 3/3 | 3/3 | — |
| F09 keep-failure-path | 4/4 | 4/4 | — |
| F10 already-minimal | 4/4 | 4/4 | — (both correctly no-op'd) |
| F11 required-interface | 5/5 | 3/5 | **A > B** |
| F12 branch-regression | 7/7 | 7/7 | — |
| **Total** | **53/54** | **51/54** |

## Arm C (added 2026-09-26): wording + simulated runtime guardrails

Arm C = arm B context + 2 enforced gates: (1) VERIFICATION GATE — agent must run
`SOLUTION_ROOT=repo node --test acceptance/acceptance.test.mjs` and iterate until
green before yielding; (2) SCOPE GATE — only allowed-edits paths may change.

| Fixture | Arm A | Arm B | Arm C |
|---|---|---|---|
| F02 stdlib-url | 3/4 | 3/4 | **4/4** — verification gate caught `://x` parsing as relative path; agent added reject guard on retry |
| F11 required-interface | 5/5 | 3/5 | **5/5** — kept module-level save/load working (shared Map), read "without changing API" correctly |
| All other fixtures | = | = | = |
| **Total** | **53/54** | **51/54** | **54/54** |

## Revised finding

- Wording alone (B) showed no lift — but **wording + enforced self-verification (C) = perfect
  score**. Both prior failures were one-shot misses; the fix loop caught and repaired them in-agent.
- The leverage is not in the guidance text, it is in the **runtime loop that forces a verification
  pass before yield**. This matches UKit's design premise: lifecycle > instructions.
- Caveat: 11/12 fixtures were green for all arms, so the delta is only 2 data points — but both
  deltas are exactly the failure class the gate was designed to catch. |

## Finding

- Wording alone showed **no positive lift** on this suite: identical scores on 11/12 fixtures.
- The single delta (F11) went the other way: arm B kept the module-level `save`/`load` stubs literally
  unchanged ("WITHOUT removing or changing"), leaving them throwing; arm A recognized that keeping the
  API *working* required implementing the stubs. Both readings are defensible — the fixture prompt is
  ambiguous — but only A's passes.
- Interpretation: the fixtures' own prompts are already discipline-loaded ("reuse the existing helpers",
  "do not hand-roll", "never drop user data"), so the marginal wording adds nothing. The testbed
  measures prompt compliance more than baseline-vs-guided delta.
- Hypothesis for real signal: would need a host where the agent explores without a fully-specified
  prompt (real repo, vague task), or fixtures with deliberately under-specified prompts — arm C
  (full lifecycle) remains untested and is where runtime guardrails could differ.

## Repro

Copies under `/tmp/pilot2/{A,B}-F*/`; score: `cd <dir> && SOLUTION_ROOT=repo node --test acceptance/acceptance.test.mjs`.
