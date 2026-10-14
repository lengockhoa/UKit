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

The extension log has no recorded bypass→other-mode event. A separate
EMBEDDING_SERVICE transcript had 128 bypass records, but its observed resume
process belonged to Terminal/CLI, not the extension. It is reference only;
no relevant extension transition chain could be recovered. This is negative evidence, not proof that a switch never occurred.
Before the corrective pass, VS Code User settings had no explicit
`claudeCode.initialPermissionMode` or `claudeCode.allowDangerouslySkipPermissions`
key (the authorized configuration below now adds both). Filtered settings inspection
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
unproven. Host handlers own live transitions, but UKit instructions/tool requests
could trigger those handlers; the absence of a literal in UKit is not exclusion
of UKit involvement.**

## UKit findings and minimal correction

- Commit `84d0058f` removed the template `permissions.defaultMode:
  bypassPermissions` without evidence connecting it to an in-session switch.
  Per the owner's correction, this removal is surgically undone; the established
  template default is restored. Its configuration tests never reproduced the
  reported runtime symptom.
- `src/core/diffPlan.js:51-130` already preserves user-owned permission scalars,
  including `defaultMode`; install/update drift handling at lines 269-278 does
  not treat a user-selected mode as template drift. No merge algorithm change
  is needed. Existing explicit bypass/default/plan selections remain intact;
  an absent scalar falls back to the established template default on merge.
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

## Authorized extension startup configuration

On 2026-10-14, set only these keys in VS Code's default User settings
(`~/Library/Application Support/Code/User/settings.json`):

- `claudeCode.initialPermissionMode: "bypassPermissions"`
- `claudeCode.allowDangerouslySkipPermissions: true`

Both installed manifests (2.1.283 and 2.1.292) declare these machine-scoped
settings and the bypass enum. Other settings are preserved. This is a
new-conversation startup preference, not a running-session lock or policy bypass.
JSON validation passed. Retained Code profile metadata shows the default profile
only (no User/profiles directory, empty profileAssociations); no relevant workspace
override was found. Host adoption is unverified: the latest retained extension
launch is Oct 11 in EMBEDDING_SERVICE, preceding this edit. Retained logs and
workspaceStorage contain no UKit extension launch; this does not prove UKit was
never used in an extension elsewhere or before log retention.
No IDE restart or vendor modification was performed.

## Verification

Corrective pass: restored-default test first failed with `expected undefined to
be 'bypassPermissions'`; after restoring the template, 41 tests passed across
hostPermissionChoice, configPreservation and diffPlan. Renderer check and
whitespace check passed. These tests cover configuration/instruction contracts,
not an extension mode transition. The earlier evidence below is historical and
does not validate the rejected default-removal change as a runtime fix.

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

## Targeted bundle trace (read-only, not a reproduced incident)

Directly inspected the installed **2.1.283** minified bundle. Byte offsets are
navigation aids for this on-disk build, not stable source lines:

- `extension.js` offset 1241183: `getInitialPermissionMode()` reads
  `inspect("initialPermissionMode").globalValue`, normalizes manual→default,
  then falls back to remembered default. Bypass is downgraded if allow-bypass
  is off. This verifies User scope for the startup setting in this version.
- `extension.js` offset 2618721: launch guard logs `Downgrading launch to
  default mode on channel ...` when requested bypass meets an off allow toggle.
- `webview/index.js` offsets 3118006, 3417880–3421000: bypass predicate requires
  `allowDangerouslySkipPermissions===true` and effective managed bypass disable
  not equal to `"disable"`. `watchKickOut` → `kickOutAttempts` calls
  `setPermissionMode("default", true, false, {kickOut:true,...})` when barred;
  this is an automatic, non-user-initiated mode-change source in vendor code.
  Undefined config is treated as unknown, not barred. This path is real, but
  no incident evidence establishes that the predicate became barred in the
  owner's session. Setting the supported toggle removes its off-toggle condition;
  managed restrictions still apply.
- `webview/index.js` offsets 3415317 and 3147404: mode sender carries
  `userInitiated`; `extension.js` offset 2694294 validates mode, checks bypass
  availability and calls `query.setPermissionMode(mode)`. A UI label can also
  reconcile to the last CLI-confirmed mode after refusal.
- Init/resume uses current UI mode in launch and receives runtime
  `current_permission_mode` through a system/status snapshot. Later status frames
  can update the UI. These are separate from UKit workflow PLAN. The UI level
  selector calls SDK `set_level`; it does not establish what an actual
  EnterPlanMode/ExitPlanMode tool invocation did. Native tool enforcement remains
  an opaque runtime boundary, not ruled out by missing bundle literals.

## Minimal next-incident capture

Supported in both installed manifests: **Claude Code: Show Logs**
(`claude-vscode.showLogs`), which opens the existing `Claude VSCode` log channel.
No additional debug environment variables, broad prompt logging, hooks, polling
or mode-enforcement watchdog are enabled.

At the next switch, retain only the time, workspace, conversation/session ID,
before/after mode labels and whether the immediately preceding event was a
plan tool, UI selection, or reconnect. In Show Logs, extract only mode-related
launch/refusal/error lines near that time: `Downgrading launch to default mode`,
`Refusing set_permission_mode`, `Failed to set permission mode`, `Failed to set
level`, and launch version/resume metadata. Do not paste the entire log, prompts,
tool inputs or environment. No matching line means the event still requires
runtime/frame evidence; it must not be treated as a negative runtime test.

## Delivery

Commit-only change; no version bump. **Not shipped — still missing
push/release/npm**, intentionally outside this request. The reported spontaneous
extension transition must not be called fixed without host log/runtime evidence.
