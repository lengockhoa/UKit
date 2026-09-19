# Host Capability Matrix

Provenance: hand-authored mirror of `manifests/hostCapabilities.yaml` (DOC-202).
Consistency enforced by `tests/consistency/hostCapabilityMatrix.test.js` — edit both files together.

| Capability | Claude Code | Codex | OpenCode | omp |
|---|---|---|---|---|
| skills | tested | observed | observed | observed |
| subagents | tested | unknown | unknown | tested |
| hooks | tested | unknown | unknown | tested |
| session-start-injection | tested | unknown | unknown | tested |
| stop-gate | tested | unknown | unknown | unknown |
| slash-commands | tested | unknown | observed | observed |
| owner-file-injection | tested | observed | observed | unknown |
| settings-env | tested | tested | tested | observed |
| context-files | tested | tested | observed | observed |

## Legend

- **tested** — an automated test under `tests/**` exercises the shipped capability; the manifest cell names the evidence file.
- **observed** — the shipped artifact exists and has been reviewed by hand, but no dedicated automated test covers it; the manifest cell carries a `note`/`evidence` string.
- **unknown** — not verified in this repo; no claim is made.

## Evidence pointers

- Claude Code rows: `tests/integration/installPipeline.test.js`, `tests/integration/artifactReferenceIntegrity.test.js`, `tests/consistency/{instructionRender,mappingFingerprint}.test.js`, `tests/hooks/{skillRouterHook,reinjectContextHook,stopCoordinator}.test.js`, `tests/core/repairBrokenHooks.test.js`.
- Codex / OpenCode `tested` rows: `tests/integration/installPipeline.test.js` (asserts `.codex/settings*.json`, `opencode.json`, `AGENTS.md` artifacts).
- omp rows: `tests/consistency/ompAgentParity.test.js`, `tests/consistency/ompCommandParity.test.js`, `tests/hooks/ompHookBridge.test.js`.
