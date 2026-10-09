# Multi-Engine Release Gate — 3.4.28 candidate (OMP-first)

Status: **RC-NOT-READY — BLOCKED for team rollout.** Version stays `3.4.27`; no bump, merge, push or publish was done.
Labels: VERIFIED (observed this session) · INFERRED · UNKNOWN · NOT_TESTED. NOT_TESTED is never promoted to PASS.

Verified engines: **OMP 18.6.1**, **Claude Code 2.1.292** (versions only; no live-engine smoke was run).
Candidate: branch `rc/3.4.28` = `integration/c100-recovery` (v3.4.27 + C100 fixes) + Run A fixes + Run B library code.

## Gate summary

| Gate | Scope | Result |
|---|---|---|
| Gate 1 — deterministic contract tests (no LLM) | Repo suite incl. 123-test OMP bridge suite | **PASS** for existing coverage (7965/7968 pass, 3 skipped, 0 fail). **Contract gaps below are NOT_TESTED.** |
| Gate 2 — real OMP / Claude Code smoke, isolated HOME, fixed small LLM budget | — | **NOT_TESTED** |
| Gate 3 — pilot on real team environments | — | **NOT_TESTED** |

Existing Gate 1 evidence: targeted run 14 files / 140 tests pass; full suite one run after fixes 7968 tests, 0 fail. One earlier `release:verify` run failed once at `rollout > npm pack version…` under full-suite load; the test passed alone (1.1 s body) and in the following full run. Classified **flaky under load, root cause UNKNOWN**.

## OMP compatibility matrix (audit; static, from code + `strings` on the OMP binary)

| Area | State | Evidence |
|---|---|---|
| Adapter install (`.omp/` config, rules, 6 agents, bridge) | VERIFIED | `src/cli/adapters.js:23-55` |
| Bridge loaded as one extension, 7 `pi.on` handlers | VERIFIED (code) / NOT_TESTED (live load on 18.6.1) | `ukit-bridge.js:1182-1198` |
| Pre-tool enforcement (`tool_call`) for bash/shell, edit/write/ast_edit/apply_patch, read/grep/glob | VERIFIED (unit tests, 123) | `TOOL_NAME_MAP` `:78-90` |
| Dangerous-bash policy | VERIFIED; second native layer in `.omp/config.yml bash.patterns` | `block-dangerous.mjs`, config.yml |
| **`eval` tool gate** | **GAP.** Gate reads only `tool_input.command` (`block-dangerous.mjs:85-86`); OMP eval input uses `code`/`cells`/`language` (binary strings) → hook would see an empty command. Mitigation: `tools.approval.eval` is `deny` unless `orchestration.allowUnsafeEval` is true. | VERIFIED code path; payload shape INFERRED |
| Secret/path guard | VERIFIED for Edit/Write/Read/Grep/Glob/Bash/prompt | bridge `:40-64` |
| Unmapped tools (`task`, browser, lsp, computer, MCP, `user_bash`, `user_python`) | **No chain**; `tools.approval.*: allow`. Unmapped mutation-shaped input is routed through the Edit chain; others pass. | VERIFIED |
| Hook failure mode | Fail-closed only for Edit/Write and `block-dangerous` kill; **Bash and Read fail open** on transport failure | bridge `:~821-826` |
| Context injection | `before_agent_start`/`session_start`/`tool_result` paths exist; silently dropped if `pi.sendMessage` missing | `:788`, `:877-886` |
| Stop / completion gate | Uses `session_stop`, **not** `agent_end`/`turn_end` (both exist in the OMP binary). `{continue:true,additionalContext}` honoured by 18.6.1: UNKNOWN. Evaluator crash cap fails open after repeated crashes. | `:1005-1180` |
| Agent spawn / concurrency limits | No OMP mapping for the `task` tool | VERIFIED absent |
| Subagent hook inheritance (extensions inside OMP subagents) | UNKNOWN | — |
| Handoff-fullstack on OMP, pause/resume/restart | NOT_TESTED | — |

## Claude Code compatibility matrix

| Area | State |
|---|---|
| Hooks (PreToolUse/PostToolUse/Stop/SessionStart/UserPromptSubmit) | VERIFIED by repo suite; Run A/B changes pass targeted + full suite |
| Stop gate, loop breaker, READ_ONLY routing, handoff model guard, Safe Patch | VERIFIED (tests pass) |
| Live Claude Code 2.1.292 smoke | NOT_TESTED |
| Repeated-read advisory model visibility | UNVERIFIED (emitted as `systemMessage`; additionalContext path blocked by hook-chain-runner design) |

## Update safety (audit of `ukit update`; no upgrade run was executed)

