# UKit V5: báo cáo cuối cho 20 nhóm việc

Mỗi câu dưới đây dẫn tới các ca test đã chứng minh nó; danh sách ca test nằm trong file dữ liệu đi kèm báo cáo.

## Đã làm

Trong 10000 điều kiện có 9460 điều kiện đạt và 69 điều kiện không áp dụng, kèm lý do.

### V5-02 Goal và tự nối tiếp

- Khi máy chủ của agent có Goal gốc thì UKit dùng nó; khi không có, UKit tự nối tiếp công việc và ghi rõ đang ở chế độ nào.
- Khi một việc nền còn chạy và không có gì mới thì UKit đợi, không chạy lại; khi việc đó hỏng thì bước kế tiếp chuyển sang sửa.
- Công việc đã STOP vẫn dừng dù kết quả cũ về trễ, và chỉ chạy lại khi chủ dự án nói rõ.

### V5-04 Điều phối nhiều agent

- Tín hiệu kết thúc bị lặp chỉ trả lại đúng một chỗ; tín hiệu bị mất thì chỗ vẫn được giữ, nên không bao giờ cấp dư.
- Trong lần chạy thật, chia việc song song rút ngắn thời gian tới kết quả đã tích hợp so với chạy lần lượt.
- Mỗi nhánh giữ đúng mốc xuất phát, bản nháp đang dở của chủ dự án không bị đụng tới.
- Hợp đồng dùng chung chỉ được sửa một lần, các module phụ thuộc làm tiếp trên bản cuối đó rồi mới kiểm tra chung.
- Còn bảy chỗ trống cũng không mở thêm bộ test đầy đủ thứ hai khi bộ đầu đang chạy.

### V5-05 Vai trò và model

- Trong phiên thật, Claude Code giữ vai trò điều phối và cấu hình lưu model là null, nên dùng đúng model chủ dự án đang chọn.
- Mức suy luận mặc định là trung bình; mức cao chỉ dùng cho việc rủi ro và có ghi lý do.
- Chỉ những vai trò cần thiết mới chạy; agent điều phối là nơi tích hợp kết quả.

### V5-06 Skill và quy tắc

- Mỗi skill và rule được phân phối đều có nguồn và nơi đang dùng được ghi lại từ bản cài.
- Quy tắc bắt buộc, gợi ý tùy chọn và quy tắc không áp dụng cho ra ba kết quả khác nhau trong phiên thật.
- Worker nhận đúng hướng dẫn liên quan tới việc của nó và làm theo, phần nhận thêm vẫn nằm trong giới hạn.
- Mỗi hướng dẫn chỉ có một bản do UKit quản lý đang hoạt động; phần mở rộng của người dùng được giữ.
- Skill riêng và phần ghi đè của người dùng còn nguyên sau khi cập nhật.
- Lệnh Rust được chọn đúng và chạy thật trên crate đơn, workspace và dự án nhiều ngôn ngữ.

### V5-07 Sol góp ý

- Sol thật được gọi từ lệnh của chủ dự án và chỉ góp ý; phiên chính vẫn tự quyết định và tự làm.
- Yêu cầu nhỏ không gọi Sol; lệnh của chủ dự án mở đúng một lượt, gắn với đúng công việc.
- Khi Sol không dùng được, UKit ghi rõ trạng thái, chỉ thử lại có giới hạn, và phần việc khác vẫn chạy tiếp.
- Ý kiến của Sol không cấp quyền và không thay cho bằng chứng; công việc vẫn đóng bằng bằng chứng độc lập khi Sol còn phản đối.
- Lệnh hỏi ý kiến và lệnh soát kế hoạch hoặc bản cuối có hợp đồng riêng; gọi sai thì báo lỗi cách dùng.
- Mã nguồn `template_project/.claude/ukit/runtime/sol-review.mjs`, được gọi từ `template_project/.claude/commands/ukit/sol-review.md` qua lệnh `/ukit:sol-review` hoặc lời nhắn bình thường của chủ dự án.
- Giữ nguyên (nội dung của chủ dự án): Thay đổi nằm trong phạm vi được giao, việc khác của chủ dự án không bị đụng tới.
- Giữ nguyên (tương thích): Khác biệt giữa Claude Code, Codex và omp được giữ khi chuyển việc cho Sol.
- Giữ nguyên (quyền): Sol không có quyền ghi và không có gì rời khỏi máy.
- Giữ nguyên (ngoài phạm vi): Gói gửi cho Sol nêu rõ những phần nằm ngoài phạm vi.

### V5-08 Giữ việc qua phiên và nén ngữ cảnh

- Mã nguồn `template_project/.claude/ukit/runtime/mission/restore.mjs`, được gọi từ `src/cli/commands/mission.js` qua phiên mới, nén ngữ cảnh hoặc `ukit mission restore`.

### V5-09 STOP và quyền

