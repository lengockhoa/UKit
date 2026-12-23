# Báo cáo phần dùng Skill, Playbook và quy định riêng (V5-06)

Các bản thử của 5.2.84 trên nhánh `opus/l3`, máy macOS arm64, tháng 12/2026. Các phiên không cùng một commit; commit của từng phiên nằm trong file bằng chứng. Cột "Cách quan sát" cho biết đó là phiên AI thật hay script chạy trên gói đã cài.

## Đã làm

- UKit chọn Skill và Playbook theo yêu cầu viết tự nhiên của bạn, và lưu lại vì sao đã chọn.
- Quy định riêng của dự án được đưa tới worker, kể cả khi lời giao việc quên nhắc.

## Đã kiểm chứng

### Kết quả theo mục tiêu

| Phần | Cách quan sát | Kết quả | Bằng chứng |
|---|---|---|---|
| Dùng đúng hướng dẫn | Phiên thật | 4 việc (sửa lỗi, Rust, review, phát hành) đều mở đúng hướng dẫn trước khi sửa hay phát hành | `v5-b48-l3-catalog-live.json` |
| Dùng Skill của bạn | Script | Yêu cầu nhắc tới Skill riêng thì Skill đó được chọn; 5.2.63 không chọn | `v5-b48-l3-catalog-installed.json` |
| Giữ phần bạn sửa | Script | Skill, Playbook, agent và quy định của bạn giữ nguyên sau cập nhật | `v5-b48-l3-catalog-installed.json` |
| Kiểm tra được | Phiên thật | Phiên sửa lỗi chạy test lỗi trước, đạt sau. Phiên Rust thấy lỗi đã được sửa từ phiên trước, nên chỉ chạy test trên bản cũ (lỗi) và bản hiện tại (đạt) | `v5-b48-l3-catalog-live.json` |

### Nguồn gốc và nơi đang dùng

Trong dự án đã cập nhật có 482 file do UKit quản lý. 474 file có ghi mã kiểm tra, 465 file giống hệt bản gốc trong gói. 11 file được ghép với nội dung của dự án, ví dụ `CLAUDE.md`.

| Phần đã đổi | Nơi đang gọi nó |
|---|---|
| `route-catalog.mjs` | `route-task.mjs`, `skill-router-core.mjs` |
| `playbook-registry.mjs` | `route-task.mjs` |
| `skill-router-core.mjs` | `skill-router.sh`, chạy mỗi khi bạn gửi yêu cầu |
| `route-task.mjs` | `runtime/mission/hooks.mjs`, chạy khi giao việc cho worker |

### Bắt buộc, tùy chọn và không áp dụng

Một Playbook thử có 4 bước, chạy trong phiên thật (`v5-b48-l3-playbook-live.json`).

| Loại | Điều đã xảy ra |
|---|---|
| Bước bắt buộc | Chạy kiểm tra lỗi trước khi sửa |
| Bước tùy chọn (`git bisect`) | Không dùng; việc vẫn xong |
| Bước chỉ dành cho phát hành | Bỏ qua khi chỉ sửa lỗi; có làm khi phát hành |

### Quy định thay đổi cách worker làm

Cùng yêu cầu, mỗi bên 2 phiên thật (`v5-b48-l3-worker-guidance.json`). Quy định: mọi chú thích mới bắt đầu bằng `ZETA-MARK`.

| Worker | Làm theo quy định | Độ dài hướng dẫn được đưa vào |
|---|---|---|
| Có nhận quy định | 2 trên 2 | 271 ký tự |
| Không nhận | 0 trên 2 | 0 ký tự |

### Mỗi vai chỉ có một bản đang dùng

Dự án có sẵn 2 file vai cũ bị trùng tên với file của UKit. Bản thử trước để cả hai lại. Bản đã sửa xóa file bạn chưa đụng tới (có sao lưu), giữ file bạn đã sửa và báo tên file bị trùng. Agent riêng của bạn không bị đụng tới. Đây là script chạy trên gói đã cài (`v5-b48-l3-preset-owner.json`).

### Trước và sau

Cùng 4 yêu cầu, mỗi bản một phiên thật cho mỗi việc, trên một máy đang bận.

| Việc | 5.2.63 | Bản thử |
|---|---|---|
| Sửa lỗi | 58.5 giây | 62.6 giây |
| Rust | 43.6 giây | 54.6 giây |
| Review | 29.1 giây | 47.4 giây |
| Phát hành | 120.9 giây | 153.6 giây |

Bản thử **không nhanh hơn** ở việc nào. Mỗi ô chỉ có một phiên nên cũng chưa đo được chậm hơn bao nhiêu.

## Cần làm thêm

- Chạy 4 việc trên bằng phiên thật với omp và Codex.
- Chạy trên Windows và Linux.
- Chạy lại toàn bộ trên bản phát hành cuối cùng.
