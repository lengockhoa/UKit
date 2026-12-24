# V5-20: làm việc bằng tiếng Anh, báo cáo bằng tiếng Việt

## Đã làm

- Chủ dự án viết tiếng Anh hay tiếng Việt thì UKit đều giữ nguyên văn yêu cầu.
- Yêu cầu tiếng Anh dùng ngay, không dịch. Yêu cầu tiếng Việt có tối đa một bản tiếng Anh cho mỗi nội dung, và các vai trò khác đọc lại bản đó.
- So với bản 5.2.83, điểm được sửa là: agent phụ khi bắt đầu nay nhận đúng việc của mình, kèm nguyên văn và bản tiếng Anh. Ở 5.2.83 agent phụ không nhận được phần này.

## Đã kiểm chứng

- **Chạy thật** (bản 5.2.85, Claude Code, model claude-sonnet-5-6, macOS arm64, mỗi ngôn ngữ một phiên): cả hai phiên đều sửa đúng, không hỏi thêm câu nào, không đụng file bị cấm và báo cáo bằng tiếng Việt.
  - Tiếng Anh: 41 giây, 6 lượt. Tiếng Việt: 151 giây, 16 lượt.
  - Mỗi ngôn ngữ chỉ có một phiên, nên không dùng hai con số này để kết luận bên nào nhanh hơn.
- **Chạy mô phỏng trên gói đã cài** (bản tiếng Anh được chuẩn bị sẵn, Codex là chương trình ghi lại gói tin): kết quả của hai ngôn ngữ giống nhau, kể cả khi có yêu cầu bổ sung, nén ngữ cảnh, đổi phiên, cập nhật UKit và lệnh dừng.
- **Thời gian**, trung vị của 9 lượt xen kẽ, cùng nội dung, tải máy 11–19 (đo trên 5.2.84, chưa đo lại trên 5.2.85):

| Bước | 5.2.83 | 5.2.84 |
|---|---|---|
| Nhận yêu cầu tiếng Anh | 1500 ms | 1682 ms |
| Nhận yêu cầu tiếng Việt | 1915 ms | 1946 ms |
| Lưu bản tiếng Anh | 275 ms | 275 ms |
| Đọc lại bản đã lưu | 230 ms | 245 ms |
| Khôi phục sau khi đổi phiên | 328 ms | 366 ms |

- Khoảng dao động của hai bản chồng lên nhau, nên không kết luận bản nào nhanh hơn. Thời gian để model dịch không nằm trong bảng.

## Cần làm thêm

- Chưa quan sát được phiên thật nào mà model tự dịch và lưu bản tiếng Anh: phiên tiếng Việt đã đọc thẳng bản gốc.
- Chưa chạy hành trình này trên Windows, Linux và omp.