- Lời STOP của chủ dự án trong phiên thật dừng đúng công việc đó; công việc khác trên cùng bản cài vẫn chạy.
- Muốn phát hành phải có sự cho phép của chủ dự án đúng phiên bản, đúng kênh và đúng bản; thiếu gì thì lời từ chối nêu rõ.
- Thiếu khóa đăng nhập npm thì bước phát hành vẫn để mở và được nêu đúng là điều đang chặn.
- STOP được thực thi trên cả Claude Code, Codex và omp; giới hạn riêng của từng nơi được ghi rõ.
- Mã nguồn `template_project/.claude/hooks/owner-stop-gate.mjs`, được gọi từ `template_project/.claude/settings.json` qua hook chạy trước mỗi công cụ của phiên.
- Giữ nguyên (nội dung của chủ dự án): Một phiên không thể đóng công việc của phiên khác.
- Giữ nguyên (tương thích): Hành vi khi hook dừng được gọi lại giữ như bản trước.
- Giữ nguyên (quyền): Mỗi lượt ghi và mỗi tác động ra ngoài có đúng một nơi giữ quyền.
- Giữ nguyên (ngoài phạm vi): Chỉ sửa phần nhỏ nhất cần thiết; các hook không liên quan nằm ngoài phạm vi.

### V5-10 Kiểm tra và báo cáo

- Lần kiểm tra cuối ghi lại lệnh, thư mục, bộ công cụ và mã thoát thật; một bước hỏng thì từ chối và nêu tên bước.
- Mã nguồn, gói đóng và gói trên npm được đọc riêng thành ba kết quả, rồi mới đối chiếu với máy cài thật.
- Trên bản cài, công việc chỉ được đóng khi mọi kết quả mong đợi viết trong yêu cầu đã được quan sát.
- Mã nguồn `template_project/.claude/ukit/runtime/mission/closure.mjs`, được gọi từ `src/cli/commands/mission.js` qua `ukit mission close-check`.
- Giữ nguyên (nội dung của chủ dự án): Thay đổi nằm trong phạm vi được giao, việc khác của chủ dự án không bị đụng tới.
- Giữ nguyên (tương thích): Đầu vào và cách báo lỗi đang được hỗ trợ vẫn như cũ.
- Giữ nguyên (quyền): Phiên không giữ quyền điều khiển thì không giao việc hay đóng việc được.
- Giữ nguyên (ngoài phạm vi): Mục tùy chọn và phần loại trừ được giữ đúng mức, không biến thành điều kiện bắt buộc.

### V5-11 Cập nhật và phát hành

- Từng đường nâng cấp từ bản cũ được chạy bằng lệnh `ukit update` thật, có ghi bản xuất phát, kênh, lệnh và gói đã tới nơi.
- Máy cài thử lấy gói thật từ npm; mỗi bước giữ lệnh, mã thoát và phiên bản đã chạy.
- Mã nguồn `src/core/update.js`, được gọi từ `src/cli/commands/update.js` qua `ukit update`.

### V5-13 Gọn mã nguồn và bộ test

- Mỗi ca test bị bỏ đều được một ca khác có tên trong cây hiện tại giữ lại đúng điều kiểm tra.
- Mã nguồn `template_project/.claude/ukit/index/test-batches-adapters.mjs`, được gọi từ `template_project/.claude/ukit/index/test-batches.mjs` qua lệnh chạy bộ test theo lượt.
- Giữ nguyên (nội dung của chủ dự án): Cấu hình của người dùng được khôi phục đúng từng byte.
- Giữ nguyên (tương thích): Đường tương thích còn được dùng thì được giữ.
- Giữ nguyên (quyền): Quyền chạy lệnh và chạy CI thủ công của chủ dự án không đổi.
- Giữ nguyên (ngoài phạm vi): File chưa rõ nguồn hoặc đã bị người dùng sửa nằm ngoài phạm vi dọn.

### V5-14 Lựa chọn của chủ dự án

- Mỗi lựa chọn ghi lại nguồn quyết định nó: chỉ thị của chủ dự án, chính sách, sở thích đã lưu hay đề xuất.
- Hai phương án ngang nhau thì dùng mặc định đã lưu; chỉ khi thật sự cần chủ dự án chọn mới hỏi một câu.
- Một câu trả lời ngắn là đủ để chốt; trả lời lặp lại không làm thay đổi thêm.
- Chỉ sự cho phép đúng nội dung mới có hiệu lực; thiếu, sai phiên bản hay sai kênh đều bị từ chối.
- Khi bản ứng viên đổi, chỉ các lựa chọn gắn với bản cũ bị xét lại; quyết định đã lưu của chủ dự án vẫn còn.
- Trong lúc chờ quyền cho một bước, các phần việc khác vẫn chạy dưới cùng một Goal và thời gian chờ được ghi lại.
- Mức hỗ trợ của từng công cụ nêu đúng cái đã quan sát, ở chế độ nào và dưới chính sách nào.
- Số câu hỏi thường lệ được đếm trên cùng một kịch bản trước và sau; kết quả công việc như nhau.

