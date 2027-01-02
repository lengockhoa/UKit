# Universal Code Mode (Capability 23)

Code Mode lets a model replace many small read-only tool calls with one short JavaScript program. The program runs in a
sandbox, calls a fixed set of project tools, and returns one small JSON value. Only that value enters the model context.
It is **off by default** and never changes how the ordinary Read/Grep/Glob tools behave. Requirements: `requirements.txt`;
module contracts: `INTERFACES.md`; sources and engine choice: `RESEARCH.md`.

## Architecture

```
host (Claude Code | Codex | omp)
  -> MCP stdio server `ukit-codemode`   .claude/ukit/codemode/server.mjs   (run, api)
  -> run.mjs executeProgram             policy.decide -> prechecks -> slot (scheduler) -> engine -> broker
  -> engine.mjs                         ukit-native op `codemode` (rquickjs/QuickJS in its own OS process)
  -> broker.mjs + tools.mjs             every nested call: args schema -> STOP -> authorization -> journal -> run
  -> journal / telemetry / registry / breaker   bounded state under .ukit/storage/codemode/
```

The sandbox has no network, shell, filesystem, `import`, `require`, `eval` or `Function`; the only capability is `tools.*`.
Tools: `read`, `list`, `glob`, `grep`, `stat` (plus `writeFile` only when `codeMode.writes` is true, off by default).
`await Promise.all(tools.parallel([{tool,args}]))` batches up to 16 calls; reads run in parallel (bounded), writes serially.

## Host adapters

| | Claude Code | omp | Codex |
|---|---|---|---|
| Registration | project `.mcp.json` `mcpServers.ukit-codemode` | same `.mcp.json` | `.codex/config.toml` `[mcp_servers.ukit-codemode]` (read only in a trusted project) |
| Tool name seen by the model | `mcp__ukit-codemode__run` | `mcp__ukit-codemode_run` | `run` under server `ukit-codemode` |
| Session id | `CLAUDE_SESSION_ID` / `CLAUDE_CODE_SESSION_ID` | `OMP_SESSION_ID` | `CODEX_SESSION_ID` |
| Integration detection | `CLAUDECODE` / `CLAUDE_CODE_*` | `OMP_*` | `CODEX_*` |
| Owner STOP | PreToolUse `owner-stop-gate` also covers MCP calls; broker re-checks the ledger before every nested dispatch | broker check | broker check |
| Cancel | MCP `notifications/cancelled` aborts that call (no response is sent for it) | same | same |

No session variable in the environment means the server uses `srv-<pid>-<start>` and marks results `session: "unverified"`.
The model is taken from `ANTHROPIC_MODEL`/`CLAUDE_MODEL`/`OMP_MODEL`/`CODEX_MODEL`/`OPENAI_MODEL` when the host exports one and
recorded through the capability registry; otherwise it is `unknown` and trust stays conservative. A model or alias is never guessed.
The server speaks both MCP eras: the legacy `initialize` handshake (2025-03-26, 2025-06-18, 2025-11-25; the client's version is
echoed when supported, else the newest) and the stateless 2026-07-28 era (`server/discover`; `tools/call` works without `initialize`).
Input lines over 1 MiB are rejected; stdin EOF aborts in-flight runs and exits. `.codex/ukit` links to `.claude/ukit`, so one server path serves all hosts.

## Limits (defaults, `codeMode.budgets`)

Heap 64 MiB, stack 1 MiB, deadline 60 s, 200 tool calls, batch 16, result 32 KiB, program 64 KiB, one tool result 1 MiB,
intermediate bytes 8 MiB per run, 4 concurrent programs across processes (adaptive to CPUs and free memory).
The native process is killed at deadline + grace; the scheduler slot is released in `finally`; orphans are swept on server start.

## Failure categories -> recovery

| Category | Meaning | What the model is told |
|---|---|---|
| `syntax`, `unsupported-feature`, `invalid-args`, `unknown-tool`, `model-output` | the program is wrong | repair once (`repairAllowed`), then ordinary tools |
| `timeout`, `memory`, `cpu`, `output-too-large`, `tool-call-limit`, `program-too-large` | budget exceeded | reduce the program or use ordinary tools |
| `runtime-init`, `runtime-crash`, `unavailable`, `internal`, `mcp-unavailable`, `gateway` | engine/host problem | ordinary tools; counts toward the breaker |
| `permission-denied` | policy denied a nested op (status `denied`) | final; do not retry through another tool |
| `owner-stop`, `cancelled` | STOP or cancel (status `stopped`) | stop; completed ops are listed, nothing is replayed |
| `uncertain-effect` | a write may or may not have happened | verify by reading the target before acting |

`status: fallback` is not an MCP error: the result carries `guidance` to continue with ordinary tools and `completedOps` so nothing is redone.
`error`, `denied` and `stopped` set `isError`. Two consecutive technical failures open a circuit breaker (scope model/tool/session/provider/global,
cool-down 60 s, doubling up to 15 min); `ukit codemode reset` clears it.

## Security model

- Confinement: every path is realpath-resolved inside the project; `../outside` and symlink escapes are denied.
- Every nested call passes `protect-files` (`.env`, `.git`, keys), the sensitive-data guard, and the host permission rules
  (Claude `settings*.json` deny rules; unparseable settings deny). Walks skip `node_modules`, `.git` and credential-named files.
