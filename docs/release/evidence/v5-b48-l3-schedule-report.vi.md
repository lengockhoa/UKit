# Báo cáo phần chạy nhiều worker cùng lúc (V5-04)

Các bản thử của 5.2.84 trên nhánh `opus/l3`, máy macOS arm64, tháng 12/2026. Các phiên không cùng một commit; commit của từng phiên nằm trong file bằng chứng. Mỗi dòng ghi rõ cách quan sát:

- **Chạy thật**: một phiên Claude Code thật (`claude -p`) làm việc trên gói UKit đã cài.
- **Chạy mô phỏng**: script gọi hook và lệnh của gói UKit đã cài, không có AI. Tiến trình, git và bộ test là thật.

## Đã làm

- UKit cho một phiên chính điều phối tối đa 8 worker con; worker thứ 9 phải chờ có chỗ trống.
- Việc nặng như chạy cả bộ test có giới hạn riêng: mỗi lúc chỉ một việc.
- Khi bạn ra lệnh STOP, UKit từ chối mọi worker mới cho tới khi bạn yêu cầu làm tiếp.

## Đã kiểm chứng

### Một phiên chính và tối đa 8 worker

| Cách quan sát | Kết quả | Bằng chứng |
|---|---|---|
| **Chạy thật** | 9 việc độc lập, cao nhất 8 worker cùng lúc; worker thứ 9 bắt đầu sau khi có chỗ trống. Cả 9 kết quả đạt kiểm tra. | `v5-b48-l3-concurrency-scenario.json`, phiên runN1 |
| **Chạy mô phỏng** | Yêu cầu thứ 9 bị từ chối khi đủ 8. Worker do worker khác gọi cũng tính vào 8. | `l3-installed-schedule-journey.test.js` |

### Đủ test và báo lỗi đúng khi thiếu RAM

| Cách quan sát | Kết quả | Bằng chứng |
|---|---|---|
| **Chạy thật** | Bộ test đầy đủ chạy 2 lần trong một phiên, không lần nào chồng nhau; một lần gọi thêm bị từ chối. Máy không thiếu RAM. | `v5-b48-l3-concurrency-scenario.json`, phiên runN1 |
| **Chạy mô phỏng** | Cùng 12 test: đủ RAM thì PASS 12. Giới hạn 96 MB mỗi tiến trình thì FAIL: 10 đạt, 2 không chạy được, có nêu tên file `tests/hungry.test.js`. | `v5-b48-l3-constrained-memory.json` |

Giới hạn 96 MB là giới hạn đặt cho tiến trình. Chưa thử trên máy thật sự thiếu RAM.

### Kết quả đến muộn không làm sai việc khác

| Cách quan sát | Kết quả | Bằng chứng |
|---|---|---|
| **Chạy thật** | Sau STOP, 1 worker và 1 việc nền đang chạy đều dừng, mỗi cái được ghi kết thúc đúng 1 lần. Không việc nào tự chạy lại trước khi có yêu cầu làm tiếp. | `v5-b48-l3-stop.json`, phiên run2 |
| **Chạy mô phỏng** | Trong phiên đó, script gửi thêm 1 kết quả muộn của một việc nền lạ và 2 yêu cầu mở worker: kết quả bị bỏ qua, cả 2 yêu cầu bị từ chối. | `v5-b48-l3-stop.json`, phiên run2 |
| **Chạy mô phỏng** | Worker báo kết thúc muộn hoặc báo 2 lần chỉ được tính 1 lần. Dự án khác không bị ảnh hưởng. | `l3-installed-schedule-journey.test.js` |

Chưa gặp trong phiên thật: một worker tự báo kết thúc 2 lần, và ảnh hưởng sang dự án khác.

### Mức chồng nhau và tổng thời gian tới khi đạt

Cùng một đề bài 8 module, cùng một gói UKit, tất cả là **chạy thật**. Thời gian tính từ lúc nhận yêu cầu tới lần `npm test` đạt sau khi gộp xong.

| Phiên | Giới hạn worker | Số worker trung bình khi làm module | Cao nhất | Tổng thời gian |
|---|---|---|---|---|
| runM2-1 | 1 | 1.00 | 1 | 1669.6 giây |
| runM2-6 | 1 | 1.00 | 1 | 854.1 giây |
| runM2-2 | 4 | 1.98 | 4 | 1076.6 giây |
| runM2-5 | 4 | 2.09 | 4 | 495.5 giây |
| runM2-3 | 8 | 3.24 | 6 | 226.7 giây |
| runM2-4 | 8 | 3.83 | 7 | 362.6 giây |

- Giới hạn 8: cả hai phiên nhanh hơn cả hai phiên một worker.
- Giới hạn 4: **chưa chứng minh được là nhanh hơn**. Một phiên mất 1076.6 giây, chậm hơn phiên một worker nhanh nhất.
- Mỗi mức chỉ có 2 phiên, máy còn chạy việc khác, và phần lớn chênh lệch là thời gian review. Không nên coi đây là mức tăng tốc chung.
- **Chạy mô phỏng** không được dùng để nói về thời gian. Nó chỉ xác nhận cách tính: 8 worker phải thật sự chồng nhau mới được ghi là 8.

