# The repository just before UVE

State at `21ec6d0d` (2026-12-07, version 5.0.14), the parent of the first UVE commit `7af614c9`.

This record was made afterwards, from the files of that commit. It shows what was there; it does not show that anyone read it before the work began.

- Full inventory: `docs/release/evidence/v5-b48-l1-baseline.json`
- Test cases that went away since: `docs/release/evidence/v5-b48-l1-test-changes.json`
- Made with `scripts/bench/uve-baseline.mjs`, checked by `tests/trace/b48/l1-baseline.test.js`

## Numbers

- 1092 vitest files; 1027 of them listed, with 16871 cases. The JSON file says why the others were not listed.
- 18 Rust tests, 13 phases of `release:verify`, 8 prebuilt native targets.
- 157 case titles of that commit are in no test script of `5f230739`. Each has its commit and reason: the code it tested was deleted, the behaviour was changed, or the title was reworded.
- 91 cases in 51 files kept their title and lost at least one check, word for word. Each was read next to its later version: `docs/release/evidence/v5-b48-l7-kept-cases.json` gives the reason. Most ask the same in other words or follow a changed behaviour. Three had stopped looking at the name of a failed release step and one had lost half of its example; all four were repaired. A helper that checks less would not show there.

## Integration contracts

| About | File at that commit | Contract |
|---|---|---|
| V5-01 intact master intake | `template_project/.claude/ukit/runtime/mission/journal.mjs` | read the full stored prompt by id; a hash mismatch yields the visibly clipped text |
| V5-02 one Goal at first dispatch | `template_project/.claude/ukit/runtime/mission/goal.mjs` | a dispatch is registered under the mission lock before the worker starts |
| V5-03 / V5-14 Auto Decision | `src/decision/registry.js` | every decision key is registered with its options, constraints and whether its answer may be applied; an unknown key has no decision |
| V5-04 primary + 8 subagents | `template_project/.claude/ukit/runtime/mission/goal.mjs` | the cap counts running dispatches; configuration can only lower it |
| V5-05 lane/effort per assignment | `template_project/.claude/ukit/runtime/dispatch-record.mjs` | requested and observed model of a dispatch are recorded; the lane is advice |
| V5-06 Playbooks drive work | `template_project/.claude/ukit/runtime/playbook-reply.mjs` | a reply is compared with the Reply part of its playbook; the result is a note, never a block |
| V5-07 Sol via Codex plugin | `template_project/.claude/ukit/runtime/sol-review.mjs` | an advisor: its verdict holds no gate, and being unavailable is a named state |
| V5-08 durable identity/jobs | `template_project/.claude/ukit/runtime/mission/plan.mjs` | a side effect has an intent before and a receipt after; without the receipt it is not replayed |
| V5-09 STOP whole task | `template_project/.claude/ukit/runtime/mission/plan.mjs` | one question answers whether an owner STOP stands for a session |
| V5-10 reconcile vs whole master | `template_project/.claude/ukit/runtime/mission/closure.mjs` | a mission closes only with every live requirement covered and verified |
| V5-11 update + npm delivery | `scripts/release/migration-check.mjs` | the published predecessor updates to the candidate tarball and rolls back |
| V5-12 measured speed | `scripts/bench/e2e-completion.mjs` | speed claims come from repeated runs on a disposable project |
| V5-13 Lean Code | `docs/release/v5-lean-audit.md` | a module without a production caller is removed and the removal is written down |
| V5-16 Rust first-class | `template_project/.claude/ukit/index/lib/native.mjs` | one JSON request on stdin, one JSON answer on stdout, a deadline and a cancel signal; any failure is a reason, and the caller falls back to JavaScript |
| V5-17 memory + index | `src/core/memory/bm25Cache.js` | a persisted ranking index, refreshed per record by content hash |
| V5-18 source index | `template_project/.claude/ukit/index/lib/index-core.mjs` | the shared module behind query, triage and resolve-context |
| V5-19 telemetry | `template_project/.claude/ukit/runtime/hook-span.mjs` | a hook step is a span under the trace of its session and goal |
| V5-20 language policy | `template_project/.claude/ukit/runtime/mission/language.mjs` | the delivery language is bound once per mission |
| V5-15 worktree binding + scope | `template_project/.claude/ukit/index/post-edit-verify.mjs` | an edit in another worktree than the bound one is refused |
| the runner every project uses | `template_project/.claude/ukit/index/test-batches-adapters.mjs` | an adapter lists tests, builds one command per batch and parses its report |
| verdict of a run | `template_project/.claude/ukit/index/test-batches.mjs` | PASS only when every listed test is accounted for |
| selection by context | `template_project/.claude/ukit/index/verification-plan.mjs` | names related tests and commands for a change; it starts nothing |
| release:verify stages | `scripts/release/release-steps.mjs` | an ordered list of commands; the publish guard compares a run with this list |
| a verification run | `scripts/release/verify-release.mjs` | candidate, phases, exit codes and result of one run |
| the core suite in batches | `scripts/release/run-core-batch.mjs` | the files are listed by vitest at run time; batches that do not cover the list are an error |
| test inventory | `template_project/.claude/ukit/index/test-batches.mjs` | made again on every run; nothing about discovery was kept between runs |
| history of a test file | `template_project/.claude/ukit/index/test-batches.mjs` | peak memory, duration and the last failure per file, in history.json |
| source index build | `template_project/.claude/ukit/index/refresh-index.mjs` | rebuilds the source index when it is stale |
| operations of the binary | `native/crates/ukit-core/src/protocol.rs` | a protocol number and a list of operations; an operation that is not listed is not called |
| delivery of the binary | `package.json` | eight prebuilt binaries travel inside the npm package; there are no optional dependencies |
| choice of the binary | `src/native/prebuilds.js` | the install step copies the binary of this platform after comparing its hash with the manifest |
| Director: choice of route and tier | `template_project/.claude/ukit/index/route-resolver.mjs` | turns a prompt into skills, tier, risk floor and verification |
| model routing | `template_project/.claude/ukit/index/tier-lane.mjs` | maps a model name to lite, code or smart |
| agent hooks | `template_project/.claude/settings.json` | the events a host calls; a hook that fails lets the host go on |
| task lifecycle | `template_project/.claude/ukit/runtime/execution-ledger.mjs` | edits, commands and verification of a session, one record each |
| evidence for an approval | `scripts/release/publish-guard-core.mjs` | final verdict exactly APPROVED, by a reviewer other than the executor, in a transcript whose hash is in the receipt and which names the candidate fingerprint; open required findings block |
| the reviewer agent | `template_project/.claude/agents/code-reviewer.md` | read-only tools; each finding names file, line and failure |
| creating a worktree | `template_project/.claude/ukit/index/allocate-task-worktree.mjs` | one worktree per task, answered as JSON |
| preparing a worktree | `template_project/.claude/ukit/index/provision-worktree.mjs` | brings the ignored but needed parts of the main checkout into the worktree |
| removing a worktree | `template_project/.claude/ukit/index/cleanup-task-worktree.mjs` | removes only what it can prove is finished |
| release candidate | `scripts/release/candidate-state.mjs` | one hash over every tracked and untracked file with mode and content; runtime state is left out |
| generated mirrors | `package.json` | the instruction files are rendered from template_project/instructions; the first release phase fails when they differ |
