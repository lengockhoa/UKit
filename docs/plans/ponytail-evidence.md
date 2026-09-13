# Ponytail preflight — evidence record (roadmap PT-00)

Machine-readable preflight for `docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md` (PT-00).
This file is the pinned source map consumed by TASK-009 and reused by the pilot cycle.
Do not reformat inventory rows or the `## Command map` section — a consistency test
(`tests/consistency/ponytailEvidence.test.js`) parses the exact row shape
`- <repo-relative-path> · status: existing|proposed · <note>`.

revision: 897e9b6
source: docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md
record-created: 2026-09-14
worktree: .worktrees/task-001 (branch handoff/task-001, branched from main@897e9b6)

## Git state note

- Working tree in this worktree is clean at the pinned revision (`git status` → nothing to commit).
- The main working copy may carry uncommitted handoff clear-rotation files (ACTIVE/INDEX
  rotation). Those live outside this worktree and are intentionally not copied in.
- `revision:` was HEAD (`git rev-parse --short HEAD`) when this record was authored. Because
  the executor makes milestone commits, the consistency test verifies the pin as a real commit
  that is an ancestor of HEAD rather than an exact-equality match against a moving HEAD; an
  invented or unrelated hash still fails.

## Host / tool versions (observed, not assumed)

- node: v22.22.1
- yarn: 1.22.22 (classic)
- npm: 10.9.4
- claude: 2.1.261 (Claude Code), resolved at /Users/lenk/.local/bin/claude
- omp: omp/18.1.15, resolved at /Users/lenk/.local/bin/omp
- vitest: 2.1.9 (from node_modules in this worktree)

## Prior-art inventory

Flagship packages: never used. Downstream guidance: use index/resolver first; Glob/Grep only
when that is stale or no match. Every `existing` row below was stat'd on disk; every
`proposed` row was confirmed absent at this revision. Note: TASK-002 has landed on the main
repo, but this worktree branched before it, so `tests/benchmarks/` is still absent here and
is classified `proposed` per the TASK-001 Discussion.

Existing maintainer bench scripts (prior art for a future runner):

- scripts/bench · status: existing · maintainer CLI bench folder, prior art for a future benchmark runner
- scripts/bench/outline-savings.mjs · status: existing · measured outline/savings probe, reuse candidate before inventing a runner
- scripts/bench/parallel-agents.mjs · status: existing · parallel-agent bench probe, reuse candidate before inventing a runner

Existing fixtures and audit tooling:

- tests/fixtures · status: existing · shared fixture folder for deterministic test inputs
- tests/fixtures/orchestrationLadderCases.js · status: existing · ladder case data, analog for scorer fixtures
- tests/fixtures/mappingFingerprint.js · status: existing · fingerprint fixture, analog for pinned-input hashing
- scripts/skill/audit-skill.mjs · status: existing · skill audit tool referenced by PT-04
- templates/.claude/skills/skill-quality/SKILL.md · status: existing · skill-quality pressure RED/GREEN process (PT-03 reads before editing)
- tests/consistency · status: existing · consistency suite folder; owns this task's test
- tests/consistency/ompAgentParity.test.js · status: existing · Claude/omp agent parity, PT-03/PT-04 verification
- tests/consistency/configDocsSync.test.js · status: existing · config/docs sync, PT-03/PT-07 regression lane

Existing runtime and routing seams (read-only target set from PLAN):

- src/core/runtimeConfig.js · status: existing · config defaults/schema seam (PT-07 candidate)
- src/index/taskRouting.js · status: existing · route builder / analog resolver owner (PT-00 read target)
- templates/.claude/ukit/index/route-task.mjs · status: existing · shipped standalone route CLI (PT-08 candidate)
- templates/.claude/hooks/skill-router.sh · status: existing · Claude hook router early-exit seam (PT-08 candidate)
- templates/.omp/hooks/pre/ukit-bridge.js · status: existing · omp pre-hook bridge, do not assume Pi parity (PT-00/PT-08)
- manifests/platform.full.yaml · status: existing · manifest source/target registry (PT-07/PT-10)
- tests/hooks/promptAssemblyDeterminism.test.js · status: existing · stable static-byte guard (PT-00/PT-07)

