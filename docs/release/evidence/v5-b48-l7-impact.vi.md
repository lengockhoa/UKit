# V5-14: tác động đo được của việc bỏ bớt câu hỏi xác nhận

So sánh bản đã phát hành `5.2.83` với bản ứng viên `5.2.84` trên bốn tình huống nghiệm thu, và `5.2.82` với bản ứng viên trên tình huống scan bảo mật.

## Đã làm

- Yêu cầu scan hoặc sửa bảo mật không còn hỏi lại cho nhóm sửa an toàn mà yêu cầu đó đã bao gồm.
- Khi hai cách làm thật sự ngang nhau, UKit hỏi một câu ngắn và làm theo câu trả lời. Bản cũ không hỏi và bỏ qua câu trả lời.
- Điều kiện để publish giữ nguyên ở cả hai bản.

## Đã kiểm chứng

### Số câu hỏi và kết quả của bốn tình huống

| Tình huống | Câu hỏi `5.2.83` | Câu hỏi `5.2.84` | Hướng xử lý `5.2.83` | Hướng xử lý `5.2.84` |
|---|---|---|---|---|
| Đề xuất rõ ràng, tự áp dụng | 0 | 0 | sửa trực tiếp | sửa trực tiếp |
| Lựa chọn tương đương, có mặc định đã lưu | 0 | 0 | sửa trực tiếp | sửa trực tiếp |
| Hai lựa chọn ngang nhau, chủ dự án trả lời "2" | 0 | 1 | điều tra trước | sửa trực tiếp |
| Publish cần đủ bằng chứng và quyền | 0 | 0 | theo điều kiện publish | theo điều kiện publish |

### Thời gian cả tình huống, mili giây: trung vị (thấp nhất–cao nhất), 3 lượt mỗi bản

| Tình huống | `5.2.83` | `5.2.84` |
|---|---|---|
| Đề xuất rõ ràng, tự áp dụng | 5452 (4065–8594) | 6534 (5206–8113) |
| Lựa chọn tương đương, có mặc định đã lưu | 2948 (2863–3456) | 3753 (3083–5438) |
| Hai lựa chọn ngang nhau, chủ dự án trả lời "2" | 3776 (2744–4572) | 5134 (4234–5179) |
| Publish cần đủ bằng chứng và quyền | 6450 (5820–9184) | 12321 (7466–17660) |

Trung vị của bản ứng viên cao hơn ở cả bốn tình huống, nhưng các khoảng đo chồng lên nhau và máy đang chạy việc khác. Kết quả này không cho phép kết luận bản nào nhanh hơn; báo cáo không nhận bất kỳ cải thiện tốc độ nào.

### Câu hỏi khi scan bảo mật, mỗi loại dự án

| Loại dự án | `5.2.82` | `5.2.84` |
|---|---|---|
| `safe-batch` | 1 | 0 |
| `fix-request` | 1 | 0 |
| `with-dependency` | 2 | 1 |
| `incident` | 0 | 0 |
| `owner-protected` | 0 | 0 |

Phiên Claude Code thật, 2 phiên mỗi bản:

- `5.2.82`: 1 lần trả lời, 88.5 giây; 1 lần trả lời, 84.7 giây.
- `5.2.84`: 0 lần trả lời, 66.8 giây; 0 lần trả lời, 77.6 giây.

### Phạm vi của số đo

- Một máy macOS (`darwin-arm64`, Node `v22.22.1`), đang có tải từ công việc khác.
- Bốn tình huống chạy trên gói đã cài, xen kẽ hai bản, cùng dự án mẫu, cùng câu lệnh và cùng điều kiện nghiệm thu.
- Dịch vụ mô hình, npm registry và git remote của bốn tình huống là bản giả lập trên máy; đây là phát lại có kiểm soát, không phải dịch vụ thật.
- Phần phiên thật chỉ có 2 phiên mỗi bản, đủ để thấy số lần phải trả lời, không đủ để kết luận về thời gian.
- Windows và Linux chưa có số đo thời gian.

## Cần làm thêm

- Đo lại thời gian bốn tình huống trên bản phát hành cuối khi máy rảnh.
