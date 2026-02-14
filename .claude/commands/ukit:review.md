---
description: "Review code for bugs, regressions, and quality issues"
---

Read `docs/MEMORY.md` and `docs/PROJECT.md` first.

## Review Method
1. Inspect changed behavior and dependent flows.
2. Check boundary conditions and error paths.
3. Validate naming, structure, and maintainability.
4. Focus on issues that truly matter for release quality.

## Reporting
- Report concise, evidence-based findings.
- Prioritize critical/high issues first.
- Skip noisy style-only comments unless they affect reliability.

## Output
- Verdict: **pass** or **changes requested**
- Findings list (severity, location, reason, fix suggestion)
- Verification confidence statement

Log significant findings in `docs/WORKLOG.md`.

Review target: $ARGUMENTS
