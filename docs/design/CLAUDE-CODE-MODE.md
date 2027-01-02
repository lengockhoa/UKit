# Claude Code Code Mode and UKit

UKit does not enable Claude Code's experimental [Code Mode](https://code.claude.com/docs/en/code-mode). The feature is host-owned, requires a supported interactive Claude Code session, and is unavailable through a gateway. A requested environment setting does not prove it is active. Codex and omp are unaffected.

UKit already uses focused index helpers and output compression to avoid returning large intermediate results to the model. These are not Code Mode, and UKit makes no token or speed claim for the host feature.

## Compatibility checks before recommending it

- Keep the normal tool-name checks in place. Claude Code documents that permission rules and `PreToolUse` hooks for tools such as `Bash` apply to calls from Code Mode. Check their behavior in a supported session; do not infer coverage from an installed hook alone.
- In an isolated workspace with no credentials or writable external targets, compare ordinary and Code Mode sessions using harmless fixtures. Check read/edit permissions, a stop request, a denied fixture operation, and evidence capture for a delegated task. Record observed outcomes and host version. An unavailable host is **not tested**, not a pass.
- Treat any `REPL` hook as a supplement. Source inspection cannot see all values computed at runtime. Post-tool output filtering cannot replace permissions and does not cover all refusal and failure paths. Do not loosen a blocking hook to make the experiment run.
- UKit 5.3.7 also checks compound Bash commands (`cd app && yarn test`) in the verification advisory, and checks the Glob tool's `pattern` and `path` in the sensitive-data guard, because Code Mode can issue such calls directly.
- Hook failure policy (decided in 5.3.7, last checked 2027-01-02): UKit does not set `"onFailure": "block"` on its `PreToolUse` entries. Claude Code treats a hook that fails to run as a non-blocking error unless `onFailure` is `block`; with `block`, a hook timeout or a missing `node` would refuse every tool call. UKit hooks already fail open by design: a broken runtime is repaired with `ukit install`, not by locking the session. Support for the key on older Claude Code versions and on the Codex and omp bridges that read these settings is also unverified. Revisit only with a reproduced gap and a compatibility check on each supported host.
- Leave the existing completion coordinator and engine permissions unchanged. Add a host-specific adapter only for a reproduced compatibility gap and after confirming normal mode still works.