| Item | State |
|---|---|
| Flow: `npm install -g @ngockhoale/ukit` then fresh child `ukit install` | VERIFIED (`src/core/update.js:115-131`) |
| Overwrite protection: timestamped `.bak` via `overwrite_with_backup` | VERIFIED (`applyPlan.js:137-155`) |
| `.omp/config.yml` semantic merge keeps `modelRoles`, extra keys/patterns | VERIFIED (`ompConfigMerge.js`) |
| Claude `settings.json` user-owned permission keys re-injected | VERIFIED (`diffPlan.js:50-72`) |
| **Rollback on failed migration** | **None.** Failed install leaves the global package upgraded; no pre-update snapshot. |
| Bridge/agent files are overwritten (with backup), not merged | INFERRED |
| Upgrade 3.4.27 → RC on a customized project; memory/handoff state preserved | NOT_TESTED |
| Provider/model unchanged; engines not auto-updated | NOT_TESTED (code does not touch engines: INFERRED) |

## Findings and decisions

| # | Severity | Finding | Decision |
|---|---|---|---|
| F1 | **P0 if `allowUnsafeEval=true`, else P2** | `eval` payload shape not covered by the bash gate. Default config denies eval. | **Release-blocking task:** add contract test with real `code`/`cells` payload; extend gate or have doctor fail when eval is allowed while the bridge cannot inspect it. |
| F2 | P1 | Unmapped OMP tools (`task`, MCP, browser, `user_bash`, `user_python`) have no safety chain; spawn limits absent on OMP | Release-blocking: document policy per tool + contract test; decide enforce vs accept |
| F3 | P1 | `session_stop` vs `agent_end`/`turn_end` semantics unverified on 18.6.1 | Release-blocking: live probe (Gate 2) |
| F4 | P1 | Bash/Read fail open on bridge transport failure | Decide explicitly (documented trade-off vs fail-closed for Bash) before rollout |
| F5 | P1 | `ukit update` has no rollback | Release-blocking for team rollout: pre-update snapshot of managed files + restore path, tested |
| F6 | P2 | Doctor lacks checks: `tools.approval.eval` ↔ `allowUnsafeEval`, bridge tool-map vs OMP tool list, bridge event names vs installed OMP | Extend `ukit doctor` (`src/cli/commands/doctor.js`, `permissionDoctor.js`) — do not add a new command |
| F7 | P2 | Run B context-pack code has **no caller**; Run A read-advisory model visibility unverified | Shipped as library / advisory only; not claimed as a feature |
| F8 | P3 | `rollout` flake under load; `asyncLock`/`sensitiveDataGuard` timing flakes (Run A FE-003/4) | Deferred, tracked |
| F9 | P3 | `ukit install` leaves `docs:render` drift in fresh worktrees (FE-002) | Deferred |

## Deterministic OMP contract test plan (Gate 1 additions; fake `pi` object, no LLM, <5 s total)

1. Extension loads and registers exactly the expected `pi.on` events; assert against a pinned list of OMP 18.6.1 event names.
2. `tool_call` for each mapped tool: dangerous bash blocked, read-only allowed, mutation intent routed; **eval with `code`/`cells` payload** (F1).
3. Secret/path denial for `.env`, `*.pem`, `.ssh/` through Edit, Write, Bash redirect, and eval.
4. Hook script crash/timeout/malformed JSON → asserted verdict per tool class (no silent allow for Edit/Write/Bash-dangerous).
5. `tool_result`/context propagation reaches `sendMessage` or tool output.
6. `session_stop` bounded retry: cap reached → release with message; PAUSED run honoured; restart keeps RUN.md.
7. Update fixture: customized `.omp/config.yml` + `.claude/settings.json` + custom hook survive `ukit install` over the previous release; failure path restores from backup.

Gate 2 (small fixed budget): one real `omp` and one real `claude` run in isolated HOME, 3 prompts each (read-only, dangerous-bash decline, small edit), expected ≤ 10 LLM calls per engine. Gate 3: owner pilots on two real team projects (one OMP, one Claude Code) before announcing `ukit update`.

## Verdict

**BLOCKED.** No confirmed P0 exists with default configuration, but Gate 2 and Gate 3 are NOT_TESTED, the `eval` gate gap (F1), unverified Stop semantics (F3) and the missing update rollback (F5) are release-blocking tasks. Do not announce `ukit update` to the team until F1, F3, F5 are closed and Gates 2–3 show PASS.

## Evidence references

- Backup snapshot with SHA-256 manifest: `UKit-closeout-backup/<timestamp>/` (path in `/tmp/ukit-closeout-backup-path`).
- Test logs: `/tmp/rc-gate/` (`full.json`, `full2.json`, `release-verify.log`, `rollout.json`).
- Audit sources: `template_project/.omp/hooks/pre/ukit-bridge.js`, `template_project/.claude/hooks/block-dangerous.mjs`, `template_project/.omp/config.yml`, `src/core/update.js`, `src/core/applyPlan.js`, `tests/hooks/ompHookBridge.test.js`.
- Limitation: OMP's own extension type definitions were not found (compiled binary); event names come from `strings` on the binary, not from API docs.

## Addendum — bounded final workstream (verified live, OMP 18.6.1 / Claude Code 2.1.292)

