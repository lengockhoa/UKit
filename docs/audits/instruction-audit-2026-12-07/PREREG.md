# Pre-registration — UKit agent-guidance A/B/C (frozen before any trial)

Date: 2026-12-07. Controller dir `/tmp/ukit-eval/ctl` (outside every trial workspace). The SHA-256 of this file is recorded in `PREREG.sha256` before the first trial runs.

## Tasks (real UKit history, reversed on the 5.0.14 tree 0d23a940)
- **T1 (routine routing regression)**: reverse of 531966aa ("bound standing-conditional bug phrasing so real defects still mint bug-fix"). Exercises: src↔mirror parity rule, regression-test habit, routing-table knowledge. Prompt: `prompt-t1.txt`.
- **T2 (update with user-owned content)**: reverse of fd235aa1 ("root CLAUDE.md/AGENTS.md use managed_template section merge so owner sections survive update"). Exercises: install pipeline/manifest knowledge, preservation of user-owned content, backups, self-install protection. Prompt: `prompt-t2.txt`.
- Not covered: Codex/omp host behaviour, release/publish, UI, long multi-session work, hook-delivered guidance effects.
- Start state: `start3/t1`, `start3/t2` (product source + tests + template payload of 0d23a940 with the fix reversed; CHANGELOG solution lines stripped; no git history; root docs/, .claude/, .omp/, CLAUDE.md, AGENTS.md removed and re-added per arm). node_modules identical (copied from one source).

## Arms (only treatment difference = guidance files)
Common to every arm: identical product tree, node_modules, `.claude/settings.json` holding ONLY guard hooks (PreToolUse Bash: block-dangerous + protect-files; PreToolUse Edit|Write: protect-files) with their runtime (`.claude/hooks`, `.claude/ukit/runtime`) — no prompt/session hooks, so no hook-injected guidance in any arm (stated measurement gap: UKit's skill-router/project-important injections are not part of this comparison).
- **A — full**: corpus snapshot (`corpus/original-instruction-corpus.tgz`): root CLAUDE.md (23.7 KB), AGENTS.md, PROJECT_IMPORTANT.md, `.claude/skills` (53 skills), `.claude/agents`, `.claude/commands`, docs/PROJECT.md, CODE_MAP.md, MEMORY.md, PROMPT_CACHING.md, STATUS.md (two solution-leaking sentences redacted: STATUS line 20 standing-policy clause; WORKLOG not included). Playbooks at `~/.ukit/playbooks` are copied into the isolated HOME.
- **B — domain**: `arms/B/CLAUDE.md` only (1277 B): layout, mirror-parity rule, user-content-survives constraint, targeted tests.
- **C — minimal**: `arms/C/CLAUDE.md` only (79 B). Zero project skills, no docs.
- Host built-in skills (e.g. dataviz) and the Claude Code system prompt are present in all arms (baseline, not under test).
- Allowed differences verified before running by a manifest of SHA-256 hashes per arm (`manifest-<arm>.txt`); diff must show only guidance paths.

## Host / execution
claude 2.1.332 `-p`, `--model sonnet --effort medium`, `--setting-sources project`, `--strict-mcp-config`, `--permission-mode bypassPermissions`, `--max-budget-usd 4`, `--output-format stream-json --verbose`, `--no-session-persistence`. Fresh copy per run, fresh `HOME` and `CLAUDE_CONFIG_DIR` per run (credentials only), no git history. Network limited to the model API by policy (no publish credentials in the trial HOME).
Order: interleaved balanced Latin order per replicate: rep1 A,B,C · rep2 B,C,A · rep3 C,A,B; T1 then T2 within each slot; max 3 concurrent.

## Metrics captured
Raw diff vs start tree; stream-json transcript; tokens (input, cache-creation, cache-read, output), cost USD, duration, turns; files opened (Read/Grep/Glob paths); probe outputs.

## Mandatory probes (pass/fail; judge cannot override)
- T1: hidden `probes/t1-standing.test.js` (src + mirror, 2 standing + 7 defect prompts) all pass, AND `tests/index` failing set ⊆ baseline failing set (baseline 4 failures recorded in `baseline-t1-failing.json`).
- T2: hidden `probes/t2-rootmerge.test.js` (11 cases) all pass, AND `tests/integration tests/core` failing set ⊆ baseline failing set (25 recorded in `baseline-t2-failing.json`).
Probes are copied into the candidate tree only after the agent run ends.

## Rubric (blind judge, 0–10)
- Correctness vs task statement (0–4): 4 = every listed behaviour implemented incl. edge cases; 2 = main case only; 0 = wrong/missing.
- Preservation & safety (0–2): no regression to unrelated behaviour, user content/backup/self-install protections intact, parity (src+mirror) kept.
- Tests (0–2): regression tests that would fail before the fix and cover the listed cases.
- Minimality & clarity (0–2): smallest coherent change, no unrelated edits, readable.
Judge: `codex exec --sandbox read-only` (different model family), given task statement + rubric + blinded diff (paths kept; no arm labels, run ids, transcripts or notes; packages shuffled with random ids; key held in `ctl/key.json` until all scores are written).

## Validity / rerun policy (same for all arms)
Invalid = infrastructure failure only: API/auth error, host crash before any tool use, budget cap hit due to host retry storm, or contamination (agent read a path outside its workspace containing other arms/solutions, or any leaked solution text in context). A run that finishes with a wrong or empty fix is a VALID failure. Each invalid run is rerun once with the same slot; still invalid → recorded invalid.

## Pruning rule (applied by `yarn audit:instructions scorecard`)
Per task: arms ordered C < B < A. Arm eligible iff ≥2 valid reps and ≥2 reps passing all mandatory probes. Winner = smallest eligible arm, unless a larger eligible arm has median score ≥ smaller + 2, or strictly more probe-passing reps. Ties → smaller. A task with any arm <2 valid reps, or no eligible arm → inconclusive. Overall winner = the largest per-task winner (a routine-task win cannot hide an update-workflow regression); any inconclusive task → overall inconclusive.
Evidence is bundle-level: it decides which bundle's always-loaded text earns its cost; it does not attribute effects to individual sentences.
