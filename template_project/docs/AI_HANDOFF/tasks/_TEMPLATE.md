# TASK-XXX — <short title>

<!--
Template cho mỗi task. Planner copy file này khi split PLAN.md sang task riêng.
File này BẮT BUỘC giữ structure: Goal + Test Cases + Test Files + Verification + Acceptance + Interfaces.
Mọi AI (planner / executor / reviewer) đọc và ghi vào file NÀY. Không trao đổi ngoài file.
-->

- Status: `needs_breakdown`  <!-- ready | needs_breakdown | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded. A planner writes tasks `needs_breakdown`; they flip to `ready` only after the task-budget validator verdict is ok (or a documented dismissal) AND the independent plan review is Approved -->
- Size: `M`        <!-- S | M | L — runtime budgets key off this field; defaults to M when missing -->
- Owner: `-`       <!-- tool đang giữ task -->
- Reviewer: `-`    <!-- model name reviewer dùng, set ở Phase 4 -->
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §<section>
- Spec references: `docs/AI_HANDOFF/SPEC.md` §<n>, §<n>  <!-- FR/section IDs this task implements -->
- Supersedes: `(none)`  <!-- hoặc TASK-xxx — recovery task (-R<n>) thay thế một record kẹt -->
- Superseded by: `(none)` <!-- set khi status = cancelled_superseded -->

## Goal

<!-- 1-2 câu mô tả slice này làm gì. -->

## Target Files

- `<path/to/source.js>` — <what changes>

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format is fixed so
`src/core/taskProgressGuard.js` can audit it:

  - <ISO-8601 local timestamp, e.g. 2026-09-12T10:30+07:00> · milestone: <name> · last-green: <what passed, e.g. tests/core/x.test.js 6/6> · files: <comma-separated paths> · drift: none|<one line why>

Each entry must re-state the files changed since the last entry. If a file appears that is NOT
under `## Target Files`, the `drift:` field MUST carry a one-line reason — otherwise the guard
reports `undeclared-drift`. The newest entry (max parsed timestamp) must be within
`2 × handoff.milestoneIntervalMin` of `now`; one minute beyond → `stale-milestone`.
A respawned executor reads this section and resumes from the last green milestone.
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `<describe behavior>` | `<concrete expected>` | `<input>` |
| 2 | edge | `<null/empty/boundary>` | `<expected>` | `<input>` |
| 3 | regression (nếu bug fix) | `<reproduces bug>` | RED before fix, GREEN after | `<repro input>` |

## Test Files

- `<tests/path/to/file.test.js>` — chứa các test ở trên.

## Verification Commands

```bash
yarn test tests/path/to/file.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none) <!-- hoặc TASK-xxx phải done trước -->

## Interfaces

<!--
Executor thường CHỈ thấy task file này, không thấy task khác. Block này là cách nó biết đúng
tên/kiểu mà task khác kỳ vọng — tránh lỗi kiểu "TASK-3 gọi clearLayers() nhưng TASK-7 lại gọi
clearFullLayers()". Ghi chữ ký thật (function/endpoint/type), không ghi placeholder.
-->

- Consumes: `<what this task uses from earlier tasks — exact function/endpoint signatures, types>` <!-- hoặc (none) -->
- Produces: `<what later tasks rely on from this task — exact function/endpoint signatures, types>` <!-- hoặc (none) -->

---

## Discussion

<!--
AI nói chuyện với nhau Ở ĐÂY, không nói qua tool khác.
Format mỗi comment:

### <date> · <role: planner|executor|reviewer> · <tool/model>
<nội dung — câu hỏi, lưu ý, đề xuất, đẩy ngược về phase trước>

Reply lùn 1 level (####). Ghi rõ "→ @planner" / "→ @executor" / "→ @reviewer" nếu có người nhận cụ thể.

Planner persist verdict NGAY khi nó tồn tại: ngay sau mỗi lượt chạy task-budget validator,
append một dòng vào thread này — `### <date> · planner · Validator: ok <YYYY-MM-DD>`
(hoặc `### <date> · planner · Validator: dismissed <YYYY-MM-DD> — <reason>`). Bước
flip-to-ready (sau khi plan review `Approved`) đọc các dòng đã ghi trên disk này để quyết
định — task không có dòng `Validator:` được ghi thì giữ `needs_breakdown`, dù session còn
nhớ verdict cũ (compaction-safe).
-->

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
