# Host Capability Matrix

Provenance: hand-authored mirror of `manifests/hostCapabilities.yaml` (DOC-202).
Consistency enforced by `tests/consistency/hostCapabilityMatrix.test.js` — edit both files together.

| Capability | Claude Code | Codex | omp |
|---|---|---|---|
| skills | tested | observed | observed |
| subagents | tested | observed | tested |
| hooks | tested | unknown | tested |
| session-start-injection | tested | unknown | tested |
| stop-gate | tested | unknown | tested |
| slash-commands | tested | unknown | observed |
| owner-file-injection | tested | observed | unknown |
| settings-env | tested | tested | observed |
| context-files | tested | tested | observed |

## Legend

- **tested** — an automated test under `tests/**` exercises the shipped capability; the manifest cell names the evidence file.
- **observed** — the shipped artifact exists and has been reviewed by hand, but no dedicated automated test covers it; the manifest cell carries a `note`/`evidence` string.
- **unknown** — not verified in this repo; no claim is made.

## Evidence pointers

- Claude Code rows: `tests/integration/installPipeline.test.js`, `tests/integration/artifactReferenceIntegrity.test.js`, `tests/consistency/{instructionRender,mappingFingerprint}.test.js`, `tests/hooks/{skillRouterHook,reinjectContextHook,stopCoordinator}.test.js`, `tests/core/repairBrokenHooks.test.js`.
- Codex `tested` rows: `tests/integration/installPipeline.test.js` (asserts `.codex/settings*.json`, `AGENTS.md` artifacts).
- omp rows: `tests/consistency/ompAgentParity.test.js`, `tests/consistency/ompCommandParity.test.js`, `tests/hooks/ompHookBridge.test.js`.
- Codex ceiling (TASK-006, BL-008): `advisoryContract` block in the manifest —
  instruction-mediated routing is the only codex path, outcome records carry
  `enforcement: advisory`, and no CX cell may claim `PROVEN LIVE`.