### V5-15 Tốc độ và phạm vi

- Một thay đổi nhỏ đi trọn qua các công cụ bình thường của từng agent, không cần đường riêng.
- Bản vá theo mốc văn bản giữ nguyên BOM, CRLF và chữ có dấu; mốc cũ hoặc mơ hồ thì bị từ chối.

### V5-16 Rust và native

- Lệnh Cargo ngắn cho phản hồi sớm, còn mỗi lần chạy trong kế hoạch bắt đúng lỗi mà chỉ nó thấy được.
- Điểm nghẽn được đo trên cả luồng thật từ đầu đến cuối, không phải trên một đoạn mã tách riêng.

### V5-17 Ghi nhớ

- Khi có ghi nhớ đã duyệt, phiên làm việc trả lời từ đó và cần ít lần gọi công cụ hơn.
- Mục đã quên biến mất khỏi mọi đường tra cứu thông thường.
- Trên kho ghi nhớ lớn, lần tra đầu dùng ít bộ nhớ và CPU hơn 5.2.83, kết quả tra không đổi.
- Phạm vi công việc cần thiết được khôi phục đúng sau khi nén ngữ cảnh.
- Ghi nhớ hợp lệ còn dùng được sau khi chuyển dữ liệu từ bản cũ.

### V5-18 Tìm và sửa mã nguồn

- Mọi ký hiệu và đoạn chữ trong bộ thử dẫn đúng tới file và dòng chứa nó; khi không dựng được chỉ mục vẫn có đường tìm thay thế.
- Mỗi thư mục làm việc trả lời bằng dòng của chính nó, kết quả của bản cũ không bị dùng nhầm.
- Sửa, đổi tên hay xóa một file chỉ làm mới mục của file đó và không còn câu trả lời cũ.
- Ngôn ngữ chưa có bộ phân tích vẫn tìm được định nghĩa bằng đường thay thế; số ca đúng và sai được đếm.
- Chỉ đúng đích hiện tại được phép sửa mới bị thay đổi; sáu đích khác bị từ chối và giữ nguyên từng byte.
- Đọc và ghi đồng thời vẫn giữ đúng phạm vi và nhất quán.
- Chương trình native đã cài ghi ra chỉ mục giống hệt JavaScript; mức lợi và chỗ không có lợi được nêu riêng.
- Khi vá lỗi giữa chừng, thay đổi không liên quan của người dùng không bị mất.
- Sau khi cập nhật, lệnh bình thường tìm được cái mà bản trước không tìm được.
- Giữ nguyên (nội dung của chủ dự án): Thay đổi của người dùng nằm ngoài đoạn được phép sửa vẫn giữ nguyên từng byte.
- Giữ nguyên (tương thích): Kiểu xuống dòng và BOM của file được giữ khi sửa một phần.
- Giữ nguyên (quyền): Phiên đã STOP không sửa file, chạy lệnh hay phát hành được.
- Giữ nguyên (ngoài phạm vi): Các đích không được phép sửa bị từ chối.

### V5-19 Chẩn đoán

- Vị trí được báo luôn khớp với kế hoạch tại thời điểm đó: đang làm, đang chờ, bị chặn hay đã phục hồi.
- Kết quả mang sai mã việc bị từ chối, rồi mã đúng được ghi cho đúng việc; sự kiện lặp chỉ có một tác dụng.
- Thiếu số liệu sử dụng thì tổng để trống, kèm cái đã quan sát được và việc cần làm tiếp.
- Bản chẩn đoán vẫn dùng được mà không chứa khóa bí mật hay nội dung của người dùng.
- Nhật ký của phiên giữ dưới mức trần nhờ xoay vòng, và kết quả công việc vẫn được giữ khi nơi lưu không ghi được.
- Chẩn đoán phân biệt được đang dừng, bị chặn và sẵn sàng; lệnh xem không thêm sự kiện vào việc đã STOP.
- Một lệnh hỗ trợ nêu đúng thao tác bị kẹt, vì sao tính là kẹt và bước an toàn tiếp theo.
- Mã nguồn `src/core/observability/support/projector.js`, được gọi từ `src/cli/commands/telemetry.js` qua `ukit telemetry`.
- Giữ nguyên (nội dung của chủ dự án): Thay đổi nằm trong phạm vi được giao, việc khác của chủ dự án không bị đụng tới.
- Giữ nguyên (tương thích): Dấu nhận diện riêng của từng agent được giữ tách biệt.
- Giữ nguyên (quyền): Báo cáo không làm thay đổi quyền; lời từ chối quyền vẫn có hiệu lực.
- Giữ nguyên (ngoài phạm vi): Khóa bí mật và nội dung của người dùng nằm ngoài bản chẩn đoán.

### V5-20 Ngôn ngữ

