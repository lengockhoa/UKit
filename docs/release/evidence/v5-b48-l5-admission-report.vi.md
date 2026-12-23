# V5-01: nhận lệnh `/ukit:sol-review` dài, làm tiếp qua phiên khác, và đóng việc

## Đã làm

- Lệnh dài được lưu nguyên văn; yêu cầu nằm trong phụ lục cuối cùng cũng được nhận thành một yêu cầu riêng.
- Phiên mới làm tiếp đúng việc cũ, đúng job nền cũ và đúng phát hiện còn mở của Sol.
- Mỗi lần review ghi lại đó là reviewer thật hay chương trình đóng thế.

## Đã kiểm chứng

**Chạy thật** (`docs/release/evidence/v5-b48-l5-admission-live.json`), một lần, trên macOS arm64:

- Gói đóng từ commit `36684cb31`, chạy trong Claude Code 2.1.332; reviewer là codex-cli 0.172.0 đã cấu hình sẵn.
- Lệnh gồm 194 dòng đến đủ ở hai sự kiện `UserPromptSubmit` và `UserPromptExpansion`; bản lưu trùng mã băm với bản gửi, ở cả hai phiên.
- Phiên đầu bị dừng đột ngột khi job nền đang chạy và một phát hiện chặn còn mở. Phiên sau chỉ nhận "tiếp tục".
- Job nền chỉ chạy một lần. Phát hiện chặn được đóng bằng lần review sau, trên mã nguồn cuối.
- 13/13 yêu cầu có bằng chứng; chương trình chấm riêng, không thuộc UKit, cũng chấm đạt.
- Toàn bộ mất 706 giây, gồm 600 giây job nền.

**Chạy mô phỏng trên gói đã cài** (`docs/release/evidence/v5-b48-l5-admission-runs.json`): 63 trường hợp đạt, với dữ liệu hook dựng sẵn và chương trình thay reviewer. Phần này không chứng minh hành vi của host thật.

**Đo thời gian** (`docs/release/evidence/v5-b48-l5-admission-measure.json`): 5 vòng xen kẽ với 5.2.83, máy đang tải nặng. Số liệu chỉ để tìm chỗ chậm, không kết luận bản nào nhanh hơn.

## Cần làm thêm

- Chưa chạy host thật trên Windows và Linux.
- Chưa chạy hành trình này với Codex hoặc omp làm host.
- Một lần chạy thật không cho biết tỷ lệ thành công.
- 8/13 yêu cầu có bằng chứng chưa gắn với phiên bản mã cụ thể, và một phần biên nhận là lời ghi của agent. Kết quả vẫn được chương trình chấm riêng đối chiếu.
- Báo cáo này không nói về việc phát hành; kết quả cuối của cả đợt nằm ở báo cáo phát hành.
