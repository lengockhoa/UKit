# CORRECTNESS — nhóm lỗi contract/verdict/parity

Nguồn: reviewer verdicts `docs/AI_HANDOFF/tasks/TASK-234.md` (round 1:
critical_block — 3 critical + 2 important + 1 minor, live-proven) +
`docs/AI_HANDOFF/tasks/TASK-003.md` (deny-not-ask).

---

## C1. Context stdout bị drop trong --emit-verdict — ĐÃ FIX

Runner chỉ replay stdout của script cuối/decision-owner → SessionStart
PROJECT_IMPORTANT mandate và UserPromptSubmit skill-router guidance mất hoàn
toàn (later empty stdout overwrite). Fix: concat mọi non-decision stdout theo
thứ tự + decision JSON cuối. Verified live.

## C2. Advisory bị kill giữa chain → fail-closed gates bị skip, fail-open — ĐÃ FIX

break-on-killed (vd skill-router:20 timeout) kết thúc loop →
handoff-model-guard + context-hardcap-gate không bao giờ chạy, exit 0.
Old per-script path chạy mọi hook độc lập. Fix: `skippedFailClosed` →
exit 2 + tên gate trên stderr. Verified live.

## C3. `fs.readFileSync(0)` unbounded — stalled producer hang runner — ĐÃ FIX

Producer giữ stdin mở → runner block tới khi settings timeout SIGKILL →
không stdout → fail-open cho protect-files/block-dangerous/
sensitive-data-guard/context-hardcap-gate. Verified: hang >10s trước fix.
Fix: `readStdinBounded()` 2s/2MiB (`UKIT_HOOK_STDIN_STAGE_MS` override);
truncated + fail-closed chain → deny verdict tại bound (≤3s).

## C4. `ask` auto-approves dưới bypassPermissions — ĐÃ FIX (TASK-003)

Probe 2026-09-20: trên direct host với bypassPermissions, `ask` = gate bị
skip silently. Mọi refusal path phải emit `deny`. Salvage được field hoàn
chỉnh (`ukit_salvage_tool_field`, 3s bounded) thì verdict bình thường;
không salvage được → deny.

## C5. Installed mirror `.claude/` drift khỏi `templates/` — MỞ (3 lần cycle này)

- Template mới, installed cũ: installed settings.json giữ 30 per-hook rows
  legacy + project-important.sh thiếu fast path sau khi templates đổi.
- Copy raw template → installed chứa literal `{{compact.autoCompactWindow}}`
  (phải render trước khi sync).
- `gatewayResilienceEnv.js` inject env keys lúc install → whole-file
  byte-identity không bao giờ đúng; parity test phải compare section.
Không có sync tool; parallel lanes ghi đè lẫn nhau.

## C6. Verdict contract 2 host — document (đừng phá)

- Direct Claude: non-zero exit → stdout DISCARD → decision JSON + exit 0.
- omp bridge (`UKIT_HOOK_CHAIN_RUNNER=1`): parse decision chỉ khi exit 2.
- `--emit-verdict` KHÔNG export marker → children emit direct contract.
- Fail-closed set: block-dangerous, protect-files, sensitive-data-guard,
  context-hardcap-gate, handoff-model-guard, stale-spec-guard.

## C7. Failure-surface mapping chưa prove 1:1 — MỞ

Runner map taxonomy (`ok`/`exit-code`/`output-overflow`/`timeout`/`signal`/
`error`/`budget-exhausted`) lên single-command contract. Tests cover killed
fail-closed/advisory/exit-2 nhưng chưa pin: output-overflow trên fail-closed
gate, budget-exhausted giữa chain, signal death. stderr của non-verdict
scripts bị drop (chưa document là quyết định hay bug).

## C8. `:0` timeout suffix rejected silently — MINOR

Falls back 12s thay vì error. Đã document; chưa quyết warn hay hard-fail.
