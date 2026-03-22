---
description: "Review code để tìm bug, regression, và vấn đề chất lượng. Triggers: review, check, audit, inspect, quality, look over, review code, kiểm tra code, đánh giá code, xem lại code, soát code, code có ổn không, code này đúng chưa, check giúp tôi, có vấn đề gì không"
---

## Method

1. **Identify scope** — What files/functions to review? Read them.
2. **Automated pre-check** — If MCP available, use `review_code(code, language, focus_areas)` for first-pass on each changed function/block (not full files — send only the changed parts, < 500 lines).
3. **Deep review** — Focus on MCP-flagged CRITICAL items + manual checks:
   - **Correctness**: Logic matches requirement?
   - **Safety**: SQL injection, XSS, auth bypass, data exposure?
   - **Regressions**: Breaks existing behavior?
   - **Edge cases**: Null handling, empty arrays, boundary values?
4. **Verdict** — PASS or specific CHANGES_REQUESTED with file:line references.

## Output

```
VERDICT: PASS | CHANGES_REQUESTED

FINDINGS: (if any)
- [CRITICAL|WARNING|SUGGESTION] [file:line]: [issue]
  FIX: [specific fix recommendation]

TESTS: [ran/not ran, result]
```

## Rules

- Be specific — cite file names and line numbers.
- Provide concrete fix suggestions, not vague advice.
- If code is genuinely good → say PASS immediately. Don't invent issues.
- Don't block on SUGGESTION items — only on CRITICAL/WARNING.

Review target: $ARGUMENTS
