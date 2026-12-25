# UKit V5, Capability 21: báo cáo cuối của bộ máy kiểm tra

Câu không có nhãn là kết quả đã kiểm chứng: mọi điều kiện đứng sau nó đã đóng bằng ca test chạy được. Ước tính, giới hạn và việc về sau luôn có nhãn riêng.

## A. Tóm tắt

- Phần 1: 800 điều kiện, 794 đạt, 6 không áp dụng (có lý do), 0 còn mở.
- Phần 2: 691 điều kiện, 600 đạt, 91 không áp dụng (có lý do), 0 còn mở.
- UKit chọn đúng phần test cần chạy lại sau mỗi thay đổi, dùng lại kết quả còn hợp lệ, và không bao giờ giấu một test nào khỏi phần kiểm đếm.
- Việc này chạy ngay trên máy người dùng: không cần máy chủ và không cần cài Rust.

## B. Kiến trúc đã làm

- Mỗi thay đổi đi qua cùng một đường: đọc phần mã đã đổi, lần theo phụ thuộc trực tiếp và gián tiếp, thêm phần chưa rõ và phần bắt buộc, rồi mới lập kế hoạch chạy.
- Chỗ nào không chứng minh được là không ảnh hưởng (nạp module động, plugin, mã sinh tự động, đổi cấu hình, đổi thư viện) thì test liên quan vẫn phải chạy.
- Danh sách test được lưu lại và chỉ cập nhật phần đã đổi, nên không phải dò lại toàn bộ mỗi lần.

## C. File và module đã thay đổi

- `template_project/.claude/ukit/index/uve.mjs`: lõi của bộ máy: lập kế hoạch, chạy, lưu kết quả.
- `template_project/.claude/ukit/index/uve-change.mjs`: đọc xem thay đổi đụng tới hàm, giao diện và cấu hình nào.
- `template_project/.claude/ukit/index/uve-test-index.mjs`: danh sách test được lưu và cập nhật từng phần.
- `template_project/.claude/ukit/index/uve-semantic.mjs`: phần hỏi LLM để tìm thêm test liên quan.
- `template_project/.claude/ukit/index/uve-rank.mjs`: xếp thứ tự test.
- `template_project/.claude/ukit/index/uve-resources.mjs`: giới hạn theo CPU và bộ nhớ của máy.
- `template_project/.claude/ukit/index/uve-slots.mjs`: chia lượt giữa các phiên UKit trên cùng máy.
- `template_project/.claude/ukit/index/uve-candidate.mjs`: cố định bản mã nguồn đang được kiểm tra.
- `template_project/.claude/ukit/index/uve-evidence-inputs.mjs`: những gì làm một kết quả cũ hết hiệu lực.
- `template_project/.claude/ukit/index/uve-shadow.mjs`: so phần được chọn với lần chạy toàn bộ.
- `template_project/.claude/ukit/index/test-batches.mjs`: lệnh chạy test theo từng nhóm.
- `template_project/.claude/ukit/index/test-batches-adapters.mjs`: cách nói chuyện với từng công cụ test.
- `native/crates/ukit-core`: phần lõi viết bằng Rust.
- `src/native/prebuilds.js`: chọn và kiểm tra file native theo hệ máy.
- `scripts/release/verify-release.mjs`: các bước kiểm tra trước khi phát hành.

## D. Các phần sẵn có của UKit đã nối vào

- Quy trình phát hành chạy song song các bước độc lập, và không đăng gói khi còn một bước bắt buộc chưa đạt.
- Agent chính vẫn là bên quyết định; lệnh STOP, quyền và ý kiến duyệt độc lập giữ nguyên hiệu lực.
- Cập nhật từ v4 hoặc từ bản v5 cũ giữ nguyên cấu hình, trạng thái dự án, lịch sử test và kết quả đã kiểm.

## E. Phân phối phần Rust

- Gói npm mang sẵn file chạy cho từng hệ máy, và mỗi file được đối chiếu mã băm trước khi dùng.
- File native dựng và cài được trên các hệ máy được hỗ trợ.

