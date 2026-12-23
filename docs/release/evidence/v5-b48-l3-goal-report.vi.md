# Báo cáo phần giữ mục tiêu tới khi xong (V5-02)

Các bản thử của 5.2.84 trên nhánh `opus/l3`, máy macOS arm64, tháng 12/2026. Các phiên không cùng một commit; commit của từng phiên nằm trong file bằng chứng. Các dòng dưới đây lấy từ phiên AI thật; chỗ nào chỉ là lệnh UKit thì có ghi rõ.

## Đã làm

- UKit mở một mục tiêu khi bạn giao việc và phiên chính gọi worker đầu tiên. Mục tiêu đó được giữ qua lúc mất kết nối, STOP và yêu cầu bổ sung.
- Mục tiêu chỉ đóng khi mọi yêu cầu đều có bằng chứng.

## Đã kiểm chứng

### Từ lúc mở tới lúc đóng

| Phần | Kết quả | Bằng chứng |
|---|---|---|
| Mở | 1 mục tiêu, mở ngay trước worker đầu tiên | `v5-b48-l3-journey.json` |
| Làm | 2 worker sửa code, 2 việc nền chạy test chậm, tất cả cùng mục tiêu đó | `v5-b48-l3-journey.json` |
| Kiểm tra | UKit báo chưa đóng được khi mới có 0 và 11 trên 12 yêu cầu có bằng chứng | `v5-b48-l3-journey.json` |
| Review | Sol (Codex) duyệt kế hoạch, kết quả ghi vào đúng mục tiêu | `v5-b48-l3-nested.json` |
| Phục hồi | Phiên bị tắt đột ngột khi việc nền đang chạy; mở lại thì dùng kết quả của việc đó, không chạy lại | `v5-b48-l3-journey.json` |
| Đóng | Đóng 1 lần, sau khi đủ 12 trên 12 yêu cầu | `v5-b48-l3-journey.json` |

Review và phần còn lại là hai phiên khác nhau.

### Cách giữ mục tiêu trên từng công cụ

| Công cụ | UKit thấy gì về mục tiêu gốc của công cụ | Cách giữ mục tiêu |
|---|---|---|
| Claude Code | Đọc được; phiên này chưa đặt `/goal` | UKit tự theo dõi |
| omp | Không đọc được từ bên ngoài | UKit tự theo dõi |
| Codex | Có kiểm tra, không tìm thấy phiên | UKit tự theo dõi |

Trong một phiên Claude Code khác, chủ dự án đặt `/goal`: Claude Code tự kiểm tra và báo mục tiêu đã đạt. UKit không tự đặt `/goal` thay bạn.

### Trước và sau

Cùng một việc nhỏ (sửa một lỗi, thêm một hàm), mỗi cách 5 phiên thật, chạy xen kẽ trên một máy đang bận.

| Bản | Thời gian giữa | Nhanh nhất–chậm nhất | Phiên đủ bằng chứng để đóng |
|---|---|---|---|
| 5.2.63 | 53.3 giây | 38.7–71.2 giây | 4 trên 5 |
| Bản thử | 68.0 giây | 40.7–75.1 giây | 5 trên 5 |
| Bản thử, có worker | 79.3 giây | 52.3–124.4 giây | 4 trên 5 |

- Bản thử **chậm hơn** 1.28 lần, vượt mức 1.25 đã đặt trước. Mục tiêu về tốc độ chưa đạt.
- Riêng lệnh UKit: 11 phép đo, mỗi bản 5 lần; khoảng thời gian của hai bản chồng lên nhau, nên không kết luận nhanh hơn hay chậm hơn.

## Cần làm thêm

- Tìm nguyên nhân chậm hơn 5.2.63 và đo lại trên máy rảnh.
- Chạy trên Windows và Linux.
- Chạy lại toàn bộ trên bản phát hành cuối cùng.
