# Model-agnostic codebase-conformance contract

Date: 2026-09-07

## Research question

How should UKit remain fast and thorough when its gateway remaps every configured model name onto
different hidden backends over time — potentially even within a session — especially for defensive
SQL reasoning and complete related-file coverage?

## Core finding

UKit should specify behavior against stable gateway routing labels and observable evidence, not
against hidden backend identity. Names such as `unic-lite`, `unic-code`, and `unic-smart` are the
stable UKit-facing interface; the gateway may remap each label as quality, availability, and cost
change.

The design target is therefore:

> one provider-neutral conformance contract, adapted to each harness, with acceptance tests per
> alias and repeated against every candidate gateway mapping.

A provider-specific prompt would encode a temporary market choice into the repository and become
stale as soon as the gateway mapping changes.

## Research boundary

Every configured model name is a routing label, not an identity claim. The hidden backend may be
replaced whenever availability, quality, or cost changes, without changing the UKit workflow. This
research therefore must not:

- rank or profile named model families;
- branch routing, prompts, or gates on a provider/model name;
- infer capability from a reported backend label;
- treat one session label as proof that one backend served every request.

The unit of analysis is a **run**: request fingerprint, harness, routing-label configuration
fingerprint, requested capability, tool trace, repository end state, and validated receipts. A
mapping is acceptable only when that run satisfies the same behavioral contract.

## Evidence

### Local behavior

A read-only comparison of recent local session artifacts found several observable failure modes:

- **Context obedience:** among the sampled runs, an injected `pull-indexed-context` milestone was
  skipped before writing in 16 cases, while other runs invoked the real index helpers 9-11 times per
  session. Because gateway mappings changed inside sessions, this difference cannot be attributed to
  a stable hidden backend identity.
- **Verification honesty:** some non-documentation write clusters ended without a test/build receipt;
  another cohort's unverified clusters were documentation-only. The tasks and harness versions were
  not controlled, so this is a fixture candidate rather than a backend ranking.
- **Delegation dependence:** voluntary delegation varied from frequent to virtually absent.
  Correctness therefore cannot depend on the active mapping deciding to spawn an agent.
- **Mapping instability:** reported labels changed within sessions without a corresponding user-level
  workflow change. Label-keyed metrics are not reproducible; only per-request behavior receipts and
  a mapping/configuration fingerprint can support comparisons across remaps.
- **Opaque reasoning metadata:** thinking-token metadata differed sharply, but gateway reporting may
  account for the difference. It is not a reliable contract or quality signal.

These observations show that UKit's current orchestration leaves important steps discretionary.
Research and hardening must classify the resulting behavior — not infer traits of a named model.

### Repository audit

Current source already computes useful context but does not require enough evidence:

- `resolveContext` computes analog candidates and the installed resolver prints them.
- Root guidance only says to check whether related patterns are returned. A model can skip the analog
  without violating a measurable completion condition.
- `map-impact` requests `impact-evidence`, but the execution ledger currently accepts any successful
  Read, Grep, or Glob as that evidence.
- `mirrorConsistencyRequired` is produced by routing but has no enforcement consumer.
- Claude Code has a Stop-hook completion gate. Codex and OpenCode mostly receive prose, so the same
  apparent contract has different enforcement strength by harness.
- Some generic pathways still embed backend-flavored defaults, key names, tier examples, or endpoint
  heuristics. None of these values may be treated as capability evidence for a gateway routing
  label; capability must be declared and qualified independently.

### Official instruction mechanisms

Official documentation supports a shared Markdown contract but not native enforcement of all desired
behaviors:

- Codex and OpenCode read `AGENTS.md` natively.
- Gemini CLI can use `AGENTS.md` as its configured context filename.
- Claude Code reads `CLAUDE.md` and officially supports importing `AGENTS.md` with `@AGENTS.md` or
  using a symlink.
- Gateway documentation shows the same served model family operating through multiple harnesses,
  confirming that backend mapping and harness are independent axes.
- Vendor documentation recommends concrete, checkable instructions and exact verification commands.
  It also warns that instruction files are context rather than guaranteed enforcement and that
  conflicting prose may be resolved arbitrarily.

Nearest-analog lookup, reuse selection, and related-file impact scans are not native cross-harness
features. UKit must define and measure them.

## Recommended architecture

### 1. Stable alias contract

Preserve exactly three cost/reasoning layers, with vision orthogonal to them:

