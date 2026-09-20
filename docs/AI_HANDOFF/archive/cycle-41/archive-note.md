# Archive Note — cycle-41 (omp permission posture parity)

Goal: loosen omp permission prompts to Claude Code posture — routine commands
auto-allow, gates only for destructive ops (user verbatim: "chỉ lo lắng về xoá
sạch data hay xoá nhiều thứ thôi").

## Root cause
Approval surface was already `yolo`+allow (C34/C35). Remaining over-gating:
(a) `rm -rf *` static catch-all outranking the hook's safe-cleanup allowlist,
(b) `ompConfigMerge` coercing preserved `prompt` patterns to `deny`,
(c) doctor never checking the `approvalMode` pin.

## Tasks
- TASK-001 (approved): static `rm -rf *` catch-all removed (omp config.yml +
  claude settings.json + `CANONICAL_DENY` 16→15); `block-dangerous.mjs` hook
  remains authority for generic `rm -rf <dir>`, fail-closed. c41RmDenyScope 12/12.
- TASK-002 (approved): `ompConfigMerge` preserved `prompt`/`ask` → `allow`
  (was `deny`); preserved `deny` untouched. ompConfigMerge 18/18.
- TASK-003 (approved): `permissionDoctor` FAIL `omp-approval-mode-not-pinned`
  under unattended + advisory preserved-pattern audit. permissionDoctor 7/7.
- TASK-004 (approved): `c41OmpPosture.test.js` 59 tests — routine not prompted,
  16 destructive cmds denied, gate inventory (stale-spec-guard Edit|Write,
  sensitive-data-guard → `CANONICAL_PROTECTED`, bridge, FAIL_CLOSED).

## Verification
C41 suites 105/105; hooks 241/241; release-core green after `ukit install`
re-run (installed-overlay drift fixed).

## Release
Shipped `@ngockhoale/ukit@2.7.6` — npm publish same cycle per Release Policy.
