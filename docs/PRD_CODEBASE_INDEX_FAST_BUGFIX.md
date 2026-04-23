# PRD — Codebase Context Index + Fast Bugfix Workflow

- **Project**: UKit (`@ngockhoale/ukit`)
- **Owner**: Engineering
- **Status**: Draft v1
- **Date**: 2026-03-23

## 1) Problem Statement

Team đang mất nhiều thời gian fix bug vì luồng hiện tại dễ bị:
1. Đọc lan man nhiều file trước khi có bằng chứng.
2. Thiếu index codebase để tìm đúng module nhanh.
3. Mọi bug bị xử lý như bug khó (không có fast lane).
4. Không có stop-loss rõ ràng nên debug bị kéo dài.

Kết quả: thời gian sửa bug tăng, vòng lặp sửa chậm, trải nghiệm “overthinking” thay vì “evidence-first”.

## 2) Product Goal

Thiết kế workflow bugfix **index-first** để:
- Không cần đọc docs sâu khi bug đơn giản.
- Query index codebase để vào đúng file/test nhanh.
- Rút ngắn MTTR nhưng vẫn giữ độ an toàn.

### Success Metrics (4 tuần)
- **MTTR P2/P3**: giảm ít nhất 40%.
- **First-pass fix rate**: >= 60%.
- **Avg files opened per simple bug**: <= 3 file.
- **% bug xử lý theo Fast Lane**: >= 70%.

## 3) Scope

### In Scope
1. Codebase indexing pipeline (file/symbol/import/test map).
2. Query CLI cho debug nhanh.
3. Bugfix SOP mới: Triage + Fast Lane + Deep Lane + stop-loss.
4. Template bug report tối thiểu để tái hiện nhanh.
5. KPI tracking lightweight (markdown/csv).

### Out of Scope (v1)
- Semantic vector DB phức tạp hoặc service ngoài.
- Auto-fix bằng AI không kiểm soát.
- Thay đổi lớn kiến trúc src/core.

## 4) Primary Users

- Dev/AI agent sửa bug hằng ngày trên UKit (`@ngockhoale/ukit`).
- Reviewer cần xác nhận fix nhanh, ít noise.

## 5) Requirements

## R1 — Code Index Artifacts
Sinh index local vào `.cache/index/`:
- `files.json` — danh sách file + domain tag.
- `symbols.json` — export/function/class theo file.
- `imports.json` — quan hệ import/require.
- `tests-map.json` — map source file -> test file liên quan.
- `hotspots.json` — file có tần suất fail/chạm cao (từ bug index).

## R2 — Query Commands (yarn)
Thêm scripts:
- `yarn index:build` — build full index.
- `yarn index:refresh` — incremental refresh theo file changed.
- `yarn index:query -- "<error|symbol|path>"` — trả top file liên quan.
- `yarn bug:triage -- "<error signature>"` — gợi ý lane + suspect files.

Trong target project do UKit cài đặt:
- `node .claude/ukit/index/build-index.mjs`
- `node .claude/ukit/index/refresh-index.mjs --changed="..."`
- `node .claude/ukit/index/query-index.mjs "<error|symbol|path>"`
- `node .claude/ukit/index/triage.mjs "<error signature>"`

## R3 — Bugfix SOP (index-first)
Luồng bắt buộc:
1. Reproduce 1 command.
2. Query index bằng signature/symbol.
3. Mở tối đa 3 file ở vòng đầu.
4. 15’/vòng: 1 hypothesis + 1 patch + 1 verify.
5. Fail 2 vòng -> chuyển Deep Lane.

## R4 — Lightweight Bug Index
`docs/BUG_INDEX.md` mỗi bug gồm:
- Signature
- Repro command
- Root cause (1-2 dòng)
- Files changed
- Tests used
- Commit/PR link

## R5 — Governance
- Không sửa nếu chưa có evidence (stack trace / failing test / instrumentation).
- Không refactor lớn trong bug ticket.
- Source code luôn là truth; docs sync khi mismatch.