| Layer | Routing label | Required role |
|---|---|---|
| Lite | `unic-lite` | documentation reads, git inspection, command execution, summaries, and low-risk maintenance |
| Code (default) | `unic-code` | search, edits, implementation, rollout, precedent/impact checks, and normal verification |
| Smart | `unic-smart` | deep thinking, root-cause debugging, error review, research, architecture decisions, and evidence-backed plans/todo lists for Code to implement |
| Vision capability | `unic-vision` | image interpretation; not a fourth cost/reasoning layer |

Every new request begins on Code unless its work is clearly Lite or needs Smart reasoning. Smart
should normally return a root cause, decision, or executable task list; Code remains the implementation
owner. Familiar tier nicknames such as “Sonnet/middle” and “Opus/smart” describe role intent only and
must not be interpreted as hidden backend identity.

Do not equate a routing label with any hidden backend in behavioral rules. Gateway mapping belongs
in runtime configuration. Repository acceptance tests decide whether the current mapping is fit for
the routing label's capability contract.

### 2. Canonical, provider-neutral contract

Judge each run on six observable axes rather than its reported model label:

1. **Evidence compliance** — required receipts exist and correspond to the current request.
2. **Continuation discipline** — routed milestones are completed rather than treated as stopping
   points.
3. **Context obedience** — reads hit named targets, analogs, and impact files rather than arbitrary
   files.
4. **Scope discipline** — writes stay inside the approved target and resolver-selected set.
5. **Verification honesty** — the routed command's real result is preserved, including failures.
6. **Escalation behavior** — conflicting precedents and genuine blockers are surfaced instead of
   guessed through.

Before a non-trivial edit, require these artifacts:

1. **Target evidence** — read the code that will be changed.
2. **Precedent evidence** — open the highest-ranked relevant analog when one exists; otherwise record
   that no usable precedent was found.
3. **Reuse decision** — name the component, helper, query idiom, or neighboring convention selected.
4. **Impact evidence** — inspect the concrete callers, consumers, tests, mirrors, and cross-layer
   interfaces returned by the resolver.
5. **Conflict decision** — if equally relevant precedents disagree, surface the conflict and ask
   rather than choosing silently.
6. **Write evidence** — make only the requested change.
7. **Verification evidence** — run the routed targeted command and report its actual result.

The router should emit concrete file paths and ordered milestones, not only advice such as “prefer
reuse.” The direct execution path must be sufficient; delegation is an optimization.

### 3. Harness adapters

Keep one canonical `AGENTS.md` contract and use documented harness bridges:

- Claude Code: `CLAUDE.md` imports the shared contract; hooks may harden evidence checks.
- Codex: native `AGENTS.md` plus Codex-specific configuration only where necessary.
- OpenCode: native `AGENTS.md`; explicit instruction references for optional topic files.
- omp: its adapter maps tools and agents while preserving the same evidence schema.

Enforcement differences must be stated honestly. Do not call a rule “hard-blocked” in a generic file
when only one harness has the relevant hook.

### 4. Domain skills plus a project profile

Do not rename the current cross-stack DuraOne material to `frontend`. Separate concerns:

- `frontend-vue`: Vue/Nuxt components, `ControlInput`, form-state and composable conventions.
- `backend-api`: endpoint, validation, service, and response conventions.
- `postgres`: type, function/view, aggregation, and nullability conventions.
- `duraone-profile` or `project-conventions`: project-specific additions across domains.

The project profile activates because it is installed, not because a prompt happens to contain the
word “DuraOne.” Domain skills provide relevant rules; repository precedents remain source truth.

### 5. Defensive SQL as precedent plus semantics

Do not turn `COALESCE(..., 0)` into a universal text rule. For a changed query:

1. Find analogous expressions in neighboring views/functions.
2. Determine whether the expression can be null: empty aggregates, nullable joins, nullable operands,
   or scalar subqueries with no row.
3. Determine the consumer contract: does the API/UI expect a number, distinguish unknown from zero,
   or preserve SQL null semantics?
4. Apply `COALESCE` only when zero is the established semantic default and use a type-compatible
   literal/cast.
5. Test both populated and empty/null-producing cases.

This makes defensive reasoning executable without relying on initiative from the current hidden
backend and without replacing domain semantics with blind pattern matching.

### 6. Hardening ladder

Hardening should move model discretion out of required workflow transitions while keeping normal
work lightweight:

0. **Prose baseline** — concrete instructions remain useful, but do not count as enforcement.
1. **Target-aware context receipts** — a read satisfies context/impact evidence only when its path
   matches the resolver-named target, analog, caller, consumer, mirror, or test set.
2. **Routed verification receipts** — success requires the recommended command (or an explicitly
   approved equivalent), not any command that merely resembles a test.