Existing PT-03 / PT-04 instruction targets:

- templates/.claude/skills/delivery/SKILL.md · status: existing · delivery instruction owner (PT-03)
- templates/.claude/agents/feature-implementer.md · status: existing · Claude worker instruction target (PT-03)
- templates/.omp/agents/feature-implementer.md · status: existing · omp worker parity target (PT-03)
- templates/.claude/agents/code-reviewer.md · status: existing · Claude reviewer rubric target (PT-04)
- templates/.omp/agents/code-reviewer.md · status: existing · omp reviewer parity target (PT-04)

Roadmap input:

- docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md · status: existing · the pinned roadmap this preflight serves

Proposed paths (must not exist until their owning task lands — the consistency test derives
this from proposed rows):

- tests/benchmarks · status: proposed · benchmark suite root proposed by TASK-002/006/007/008; absent in this branch
- tests/benchmarks/solutionDisciplineProtocol.test.js · status: proposed · PT-01 protocol suite, not yet created
- tests/benchmarks/solutionDisciplineScorers.test.js · status: proposed · PT-02 scorer selftest suite, not yet created
- tests/benchmarks/solutionDisciplineDrivers.test.js · status: proposed · PT-05 host driver suite, not yet created
- scripts/benchmarks/solution-discipline · status: proposed · PT-01 runner root, not yet created
- tests/fixtures/solution-discipline · status: proposed · PT-02 fixture root, not yet created
- templates/.claude/ukit/runtime/solution-discipline.mjs · status: proposed · PT-07 candidate renderer, not yet created
- docs/plans/ponytail-pilot-results.md · status: proposed · PT-06 pilot report, not yet created

## Command map

Only real `package.json` scripts plus allowlisted version/probe commands are listed here.
Commands that invoke a binary directly (for example the targeted Vitest run) are documented
under `## Targeted verification` so this section stays script-only.

- `yarn --version` · host tool version probe
- `node --version` · host runtime version probe
- `yarn test` · run full Vitest suite (offline; no API)
- `yarn test:artifact` · run the package artifact integration test
- `yarn test:release-core` · run suite minus the artifact test
- `yarn release:verify` · release verifier (PT-10, at release boundary only)
- `yarn doctor` · workspace diagnostics
- `yarn diff` · workspace diff helper
- `yarn index:build` · build index artifacts
- `yarn index:refresh` · refresh index artifacts
- `yarn index:query` · query index artifacts
- `yarn bug:triage` · bug signature triage
- `yarn skill:audit` · skill audit tool (PT-04)
- `npm publish --dry-run` · allowlisted release dry-run probe (never run as a real publish in this task)

## Targeted verification

- `yarn vitest run tests/consistency/ponytailEvidence.test.js` · verifies this record (5 cases)

## Blockers

- live-host CLI probing is deferred: claude 2.1.261 and omp 18.1.15 are installed and report
  versions, but no live session/flag probing was performed here because PT-00 is offline-first
  and this task changes docs/tests only. Named owner: PT-05 must verify host flags against
  `--help` before designing drivers; do not assume Pi == omp.
- paid pilot deferred: no billable model calls may run until PT-06 has an approved budget and
  a spending cap; dry-run and selftests must stay API-free.
- index freshness/refresh/query was not re-run in this worktree (shell/cloud-mount risk noted
  in roadmap §2.1); findings come from targeted stat/read, so this is a bounded-context scan,
  not a claim that no other equivalent tool exists anywhere.
- cross-host live verification is out of scope for PT-00; a read of the omp bridge is not
  evidence that a live session injects policy.
