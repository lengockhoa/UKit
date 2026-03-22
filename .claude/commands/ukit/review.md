---
description: "Review code để tìm bug, regression, và vấn đề chất lượng. Triggers: review, check, audit, inspect, quality, look over, review code, kiểm tra code, đánh giá code, xem lại code, soát code, code có ổn không, code này đúng chưa, check giúp tôi, có vấn đề gì không"
---

## Method

1. **Identify scope** — What files/functions to review? Read them.
2. **Review**:
   - **Correctness**: Logic matches requirement?
   - **Safety**: SQL injection, XSS, auth bypass, data exposure?
   - **Regressions**: Breaks existing behavior?
   - **Edge cases**: Null handling, empty arrays, boundary values?
3. **Verdict** — PASS or specific CHANGES_REQUESTED with file:line references.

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
