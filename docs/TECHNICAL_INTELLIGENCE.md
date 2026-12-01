# Technical Intelligence (`ukit rea`)

Static analysis of built, minified or packaged JavaScript targets (`dist/` bundles, `.asar`, version pairs) for cases where readable source and tests cannot answer a question. The provider is the npm package `rea-agents`, pinned and wrapped by UKit. The agent-facing workflow is the `technical-intelligence` skill (`template_project/.claude/skills/technical-intelligence/`).

Goal: lowest **total cost to correct completion**. Ordinary tasks pay nothing; investigation happens only when the value gate (`ukit rea decide`) says it is worth it.

## Default behavior: REA ships with UKit

- `ukit install` and `ukit update` both install or verify REA automatically: a one-time download of about 133 MB from npm plus a self-test.
  - Already installed: `ukit update` upgrades to the new pin (`ukit rea sync --after-update`), self-tests it and rolls back on failure.
  - Never installed: it is installed automatically, once.
- Install and update **always succeed**. If Node is out of range, something is missing, or setup fails, UKit prints a warning that names what is missing and the exact fix, then carries on without REA (source-first).
- Opt out:
  - `ukit rea disable` (persistent; `ukit rea enable` reverses it),
  - `--no-rea` flag on install/update,
  - env `UKIT_SKIP_REA=1`.
- CI and test runs skip REA automatically.
- The agent never calls the network itself; only `ukit install|update|rea setup|rea sync` download anything.

## Audit: UKit modules reused

| Need | Reused module |
|---|---|
| Spawn, deadline, output cap, group kill | `hook-process` (`runHookProcess`, `signalProcessTree`) |
| One analysis at a time per project | `async-lock` (`withAsyncLock`) |
| Owner STOP governs a start | `execution-ledger` (`ownerStopGovernsStart`) |
| Redaction of every outward string | `sensitiveValueScanner` (`redactText`) |
| Prompt-injection cap on projections | `prompt-injection-cap` (`capPromptInjection`) |
| Durable findings | memory v2 (`mutateMemory`, candidate `derived_fact`) |
| Toggles and limits | `runtimeConfig` (`techIntel.*`) |

Code: `src/core/techIntel/`, CLI `src/cli/commands/rea.js`.

## REA version decision

- Pinned `rea-agents@6.7.0`; engine `^22.19.0 || ^24.11.0 || >=26.0.0`.
- 6.8.0 to 7.0.0 require `^22.23.4 || ^24.22.1 || >=26.12.1`, which would exclude Node versions that 6.7.0 supports; not adopted.
- Lock profile overrides `zod@4.6.7` and `isomorphic-git@1.44.19`, which clear the high-severity advisories. The remaining `minimatch` moderate advisory is not reachable with the allowed operations.
- Upstream skill `reverse-engineer-anything` is not imported: it relies on `npx`, MCP and setup flows that UKit forbids.
- CLI only: no MCP server, no daemon, no listening port.

## Compatibility matrix

| Platform | Node | Status |
|---|---|---|
| darwin arm64 / x64 | 22.19+, 24.11+, 26+ | PASS-local (only where verified on that machine) |
| linux, win32 | any | UNVERIFIED (win32 also lacks process-group kill: `host-unsupported`) |
| any | < 22.19 (and gaps outside the range) | UNSUPPORTED: warn and skip (`node-unsupported`) |

## CLI contract

```
ukit rea status [--verify] [--json]       problems, active provider, last self-test
ukit rea setup [--repair]                 install/repair provider (explicit)
ukit rea sync [--after-update]            align with the pin (used by ukit update)
ukit rea enable | disable                 persistent toggle
ukit rea allow <path>                     widen scope; TTY only
ukit rea decide --target P --question Q --gap G [--gap-kind K] [--force-static] [--json]
ukit rea analyze <dir|.asar> [--artifact] [--claim H] [--question Q] [--gap G] [--strict] [--json]
ukit rea compare <A> <B> ...              two analyses diffed by UKit
ukit rea evidence show <id> [--section observations|limitations]
ukit rea brief <id> [--claim T]           compact file for sol-review --evidence-file
ukit rea promote <id> --claim T           candidate memory record bound to the digest
ukit rea runs | cache status|clear
```

