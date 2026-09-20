# Topic: npm package size ceilings

Category: release hygiene — packed/unpacked size growth
Status: ĐÃ XỬ LÝ cycle này — convention cần advisor biết trước khi chạm
package.json `files`.

## Bối cảnh

`tests/integration/packageArtifact.test.js` pin 2 ceilings:
packed < 2,200,000 · unpacked < 7,060,000 (sau raise 2026-09-20).
Mọi file trong `files[]` của package.json đều vào tarball.

## Quy tắc đã dùng

1. **Dev tooling không ship** — `scripts/perf/` (audit-perf.mjs) excluded qua
   `.npmignore`. Bất cứ tool nào chỉ maintainer dùng → exclude, không nâng cap.
2. **Raise ceiling 1 lần với measured delta + ~1% headroom** — mỗi lần raise
   ghi comment: wave nào, file nào grow, số đo trước/sau. Xem comment block
   trong test (C19→C33 history).
3. **Packed vs unpacked tách biệt** — chỉ raise cái vượt; cái kia giữ nguyên.

## Vấn đề còn mở

1. **Growth rate** — unpacked từ ~5.6MB (C19) → 6.99MB (C33) trong ~10 cycles
   (+25%). Không có budget tổng hay cảnh báo sớm; ceiling chỉ fail khi vượt.
2. **Không phân loại growth** — runtime mới (cần ship) vs tests/docs lớn
   (có thể không cần ship) đều tính chung. Chưa có review "file này có thật
   sự cần trong tarball không".
3. **Ceiling test chậm** (~9s, npm pack thật) — chạy mỗi full suite.

## Files liên quan

- `package.json` → `files[]`
- `.npmignore` — exclusions + `!` keeps cho hidden template paths
- `tests/integration/packageArtifact.test.js` — ceilings + history comments

## Evidence

C33 wave: packed 2,179,954 (over 2,150,000) → cap 2,200,000;
unpacked 6,986,412 (over 6,900,000) → cap 7,060,000.
