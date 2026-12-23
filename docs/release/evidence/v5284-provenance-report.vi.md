# Bản 5.2.84: từ mã nguồn tới máy người dùng

## Đã làm

- Phát hành 5.2.84 theo đúng thứ tự: đẩy mã và tag, tạo GitHub Release, rồi đưa lên npm.
- Kiểm riêng từng nơi, không lấy kết quả ở nơi này thay cho nơi khác.

## Đã kiểm chứng

- **Chỉ đọc**: review độc lập đọc đúng bản này và chấp thuận. Người review dùng model khác với người viết mã.
- **Mã nguồn**: tag v5.2.84 trên GitHub trỏ tới commit 4374146e, đúng commit đã qua 15 bước kiểm tra.
- **Gói**: cả 931 tệp trong gói giống hệt mã ở tag đó.
- **Đã phát hành**: gói tải về từ npm trùng từng byte với gói đã kiểm tra. Cài mới và cập nhật từ 5.2.83 đều đạt, kể cả khi đường dẫn có dấu cách và tiếng Việt. Phần chủ dự án tự viết vẫn còn nguyên.
- **Quan sát thật**: các bước đọc npm, GitHub và cài đặt ở trên đều chạy với hệ thống thật.
- **Chạy thử có sửa hồ sơ**: cổng phát hành từ chối khi thiếu review, khi review chưa chấp thuận và khi review thuộc bản khác. Các lần này chỉ chạy thử, không phát hành gì.
- Việc tính lại dấu nhận dạng của bản phát hành tốn khoảng 5 giây trong 41 phút kiểm tra, nên không cần thêm bộ nhớ đệm.

## Cần làm thêm

- Cài và cập nhật từ npm mới chạy trên macOS arm64. Bản này chưa thử cài từ npm trên Windows và Linux, hai hệ này mới qua CI trước khi phát hành.