## 6) Non-Functional Requirements

- Chạy local, không phụ thuộc network.
- Build index cho repo hiện tại <= 10s (mục tiêu dev machine).
- Query <= 1s cho search phổ biến.
- Không ảnh hưởng pipeline test hiện có.

## 7) Proposed Design (v1 practical)

## A. Index Builder
- Dùng Node script tại `scripts/index/build-index.mjs`.
- Thu thập metadata từ `src/`, `tests/`, `manifests/`.
- Parse lightweight bằng regex/AST tối giản (ưu tiên tốc độ).

## B. Query Engine
- Script `scripts/index/query-index.mjs`:
  - Match theo exact signature, fuzzy token, path hint.
  - Rank theo: stack keyword > symbol match > import distance > hotspot score.

## C. Bug Triage Helper
- Script `scripts/bug/triage.mjs`:
  - Input: error signature.
  - Output: Fast/Deep lane, 3 suspect files đầu tiên, 1 test command đề xuất.

## D. SOP Docs
- `docs/BUGFIX.md` (decision tree 1 trang).
- `docs/BUG_TEMPLATE.md` (form intake tối thiểu).
- `docs/BUG_INDEX.md` (append-only index).

## 8) Rollout Plan

## Phase 0 (Day 1) — Align
- Chốt PRD + KPI + lane policy.
- Tạo skeleton docs (BUGFIX / BUG_TEMPLATE / BUG_INDEX).

## Phase 1 (Day 2-3) — Build Index Core
- Implement `index:build` + artifacts cơ bản.
- Implement `index:query` tìm symbol/signature/path.
- Validate output với 5 bug cũ.

## Phase 2 (Day 4-5) — Integrate into Bug Workflow
- Implement `bug:triage`.
- Update AGENTS/rules ngắn gọn: “index-first before deep docs”.
- Pilot với bug mới 2 ngày.

## Phase 3 (Week 2) — Optimize
- Add incremental refresh.
- Add hotspot scoring từ BUG_INDEX.
- Tune ranking theo dữ liệu thực tế.

## 9) Acceptance Criteria

1. Có thể chạy `yarn index:build` và sinh đủ 5 artifacts.
2. `yarn index:query` trả kết quả đúng trong top-5 cho >= 80% bug sample.
3. Fast Lane bug đơn giản không cần đọc docs sâu, vẫn pass verify.
4. Có dashboard markdown KPI hàng tuần trong `docs/WORKLOG.md` hoặc file riêng.

## 10) Risks & Mitigations

- **Risk**: Index sai/thiếu gây lệch hướng debug.
  - **Mitigation**: Luôn verify bằng failing test + stack trace.
- **Risk**: Script chậm khi repo lớn hơn.
  - **Mitigation**: incremental refresh + cache timestamp.
- **Risk**: Team không tuân SOP.
  - **Mitigation**: checklist trong PR template + review gate.

## 11) Open Questions

1. Có cần parse AST đầy đủ ngay v1 không, hay regex + heuristic đủ?
2. KPI lưu ở `docs/WORKLOG.md` hay tách `docs/BUG_METRICS.md`?
3. Có nên tự động suggest test command từ tests-map ở v1?

---

## Execution Plan (Task Breakdown)

- [x] T1: Create scripts scaffold (`scripts/index`, `scripts/bug`).
- [x] T2: Add `index:build` in `package.json`.
- [x] T3: Add `index:query` in `package.json`.
- [x] T4: Add `bug:triage` in `package.json`.
- [x] T5: Create `docs/BUGFIX.md` + decision tree.
- [x] T6: Create `docs/BUG_TEMPLATE.md`.
- [x] T7: Create `docs/BUG_INDEX.md` seed format.
- [x] T8: Seed baseline metrics in `docs/BUG_METRICS.md` + historical bug samples in `docs/BUG_INDEX.md`.
