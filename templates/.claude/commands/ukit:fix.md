---
description: "Debug and fix a bug — investigates root cause before patching"
---

Read `docs/MEMORY.md` and `docs/PROJECT.md` first.

## Debug Workflow
1. Reproduce and characterize the failure.
2. Trace from symptom to root cause — gather logs, stack traces, failing paths.
3. Form hypotheses and test them.
4. Apply the smallest reliable fix.
5. Re-verify the fix works.

## Rules
- Do not patch blindly — understand before fixing.
- Keep fix scope minimal — no unrelated changes.
- Run existing tests after fixing to confirm no regressions.
- Log findings in `docs/WORKLOG.md`.

Bug to fix: $ARGUMENTS