Operations are a closed allowlist: `analyze-javascript-application` (dir/.asar), `inspect-artifact` (single file), `compare` (two analyses). Everything else is denied. Failures print one redacted line (cause, fix, "Continuing source-first"), exit 0 with `status:skipped`; `--strict` exits 3. Same question plus same target digest returns `no-new-evidence`.

## Security model

- Default scope is `static-in-project`: read-only, no execution of the target.
- Outside the project only via user-level `~/.ukit/config.json` `techIntel.allowedRoots`, set by `ukit rea allow <path>`. It is TTY-only and refused under agent env markers (`CLAUDECODE`, `CODEX_*`, `OMP*`). Project config can never widen scope.
- Admission: realpath/lstat walk (also `.asar.unpacked`); symlink escape denied; any sensitive file (`.env*`, `*.pem`, `id_*`, ...) denies the target; 20k files / 512 MB / walk deadline; arguments starting with `-` rejected; content digest before and after (`target-changed`).
- Provider: lockfile-pinned install with `--ignore-scripts`, tree manifest and receipt verified on every resolve; never PATH, project `node_modules` or npx. Direct `rea` / `rea-agents` / `npx rea-agents` commands are denied by the `block-dangerous` hook.
- Spawn: `shell:false`, env allowlist, private 0700 TMPDIR, deadline, process-group kill, ppid watchdog, owner STOP honored.
- Output: target-derived text is untrusted; every outward path goes through `projectForModel` (redact, injection cap, 6 KB cap, untrusted banner). Raw results stay in gitignored `.ukit/storage/tech-intel/` (mode 0600).

## Troubleshooting

Every code below is warn + skip; `ukit rea status` lists current problems.

| Code | Fix |
|---|---|
| node-unsupported | switch shell Node to a supported range (nvm/fnm); UKit never changes Node |
| platform-unsupported | use a verified platform or continue without |
| host-unsupported | run on macOS/Linux or inspect manually |
| npm-missing | install Node with npm, then `ukit rea setup` |
| provider-missing | `ukit rea setup` |
| provider-corrupt | `ukit rea setup --repair` |
| selftest-failed | `ukit rea setup --repair`; if it persists continue source-first |
| setup-failed / setup-network / setup-permission / setup-disk | read detail; check network/proxy, `~/.ukit` permissions, free 300 MB |
| target-unsupported | dir/.asar for analyze, single file for `--artifact` |
| bad-output / spawn-error | retry once; `ukit rea status --verify`, `ukit rea setup --repair` |
| timeout / budget-exceeded / oom-or-killed | analyze a subdirectory; raise `techIntel.timeoutMs` / `maxHeapMb` |
| knowledge-unavailable | `ukit doctor`; the analysis is still valid |
| target-changed | rerun when the target is stable |
| disabled | `ukit rea enable` |
| stop-active / busy / cancelled | do not work around; retry later |
| low-disk | free 300 MB |
| denied:outside-allowed-roots | owner runs `ukit rea allow <path>` in a terminal |
| denied:symlink-escape / sensitive-file / bad-argument / not-found / operation / unsupported-depth | fix the target or request as the message says |

## Upgrade and freshness

`ukit update` runs `ukit rea sync --after-update`: installs REA if missing, otherwise upgrades to the new pin with a self-test and rollback to the previous verified provider. Maintainers check upstream with `scripts/release/check-rea-upstream.mjs`. Version bumps of the pin go through the lock profile in `src/core/techIntel/provider-lock/`.

## Disable, rollback, uninstall

- Disable: `ukit rea disable` (or `UKIT_SKIP_REA=1`, `--no-rea`).
- Rollback: a failed upgrade self-test restores the previous provider automatically; manual repair with `ukit rea setup --repair`.
- Uninstall: `rm -rf ~/.ukit/providers/rea`. Project evidence and cache live in `.ukit/storage/tech-intel/` (`ukit rea cache clear` for results).

## Benchmark

`yarn bench:tech-intel` (or `node scripts/bench/tech-intel-tools.mjs [--json]`): 16 deterministic cases, groups A (value gate), B (degrade), C (security), D (evidence), E (cost: projection vs raw bytes, cache hit avoids spawn). Uses fake runners and `tests/fixtures/tech-intel/rea-js-app.json`; real REA only when `UKIT_REA_REAL_ROOT` is set.