- Yêu cầu tiếng Anh hay tiếng Việt đi đúng đường ngôn ngữ và gắn với một bản gốc duy nhất được chấp nhận.
- Gói việc cho worker, Goal và gói cho Sol đều viết bằng tiếng Anh, kèm mã của bản gốc.
- Khi bước chuẩn hóa ngôn ngữ hỏng thì không lưu gì, lượt dùng được trả lại và phần bị ảnh hưởng vẫn báo là chưa xong.
- Bản chuẩn hóa được lưu một lần và dùng lại cho phiên thứ hai cùng nhiều worker.
- Dù yêu cầu vào bằng tiếng nào, báo cáo cuối vẫn là tiếng Việt với cùng một kết luận.
- Hai bản yêu cầu tương đương cho cùng phạm vi việc, với không hoặc nhiều nhất một lần chuẩn hóa.

## Đã kiểm chứng

- Chưa có lượt chạy chung cho các ca test được dẫn.

Các tình huống nghiệm thu, với số ca test theo mức bằng chứng:

| Tình huống | Bằng chứng | Giới hạn |
|---|---|---|
| A01 Yêu cầu dài được giữ đủ và truy được từng ý | 2 phiên AI thật, 2 bản cài đặt, 1 tình huống phát lại |  |
| A02 Nối lại việc sau nén ngữ cảnh với yêu cầu gốc nguyên vẹn | 3 bản cài đặt, 2 tình huống phát lại |  |
| A03 Chỉ đạo mới chỉ ảnh hưởng phần việc liên quan | 3 tình huống phát lại |  |
| A04 Goal bắt đầu ngay khi giao việc dài | 3 phiên AI thật, 1 tình huống phát lại |  |
| A05 Goal khác đang chạy không bị đụng tới | 2 phiên AI thật, 2 tình huống phát lại |  |
| A06 Lựa chọn khuyến nghị được áp dụng tự động | 2 phiên AI thật, 2 bản cài đặt |  |
| A07 Hai cách ngang nhau được hỏi ngắn gọn một lần | 3 bản cài đặt |  |
| A08 Hành động cần quyền vẫn bị chặn ở đúng cửa quyền | 2 bản cài đặt, 2 tình huống phát lại |  |
| A09 Tám việc độc lập chạy song song | 2 phiên AI thật, 1 tình huống phát lại |  |
| A10 Việc chồng file và test nặng được xếp thứ tự | 5 bản cài đặt |  |
| A11 Model và mức suy luận khớp từng loại việc | 1 phiên AI thật, 4 tình huống phát lại | việc tăng mức sau nhiều lần hỏng mới thấy ở tình huống phát lại, chưa thấy trong phiên AI thật |
| A12 Preset đã lưu hoạt động trên từng host | 1 phiên AI thật, 4 bản cài đặt |  |
| A13 Playbook được kích hoạt đúng việc | 1 phiên AI thật, 1 bản cài đặt, 3 tình huống phát lại | phiên AI thật chỉ chạy các Playbook đại diện |
| A14 Sol nhận đúng yêu cầu gốc và đúng diff | 2 bản cài đặt, 1 tình huống phát lại |  |
| A15 Góp ý đã xử lý không quay lại; thiếu reviewer không làm treo việc | 2 bản cài đặt, 1 tình huống phát lại |  |
| A16 Kết quả chạy nền thật nối lại đúng việc | 3 phiên AI thật, 1 tình huống phát lại |  |
| A17 Biên nhận cũ hoặc của việc khác không được tính | 4 bản cài đặt, 1 tình huống phát lại |  |
| A18 Mã nguồn đổi thì chỉ bằng chứng liên quan phải làm lại | 3 bản cài đặt, 1 tình huống phát lại |  |
| A19 STOP bao trùm cả việc nền và kết quả đến muộn | 1 phiên AI thật, 4 bản cài đặt |  |
| A20 Việc không phát hành không bị điều kiện phát hành giữ lại | 1 bản cài đặt, 2 tình huống phát lại |  |
| A21 Thiếu điều kiện phát hành thì dừng đúng chỗ | 3 bản cài đặt, 1 tình huống phát lại |  |
| A22 Lặp lại không tiến triển thì đổi cách làm | 2 bản cài đặt, 2 tình huống phát lại |  |
| A23 Gộp và xóa mã trùng mà nơi dùng thật vẫn chạy | 2 bản cài đặt, 2 tình huống phát lại |  |
| A24 Bộ test nặng chạy đủ ca, đúng kết quả | 4 bản cài đặt | phép so hai bản dùng bộ test đạt hết; ca hỏng, ca bỏ qua và áp lực bộ nhớ chạy trên bản thử |
| A25 Giữ đúng phạm vi được giao | 1 phiên AI thật, 1 tình huống phát lại |  |
| A26 Cargo kiểm tra đúng package liên quan | 1 phiên AI thật, 2 bản cài đặt, 2 tình huống phát lại |  |
| A27 Phần native thay thế giữ đúng hành vi | 4 bản cài đặt | lợi ích nằm ở lần dựng chỉ mục đầu và dự án lớn; dự án nhỏ không nhanh hơn |
| A28 Ghi nhớ đi theo đúng dự án | 4 bản cài đặt, 1 tình huống phát lại |  |
| A29 Chỉ mục trả về đúng bản mã hiện tại | 2 bản cài đặt, 2 tình huống phát lại |  |
| A30 Sửa có kiểm chứng, từ chối khi file đã đổi | 4 tình huống phát lại |  |
| A31 Nhật ký chỉ ra đúng bước gặp vấn đề | 4 bản cài đặt |  |
| A32 Thông tin nhạy cảm nằm ngoài nhật ký | 2 bản cài đặt, 2 tình huống phát lại |  |
| A33 Cập nhật giữa lúc việc còn dang dở vẫn an toàn | 7 bản cài đặt |  |
| A34 Gói dựng sẵn cài được trên Windows, macOS, Linux | 3 bản cài đặt, 1 gói lấy từ npm | cài từ npm registry mới chạy trên macOS; Windows và Linux cài từ cùng file đóng gói |
| A35 Bản trên npm khớp với nguồn đã kiểm tra | 1 bản cài đặt, 3 gói lấy từ npm, 1 tình huống phát lại |  |
| A36 Yêu cầu tiếng Anh được dùng trực tiếp | 2 bản cài đặt, 2 tình huống phát lại |  |
| A37 Yêu cầu tiếng Việt giữ bản gốc và chuẩn hóa một lần | 3 bản cài đặt, 2 tình huống phát lại |  |
| A38 Kết luận cuối khớp số lượng và bằng chứng | 5 tình huống phát lại |  |