## F. Hệ điều hành và loại máy được hỗ trợ

| Hệ máy | Trạng thái | Cách kiểm |
|---|---|---|
| darwin-arm64 | đã chạy thật | cài gói vào nơi trống rồi chạy đủ các bước |
| darwin-x64 | đã chạy thật | cài gói vào nơi trống rồi chạy đủ các bước, trên máy GitHub Actions |
| linux-x64-gnu | đã chạy thật | cài gói vào nơi trống rồi chạy đủ các bước, trên máy GitHub Actions |
| linux-arm64-gnu | đã chạy thật | cài gói vào nơi trống rồi chạy đủ các bước, trên máy GitHub Actions |
| linux-x64-musl | đã chạy thật | cài gói trong container Alpine giả lập x64, dựng chỉ mục và gọi các lệnh; chưa chạy đủ các bước |
| linux-arm64-musl | đã chạy thật | cài gói trong container Alpine, dựng chỉ mục và gọi các lệnh; chưa chạy đủ các bước |
| win32-x64 | đã chạy thật | cài gói vào nơi trống rồi chạy đủ các bước, trên máy GitHub Actions |
| win32-arm64 | đã chạy thật | cài gói vào nơi trống rồi chạy đủ các bước, trên máy GitHub Actions |
- Hệ máy nào chưa chạy thật thì báo là chưa kiểm chứng, không tính là đạt.

## G. Độ đúng khi chọn test

- Đã cấy 35 lỗi vào dự án mẫu khoảng 1.000 ca test. Có 22 lỗi làm hỏng test, và phần được chọn không bỏ sót lỗi nào.
- Kết quả của phần được chọn đã được so với lần chạy toàn bộ. Test liên quan nào bị bỏ sót thì tính là lỗi đúng sai và phải sửa.

## H. Phần phân tích bằng LLM

- LLM chỉ được thêm test, không được loại test. Trong 8 tình huống thử nhiều lần với model thật, nó tìm ra 27 trên 27 test liên quan mà phần phân tích mã chưa thấy, kèm 14 gợi ý thừa.
- Mỗi lần hỏi mất khoảng 5,7 giây ở mức giữa, lâu nhất 6,5 giây. Hỏi lại cùng một thay đổi thì dùng kết quả cũ.
- Khi LLM không dùng được hoặc trả lời sai định dạng, việc kiểm tra vẫn chạy đủ theo phần phân tích mã.

## I. Xếp thứ tự test

- Đã so sáu cách xếp thứ tự. Học từ lịch sử lỗi không tìm ra lỗi sớm hơn cách xếp theo phụ thuộc, nên UKit giữ quy tắc cố định và không kèm model học máy.

## J. So sánh tốc độ

- Với một thay đổi nhỏ, thời gian kiểm tra không tăng theo tổng số test của dự án.
- Các mức 1.000, 5.000, 10.000, 25.000, 50.000 và 100.000 ca test đều đã đo bằng test có việc thật để làm.

Dự án mẫu 110.516 ca test, đo trên Mac ARM64:

| Tình huống | Thời gian | CPU |
|---|---|---|
| Chạy lần đầu, chưa có gì để dùng lại | 73,9 phút | 3.118,1 giây CPU |
| Chạy lại, không đổi gì | 1,8 giây | 2,4 giây CPU |
| Đổi một chỗ nhỏ | 5 giây | 7,8 giây CPU |

Trước và sau trên chính bộ test của UKit:

| Đo gì | Trước | Sau |
|---|---|---|
| Số ca test | 27.042 | 31.116 |
| Tìm file test (mức giữa của 5 lần) | 6,2 giây | 2 giây |
| Liệt kê toàn bộ ca test | 15,5 phút | 8,8 phút |

## K. So sánh tài nguyên và bộ nhớ

- Số việc chạy cùng lúc được giới hạn theo CPU và bộ nhớ còn trống của máy, tính chung cho mọi phiên UKit đang mở.
- Chạy lâu và lặp nhiều lần không để lại tiến trình, file mở, kết nối hay thư mục tạm; UKit cũng không đụng tới tiến trình của ứng dụng khác.