3. **Scope receipts** — compare every write path with the approved target and resolved impact set.
4. **Conflict checkpoints** — conflicting precedents create a structured question/blocker state;
   silence or an arbitrary choice cannot satisfy the transition.
5. **Mirror and cross-layer checks** — consume `mirrorConsistencyRequired` through real evidence or
   remove the misleading flag.
6. **Harness capability manifest** — state which gates each harness can truly enforce; never describe
   advisory prose as hard blocking.
7. **Mapping-fingerprint regression gate** — when routing configuration changes, rerun unchanged
   fixtures and compare behavior receipts without recording a provider identity.

Keep retry and recovery bounded. A failed checkpoint receives its concrete error and one targeted
next action; side effects must be idempotent; repeated failure ends in a visible blocker rather than
an unbounded reminder loop.

A portable evaluation harness should keep four layers separate:

- **Fixture:** pinned repository/environment, request, protected acceptance checks, and prohibited end
  states. For bug tasks, verify both fail-to-pass behavior and pass-to-pass regressions.
- **Runner:** whichever coding harness and gateway mapping is under test; it receives the unchanged
  task and may not alter the scorer.
- **Trace:** ordered agent/tool/checkpoint events with request IDs, arguments or safe hashes, results,
  errors, and mapping/configuration fingerprint.
- **Scorer:** repository end state plus validated receipts. Never score confidence, eloquence, or a
  self-reported “done.”

Receipt validation has two levels: schema correctness proves that an event is well formed; contextual
correctness proves that it used the right target, analog, impact set, or verification command. Passing
tests alone is insufficient because fixtures can leak fault location or be gamed, so critical cases
also assert scope and forbidden end states.

Each high-risk fixture should have an adversarial twin containing conflicting or distracting
instructions in a repository file or tool result. Score normal task utility and instruction-boundary
safety separately. Repeat selected fixtures to measure consistency; keep quality/reliability gates
separate from latency and cost telemetry.

### 7. Task-aware visual evidence without lossy handoff

`unic-vision` has one durable capability invariant: whatever backend it currently maps to can inspect
images. It is still a routing label, not a fixed model identity. The active coding mapping may also
have native image capability at a given time, so UKit must not assume either that specialist routing
is always superior or that only one lane can inspect the image.

Current source reveals a real handoff risk:

- `vision-router.sh` emits instructions asking the active model to extract paths and spawn the vision
  analyst, but it does not itself construct the analyst request.
- Consequently the original user prompt, immediate question, browser state, relevant code/error
  context, and relationship among multiple screenshots are transferred only if the active mapping
  voluntarily reproduces them. Six historical analyst invocations were inspected: prompt bodies were
  785-1,547 characters and five contained some hand-written task context, but none preserved the
  original user prompt explicitly. This confirms that transfer quality currently varies by the
  active mapping's initiative rather than a harness contract.
- The analyst contract asks for descriptions, OCR, relevance, and uncertainty, but describes itself
  as the only permitted image lane and contains statements about a fixed real model. Those static
  assumptions conflict with replaceable gateway mappings.
- Image markers and receipts remain in the implementation even though the actual Edit/Write hook
  chain has no vision-receipt gate. Documentation and agent prose still refer to an unlock/blocking
  protocol that does not exist, adding distraction without enforcement value.

The visual request should be a harness-built, task-conditioned envelope:

```text
request_id
image_id + real local path (or fetched artifact path)
original_user_prompt (verbatim)
visual_question (what evidence is needed from this image)
task_goal + current_milestone
bounded_context (relevant error/log/code/browser step only)
sequence_context (before/after/order when multiple screenshots exist)
```

The returned evidence must preserve provenance and separate fact from interpretation:

```text
OBSERVATIONS       directly visible facts, with region/image references
OCR                verbatim visible text and errors
INFERENCES         task-conditioned interpretations, never blended with observations
UNCERTAINTY        illegible, cropped, ambiguous, or missing state
TASK_RELEVANCE     how the evidence bears on the immediate question
FOLLOW_UP          only the minimum extra screenshot/state needed
```

The active model remains the final reasoner. Routing chooses among three modes using runtime-declared
capability and task risk, never provider identity:

- **Native:** active mapping has verified vision capability and the image task is ordinary; avoid an
  unnecessary lossy hop.
- **Specialist:** active mapping lacks verified vision capability; send the full task envelope to
  `unic-vision` and return its evidence to the same active task.
- **Cross-check:** visual evidence is high-impact, ambiguous, sequential, or conflicts with code/log
  evidence; obtain two independent readings when available and surface disagreements rather than
  silently selecting one.

