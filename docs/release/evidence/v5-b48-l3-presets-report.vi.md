# Báo cáo phần chọn vai, model và mức suy nghĩ (V5-05)

Các bản thử của 5.2.84 trên nhánh `opus/l3`, máy macOS arm64, tháng 12/2026. Các phiên không cùng một commit; commit của từng phiên nằm trong file bằng chứng. Các dòng dưới đây lấy từ phiên AI thật; chỗ nào chỉ là lệnh UKit thì có ghi rõ.

## Đã làm

- Vai điều phối (Director) luôn thuộc Claude Code và không bị ghi cứng model. Model của phiên chính là model bạn đang chọn.
- Mỗi việc giao cho worker được chọn đường và model theo nội dung việc, theo cài đặt của bạn và theo model đang dùng được.

## Đã kiểm chứng

### Vai điều phối

| Chỗ kiểm tra | Kết quả |
|---|---|
| Lệnh giao việc | 47 lần giao việc (39 trên Claude Code, 6 trên Codex, 2 trên omp): lần nào cũng ghi điều phối là Claude Code, model để trống |
| File cài đặt | Trước và sau cập nhật từ 5.2.63: vẫn là Claude Code, model để trống |

Bằng chứng: `v5-b48-l3-presets-live.json`, `v5-b48-l3-adapters.json`. 5.2.63 cũng đã giữ đúng như vậy; đây không phải điểm mới.

### Giao việc theo mục tiêu

| Phần | Kết quả | Bằng chứng |
|---|---|---|
| Model đang dùng được | Model nhẹ bị tắt thì việc nhỏ chuyển sang model code; tắt hết thì lệnh UKit từ chối giao việc | `v5-b48-l3-presets-live.json` |
| Giữ cài đặt của bạn | Tên model, Skill và agent riêng giữ nguyên sau cập nhật | `v5-b48-l3-presets-live.json` |
| Mức suy nghĩ có lý do | Chỉ nâng model sau 2 lần kiểm tra vẫn lỗi | `v5-b48-l3-a11.json` |

### Trước và sau

Cùng dự án và cùng cài đặt của bạn, mỗi bản một phiên thật.

| Việc | 5.2.63 | Bản thử |
|---|---|---|
| Việc nhỏ chỉ đọc | model mạnh, suy nghĩ mức cao | model nhẹ, mức vừa |
| Việc cần quyết định thiết kế | mức vừa | mức cao, đã áp dụng thật |

Phần việc chính mất 181.9 giây trên 5.2.63 và 144.4 giây trên bản thử. Mỗi bản chỉ chạy một lần nên **không kết luận nhanh hơn**.

## Cần làm thêm

- Trên omp và Codex, mức suy nghĩ chỉ là gợi ý; UKit chưa đặt được.
- Chạy trên Windows và Linux.
- Chạy lại toàn bộ trên bản phát hành cuối cùng.