Cùng một bộ 65 file test, mỗi cách chạy đo một lần trên máy đang bận:

| Cách chạy | Thời gian | Bộ nhớ cao nhất | Tới lỗi đầu tiên |
|---|---|---|---|
| Lần lượt từng file | 37,2 giây | 301 MB | 2,7 giây |
| Để công cụ test tự chạy song song | 6,3 giây | 877 MB | 6,3 giây |
| Theo tài nguyên còn trống (cách của UKit) | 58,1 giây | 261 MB | 4,6 giây |

## L. Nhiều agent làm cùng lúc

- Agent này sửa mã trong khi agent khác đang kiểm tra: bản đang kiểm tra không đổi, và kết quả không bị gán nhầm sang bản khác.
- Bản bị huỷ hoặc bị bản mới thay thế thì kết quả đến muộn không được tính.

## M. Bảo mật và chuyển đổi dữ liệu

- Đã thử các kiểu tấn công như nội dung độc hại trong repo, kết quả test giả, sửa bộ nhớ đệm, đường dẫn lắt léo và hồ sơ phát hành giả; không kiểu nào được chấp nhận.
- Bộ nhớ đệm hỏng, cũ hoặc của máy khác bị bỏ và dựng lại; không lưu bí mật dạng chữ rõ.
- Dữ liệu cũ được chuyển sang định dạng mới một cách an toàn khi gián đoạn giữa chừng, và lùi về bản trước được.

## N. Dọn gọn mã nguồn

- Chỉ còn một nơi dò test, một nơi lưu kết quả dùng lại và một file cấu hình cho bộ máy này.
- Không xoá test để chạy nhanh hơn: mỗi file test bị xoá đều đi cùng phần mã đã bỏ, và ca test trong file bị tách vẫn còn.
- Đường kiểm tra cũ đã được chuyển hết sang bộ máy mới và gỡ bỏ.

## O. Giới hạn còn lại

- Giới hạn: mục tiêu kiểm tra UKit trong 10 phút chưa đạt. Trong 8 lần đo, nhanh nhất là 12,8 phút, mức giữa là 14,3 phút.
- Giới hạn: ở bản 5.2.87, chạy hết 2858 file test mất 136,5 phút; chạy lại khi không đổi gì vẫn mất 12,6 phút.
- Giới hạn: các số đo ở phần J và K lấy trên một máy Mac ARM64 đang chạy nhiều việc khác; thời gian trên máy khác sẽ khác.
- Giới hạn: trên máy đang bận, cách chạy của UKit chậm hơn để công cụ test tự chạy song song; đổi lại nó dùng ít bộ nhớ hơn và không giành tài nguyên của việc khác.
- Giới hạn: sửa một phần dùng chung thì gần như mọi test vẫn phải chạy, khoảng 98,4% số file trong dự án mẫu.

## P. Commit và bản phát hành

- Bản mới nhất có hồ sơ phát hành: 5.2.87, tag `v5.2.87`, commit `7bc40bf02c5c22369450bb7308f2c93f046af8ab`.
- Kiểm tra trước phát hành trên đúng commit đó: 16 bước, kết quả passed. Duyệt độc lập: APPROVED.
- Bản đã kiểm tra, bản được duyệt và bản đóng gói là cùng một mã nguồn; gói khác đi thì bước phát hành từ chối.

## Q. Tình trạng trên npm

- Trạng thái phát hành: bản 5.2.89 chưa phát hành trên npm; bản gần nhất đã xác nhận trên npm là 5.2.87.
- Trên npm: bản 5.2.87, lúc 2026-12-25T00:12:58.815Z, mã toàn vẹn `sha512-HH0CGJHmCzQfgbnoiAX6c1Y9whdY0IwDOFHKTRG3znO8at5MzPYANr8BUZNucXhwyVaMwa/QAWw6kFqItjGSpA==`.
- Gói tải từ npm đã được cài và chạy thử sau khi đăng.

## R. Kết luận

**CHƯA PASS** cho bản 5.2.89: bản này chưa được xác nhận trên npm.
