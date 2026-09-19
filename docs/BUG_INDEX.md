# BUG INDEX

Append-only index for recurring bug signatures and fast lookup.

## Entry format
- Date:
- Signature:
- Repro command:
- Root cause:
- Files changed:
- Tests used:
- Commit/PR:

---

## Seed samples

- Date: 2026-03-22
- Signature: uninstall deletes files in projects never installed with UKit
- Repro command: `yarn test tests/core/uninstall.test.js`
- Root cause: missing install marker guard before deletion
- Files changed: `src/core/uninstall.js`, `src/cli/commands/uninstall.js`
- Tests used: `tests/core/uninstall.test.js`, `tests/cli/uninstall.test.js`
- Commit/PR: local history (2026-03-22 bug-fix round)

- Date: 2026-03-22
- Signature: ensureGitignore false-negative when entry appears only in comment
- Repro command: `yarn test tests/core/ensureGitignore.test.js`
- Root cause: includes() matched commented lines as active entries
- Files changed: `src/core/ensureGitignore.js`
- Tests used: `tests/core/ensureGitignore.test.js`
- Commit/PR: local history (2026-03-22 bug-fix round)

---

## Bugfix SOP

### Objective
Giảm thời gian fix bug bằng cách ưu tiên bằng chứng + index codebase trước khi đọc sâu docs/source.

### Required Commands
- `node .claude/ukit/index/build-index.mjs`
- `node .claude/ukit/index/query-index.mjs "<error|symbol|path>"`
- `node .claude/ukit/index/triage.mjs "<error signature>"`

### Decision Tree
1. **Có repro command rõ ràng?**
   - Không -> hoàn thiện bug intake trước.
   - Có -> đi tiếp.
2. **Chạy triage**: `node .claude/ukit/index/triage.mjs "<signature>"`
3. Nếu lane = **fast**:
   - mở tối đa 1-3 file suspect đầu tiên
   - 1 vòng 15 phút: hypothesis -> patch nhỏ -> test mục tiêu
   - fail 2 vòng liên tiếp -> chuyển deep
4. Nếu lane = **deep**:
   - thêm instrumentation/logging plan
   - trace root cause trước khi sửa

### Hard Rules
- Không sửa khi chưa có evidence (failing test, stack trace, log).
- Không refactor lớn trong bug ticket.
- Không mở rộng scope ngoài hành vi hỏng.
- Verify tối thiểu: test fail ban đầu + test liên quan.

### Fast Lane Timebox
- Reproduce: 5 phút
- Query index + chọn file: 3 phút
- Patch: 10 phút
- Verify: 5 phút

### Escalation Triggers
Chuyển sang deep ngay nếu có một trong các dấu hiệu:
- flaky/intermittent/race/timeout
- nhiều module liên quan I/O
- không có suspect rõ sau 2 vòng

## Intake Template

- **Title**:
- **Priority**: P0 / P1 / P2 / P3
- **Environment**: node / os / command context

### Reproduce
- Command:
- Input data:

### Expected vs Actual
- Expected:
- Actual:

### Evidence
- Error signature:
- Stack trace excerpt:
- First bad commit/version (optional):

### Index Triage
- `node .claude/ukit/index/triage.mjs "..."` output:
- Suspect files (top 3):
- Proposed lane: fast / deep

### Patch Plan
- Hypothesis:
- Minimal change scope:
- Verify commands:

## Metrics Baseline

### Week of 2026-03-23 (Baseline)

- MTTR P2/P3: TBD (start tracking from this week)
- First-pass fix rate: TBD
- Avg files opened per simple bug: TBD
- Fast-lane usage: TBD

### Tracking Schema

For each bug ticket record:
- ticket_id
- priority
- lane (fast/deep)
- first_pass (yes/no)
- time_to_fix_minutes
- files_opened_count
- reopened (yes/no)
