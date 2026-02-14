---
description: "Debug and fix a bug — investigates root cause before patching"
---

## Workflow
1. Reproduce the failure.
2. Trace to root cause — don't patch blindly.
3. Apply smallest reliable fix.
4. Re-verify.

## Rules
- Keep fix scope minimal. Run tests after. No unrelated changes.

For non-trivial bugs, read `docs/MEMORY.md` and `docs/PROJECT.md` first.

Bug to fix: $ARGUMENTS
