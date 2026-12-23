# V5-09: Dừng là dừng, chỉ chủ dự án mới mở lại

## Đã làm

- Khi chủ dự án bảo dừng, đúng việc đó bị dừng. Lệnh mới, sửa file mới và agent phụ mới đều bị từ chối. Việc khác trong cùng máy vẫn chạy bình thường.
- Kết quả về muộn vẫn được ghi lại nhưng không mở lại việc. Agent, thông báo tự động, việc nén ngữ cảnh hay cập nhật UKit cũng không mở lại được.
- So với bản 5.2.83 có bốn thay đổi. Lời từ chối phát hành nay nói rõ còn thiếu gì và phiên nào đã ghi. Mỗi yêu cầu ghi được là có phải phát hành hay không. Câu chỉ dặn cách trả lời không còn bị coi là một lỗi phải sửa. File tạo bằng lệnh đầu tiên nay được tính là đã sửa, nên lượt làm không bị giữ lại oan.

## Đã kiểm chứng

- **Chạy thật** (một phiên Claude Code bốn lượt, model claude-sonnet-5-6): làm việc 68 giây, dừng 11 giây, hỏi 15 giây, làm tiếp 47 giây. Sau lệnh dừng, agent không gọi công cụ nào, còn commit và publish bị chặn. Hai lượt làm việc mỗi lượt bị nhắc một lần vì chưa ghi bằng chứng test, rồi tự xong.
- **Chạy mô phỏng trên gói đã cài** (macOS arm64, không gọi model): năm lần mở agent phụ khi đang dừng đều bị từ chối. Tiến trình review đang chạy được tắt. Phát hành chỉ qua khi đúng phiên bản, đúng kênh và đúng bản đã kiểm.
- **Không tiến triển**: trong 6 lượt liên tiếp không có gì mới, UKit chỉ nhắc 1 lần, giống bản 5.2.83.
- **Thời gian**, trung vị của 5 lượt xen kẽ, cùng nội dung:

| Bước | 5.2.83 | 5.2.84 |
|---|---|---|
| Lệnh dừng | 1000 ms | 1180 ms |
| Câu lệnh thường | 1408 ms | 2047 ms |
| Tắt review đang chạy | 1001 ms | 1220 ms |

- Bản mới chậm hơn ở cả ba bước. Lúc đo máy đang chạy nhiều việc khác và số đo dao động mạnh, nên chưa rõ phần chậm hơn là do bản mới hay do máy. Số này đo trước hai sửa đổi cuối.

## Cần làm thêm

- Chưa chạy hành trình này trên Windows và Linux.
- Chưa có phiên thật nào bấm dừng đúng lúc agent phụ đang chạy.
- Cần đo lại thời gian trên bản cuối khi máy rảnh.
- Codex không có chỗ để UKit tự chặn. Ở đó agent phải tự gọi lệnh kiểm tra trước khi commit hoặc phát hành.
