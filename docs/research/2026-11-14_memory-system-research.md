# Nghiên cứu: bộ memory cho UKit (2026-11-14)

> Trạng thái: NGHIÊN CỨU + ĐỀ XUẤT. Chưa implement, chưa ship.
> Thay thế phần memory của `docs/plans/2026-11-14-memory-index-optimization-plan.md`; phần index của plan đó giữ nguyên.
> Nhãn nguồn: **[Đo]** = tôi chạy/đọc trực tiếp trong repo này; **[Nguồn]** = agent khảo sát đã mở trang gốc trong phiên này; **[Chưa KC]** = chưa kiểm chứng.
> Các quyết định nằm ở mục 0; **D3, D4 và lộ trình đã được thay bằng mục 6b** (thiết kế cuối, sau khi xét Hindsight và graph memory).

## 0. Quyết định

| # | Quyết định | Căn cứ |
|---|---|---|
| D1 | Markdown trong git là nguồn tri thức duy nhất; `records.json` là index dẫn xuất, dựng lại được | 2.5, mục 3 (recall hiện không đọc `docs/MEMORY.md`) |
| D2 | Bốn tầng: lõi luôn nạp có trần, tri thức theo yêu cầu, liên kết thay đổi theo đường dẫn, tiếp nối session | 2.2, 2.7 |
| D3 (đã thay bằng D3' ở 6b) | Không sinh bản tóm tắt/overview dự án bằng LLM. Cấu trúc tính lại từ code khi cần; chỉ lưu thứ không suy ra được từ code | 2.6 (nghiên cứu độc lập: overview sinh tự động không tăng tỉ lệ thành công, tăng chi phí 20–23%) |
| D4 (đã thay bằng D4' ở 6b) | Agent đang chạy ghi memory; hook kiểm tra tất định. Không LLM nền, không vector DB, không graph DB | 2.1, 4.6 |
| D5 | Recall có ngưỡng điểm và được phép trả rỗng | mục 3 (recall hiện trả nhiễu) |
| D6 | Liên kết thay đổi: mirror và test là khẳng định; co-change chỉ là gợi ý xếp hạng, tối đa 3 mục kèm số lần | 2.7 (co-change đúng khoảng 21–26% ở mức file) |
| D7 | 457 episode rỗng: archive có backup, loại khỏi recall, không xoá. Episode mới chỉ ghi khi session có sửa file | mục 3 |
| D8 | Phát hành thành dòng mới **3.5.1**, không phải 4.0: không lệnh CLI nào đổi, kho cũ được migrate tại chỗ và khôi phục được | — |
| D9 | Thứ tự: đo → truy hồi → tiếp nối session → liên kết thay đổi → cổng ghi + lõi. Mỗi bước có gate đo được | mục 6 |

## 1. Mục tiêu của owner và ý nghĩa kỹ thuật

| Mục tiêu | Memory phải làm được |
|---|---|
| Làm việc qua nhiều session | Session sau biết session trước làm task gì, sửa file nào, kết quả ra sao, còn gì dở |
| Tiết kiệm token | Chỉ nạp thứ cần; không nạp lại thứ suy ra được từ code; trả rỗng khi không có gì liên quan |
| Fix chính xác cái được yêu cầu | Quyết định, ràng buộc, root cause cũ xuất hiện đúng lúc, kèm nguồn kiểm chứng được |
| Tự sửa chỗ liên quan | Khi sửa file X, agent được báo các file phải đổi theo (mirror, test, file hay đổi cùng, bất biến "đổi A thì đổi B") |
| Hiểu toàn bộ dự án | Có bản đồ dự án bền, cập nhật theo code, đọc theo tầng |

## 2. Các hệ thống đang được dùng nhiều làm gì

### 2.1 Ghi

- Claude Code auto memory: chính model đang chạy ghi trong session, không gọi LLM riêng, không cần người duyệt. Không ghi mọi session; bỏ qua thứ suy ra được từ code và thứ đã có trong CLAUDE.md. [Nguồn] https://code.claude.com/docs/en/memory
- Codex memories: mặc định tắt; một pass nền chạy khi chat đã idle, có model trích xuất và model hợp nhất riêng; bỏ qua session ngắn và session có ngữ cảnh ngoài (MCP/web); rule bắt buộc phải nằm ở AGENTS.md, memory chỉ là trợ giúp gợi nhớ. [Nguồn] https://learn.chatgpt.com/docs/customization/memories
- mem0: LLM trích fact rồi chọn ADD/UPDATE/DELETE/NOOP so với 10 memory giống nhất. [Nguồn] https://arxiv.org/html/2504.19413
- Zep/Graphiti: fact mâu thuẫn không bị xoá mà bị đánh dấu hết hiệu lực (`t_invalid`), giữ lịch sử. [Nguồn] https://arxiv.org/html/2501.13956
- Copilot memory: agent tự ghi; fact về repo kèm trích dẫn tới code. [Nguồn] https://docs.github.com/en/copilot/concepts/agents/copilot-memory
- Anthropic memory tool: model tự view/create/sửa file trong `/memories`; mẫu nhiều session là đọc lúc bắt đầu, cập nhật nhật ký tiến độ lúc kết thúc. [Nguồn] https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool
- Cline memory bank: là quy ước prompt với 6 file cố định, không phải tính năng. [Nguồn] https://docs.cline.bot/prompting/cline-memory-bank

### 2.2 Truy hồi

- Index luôn nạp, có trần cứng: Claude Code nạp 200 dòng / 25KB đầu của `MEMORY.md`; file chủ đề đọc khi cần. AGENTS.md của Codex có trần 32 KiB gộp. [Nguồn] https://learn.chatgpt.com/docs/agent-configuration/agents-md
- Kích hoạt theo đường dẫn: `.claude/rules` với `paths:`, Cursor rule theo glob, Windsurf `glob`. CLAUDE.md trong thư mục con chỉ nạp khi agent chạm file ở đó. [Nguồn] https://cursor.com/docs/context/rules
- Xếp hạng: Zep trộn cosine + BM25 + duyệt graph rồi RRF; Generative Agents cộng recency + importance + relevance. [Nguồn] https://ar5iv.labs.arxiv.org/html/2304.03442
- Không nguồn nào mô tả ngưỡng điểm tối thiểu; LongMemEval coi "biết từ chối trả lời" là một trong năm năng lực phải đo. [Nguồn] https://arxiv.org/abs/2410.10813

### 2.3 Lỗi thời và quên

- Copilot kiểm trích dẫn với nhánh hiện tại trước khi dùng; memory hết hạn sau 90 ngày nếu không được dùng lại. [Nguồn]
- Claude Code không decay; trần index buộc model gộp/bỏ mục cũ. [Nguồn]

### 2.4 Đánh giá

- Các benchmark hiện có (LoCoMo, LongMemEval) đều là hỏi đáp hội thoại; agent khảo sát không tìm thấy benchmark memory riêng cho coding agent. [Nguồn]
- Số liệu của vendor mâu thuẫn nhau (Zep và mem0 phản bác số của nhau); không dùng làm căn cứ chọn kiến trúc. [Chưa KC — chỉ thấy qua tóm tắt tìm kiếm]

### 2.5 Điểm hội tụ

Các công cụ coding phổ biến đi về cùng một kiểu: file markdown người sửa được, index ngắn luôn nạp, chi tiết đọc khi cần, rule gắn theo đường dẫn, model đang chạy tự ghi và chỉ ghi thứ không suy ra được từ code. Vector DB và knowledge graph xuất hiện ở các framework hội thoại (mem0, Zep, A-MEM), cần embedding và LLM lúc ghi.

### 2.6 Memory hiểu toàn dự án ở các công cụ khác

| Công cụ | Lưu gì | Ai sinh | Giữ mới thế nào | Nạp thế nào |
|---|---|---|---|---|
| Aider repo map | Không lưu bền: symbol + chữ ký | tree-sitter + xếp hạng graph file, không LLM | Tính lại từ code | Ngân sách mặc định 1.000 token mỗi request |
| Claude Code `/init` | CLAUDE.md: lệnh build/test, quy ước | Một pass LLM | Thủ công | Gốc lúc khởi động; file lồng khi chạm thư mục đó |
| Cline memory bank | 6 file markdown | LLM theo quy ước prompt | Khi người dùng yêu cầu | Đọc toàn bộ mỗi task |
| Serena | `.serena/memories/*.md` | LLM onboarding lần đầu | Thủ công | Liệt kê tên, đọc khi cần; symbol hỏi language server trực tiếp |
| Devin DeepWiki | Trang wiki, sơ đồ (trần 30 trang) | Sinh tự động | Sinh lại; không có trigger theo thay đổi | Tra khi cần |

[Nguồn] https://aider.chat/docs/repomap.html · https://docs.cline.bot/prompting/cline-memory-bank · https://oraios.github.io/serena/02-usage/045_memories.html · https://docs.devin.ai/work-with-devin/deepwiki

Bằng chứng độc lập về file ngữ cảnh sinh tự động [Nguồn] https://arxiv.org/html/2602.11988:

- File do LLM sinh: tỉ lệ thành công đổi −0,5 và −2 điểm (không có ý nghĩa thống kê), chi phí tăng 20–23%.
- File do người viết: +2,4 điểm (không có ý nghĩa thống kê), chi phí tăng tới 19%.
- Overview không làm giảm số bước agent cần để tới đúng file.
- Tác giả khuyên chỉ ghi quy ước khác thường và công cụ riêng của repo.

Kết luận: các công cụ tốt tính cấu trúc từ code mỗi lần (Aider, Serena) và chỉ lưu thứ không suy ra được. Cline nạp cả 6 file mỗi task là kiểu tốn token nhất.

Chưa kiểm chứng: Aider dùng PageRank; Cursor dùng Merkle tree để chỉ embed lại phần đổi. [Chưa KC]

### 2.7 Memory lan truyền thay đổi ở các công cụ khác

- Kích hoạt theo đường dẫn lúc đọc/sửa file là cơ chế duy nhất các sản phẩm dùng: Claude Code `paths:` và CLAUDE.md lồng, Amp AGENTS.md theo cây thư mục + `globs`, Copilot `applyTo`, Cursor/Windsurf glob. [Nguồn] https://ampcode.com/docs/customize/agents-md · https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions
- Không sản phẩm nào có schema riêng cho "đổi A thì đổi B"; trên thực tế đó là rule gắn đường dẫn. Không sản phẩm nào gắn memory vào symbol. [Nguồn]
- Co-change từ git: ROSE (ICSE 2004) đoán đúng 26% file cần đổi thêm; vị trí đúng nằm trong top 3 ở 64% trường hợp. [Nguồn] https://www.st.cs.uni-saarland.de/papers/icse2004/ Một lặp lại trên JavaScript đo 21% precision. [Chưa KC — tóm tắt tìm kiếm] https://arxiv.org/pdf/2102.07877
- Tác động theo graph tham chiếu: Serena `find_referencing_symbols` hỏi language server trực tiếp. [Nguồn]
- Không tìm thấy so sánh nào giữa đưa gợi ý lúc edit và lúc prompt. Lợi ích của edit-time là chưa được đo. [Nguồn]

Kết luận: không công cụ nào khảo sát được tự làm "sửa X thì sửa luôn Y" từ dữ liệu repo; chúng dựa vào rule người viết. UKit đã có sẵn dữ liệu mirror, test-map và co-change, nên đây là chỗ UKit có thể làm hơn — với điều kiện co-change chỉ là gợi ý.

## 3. UKit hiện tại so với mục tiêu

| Mục tiêu | Hiện trạng | Bằng chứng |
|---|---|---|
| Qua nhiều session | 457 episode chỉ ghi `writeOk, verify=ok, N receipts, last command …`; không có task, file, kết quả | [Đo] `records.json`, `episodes.js:52` |
| Tiết kiệm token | Recall trả 5 episode vô nghĩa cho "npm publish release verify"; không có ngưỡng điểm | [Đo] `recordIndex.js:50-66` |
| Fix chính xác | ~40 quyết định ở `docs/MEMORY.md` không được recall đọc; `docs/WORKLOG.md`, `docs/BUG_INDEX.md` cũng vậy | [Đo] chạy `ukit memory recall` |
| Sửa chỗ liên quan | Co-change và `impactContext.js` có dữ liệu (ví dụ `taskRouting.js` ↔ `route-task.mjs` 15 lần) nhưng không hook/helper nào đưa ra lúc edit; `cochange.json` cũ từ 23/10 | [Đo] `.cache/index/cochange.json`, grep hook |
| Hiểu toàn dự án | `docs/CODE_MAP.md` viết tay 101 dòng; index chỉ phủ 35% khai báo hàm | [Đo] |
| Đo được | 0 event memory trong telemetry; `startLifecycle` không được gọi ở `src/`, `bin/`, runtime đã ship | [Đo] grep; nguyên nhân chưa chạy thử bản sửa |

Dữ liệu sẵn có để dùng: exec-ledger giữ file đã đọc/sửa và kết quả verify; route-state giữ nguyên văn prompt; hai nguồn nối được qua `taskInstanceId`. [Đo]

Blueprint memory 24/09 (`docs/AI_HANDOFF/archive/blueprints/ukit-memory/PLAN.md`) đã giải quyết an toàn (scope, lock, tombstone, provenance). Nó không quy định cái gì đáng ghi. Phần đó vẫn dùng được.

## 4. Đề xuất: memory 4 tầng, markdown là nguồn, JSON là index

Nguyên tắc: tri thức bền nằm trong file markdown được git theo dõi (người sửa được, cả ba engine đọc được, cả team dùng chung). `records.json` trở thành index dẫn xuất, dựng lại được từ markdown. Không còn hai nguồn sự thật.

| Tầng | Nội dung | Nạp khi nào | Ai ghi |
|---|---|---|---|
| T1 Lõi dự án | Index một dòng mỗi memory + con trỏ tới chi tiết; có trần cứng | Luôn nạp (session start, sau compact) | Sinh tự động từ T2 |
| T2 Tri thức | Quyết định, ràng buộc, root cause, quy trình; mỗi mục có loại, `paths`, nguồn kiểm chứng, hiệu lực | Theo yêu cầu qua recall, có ngưỡng điểm và trả rỗng | Agent đang chạy, qua cổng kiểm tra |
| T3 Liên kết thay đổi | "Sửa X thì xem Y": mirror, test, co-change, bất biến do người/agent viết | Khi agent sắp sửa file khớp `paths` | Dẫn xuất từ index + mục T2 có `paths` |
| T4 Tiếp nối session | Task, file đã sửa, kết quả verify, việc còn dở | Session start và prompt "tiếp tục" | Tự động từ ledger + route-state |

### 4.1 Ghi (T2)

- Agent đang chạy ghi vào lúc có tri thức mới: tìm ra root cause, người dùng sửa lại kết quả, chốt quyết định. Không gọi LLM riêng.
- Cổng kiểm tra tất định trước khi nhận: đúng schema, có nguồn kiểm chứng, không trùng (so lexical), không chứa secret (dùng `writeGuard.js` sẵn có), không vượt trần kích thước.
- Mâu thuẫn với mục cũ thì thay thế có lịch sử (`supersedes`), không xoá.
- Memory là dữ liệu có trích dẫn, không bao giờ là chỉ thị (giữ nguyên bất biến của blueprint 24/09).
- `unic-decision` có thể làm cổng NOOP/trùng lặp khi stage được bật; không bắt buộc.

### 4.2 Truy hồi

- Một engine xếp hạng cho CLI và hook, có parity test. Thay 4 bản hiện tại.
- BM25 có IDF, ngưỡng điểm tối thiểu, trả rỗng khi dưới ngưỡng.
- Khớp `paths` đi trước khớp từ khoá: memory gắn với file đang sửa được ưu tiên.
- Kiểm nguồn trước khi dùng: file trích dẫn đã đổi thì gắn `[stale]` (cơ chế `memoryFreshness.js` sẵn có).

### 4.3 Liên kết thay đổi (T3)

- Nguồn dẫn xuất: cặp mirror `src/` ↔ `template_project/`, test theo `relations.json`, co-change vượt ngưỡng số lần, importer trực tiếp.
- Nguồn do người/agent viết: mục T2 loại "bất biến" có `paths`.
- Điểm đưa ra: lúc agent sắp sửa file. Claude Code có hook PreToolUse cho Edit/Write [Đo]; omp đi qua bridge [Đo]; UKit không cài hook nào cho Codex (`template_project/.codex/` chỉ có `settings.json` + `README.md`) [Đo]. Trên Codex, gợi ý đi qua `resolve-context --target <file>` mà Codex đã được hướng dẫn gọi; host Codex có hỗ trợ hook hay không thì chưa kiểm chứng [Chưa KC].
- Mirror và test: khẳng định ("file này có bản mirror tại …"). Co-change: tối đa 3 mục, kèm số lần đổi cùng, ghi rõ là gợi ý.
- Mỗi file chỉ gợi ý một lần mỗi task, để không lặp token.

### 4.4 Tiếp nối session (T4)

- Episode ghi: prompt gốc (rút gọn), file đã sửa, kết quả verify, việc còn dở. Session không sửa gì thì không ghi.
- Giữ N episode gần nhất; cũ hơn thì archive.
- 457 episode rỗng hiện có: archive, không xoá.

### 4.5 Hiểu toàn dự án

- Cấu trúc (symbol, import, test, mirror) lấy từ index khi cần, không lưu thành memory. Chất lượng phần này phụ thuộc phần index của plan 14/11 (độ phủ symbol hiện 35%).
- Không sinh tóm tắt module hay overview bằng LLM (D3).
- T1 chỉ chứa thứ không suy ra được từ code: quyết định, ràng buộc, quy ước khác thường, lệnh riêng của repo.
- Trần T1 khởi điểm: 150 dòng / 12KB, ghi vượt trần bị từ chối và buộc gộp. `docs/MEMORY.md` hiện 23KB [Đo], nên phải rút thành index một dòng mỗi mục + file chi tiết. Con số trần sẽ chỉnh theo bộ gold.

### 4.6 Không chọn

- Vector DB / knowledge graph: cần embedding và LLM lúc ghi; bằng chứng lợi ích là trên hỏi đáp hội thoại, không phải code.
- LLM trích xuất nền riêng (kiểu Codex, Letta): UKit không có daemon và không được giả định có LLM ngoài agent đang chạy.
- Tự ghi mỗi session: đây chính là nguyên nhân kho hiện tại đầy stub.

## 5. Đo lường

- Bộ gold: câu hỏi sinh từ `docs/MEMORY.md` + nhóm "không có đáp án" phải trả rỗng.
- Sửa telemetry memory để event xuống đĩa từ CLI ngắn hạn.
- Tín hiệu hữu ích: mục được đưa ra → file liên quan có được đọc/sửa sau đó không; gợi ý T3 → agent có sửa file được gợi ý không.
- Token: so số token memory nạp mỗi prompt trước và sau.

## 6. Thứ tự làm

Phiên bản hiện tại 3.4.85 [Đo]. Dòng mới bắt đầu ở 3.5.1.

| Bản | Nội dung | Gate |
|---|---|---|
| 3.5.1 | Bộ gold + baseline; sửa telemetry memory; một engine truy hồi (IDF, ngưỡng, trả rỗng); recall đọc `docs/MEMORY.md`; episode có nội dung; archive stub | Nhóm "không có đáp án" trả rỗng 100%; câu hỏi gold từ `docs/MEMORY.md` có đáp án trong top 3; telemetry có event sau một lần recall |
| 3.5.2 | T3: gợi ý mirror + test lúc edit trên Claude Code và omp, qua `resolve-context` trên Codex | Trên các commit lịch sử của repo này: file mirror/test thực sự đổi cùng có nằm trong gợi ý |
| 3.5.3 | Co-change làm gợi ý xếp hạng; rebuild `cochange.json` khi refresh index | Precision top-3 đo trên lịch sử git; dưới ngưỡng chốt ở 3.5.1 thì không bật mặc định |
| 3.5.4 | Cổng ghi T2 + T1 có trần; tách `docs/MEMORY.md` thành index + file chi tiết | Ghi sai schema/thiếu nguồn/trùng bị từ chối; token memory nạp mỗi session không tăng so với baseline |

Mỗi bản đi đủ chuỗi ship của repo (verify PASS, review độc lập APPROVED, push → GitHub Release → npm).

## 6b. Sửa đổi sau khi xét Hindsight và graph memory (thay D3, D4 và bảng lộ trình ở trên)

Owner nêu: chi phí dev không phải ràng buộc; cần bộ tốt nhất cho UKit. Mục này là thiết kế cuối.

### Hindsight làm gì

- Bốn loại memory: world fact, experience, observation (niềm tin đã hợp nhất, có bằng chứng), mental model (hiểu biết tổng hợp). [Nguồn] https://github.com/vectorize-io/hindsight
- Ba thao tác: retain (LLM trích fact, thực thể, quan hệ, thời gian), recall (4 lane song song: vector, BM25, graph, thời gian → RRF → cross-encoder rerank → cắt theo token), reflect (suy luận trên memory).
- Hạ tầng: PostgreSQL + pgvector (hoặc Postgres nhúng qua gói Python), model embedding, LLM cho mỗi lần retain. Giấy phép MIT.
- Số đo: 91,4% LongMemEval theo paper arXiv:2512.12818. [Chưa KC — chỉ thấy qua tóm tắt tìm kiếm; trang README đã mở không chứa con số] Là benchmark hỏi đáp hội thoại. Bên tái lập (Virginia Tech) có tác giả chung trong paper.
- Một bản đánh giá bên thứ ba cho coding agent kết luận: giữ file-based, mượn ý tưởng (bằng chứng, graph, trang tổng hợp). [Nguồn] https://github.com/akitaonrails/ai-memory/blob/main/docs/research-hindsight.md

### Vì sao không nhúng nguyên Hindsight

- UKit có 1 dependency (`yaml`) và chạy trên Node ≥ 20 [Đo]; Hindsight cần Postgres + Python/Docker + embedding + LLM ngoài agent. Cài trên máy người dùng `ukit install` sẽ không còn là một lệnh.
- Thực thể của Hindsight do LLM trích từ hội thoại. Trong repo code, thực thể đã có sẵn và chính xác: file, symbol, module, test, commit.
- Bằng chứng hiệu quả của nó là trên hội thoại, không phải sửa code.

### Thiết kế cuối: graph memory neo vào code, file là nguồn

Lấy mô hình của Hindsight (4 loại, nhiều lane, hợp nhất, bằng chứng), thay phần hạ tầng bằng thứ UKit đã có.

| Thành phần Hindsight | Bản UKit | Cần LLM/hạ tầng ngoài? |
|---|---|---|
| World fact | Mục tri thức trong markdown: quyết định, ràng buộc, quy ước, bất biến; có `paths`, nguồn, hiệu lực | Không |
| Experience | Episode có nội dung từ exec-ledger + route-state: task, file sửa, verify, việc dở, commit | Không |
| Observation | Mục hợp nhất từ nhiều episode ("sửa `src/index/*` thường quên mirror"), kèm số lần và danh sách episode làm bằng chứng | Agent đang chạy hoặc subagent tier lite viết; hook kiểm tra |
| Mental model | Trang chủ đề theo module, liên kết tới fact + observation, có fingerprint thư mục; chỉ nạp khi cần | Agent đang chạy viết |
| Thực thể + quan hệ do LLM trích | Nút = file/symbol/module/test/commit từ index. Cạnh = import, test-của, mirror-của, co-change, `supersedes`, memory-nói-về-file | Không: tất định |
| Lane vector | Tuỳ chọn, qua seam `codeIntel.embedding.provider` sẵn có (mặc định `hashed`) [Đo]; chỉ bật khi bộ gold cho thấy có lợi | Tuỳ chọn |
| Lane BM25 | BM25 có IDF | Không |
| Lane graph | Từ file đang sửa đi 1–2 bước trên graph code tới memory gắn với hàng xóm | Không |
| Lane thời gian | Hiệu lực theo commit: memory có nguồn đã đổi bị đánh dấu; thay thế có lịch sử | Không |
| RRF + cross-encoder | RRF + ngưỡng điểm + trả rỗng. Rerank bằng `unic-decision` khi stage bật | Tuỳ chọn |
| Reflect | Hợp nhất lúc pre-compact/kết thúc session và theo lệnh bảo trì | Agent đang chạy |

Điểm khác biệt chính so với mọi hệ thống đã khảo sát: memory được nối vào graph code, nên khi sửa X, hệ thống đi theo cạnh để lấy cả memory của mirror, test và file phụ thuộc. Đây là cơ chế cho mục tiêu "tự sửa chỗ liên quan".

### Quyết định thay thế

| # | Quyết định |
|---|---|
| D3' | Không có overview luôn nạp do LLM sinh. Trang chủ đề (mental model) được phép, nhưng chỉ nạp theo đường dẫn/yêu cầu, phải có bằng chứng và fingerprint, và chỉ bật mặc định nếu đo thấy có lợi |
| D4' | Không Postgres, không vector DB ngoài, không LLM nền. Có graph memory, dựng tất định trên index code. Lane vector là tuỳ chọn sau cờ |
| D10 | Bốn loại memory theo mô hình Hindsight: fact, experience, observation, mental model |
| D11 | Truy hồi nhiều lane (đường dẫn, BM25, graph, thời gian, vector tuỳ chọn) hợp nhất bằng RRF, có ngưỡng và trả rỗng |
| D12 | Hợp nhất (reflect) do agent đang chạy thực hiện; mọi observation phải trỏ tới episode làm bằng chứng |
| D13 | Index dẫn xuất giữ dạng file JSON; `node:sqlite` không dùng được vì UKit hỗ trợ Node 20 [Đo: `engines >=20`] |

### Lộ trình thay thế

| Bản | Nội dung | Gate |
|---|---|---|
| 3.5.1 | Bộ gold + baseline; sửa telemetry; một engine truy hồi (BM25, ngưỡng, trả rỗng); recall đọc markdown; episode có nội dung; archive stub | Nhóm "không có đáp án" trả rỗng; câu hỏi gold có đáp án trong top 3; telemetry có event |
| 3.5.2 | Graph memory: nối memory vào nút code; lane đường dẫn + lane graph; gợi ý mirror/test lúc edit (Claude Code, omp), qua `resolve-context` trên Codex | Trên commit lịch sử: file mirror/test thực sự đổi cùng nằm trong gợi ý |
| 3.5.3 | Lane thời gian (hiệu lực theo commit, `supersedes`); co-change làm gợi ý; RRF đủ lane | Precision top-3 của co-change đo trên lịch sử git; mục có nguồn đã đổi không còn được đưa ra như còn hiệu lực |
| 3.5.4 | Cổng ghi; lõi có trần; observation qua hợp nhất | Ghi thiếu nguồn/trùng bị từ chối; token nạp mỗi session không tăng so với baseline |
| 3.5.5 | Trang chủ đề; lane vector và rerank `unic-decision` sau cờ | Bật mặc định chỉ khi bộ gold tăng so với 3.5.4 |

### Phần source index ghép vào cùng lộ trình (bổ sung 2026-11-15)

Lộ trình trên chỉ xếp lịch cho memory; phần index của `docs/plans/2026-11-14-memory-index-optimization-plan.md` (mục 1.2, I-a…I-i) chưa có bản nào nhận. Tới 3.5.2 index mới thêm một artifact (`edit-graph.json`); tìm kiếm và xếp hạng chưa đổi. Owner yêu cầu làm đủ, nên phần index đi cùng các bản còn lại:

| Bản | Phần index | Gate |
|---|---|---|
| 3.5.3 | Bộ gold index 5 loại truy vấn (symbol export, symbol không export, chuỗi lỗi, path, câu tự nhiên Anh/Việt) + baseline (I-i); công thức điểm: exact symbol áp đảo, cap theo file, IDF, `src/` trên mirror/test, substring chỉ cho token ≥ 3 ký tự (I-c, I-e); rebuild co-change/codegraph khi refresh (I-h) | Top-1 nhóm symbol tăng so với baseline; không loại truy vấn nào giảm |
| 3.5.4 | Độ phủ symbol: hàm không export, class method, TS interface/type/enum (I-a, hiện 35%); lane nội dung qua `boundedSourceSearch` cho chuỗi lỗi (I-d) | Độ phủ khai báo hàm dưới `src/` tăng, đo lại bằng cùng cách; nhóm chuỗi lỗi của gold tăng; thời gian refresh và kích thước gói trong ngân sách |
| 3.5.5 | Ngôn ngữ ngoài JS (I-b); port lane + RRF của `src/core/codeintel/retriever.js` vào `index-core.mjs`, phát lane event (I-f) | Fixture đa ngôn ngữ có symbol; gold không giảm ở loại nào so với 3.5.4 |

I-g (inverted index lưu đĩa) chỉ làm khi đo thấy cần ở repo lớn; chưa có số đo nên chưa xếp lịch.

### Kết quả 3.5.3 so với gate (2026-11-15)

- Index: đạt. Gold 67 truy vấn, đúng file ở vị trí 1 từ 16,4% lên 61,2%, top 3 từ 32,8% lên 65,7%; nhóm symbol export 41,7 → 100; không nhóm nào giảm. Còn yếu: symbol không export (8,3/16,7) và chuỗi lỗi (40/50) — chờ độ phủ symbol và lane nội dung ở 3.5.4.
- Lane thời gian: đạt. Ghi chú có nguồn đã đổi được gắn nhãn và hạ nhẹ thứ hạng; gold memory giữ 37/38 và 10/10 khi bật. Hạ cứng làm mất một đáp án nên không dùng.
- Co-change: đạt một phần. Xếp hạng test theo co-change tăng recall theo commit 0,39 → 0,43, nhưng recall theo từng file nguồn chỉ 0,06 → 0,07 (trần 0,24). Dòng "thường đổi cùng" có precision 0,51 nhưng nửa lịch sử cũ chỉ 0,27 nên để tắt mặc định.
- RRF đủ lane: không đạt. RRF đã dùng cho gợi ý lúc edit; lane neo code trên đường recall đã thử và gỡ (9 → 11/12 câu mới, nhưng abstention 2/4 và hook chậm thêm 8–10 ms ở trung vị). Thử lại sau khi ngưỡng trả rỗng của BM25 xử lý được câu hỏi nêu tên file.

### Kết quả 3.5.4 so với gate (2026-11-15)

- Độ phủ symbol: đạt. Khai báo hàm dưới `src/` mà index biết từ 32,5% lên 99,9% (2.334/2.336). Nhóm symbol không export 8,3/16,7 → 100/100.
- Lane nội dung: đạt. Nhóm chuỗi lỗi 40/50 → 90/100; kết quả giống nhau qua ba lần chạy. Toàn bộ gold: vị trí 1 từ 61,2% lên 86,6%, top 3 từ 65,7% lên 92,5%; không nhóm nào giảm. Chi phí: `symbols.json` 1,06 → 2,32 MB, build đầy đủ 1,30 → 1,45 s; gói npm trong ngân sách.
- Cổng ghi: đạt một phần. Các lệnh ghi qua CLI (`--user add/update`, `v2 promote/stale`, `propose`) từ chối bản quá dài, có secret, trùng; record dự án cần bằng chứng. Không có lệnh ghi record dự án riêng cho agent; đường ghi thật là sửa markdown, được `ukit memory check` kiểm chứ không chặn.
- Lõi có trần: đạt. `docs/MEMORY.md` 92 dòng / 9,2 KB (trần 150 / 12 KB), chi tiết ở `docs/memory/`. Đầu ra recall giảm 14% với cùng kết quả gold (37/38, 10/10).
- Observation: cơ chế có, giá trị chưa đo được. 37 episode thật cho 0 đề xuất ở ngưỡng 3, 2 đề xuất đúng ở ngưỡng 2.
- Phát hiện thêm: episode tích lũy làm một câu không có đáp án trả về kết quả sai; đã thêm ngưỡng phủ câu hỏi cho episode.

### Kết quả 3.5.5 so với gate (2026-11-15)

- Gợi ý test lúc edit: không đổi code. Phát lại 400 commit, 4.867 cặp (file nguồn, test đổi cùng commit): 7,2% đã nằm trong top 3; 15,3% có cạnh nhưng bị xếp ra ngoài (đây là trần 0,24); 49,8% chỉ chung một symbol được khai báo; 22,8% không có bằng chứng nào; test import qua barrel 3,4%; import trực tiếp 0,1%. Thêm bằng chứng symbol vào xếp hạng: tốt nhất recall 0,072 → 0,079, precision 0,248 → 0,266 (khoảng 25 cặp), coi là nhiễu nên không ship. Mỗi file nguồn đổi cùng khoảng 3,4 test trong khi chỉ hiện 3, nên recall theo từng file nguồn bị chặn thấp; số có nghĩa là recall theo commit 0,43 và có-ít-nhất-một-đúng 0,78. Phân tích import dùng regex, gần đúng.

- Trang chủ đề: đạt, bật mặc định. 12 câu hỏi theo module: 0 → 10 trong top 3 (chấm chặt: 7); gold chính giữ 37/38 và 10/10.
- Lane vector (hash) cho memory: không đạt, tắt mặc định (gold 37 → 35 trên 38). Rerank bằng `unic-decision`: không đổi kết quả, tắt mặc định; đo một lần trước khi engine recall chốt. Chưa có endpoint embedding nên chưa đo được lane ngữ nghĩa thật.
- Ngôn ngữ ngoài JS: có symbol cho py/go/java/cs/php/rb/rs/svelte, chỉ kiểm bằng fixture; repo này chỉ có Python.
- Fusion (RRF) trong index: có, tắt mặc định vì không tăng số đo. Gold index không giảm ở loại nào; top-1 86,6 → 89,5% nhờ bảng từ vựng Việt–Anh và stemming.
- Bộ câu hỏi kín (40 câu do agent khác viết, người chỉnh search không được xem): top 3 tiếng Anh 3/20 → 2/20, tiếng Việt 2/20 → 4/20. Lane mô tả file (comment đầu file) không đổi gì trên bộ kín; 144 biến thể sinh ứng viên đều làm tụt gold; đã gỡ code. Kết luận: tìm file bằng câu hỏi thường vẫn là khoảng trống chính, cần lane ngữ nghĩa thật chứ không phải thêm luật từ vựng.

## 7. Chưa kiểm chứng

- Con số benchmark của Hindsight (chưa mở paper gốc).
- Lane vector và trang chủ đề có cải thiện kết quả trên repo code hay không; sẽ đo ở 3.5.5.

- Host Codex có hook lúc edit và lúc kết thúc session hay không.
- Lợi ích của gợi ý lúc edit so với lúc prompt (chưa ai công bố số đo).
- Ngưỡng co-change nào cho độ chính xác chấp nhận được trên repo này.
- Kích thước token thực của `docs/MEMORY.md` nếu nạp nguyên văn so với index một dòng mỗi mục.
- Nguyên nhân gốc của telemetry trống (mới đọc code, chưa chạy thử bản sửa).