### Số chỗ đã giữ và số worker thật chạy

| Cách quan sát | Kết quả | Bằng chứng |
|---|---|---|
| **Chạy thật** | 17 yêu cầu mở worker, UKit ghi đủ 17. 16 worker chạy và đều được ghi kết thúc; 1 yêu cầu bị từ chối và không giữ chỗ nào. Cao nhất 8 worker, tính theo Claude Code hay theo sổ của UKit đều ra số này. | `v5-b48-l3-concurrency-scenario.json`, phiên runN1 |

### Giao đúng vai, kèm yêu cầu gốc và tiêu chí đạt

| Cách quan sát | Kết quả | Bằng chứng |
|---|---|---|
| **Chạy thật** | Claude Code: 5 việc đi 5 đường khác nhau (tra cứu, tìm nguyên nhân, sửa lỗi, viết mới, review). Việc nào cũng kèm yêu cầu của bạn và tiêu chí đạt. | `v5-b48-l3-routing-r4.json` |
| **Chạy thật** | Codex và omp: đường đi được ghi đúng cho 3 loại việc. Mức suy nghĩ chỉ là gợi ý, UKit không đặt được trên hai công cụ này. | `v5-b48-l3-a12.json` |

Với worker Explore có sẵn của Claude Code, UKit chỉ gợi ý model nhẹ; phiên thử chạy bằng model mạnh do Claude Code tự chọn.

### Các phần độc lập và bản nháp của bạn

| Cách quan sát | Kết quả | Bằng chứng |
|---|---|---|
| **Chạy thật** | Cả 6 phiên: 8 nhánh đều tách từ cùng một commit và được gộp nguyên vẹn. `README.md` bạn sửa dở và `NOTES.local` chưa commit vẫn y nguyên. | `v5-b48-l3-concurrency.json` |

### Phần dùng chung chỉ sửa một lần

| Cách quan sát | Kết quả | Bằng chứng |
|---|---|---|
| **Chạy thật** | Cả 6 phiên: quy ước chung được sửa trong đúng 1 commit, xong rồi 8 module mới bắt đầu, và `npm test` sau khi gộp đạt. | `v5-b48-l3-concurrency.json` |

### Trước và sau

| Việc đo | Trước | Sau | Điều kiện so sánh |
|---|---|---|---|
| Module làm xong khi cho 4 hoặc 8 worker | 1 trên 8 | 8 trên 8 | **Chạy thật**, cùng đề bài 8 module; trước là bản thử `aebdb045` |
| Việc giao bị xếp sai đường | 32 trên 32 | 0 trên 32 | **Chạy mô phỏng** lại đúng 32 lời giao việc từng bị xếp sai; đây không phải tỉ lệ sai chung |
| Thời gian tới khi đạt | 854.1–1669.6 giây (1 worker) | 226.7–362.6 giây (tối đa 8 worker) | **Chạy thật**, cùng đề bài, cùng gói UKit, mỗi mức 2 phiên, máy còn chạy việc khác |

Phiên một worker duy nhất trên bản thử `aebdb045` đạt sau 383.9 giây, vì phiên chính tự làm phần lớn module. Không đưa vào bảng vì khác gói UKit.

### Bốn tình huống nghiệm thu

| Mã | Cách quan sát | Kết quả | Chưa phủ |
|---|---|---|---|
| A09 | **Chạy thật** | 8 worker cùng lúc, có chỗ trống là nhận việc mới | Codex, omp |
| A10 | **Chạy thật** | Mỗi worker sửa trong thư mục riêng, file không trùng nhau, `npm test` cuối cùng đạt | Codex, omp |
| A11 | **Chạy thật** | Tìm hiểu, sửa code và quyết định chuyển dữ liệu đi ba đường khác nhau; worker sửa code chỉ được nâng model sau 2 lần test vẫn lỗi | Nâng model trên Codex, omp |
| A24 | **Chạy mô phỏng** | Đủ số test yêu cầu, thiếu RAM thì báo lỗi rõ ràng, có đo RAM và số tiến trình | Máy thật sự thiếu RAM |

### Mức phủ chạy thật theo môi trường

| Môi trường | 8 worker cùng lúc | STOP khi đang chạy | So sánh thời gian |
|---|---|---|---|
| Claude Code, macOS arm64 | đã chạy thật | đã chạy thật | đã chạy thật |
| omp, macOS arm64 | chưa kiểm chứng | chưa kiểm chứng | chưa kiểm chứng |
| Codex, macOS arm64 | chưa kiểm chứng | chưa kiểm chứng | chưa kiểm chứng |
| Windows | chưa kiểm chứng | chưa kiểm chứng | chưa kiểm chứng |
| Linux | chưa kiểm chứng | chưa kiểm chứng | chưa kiểm chứng |

## Cần làm thêm

- Chạy 8 worker cùng lúc và STOP trên omp và Codex bằng phiên thật.
- Chạy trên Windows và Linux có đăng nhập sẵn công cụ AI.
- Thử trên máy thật sự thiếu RAM.
- Chạy thêm phiên với giới hạn 4 nếu muốn biết nó có nhanh hơn một worker hay không.
