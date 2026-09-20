# Topic: Failure-surface mapping sau consolidation

Category: reliability — failure taxonomy của runner vs per-script outcomes
Status: MỞ — covered bằng tests nhưng chưa verify trên production telemetry.

## Bối cảnh

Trước consolidation: mỗi hook fail độc lập — host thấy per-script outcome.
Sau consolidation: host thấy 1 command; runner map internal taxonomy
(`ok`/`exit-code`/`output-overflow`/`timeout`/`signal`/`error`/
`budget-exhausted`) lên single-command contract:

- fail-closed verdict failure → exit 2
- advisory failure → exit 0 (fail-open)
- skipped fail-closed gate → exit 2 + tên gate

## Vấn đề còn mở

1. **Mapping chưa prove 1:1 trên mọi failure mode** — tests cover
   killed fail-closed (exit 2), killed advisory (exit 0), exit-2 propagation,
   nhưng chưa có fixture cho: output-overflow trên fail-closed gate,
   budget-exhausted giữa chain có fail-closed phía sau (giờ = skippedFailClosed
   → exit 2, đúng nhưng chưa pin bằng test), signal death.
2. **Telemetry outcome granularity** — chain row ghi `firstFailure` outcome;
   nếu script 1 timeout + script 3 exit-code, chỉ timeout được ghi. Đủ cho
   perf analysis nhưng thiếu cho failure audit.
3. **stderr propagation** — runner forward stderr của verdict-owner; stderr
   của scripts khác (ví dụ advisory warn) bị drop. Có nên concat stderr
   non-decision như stdout không? Hiện tại: không (stderr = diagnostic,
   drop là chấp nhận được, nhưng chưa document quyết định này).
4. **Production watch** — nên alert nếu telemetry xuất hiện outcome
   `budget-exhausted` hoặc `timeout` trên chain có fail-closed gate (dấu hiệu
   budget thực tế không đủ).

## Files liên quan

- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — taxonomy +
  emit-verdict mapping
- `templates/.claude/ukit/runtime/hook-process.mjs` — process-level kinds
- `tests/hooks/hookChainConsolidation.test.js` — coverage hiện tại (11 tests)

## Evidence

Report §7 risk 1. Reviewer verdict round 1 + auto-fix round 1 trong
`docs/AI_HANDOFF/tasks/TASK-234.md`.
