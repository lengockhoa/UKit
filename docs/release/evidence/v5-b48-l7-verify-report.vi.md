# V5-10: chỉ kết luận xong khi có bằng chứng chạy thật

## Đã làm

- UKit chỉ cho đóng một yêu cầu khi có kết quả kiểm tra khớp với đúng mã nguồn hiện tại. Lời khẳng định của agent phụ không được tính là bằng chứng.
- Khi mã nguồn hoặc yêu cầu thay đổi sau lần kiểm tra, kết quả cũ hết hiệu lực và UKit nói rõ còn thiếu gì.
- Đường xét đóng này đã chạy đúng ở bản 5.2.83. Các thay đổi sau đó đều nhỏ, nằm trong cùng phần theo dõi yêu cầu, không thêm thư viện, cấu hình hay bộ nhớ đệm.

## Đã kiểm chứng

- **Chạy mô phỏng trên gói đã cài** (macOS arm64): một hành trình đầy đủ gồm nhận yêu cầu, kiểm tra lỗi, sửa, đổi yêu cầu, sửa thêm mã và đóng việc. Các test trong hành trình được chạy thật, còn các bước của agent là mô phỏng.
- **Chạy thật**: chưa có phiên agent thật nào cho hành trình này.
- **Thời gian**, trung vị của các lượt xen kẽ, cùng nội dung:

| Bước | 5.2.83 | 5.2.84 |
|---|---|---|
| Nhận yêu cầu dài | 801 ms | 814 ms |
| Một lần xét đóng | 160 ms | 162 ms |
| Một lần kiểm tra có chạy test | 306 ms | 310 ms |
| Kết luận việc nền bị mất | 156 ms | 156 ms |
| Khôi phục sau khi nén | 156 ms | 159 ms |

- Chênh lệch trung vị lớn nhất là 13 ms. Riêng bước xét đóng, bản mới chậm hơn khoảng 2 ms và hai khoảng dao động chỉ chạm nhau. Mức này quá nhỏ, nên không kết luận bản nào nhanh hơn.

## Cần làm thêm

- Chưa chạy hành trình này trên Windows và Linux.
- Chưa chạy lại hành trình với bản đã phát hành tải từ npm.
- Chưa có phiên thật với agent đi hết hành trình này.
