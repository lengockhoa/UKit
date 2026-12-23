# V5-07: Sol góp ý trong lúc làm, agent chính vẫn chịu trách nhiệm

## Đã làm

- Gõ `/ukit:sol-review` hoặc nói bằng lời thường đều mở được một lượt review gắn với đúng việc đang làm. Muốn hỏi riêng một câu thì có đường tư vấn khác, và đường đó không đụng vào hồ sơ review.
- Sol nhận nguyên yêu cầu của chủ dự án, phần mã đã đổi và kết quả test. Sol chỉ được đọc, không sửa mã, không phát hành và không tự kết luận xong việc.
- So với bản 5.2.83 có hai thay đổi nhỏ. Câu trả lời của chủ dự án về hướng xử lý nay tới được bộ định tuyến. Một quyết định về góp ý ở bước kế hoạch, nếu gửi muộn, vẫn được ghi đúng chỗ thay vì bị từ chối cả lượt.

## Đã kiểm chứng

- **Chạy thật** (một phiên Claude Code, model chính claude-sonnet-5-6, Sol qua Codex): 132 giây, 13 lượt. Sol đồng ý kế hoạch và nêu một góp ý nhỏ về test, agent chính đã áp dụng. Yêu cầu bị bỏ sót trong phiên này do agent chính tự tìm ra, không phải Sol.
- **Chạy mô phỏng trên gói đã cài** (macOS arm64, Sol được thay bằng bản giả lập): yêu cầu bị sót vẫn qua được bộ test cũ, review chỉ ra chỗ sót, mã được sửa và lượt sau xác nhận. Khi Sol hết hạn mức, việc sửa mã, chạy test và đóng việc vẫn tiếp tục.
- **Thời gian phần UKit xử lý**, trung vị của 7 lượt xen kẽ, cùng nội dung, không tính thời gian Sol trả lời:

| Bước | 5.2.83 | 5.2.84 |
|---|---|---|
| Bật review | 1503 ms | 1384 ms |
| Góp ý kế hoạch | 283 ms | 196 ms |
| Review lần đầu | 374 ms | 302 ms |
| Review lại sau khi sửa | 366 ms | 322 ms |
| Gọi lại khi chưa đổi gì | 205 ms | 179 ms |
| Reviewer không dùng được | 277 ms | 251 ms |

- Lúc đo máy đang chạy nhiều việc khác và số đo dao động mạnh, nên không kết luận bản nào nhanh hơn. Gọi lại khi chưa đổi gì thì cả hai bản đều trả lời ngay mà không gọi Sol.

## Cần làm thêm

- Chưa chạy hành trình này trên Windows và Linux.
- Chưa có phiên thật nào mà Sol tìm ra lỗi agent chính bỏ sót.
- Chưa đo được một lượt review thật làm tốn hay tiết kiệm bao nhiêu thời gian. Cần nhiều phiên thật giống nhau, có và không có Sol.
