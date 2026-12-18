## 01. Phạm vi
001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.
002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng khi xuất dữ liệu.
003. Nếu tệp quá lớn thì chia nhỏ theo từng tháng trước khi xuất, trừ khi chủ dự án yêu cầu khác.
004. Giữ nguyên định dạng ngày `YYYY-MM-DD` và múi giờ `Asia/Ho_Chi_Minh` trong mọi tệp xuất.
005. Chạy `yarn test tests/reports/export.test.js` sau mỗi thay đổi ở mô-đun xuất báo cáo.
006. Không được gửi dữ liệu khách hàng ra dịch vụ bên ngoài khi kiểm thử.
## 02. Bảo mật
007. Chỉ người dùng có quyền `reports:export` mới được thấy nút xuất.
008. Ghi nhật ký mỗi lần xuất với mã người dùng, thời điểm và số dòng, không ghi nội dung dòng.
009. Nếu thiếu quyền thì trả về lỗi 403 với thông báo `Bạn không có quyền xuất báo cáo`.
010. Không lưu mật khẩu hay khóa API vào tệp xuất hoặc nhật ký.
011. Giới hạn 5 lần xuất mỗi phút cho mỗi người dùng; vượt quá thì trả về lỗi 429.
012. Kiểm tra đầu vào tham số `from` và `to` trước khi truy vấn cơ sở dữ liệu.
## 03. Hiệu năng
013. Xuất 100.000 dòng phải xong trong dưới 30 giây trên máy chủ chuẩn.
014. Dùng luồng dữ liệu thay vì nạp toàn bộ bảng vào bộ nhớ.
015. Bộ nhớ tiến trình không được vượt quá 512 MB khi xuất.
016. Nếu truy vấn chậm hơn 10 giây thì ghi cảnh báo kèm kế hoạch truy vấn.
017. Không thêm chỉ mục mới vào bảng `orders` khi chưa có số đo trước và sau.
## 04. Giao hàng
018. Cập nhật `CHANGELOG.md` với mục mới cho tính năng xuất CSV.
019. Thêm hướng dẫn sử dụng vào `docs/reports.md` bằng tiếng Việt.
020. Chạy toàn bộ bộ kiểm thử theo lô trước khi phát hành.
021. Phát hành bản vá trên kênh `next` trước, rồi mới chuyển sang `latest`.
022. Nếu một bước kiểm chứng thất bại thì dừng phát hành và báo lỗi nguyên văn.
023. Giữ nguyên các thay đổi chưa commit của người khác trong cùng thư mục làm việc.
024. Báo cáo kết quả cuối cùng bằng tiếng Việt với các mục rõ ràng cho chủ dự án.