- **ask -> deny:** a host `ask` rule cannot prompt from inside a program, so a nested op matching an `ask` rule is denied (fail-closed) with guidance to use the ordinary tool, which prompts.
- **Settings levels:** managed policy (macOS `/Library/Application Support/ClaudeCode/managed-settings.json`, Linux `/etc/claude-code/managed-settings.json`, Windows `C:\ProgramData\ClaudeCode\managed-settings.json`, plus a `managed-settings.d/*.json` drop-in directory), project local, project, user. Deny/ask from every level apply; an existing file that cannot be read or parsed denies, a missing file is fine. MDM/registry-delivered policy has no portable file and is not read.
- **Write prompts (`permissions.defaultMode`):** Code Mode cannot prompt, so a nested write runs only when it would not prompt: `plan` at any level refuses writes; `acceptEdits`/`bypassPermissions` need no rule; otherwise (`default`, `dontAsk`, unset) an `allow` rule for `Write`/`Edit` must cover the target. A refused write is `permission-denied` with guidance to use the ordinary Edit/Write. The first level that sets `defaultMode` wins (managed > local > project > user). Reads are unaffected.
- **Control plane is read-only to nested writes** (case-insensitive, `/` or `\\`): `.claude/settings*.json`, `.claude/{hooks,ukit,agents,skills,commands}/**`, `.ukit/**`, `.mcp.json`, `.codex/**`, `.omp/**`, root `CLAUDE.md`/`AGENTS.md`, `.git/**`, `.github/workflows/**`.
- **Unverified session** (no host session env var, id `srv-<pid>-<ts>`): an owner STOP matches by session id, so for such a session the STOP check covers every session the project has route state for (any active STOP governs), and writes are refused. Results carry `session: "unverified"`.
- **TOCTOU:** reads open with `O_NOFOLLOW` (where supported) and re-check that the opened file is the authorized one and its real path is still inside the project; writes re-check the parent directory's real path before creating the temp file and again before the rename. A mismatch fails closed (`permission-denied`, effect none for writes).
- **Engine child environment:** the native child gets only `PATH`, `HOME`, `TMPDIR`, `LANG` (and `SystemRoot`/`WINDIR`/`TEMP`/`TMP`/`USERPROFILE` on Windows), never the server's API keys or tokens.
- The MCP tool is read-only (`readOnlyHint`), `openWorldHint:false`. Program source is never stored or logged; only `programSha256` and sizes. Telemetry is redacted, 24 h / 50 MiB.
- **Concurrent runs of one session:** each run records its owner (pid + process start identity) in its journal records; reconcile settles only ops whose owner is provably dead (records without an owner are settled as before). Journal appends and compaction share a per-file lock; `policy-state.json` updates run under a lock so a user suspension is not dropped.
- Known limitations: `validateOnly`/pre-checks are heuristics, the sandbox and broker are the enforcement; the registry is last-writer-wins
  across processes; the STOP module failing to load leaves `decide` allowing but adds the reason `stop-unverified` (the broker re-checks per dispatch and refuses writes without a readable STOP state); Windows orphan sweep is untested;
  the managed-settings override `UKIT_CLAUDE_MANAGED_SETTINGS` is a test seam; an owner's inline `ukit-codemode = {...}` entry in `.codex/config.toml` is left untouched (reported as kept);
  prebuilt-binary checksums must be regenerated by the native-prebuilds workflow; with no binary, Code Mode reports `unavailable` and everything falls back.

## Enable / disable

```
ukit codemode enable     # config codeMode.enabled=true + register ukit-codemode in .mcp.json and .codex/config.toml
ukit codemode disable    # persistent user disable + remove only UKit's entry (.mcp.json deleted only if UKit created it and it is empty)
ukit codemode status     # enabled/mode, engine, breaker, suspensions, registration
ukit codemode reset      # clear breaker and automatic suspensions
ukit codemode run prog.js
ukit codemode bench --json   # local A/B: sequential tool calls vs one program
```

`ukit install` registers nothing; `ukit install`/update re-registers only while `codeMode.enabled` is true. `ukit uninstall` removes the entry.
Restart the AI tool after enable/disable. The benchmark reports round trips, bytes to context and wall time of the local runtime only:
model/provider latency is simulated, not measured. Whether to enable it by default is decided from that A/B evidence, not assumed.

## Playbook integration points (requirement 602)

Code Mode adds no playbook and changes no playbook step. Where playbooks and Code Mode meet (all existing, unchanged):
playbooks are selected by the router (`src/index/playbookRegistry.js:2`, files in `~/.ukit/playbooks/`), and the playbooks that start with wide read-only
discovery (`investigation`, `bug-fix`, `session-pickup`, `verification`) are the natural place for the model to choose `run` over many reads;
that choice is the model's, guided only by the `run` tool description (`template_project/.claude/ukit/codemode/server.mjs`). Write-producing playbook steps never go through Code Mode. Status: points identified; no playbook text edited.

Compatibility and evidence: `COMPATIBILITY.md`, `GATEWAY.md`, `ARCHITECTURE-INVENTORY.md`, `BASELINE.md`.
