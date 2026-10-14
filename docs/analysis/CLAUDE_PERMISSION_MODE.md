# Claude Code permission-mode investigation — 2026-10-14

## Scope and evidence boundaries

Owner requested inspect → minimal fix → targeted verification → commit, **no release**.
Initial working tree was clean (`159f28c7`). macOS Darwin 24.2.0; VS Code running
1.136.1; installed Claude Code extensions 2.1.283 and 2.1.292 (darwin-arm64).
The investigating session is a CLI (`CLAUDE_CODE_ENTRYPOINT=cli`), not evidence
of the extension's active mode. UKit package is 3.4.43; installed runtime config
metadata says 3.4.30. That mismatch alone does not explain a mode transition.

## Observed extension runtime (not this CLI)

`~/Library/Application Support/Code/logs/20261002T071359/window1/exthost/Anthropic.claude-code/Claude VSCode.log:32`
records an actual SDK launch at 2026-10-11 10:47:41.578 using extension **2.1.283**
and its `resources/native-binary/claude`, with `permission mode: undefined` and
`resume: undefined`. That launch is for **EMBEDDING_SERVICE, not UKit**. It proves
that the available extension log used 2.1.283 despite 2.1.292 being installed;
it does not identify a UKit session's effective mode. No running extension
Claude child was found in the process snapshot. Launch mode `undefined` means
no explicit mode was logged, not proof of effective Default or Bypass.

The extension log has no recorded bypass→other-mode event. The inspected
related session's 128 mode records were all bypass; no transition chain could
be recovered. This is negative evidence, not proof that a switch never occurred.
VS Code user settings have no explicit `claudeCode.initialPermissionMode` or
`claudeCode.allowDangerouslySkipPermissions` key. Filtered settings inspection
found `permissions.defaultMode: bypassPermissions` in `~/.claude/settings.local.json`
and UKit's `.claude/settings.json`; neither `~/.claude/settings.json` nor UKit's
`.claude/settings.local.json` contains that key. No UKit `.vscode/settings.json`
exists. These are configuration facts, not proof of precedence or effective
extension session mode; the current official extension startup list does not
name user `settings.local.json`. Both installed extension manifests expose the
supported machine-scoped `initialPermissionMode` enum and allow-bypass toggle.
No permission-mode environment override was captured for an extension child.
Managed-file absence was logged at the launch and the file is currently absent,
but that alone does not exclude all server/MDM policy sources. **Root cause of the reported switch remains
unproven; the host owns live mode transitions, not a UKit hook.**

## UKit findings and minimal correction

- `template_project/.claude/settings.json` supplied `permissions.defaultMode:
  bypassPermissions` even without a user choice. The real install pipeline
  regression failed with received `bypassPermissions` before the fix. Removed
  that key from the **source template**, not from the user's live settings.
- `src/core/diffPlan.js:51-130` already preserves user-owned permission scalars,
  including `defaultMode`; install/update drift handling at lines 269-278 does
  not treat a user-selected mode as template drift. No merge algorithm change
  is needed. Existing explicit bypass/default/plan selections remain intact;
  removing a choice now leaves host defaults alone on reinstall.
- No `EnterPlanMode`/`ExitPlanMode` call or instruction was found in UKit source,
  shipped hooks, commands, skills or agents. `orchestration.permissionMode`
  (`interactive | safe-auto | unattended`) is a UKit workflow policy, **not**
  Claude's live session permission mode. The PLAN phase alone is not evidence
  of a host mode change.
- Added one instruction paragraph in `template_project/instructions/core.md`
  (rendered into Claude/Codex/omp-shared root instructions): host permission
  choice is user-owned; planning/review/handoff do not authorize a transition;
  no stale restore, parent/subagent leakage or cross-session mode mutation.
  This is instruction-level prevention, not a host lock or runtime API.
- Auto-allow/prune/reset hooks write permission allow lists, not the session's
  mode; hook repair preserves mode. No watchdog, vendor edit, session restore
  cache, automatic bypass grant or managed-policy override was introduced.

## Verification

- RED: `hostPermissionChoice.test.js` failed twice (template bypass + absent
  ownership guidance); `configPreservation.test.js -t 'never supplies a host
  mode'` failed at first install with unexpected bypass.
- GREEN: 102 tests across hostPermissionChoice, configPreservation, diffPlan,
  instructionRender, instructionRules and ompContextLayer; another 69 across
  repairBrokenHooks, c91ResetAutoPermissions, permissionPolicy,
  settingsHookCoverage and engineConformance. All passed on this macOS host.
- Real install/update filesystem integration checks bypass → default → plan →
  acceptEdits → dontAsk, forced merge/write, same-version reinstall and removal
  of the explicit selection. These are **configuration** checks, not a running
  extension session or mode-selector test.
- `yarn docs:render:check` and `git diff --check` passed. Expected negative-fixture
  stderr: `Invalid UKit runtime config: autonomy.level must be one of:
  conservative, balanced, free-run, vibecode.` YAML emitted existing template
  placeholder stringification warnings in ompContextLayer; tests still passed.
- No GitHub Actions/full-suite run; no Windows/Linux or live Codex/omp claim.

## Host behavior reference (not local reproduction)

[Official permission-mode documentation](https://code.claude.com/docs/en/permission-modes)
explains that selecting Plan or Bypass from the VS Code mode indicator applies
only to that conversation. New-conversation precedence is extension
`claudeCode.initialPermissionMode`, eligible remembered mode, managed/user
`permissions.defaultMode`, then built-in default. Project settings are not read
for the extension's starting mode. The supported initial-mode setting affects
startup only and cannot lock a running session. Bypass requires the extension's
Allow dangerously skip permissions toggle and remains subject to managed policy.

[Session documentation](https://code.claude.com/docs/en/sessions#permission-mode-on-resume)
distinguishes CLI, SDK and VS Code resume paths; CLI behavior must not be used as
proof of extension behavior. These references are not proof that a particular
resume/reload caused the owner's reported transition.

## Delivery

Commit-only change; no version bump. **Not shipped — still missing
push/release/npm**, intentionally outside this request. The reported spontaneous
extension transition must not be called fixed without host log/runtime evidence.
