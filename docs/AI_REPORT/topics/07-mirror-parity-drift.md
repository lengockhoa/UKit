# Topic: Installed mirror vs template parity

Category: correctness — `.claude/` (installed) drift khỏi `templates/` (shipped)
Status: ĐÃ GẶP 3 LẦN trong cycle này — cần cơ chế chống drift, không chỉ re-sync tay.

## Bối cảnh

Repo dev chạy trên `.claude/` (installed output, gitignored); npm ship
`templates/.claude/`. Install render template → installed. Trong dev, edit
template xong phải `cp` sang installed — quên là test parity fail + hook
thực tế chạy bản cũ.

## 3 dạng drift đã gặp

1. **Template mới, installed cũ** — sau TASK-234/235, installed settings.json
   vẫn 30 per-hook rows legacy + project-important.sh thiếu fast path. Fix:
   cp thủ công.
2. **Rendered placeholder** — template có `{{compact.autoCompactWindow}}`;
   copy raw template sang installed = installed chứa literal placeholder
   (broken). Phải render trước khi sync.
3. **Install-time injection** — `gatewayResilienceEnv.js` thêm env keys vào
   installed khi ANTHROPIC_BASE_URL set → whole-file byte-identity KHÔNG BAO
   GIỜ đúng. Parity test phải compare section (hooks), không compare file.

## Vấn đề còn mở

1. **Không có sync tool** — `ukit install` render+write nhưng dev không chạy
   nó mỗi lần sửa template. Cần `ukit dev-sync` hoặc watcher, hoặc pre-commit
   hook check parity.
2. **Parallel lanes ghi đè** — 2 handoff session cùng sửa templates + sync
   installed → collision (đã xảy ra, phải repair). Installed nên derive từ
   templates tại test time thay vì là file thật?
3. **Parity tests phân tán** — mỗi test file tự check mirror cho hook của
   nó; chưa có 1 test duy nhất cover toàn bộ `.claude/` tree.

## Files liên quan

- `src/core/gatewayResilienceEnv.js` — env injection
- `src/render/renderTemplate.js` — placeholder render
- `tests/consistency/templateParity.test.js` — runtime mirror check
- `tests/hooks/hookChainConsolidation.test.js` — hooks-section parity (fixed)

## Evidence

3 lần drift trong session 2026-09-20: settings.json legacy rows,
project-important.sh stale, literal placeholder — mỗi lần phát hiện qua
parity test fail.