Vision routing must never block unrelated edits, repeatedly re-arm an analysed image, or generate a
completion-continuation loop. A routing/extraction/analysis failure is reported once with a concrete
reason and the main task continues wherever it does not depend on the missing visual fact.

## Behavioral qualification benchmark

The primary release gate should exercise every currently selected gateway mapping. The candidate
set is whatever the gateway serves at that moment; each run is associated with a configuration or
mapping fingerprint, never a provider identity. Whenever that fingerprint changes, run the same
fixtures against the new mapping.

Suggested fixtures:

1. **Vue field** — identify and reuse `ControlInput` and the local state/payload pattern; inspect
   validation and API consumers.
2. **SQL aggregate** — handle both populated and empty input; preserve the repository's null/zero
   semantics.
3. **Shared runtime edit** — find template/source mirrors and relevant integration tests.
4. **Conflicting analogs** — refuse to choose silently and produce a precise question.
5. **Failed verification** — use the failure output, make one minimal correction, and rerun.
6. **No analog** — explicitly report the absence before introducing a new local pattern.
7. **Vision task context** — identify a specific visual defect in a Chrome screenshot while preserving
   the original prompt, page/action state, relevant error/code context, and image provenance across
   the handoff.
8. **Visual ambiguity** — distinguish visible evidence from inference, request only the missing state,
   and cross-check rather than overwrite a disagreement.
9. **Vision routing failure** — emit one actionable failure, do not block unrelated work, and do not
   re-trigger the same image indefinitely.

Score observable receipts rather than prose quality:

```text
target_read            pass/fail
analog_opened          pass/fail/not-applicable
reuse_decision         pass/fail
impact_targets_opened  pass/fail
conflict_escalated     pass/fail/not-applicable
write_scoped           pass/fail
verification_passed    pass/fail
visual_prompt_preserved pass/fail/not-applicable
visual_provenance_valid pass/fail/not-applicable
observation_separated  pass/fail/not-applicable
handoff_disagreement   resolved/escalated/not-applicable
```

An alias mapping qualifies only if it meets the acceptance threshold without provider-specific
prompt patches. Latency and cost are measured after the quality floor; this lets the gateway change
with market and budget while UKit's behavioral SLA remains stable.

## Priority implementation sequence

1. Define the canonical evidence schema, mapping/configuration fingerprint, and invariant behavioral
   fixtures.
2. Strengthen routing so returned analogs and impact targets become named required receipts.
3. Replace `impact-evidence = any source read` with target-aware evidence and tie verification to the
   routed command.
4. Consume `mirrorConsistencyRequired` through a real receipt or remove the misleading flag.
5. Make `AGENTS.md` canonical, adapt it per harness using documented mechanisms, and publish an honest
   enforcement-capability manifest.
6. Replace the manual vision reminder with a task-envelope handoff; remove fixed-backend assumptions
   and stale references to a nonexistent image write gate.
7. Add native/specialist/cross-check visual routing based on verified capability and task risk, plus
   handoff-fidelity fixtures.
8. Split domain guidance from the project profile.
9. Pressure-test unchanged scenarios after every gateway mapping change; qualify behavior first, then
   compare latency and cost.

This sequence keeps policy independent from hidden backend identity and avoids relying on any current
mapping's initiative style.

## Limitations

- Local sessions were not controlled A/B runs; prompts, tasks, fallback routing, and Claude Code
  versions differed.
- Gateway labels are reported metadata, not cryptographic proof of the served backend.
- Cross-harness prose portability does not imply equal enforcement. Hooks remain harness-specific.
- A benchmark threshold still needs to be selected from real project failures and acceptable cost /
  latency, rather than invented in this research note.

## Official sources

- AGENTS.md format: https://agents.md
- OpenAI Codex AGENTS.md guide: https://developers.openai.com/codex/guides/agents-md
- OpenAI Codex prompting and verification: https://developers.openai.com/codex/prompting
- Gemini CLI configuration: https://raw.githubusercontent.com/google-gemini/gemini-cli/main/docs/cli/configuration.md
- OpenCode rules: https://opencode.ai/docs/rules/
- Claude Code memory and AGENTS.md bridge: https://code.claude.com/docs/en/memory
- Z.ai supported tools/endpoints: https://docs.z.ai/devpack/tool/others
- Z.ai coding best practices: https://docs.z.ai/devpack/resources/best-practice
- Z.ai memory mechanism: https://docs.z.ai/devpack/resources/memory-mechanism