Trạng thái phát hành: bản 5.2.84 đã có trên npm, khớp với mã nguồn đã kiểm tra và duyệt.

Số đo trước và sau:

| Nhóm | Đo gì | Trước | Sau |
|---|---|---|---|
| V5-04 | thời gian tới kết quả đã tích hợp | một worker, lượt nhanh nhất: 854,1 giây | trần tám worker, lượt chậm nhất: 362,6 giây |
| V5-13, V5-15 | thời gian cả lượt test | 5.2.83: 208577 ms | bản thử: 44110 ms |
| V5-13, V5-15 | số lần chạy ca test | 5.2.83: 1296 lần | bản thử: 324 lần |
| V5-14 | thời gian một câu trả lời | hỏi lại mô hình: 71,5 ms | dùng câu đã lưu: 0,053 ms |
| V5-16 | thời gian dựng chỉ mục | JavaScript: 8645 ms | native: 6076 ms |
| V5-16 | thời gian CPU | JavaScript: 8990 ms | native: 7305 ms |
| V5-10 | thời gian kiểm tra trước khi đóng | 5.2.83: 160 ms | bản thử: 162 ms |
| V5-11 | thời gian cập nhật, lượt giữa | tới 5.2.83: 5180 ms (4787 đến 5987) | tới bản thử: 5923 ms (4436 đến 6551) |
| V5-19 | thời gian một lần gọi hook | 5.2.83: 148,1 ms | bản thử có ghi nhật ký: 157,4 ms |
| V5-17 | thời gian CPU | 5.2.83: 1120 ms | bản thử: 990 ms |
| V5-17 | bộ nhớ cao nhất | 5.2.83: 237,4 MB | bản thử: 157 MB |
| V5-18 | thời gian dựng chỉ mục, lượt giữa | 5.2.83: 22618 ms (15285 đến 25372) | bản thử: 18888 ms (16982 đến 21605) |

Điều kiện của từng phép đo:

- V5-04: dựng tám module và tích hợp vào nhánh chính; cùng yêu cầu, cùng gói, cùng máy; máy đang bận nên thời gian dao động mạnh, chỉ so lượt chậm nhất với lượt nhanh nhất.
- V5-13, V5-15: 23 file test của UKit và một file đối chứng có ca hỏng; 5 lượt xen kẽ, cùng file, cùng số ca, cùng kết quả, một worker ở cả hai bên.
- V5-14: trả lời lại đúng một câu hỏi phân loại; cùng máy, cùng câu trả lời; mô hình được thay bằng máy chủ phát lại không có độ trễ, nên con số chỉ là phần tối thiểu của việc hỏi lại.
- V5-16: dựng mới chỉ mục cho 5799 file của UKit; 10 cặp xen kẽ trên bản cài, chỉ mục giống hệt nhau ở cả hai cách.
- V5-10: một yêu cầu 18 điều kiện với một lần kiểm tra hỏng; 7 lượt xen kẽ, cùng máy; bản mới không nhanh hơn.
- V5-11: `ukit update` một dự án đang ở 5.2.81; ba lượt mỗi bên, cùng cấu hình, cache npm đã có sẵn; các khoảng chồng lên nhau nên không kết luận bên nào nhanh hơn.
- V5-19: 10 lần gọi hook đọc file giống nhau; xen kẽ trên cùng máy đang tải nặng; các khoảng chồng lên nhau nên không kết luận chênh lệch.
- V5-17: tra một câu trong kho 10000 ghi nhớ, lần đầu; 7 lượt xen kẽ mỗi bên, cùng câu trả lời.
- V5-18: dựng mới chỉ mục nguồn trên bản cài; ba lượt mỗi bên bằng bộ dựng native, máy đang tải nặng; các khoảng chồng lên nhau nên không kết luận bên nào nhanh hơn.
- V5-01, V5-02, V5-05, V5-06, V5-08: không tuyên bố nhanh hơn; phần so sánh với bản trước là so sánh hành vi.