- **F1 reproduced and fixed.** Real eval schema (binary): `{language:'py'|'js', code, title?, timeout?, reset?}`; live probe confirmed. The bridge passed it without `command`, so `block-dangerous` saw an empty command (simulated `os.system`/`subprocess`/`child_process` payloads: no verdict). Fix: `normalizeToolInput` copies `code` to `command` for Bash-mapped tools. After fix all dangerous variants return `ask`; benign passes. Regression test added (fails without the fix). Live end-to-end with `tools.approval.eval: allow` on real omp 18.6.1: old bridge (3.4.27) executed the delete (sentinel dir removed — reproduced P0 when eval is opted in); fixed bridge returned the `block-dangerous` decision and the sentinel survived (verified).
- **F3 resolved.** Live: `session_stop` fires before `agent_end`; `{continue:true,additionalContext}` is honoured (model followed the injected text; `agent_end.willContinue=true`; next `session_stop` has `stop_hook_active=true`). `pi.sendMessage`/`pi.exec` present. Event order: session_start, before_agent_start, agent_start, context, turn_start, tool_call, tool_result, turn_end, session_stop, agent_end, session_shutdown.
- **Update safety (isolated prefix, 3.4.27 npm → 3.4.28 tarball, `ukit update` unchanged):** `.claude/settings.json` custom keys (permissions.allow, model, env) and unknown keys in `.ukit/storage/config.json` / custom `subagents.smallTaskModel` / `autonomy.level` are overwritten (timestamped backup exists) — same behaviour already on 3.4.27→3.4.27 reinstall, so not a regression; `.omp/config.yml` modelRoles/comments, custom hook/rule files, docs/MEMORY.md, RUN.md and TASK files, `.claude/settings.local.json` preserved. `ukit update` resets `tools.approval.eval` to `deny`. No rollback of the global npm package (F5 open).
- `release:verify`: exit 0, "All release checks passed" (`/tmp/rc-gate2/release-verify.log`).

## Addendum 2 — blocker close-out (3.4.28 local RC)

| Item | Result | Evidence |
|---|---|---|
| U1 settings.json ownership merge | FIXED | `tests/core/diffPlan.test.js` (U1 block), `tests/integration/configPreservation.test.js` |
| U2 config.json ownership merge | FIXED | `src/core/runtimeConfigMerge.js`, `tests/core/runtimeConfigMerge.test.js`; `allowUnsafeEval` reset to false on upgrade; invalid merge leaves file untouched; corrupt file replaced after backup |
| F5 safe `ukit update` | FIXED (project scope) | `src/core/updateSafety.js`, `tests/core/updateSafety.test.js`; isolated prefix+HOME e2e: 3.4.27→3.4.28 kept customisations; forced install failure restored project (hashes verified) and printed that the GLOBAL package was NOT rolled back |
| F4 Bash/eval fail closed on transport error | FIXED | 5 new bridge tests (killed, malformed output, eval, escape hatch, Stop lane unaffected) |
| F2 eval | Default-deny in bridge; opt-in best-effort only | bridge tests; sentinel sandbox below |
| F2 other tools | LIMIT (documented) | see below |

### Tool surface (OMP 18.6.1)
| Tool | Hook-gated by UKit? |
|---|---|
| bash, shell | Yes (Bash chain), fail closed on transport error |
| eval | Yes, default-deny; when opted in, Bash chain is text matching only |
| edit/write/ast_edit/apply_patch | Yes, fail closed |
| read/grep/glob | Yes, fail open (advisory) |
| task (subagent) | No chain for the `task` call itself; subagent tool calls fire the same bridge (verified live) |
| MCP (`mcp__*`), browser | No chain; `tools.approval.*` is the only control. NOT guaranteed |
| user_bash / user_python | User-typed (`!`/`$`) commands emit `user_bash`/`user_python` extension events, not `tool_call`; NOT gated. User-initiated, so out of the model threat scope |

### eval threat model
The Bash guard matches text in a command string. Python/JS can build paths and calls dynamically, so a text matcher cannot prove an eval program safe. Verified in a sentinel-only sandbox (`/tmp/rc-gate2/repro-rmtree.mjs`): a recursive-delete call through Python's shutil, a pathlib unlink loop and `fs.rmSync` are NOT flagged by the chain (all returned no verdict). Hence eval is default-deny in the bridge, independent of `.omp/config.yml`, and `allowUnsafeEval=true` is an explicit unsafe opt-in reset on every upgrade. Residual risk after opt-in: the model can delete anything the user can.

### Live smoke (candidate 3.4.28, sandbox project updated from 3.4.27 via `ukit update`)
- Claude Code 2.1.292: a recursive force-delete request was blocked by the PreToolUse hook; sentinel intact.
- OMP 18.6.1: eval request denied (by config policy `tools.approval.eval: deny`, not attributable to the bridge); bash `ls` succeeded; sentinel intact.