## Cần làm thêm

- Còn 471 điều kiện chưa đủ bằng chứng.
- V5-01: chưa kết luận được câu "Yêu cầu dài đưa vào bằng file được giữ nguyên bản, kèm mã băm và cả yêu cầu nằm ở cuối; lệnh thật đọc lại đúng bản gốc đó." vì còn điều kiện mở: 241, 247, 253, 254, 255, 258, 259, 260.
- V5-01: chưa kết luận được câu "Lời chỉnh thêm chỉ thay đúng quy tắc nó nêu, vẫn trong cùng một Goal; worker đang chạy theo bản cũ bị đánh dấu là đã lỗi thời." vì còn điều kiện mở: 368, 378, 174.
- V5-01: chưa kết luận được câu "Mở phiên mới vẫn đọc lại được yêu cầu gốc đầy đủ và không chạy lại worker đang chạy." vì còn điều kiện mở: 381, 382, 387, 388, 193.
- V5-01: chưa kết luận được câu "Một lỗi mà Sol tìm ra chỉ được đóng khi bản sửa đã nằm trong mã nguồn cuối cùng." vì còn điều kiện mở: 401, 411, 412, 413, 417, 214, 216.
- V5-01: chưa kết luận được câu "Mỗi yêu cầu chỉ đóng bằng bằng chứng của chính nó; biên nhận thuộc bản khác hoặc ghi UNKNOWN đều bị từ chối." vì còn điều kiện mở: 421, 422, 427, 434, 437, 235.
- V5-02: chưa kết luận được câu "Phiên bản có trên npm mà chưa có biên bản kiểm tra thì vẫn bị coi là chưa xác minh, công việc chưa được đóng." vì còn điều kiện mở: 216.
- V5-02: chưa kết luận được câu "Vòng làm việc thật trên bản cài được ghi đủ mốc thời gian để so sánh, cùng sự kiện bắt đầu và kết thúc thật." vì còn điều kiện mở: 421, 422.
- V5-04: chưa kết luận được câu "Mỗi phiên có một agent chính và tối đa tám agent phụ; agent phụ thứ chín bị từ chối kèm lý do ngắn." vì còn điều kiện mở: 259.
- V5-04: chưa kết luận được câu "Việc đọc đi làn nhẹ, việc viết mã đi làn chính, việc rủi ro đi làn mạnh; mô hình thật sự chạy được ghi lại lúc kết thúc." vì còn điều kiện mở: 301, 307, 308, 312.
- V5-04: chưa kết luận được câu "Khi RAM bị giới hạn, đúng những ca test bắt buộc đó vẫn được lên lịch, và ca hỏng vẫn bị báo hỏng." vì còn điều kiện mở: 388.
- V5-04: chưa kết luận được câu "Tín hiệu kết thúc trễ hoặc lặp chỉ tính một lần; STOP không làm việc khác bị dừng theo." vì còn điều kiện mở: 411, 202, 207, 216.
- V5-04: chưa kết luận được câu "Cùng một khối lượng việc, cả hai lượt chạy với mức trần tám worker đều cho kết quả đã tích hợp sớm hơn mọi lượt chạy một worker; mức bốn worker chưa tách biệt rõ nên không kết luận." vì còn điều kiện mở: 427, 434, 227.
- V5-05: chưa kết luận được câu "Khi model của một vai trò không dùng được, UKit chọn vai trò thay thế hợp lệ mà không đổi agent điều phối hay quyền hạn." vì còn điều kiện mở: 216.
- V5-05: chưa kết luận được câu "Sau khi cập nhật, cấu hình vai trò của người dùng còn nguyên, và đường chạy thật được quan sát khớp với cấu hình." vì còn điều kiện mở: 422.
- V5-06: chưa kết luận được câu "Hướng dẫn được chọn không mở rộng quyền và không chặn các lệnh độc lập khác." vì còn điều kiện mở: 216.
- V5-06: chưa kết luận được câu "Kết quả được đo bằng việc hướng dẫn có thật sự được áp dụng, không đếm số lượng skill hay số lần nhắc tên." vì còn điều kiện mở: 427.
- V5-07: chưa kết luận được câu "Sol tìm ra yêu cầu trong phụ lục mà bộ test xanh vẫn bỏ sót; bản không đổi thì không bị soát lại." vì còn điều kiện mở: 422, 224.
- V5-08: chưa kết luận được câu "Sau khi nén ngữ cảnh, đổi phiên và đổi bộ điều khiển, công việc vẫn giữ nguyên mã, lời gốc và yêu cầu." vì còn điều kiện mở: 253, 259, 260.
- V5-08: chưa kết luận được câu "Sửa một file hoặc thêm một điều kiện chỉ mở lại những bằng chứng chạm tới nó." vì còn điều kiện mở: 351, 356, 359.
- V5-08: chưa kết luận được câu "Kết nối lại sau STOP khôi phục công việc ở trạng thái dừng và không tự mở việc mới." vì còn điều kiện mở: 374, 379.
- V5-08: chưa kết luận được câu "Dự án chuyển chỗ vẫn được nhận ra là chính nó, và bản khôi phục ghi đúng nhánh đang làm." vì còn điều kiện mở: 388, 389, 181, 193.
- V5-08: chưa kết luận được câu "Việc đang dở và việc đã STOP đều còn nguyên trạng thái sau khi nâng cấp." vì còn điều kiện mở: 411, 412, 413, 216.
- V5-08: chưa kết luận được câu "Từng yêu cầu đóng bằng bằng chứng riêng, công việc chỉ đóng khi yêu cầu cuối đạt, và không phát hành lặp lại." vì còn điều kiện mở: 422, 426, 428, 429, 434, 435, 436, 437, 440, 221, 222, 223, 235.
- V5-09: chưa kết luận được câu "Chữ "stop" nằm trong nội dung công việc không còn chặn nhầm, còn những gì 5.2.83 từ chối đúng thì vẫn bị từ chối." vì còn điều kiện mở: 422.
- V5-10: chưa kết luận được câu "Mỗi yêu cầu được báo là đạt đều nối tới đúng lần kiểm tra đã chứng minh nó; mục chưa đạt được liệt kê riêng." vì còn điều kiện mở: 407.
- V5-11: chưa kết luận được câu "Sau khi cập nhật chỉ còn một bộ chạy đang hoạt động và chương trình native đúng với hệ máy." vì còn điều kiện mở: 322, 324.
- V5-11: chưa kết luận được câu "Bản đã phát hành có lần kiểm tra đạt và phê duyệt độc lập trên đúng những byte đó." vì còn điều kiện mở: 167.
- V5-11: chưa kết luận được câu "Lần phát hành bị mất phản hồi được tra lại từ npm ở lần chạy sau, không phát hành lần thứ hai." vì còn điều kiện mở: 194.
- V5-11: chưa kết luận được câu "Đã đóng gói, đã gửi, đã có trên npm và dùng được là bốn trạng thái riêng, thiếu cái nào thì nêu cái đó." vì còn điều kiện mở: 429, 222, 225.
- V5-13: chưa kết luận được câu "Nơi đang dùng và nơi sở hữu được liệt kê đủ trước khi dọn; module còn được gọi qua chuỗi không bị coi là thừa." vì còn điều kiện mở: 259, 260.
- V5-13: chưa kết luận được câu "Sau khi cập nhật bình thường chỉ còn một nơi sở hữu đang hoạt động, phần cũ được gỡ." vì còn điều kiện mở: 319.
- V5-13: chưa kết luận được câu "Bộ test đầy đủ chạy theo lượt với mỗi file nằm trong đúng một lượt, nên giảm tài nguyên mà không mất ca nào." vì còn điều kiện mở: 341, 349, 354, 360.
- V5-13: chưa kết luận được câu "Bản native được đo trên máy cài thật với đầu vào thường và đầu vào khó, kết quả giống bản JavaScript." vì còn điều kiện mở: 361, 162, 164, 167, 171, 172, 173, 174.
- V5-13: chưa kết luận được câu "Sau khi cập nhật không còn bản sao cũ nào hoạt động; cây file của từng agent khớp với bản phát hành." vì còn điều kiện mở: 387, 388, 193.
- V5-13: chưa kết luận được câu "Phép so sánh bộ test có kỳ vọng ghi trước khi đo; cùng file, cùng ca, cùng kết quả ở mọi lượt." vì còn điều kiện mở: 202, 203, 208, 210, 216, 218.
- V5-13: chưa kết luận được câu "Module ít dùng nhưng còn nơi gọi và ca test cũ duy nhất đều được giữ; bỏ đi một ca như vậy thì bị nêu tên." vì còn điều kiện mở: 421, 426, 427, 434, 225, 227.
- V5-14: chưa kết luận được câu "Bốn trường hợp A06, A07, A08 và A25 chạy trên bản cài, kỳ vọng được ghi trước bước đầu tiên." vì còn điều kiện mở: 227.
- V5-15: chưa kết luận được câu "Cùng một đoạn mã nhưng việc ở kho UKit và việc ở dự án khác được giữ tách biệt, đúng nguồn và đúng yêu cầu." vì còn điều kiện mở: 259, 260.
- V5-15: chưa kết luận được câu "Phương án nhanh hơn chỉ được dùng khi hợp lệ, và biên nhận ghi rõ câu trả lời lấy từ đâu." vì còn điều kiện mở: 278.
- V5-15: chưa kết luận được câu "Phần tăng tốc chỉ dùng máy hiện tại, và một việc khác chạy bên cạnh vẫn cho kết quả đúng." vì còn điều kiện mở: 340.
- V5-15: chưa kết luận được câu "Trong khi quyền cho một mốc còn chờ, bước kế tiếp là phần độc lập khác." vì còn điều kiện mở: 368.
- V5-15: chưa kết luận được câu "Yêu cầu chỉ sửa mã được đóng mà không đòi phát hành; yêu cầu có phát hành thì gói đóng riêng chưa đủ." vì còn điều kiện mở: 388, 393.
- V5-15: chưa kết luận được câu "Lựa chọn về tốc độ dựa trên phép đo có kỳ vọng ghi trước và cùng tiêu chí kết quả." vì còn điều kiện mở: 405, 202, 203, 205, 208.
- V5-15: chưa kết luận được câu "Việc không được đóng khi chỉ còn thiếu một yêu cầu trong phụ lục, và lời từ chối nêu đúng yêu cầu đó." vì còn điều kiện mở: 421, 423, 435, 436, 221, 222, 227.
- V5-16: chưa kết luận được câu "Crate sở hữu file và các crate phụ thuộc được tìm đúng trong crate đơn, workspace và dự án nhiều ngôn ngữ." vì còn điều kiện mở: 259.
- V5-16: chưa kết luận được câu "Phần native chỉ nhận việc hợp lệ, cho ra từng byte giống JavaScript; khi chương trình hỏng thì JavaScript vẫn trả lời." vì còn điều kiện mở: 321, 322.
- V5-16: chưa kết luận được câu "Sau khi cập nhật bình thường chỉ có một đường native đang hoạt động và đã được kiểm tra." vì còn điều kiện mở: 349, 355.
- V5-16: chưa kết luận được câu "Cài gói bằng npm thật thì đúng chương trình dựng sẵn cho hệ máy được đặt vào chỗ." vì còn điều kiện mở: 379, 161, 163, 173, 174, 175.
- V5-16: chưa kết luận được câu "Hệ máy không có chương trình phù hợp nhận được lý do rõ ràng, không lặng lẽ dùng nhầm bản của hệ khác." vì còn điều kiện mở: 389, 193.
- V5-16: chưa kết luận được câu "Tối ưu bộ test được so với kỳ vọng ghi trước, kết quả bắt buộc giữ nguyên." vì còn điều kiện mở: 405.
- V5-16: chưa kết luận được câu "Phần native được phân phối trong gói npm và dùng được trên máy cài." vì còn điều kiện mở: 425, 426, 427, 434, 227, 234.
- V5-17: chưa kết luận được câu "Mỗi mục ghi nhớ quan trọng mang theo phạm vi và nguồn gốc truy được." vì còn điều kiện mở: 254.
- V5-17: chưa kết luận được câu "Dự án chuyển chỗ vẫn giữ quy tắc của nó; bản sao và bản clone không nhận được gì." vì còn điều kiện mở: 277.
- V5-17: chưa kết luận được câu "Ghi nhớ mới nhất còn hiệu lực của chủ dự án trả lời ở cả tìm kiếm, giải thích và định tuyến; bản bị thay thế không còn hiện ra." vì còn điều kiện mở: 300.
- V5-17: chưa kết luận được câu "Phần giải thích nêu được vì sao một mục được chọn mà không lộ nội dung nhạy cảm." vì còn điều kiện mở: 216.
- V5-17: chưa kết luận được câu "Kết luận "sẵn sàng" chỉ có khi mọi yêu cầu về ghi nhớ có lần chạy đạt trên file hiện tại." vì còn điều kiện mở: 427, 226, 227.
- V5-18: chưa kết luận được câu "Tra cứu, từ chối kết quả cũ, sửa đúng phạm vi và làm mới chỉ mục chạy nối tiếp trên một mục tiêu thật." vì còn điều kiện mở: 226.
- V5-19: chưa kết luận được câu "Khi chẩn đoán, UKit đi từ quan sát tới nơi giữ trạng thái thật và kết quả thật; bản cũ thiếu dữ kiện nào được ghi rõ." vì còn điều kiện mở: 254.
- V5-19: chưa kết luận được câu "Công việc, hai lượt giao việc, hai việc nền và hai kết quả cùng mang một mã Goal và hiện trên cùng một dòng thời gian." vì còn điều kiện mở: 277.
- V5-19: chưa kết luận được câu "Kết quả của hook như nhau khi việc ghi nhật ký bật, hỏng hoặc bị chậm; con số chưa biết để là chưa biết." vì còn điều kiện mở: 429, 226.
