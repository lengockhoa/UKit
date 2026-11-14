# Plan tối ưu Memory + Source Index (2026-11-14)

> Trạng thái: ĐỀ XUẤT — chưa implement, chưa ship. Dựa trên audit dữ liệu thật của repo UKit
> (`.ukit/storage/`, `.cache/index/`) và đọc code `src/core/memory/`, `src/index/`, `src/core/codeintel/`.
> Ưu tiên theo `PROJECT_IMPORTANT.md`: chất lượng > tốc độ > token. Mọi thay đổi phải chạy được trên Claude Code, Codex và omp.

## 1. Bằng chứng

### 1.1 Memory

| # | Phát hiện | Bằng chứng |
|---|---|---|
| M-a | Kho v2 có 466 record: 457 episode + 9 `derived_fact`. Không có `project_rule`, `procedure`, decision, convention, user memory. | `.ukit/storage/memory/v2/records.json`, `memory/projects/@ngockhoale-ukit.json`, `memory/user.json` |
| M-b | Episode không mang nội dung: `Session <uuid>: writeOk, verify=ok, N receipts, last command …`; 305/457 có `last command n/a`. Không có task, file, quyết định. | `src/core/memory/episodes.js:52` (`episodeText`) |
| M-c | Tri thức thật (~40 quyết định) nằm ở `docs/MEMORY.md`, recall không đọc file này. "async lock cancellation release" và "unic-decision model" đều ra `No relevant memory context found`. | chạy `ukit memory recall` |
| M-d | Recall trả nhiễu: "npm publish release verify" ra 5 episode `last command n/a`, khớp chỉ vì chữ `verify` trong template. | chạy `ukit memory recall` |
| M-e | Điểm lexical không có IDF; `recencyBonus = min(1, created_at / now)` luôn ≈ 1 nên vô nghĩa. Không có ngưỡng điểm tối thiểu. | `src/core/memory/recordIndex.js:50-66` |
| M-f | Lane lúc prompt cắt 20 record mới nhất TRƯỚC khi chấm điểm, rồi lấy tối đa 2. Với kho hiện tại thì pool chỉ gồm episode. | `route-task.mjs:7143-7170`, `reinject-context.mjs:1104-1129` |
| M-g | Logic recall bị nhân bản 4 nơi: `retrieval.js`, `route-task.mjs`, `reinject-context.mjs`, `skill-router.sh`. Bản trong `skill-router.sh:2157` chỉ đọc store v1, không đọc v2. | đọc code |
| M-h | 0 event `memory.write` / `memory.retrieved` / `retrieval.query` trong segment, kể cả sau 6 lần recall với `observability.stage: default`. Nguyên nhân chưa xác định; nghi vấn: CLI gọi `getRecorder` mà không `startLifecycle`, nên không có flush khi process thoát. | `observability/segments/active.jsonl`, `src/core/memory/memoryEmit.js`, `emit/lifecycle.js` |
| M-i | Vòng học kẹt: 9 pattern candidate `pending` từ tháng 9–10, chữ ký quá chung (`node -e`, `cd <arg>`, `python3 -`). `suggestions.json` không có đề xuất nào. | `learning/suggestions.json`, project memory v1 |
| M-j | Không tìm thấy dấu vết memory được inject trong 70 file `cache/route-state/`. `route-audit` không ghi trường này nên không đo được tỉ lệ inject. | `cache/route-state/`, `route-audit.segments.jsonl` |

### 1.2 Source index

| # | Phát hiện | Bằng chứng |
|---|---|---|
| I-a | Chỉ dùng regex, không có AST. Hàm không export, class method, TS interface/type/enum không được index. Đo được 767/2.176 khai báo hàm (35%) dưới `/src/`. | `src/index/buildIndex.js:1681,1739-1790` |
| I-b | Chỉ parse `.js .mjs .cjs .ts .tsx .jsx .vue .sql`. Python, Go, Java, C#, PHP, Rust, Ruby không được discover. | `buildIndex.js:151-156,2465` |
| I-c | Chấm điểm cộng dồn, không IDF, không chuẩn hoá độ dài: file nhiều symbol thắng. Query `getContextInjection` → file đúng `src/core/memory/retrieval.js` đứng hạng 3 (22 điểm), hạng 1 là `masterApi.js` (75 điểm) nhờ nhiều symbol `get_*`. | `src/index/queryIndex.js:333-404`, chạy `query-index.mjs` |
| I-d | Không index nội dung/chuỗi: tìm theo error string chỉ khớp qua token ngẫu nhiên. Bản mirror `template_project/` xếp trên bản gốc `src/`. | chạy `query-index.mjs` |
| I-e | Câu tự nhiên và tiếng Việt cho kết quả nhiễu (token 2 ký tự khớp substring như `ma`, `bi`). | chạy `query-index.mjs` |
| I-f | Retriever tốt hơn (BM25-lite, RRF, hashed vector) có trong `src/core/codeintel/retriever.js` nhưng không được ship vào `index-core.mjs` và không flow nào gọi. Vì vậy chỉ có 8 lane event (cần 50) và weight tuning bị đói dữ liệu. | `retriever.js:478`, `compiler.js:214`, `src/learning/tuning.js:35` |
| I-g | Mỗi query là một process mới, parse nhiều file JSON pretty-print (tổng 21 MB) rồi quét toàn bộ. Repo này vẫn nhanh (164–201 ms), nhưng chi phí tăng tuyến tính theo số file. | `buildIndex.js:2581` |
| I-h | `cochange.json`, `codegraph.json` cũ (23/10), `hotspots.json` (9/10); chỉ rebuild khi install / `ukit index`. Đường incremental `--changed` có sẵn nhưng không hook nào dùng. | `install.js:427`, `gitHooks.js:89`, `buildIndex.js:843` |
| I-i | Không có tín hiệu hit/miss cho `query-index`. `scripts/bench/runGold.mjs` tính precision/recall nhưng không nằm trong gate. | `runGold.mjs:145-168` |

Đã có sẵn, không đề xuất lại: tách camelCase ở phía query, fuzzy symbol, reuse parse theo mtime, import graph + boost, co-change, codegraph, tests-map, ripgrep fallback (hiện chỉ dùng khi index không khả dụng).

## 2. Hướng thiết kế

### Memory: một nguồn tri thức, recall đọc đúng nguồn đó

1. `docs/MEMORY.md` là nguồn tri thức bền (người và agent đã ghi vào đó). Recall index từng bullet của file thành record chỉ-đọc, có evidence `file` + fingerprint để dùng cơ chế freshness sẵn có. Không sao chép sang `records.json`, nên không có drift.
2. Episode phải có nội dung hoặc không được tham gia recall. Episode mới ghi: tóm tắt task, file đã sửa, kết quả verify. Episode không có nội dung không được ghi.
3. Một engine xếp hạng duy nhất cho CLI và hook, mirror có parity test như `memory-policy.mjs` hiện nay.

### Index: sửa xếp hạng và độ phủ trước, hạ tầng sau

1. Sửa công thức điểm (exact symbol áp đảo, cap theo file, IDF, ưu tiên `src/` hơn mirror).
2. Mở rộng độ phủ symbol, rồi thêm lane nội dung và ngôn ngữ ngoài JS.
3. Ship retriever hợp nhất + telemetry để vòng tuning có dữ liệu.

## 3. Các phase

Mỗi phase kết thúc bằng gate đo được; không qua gate thì không ship.

### Phase 0 — Đo trước khi sửa (S)

- P0.1 Bộ gold cho memory: 30–40 câu hỏi sinh từ các bullet của `docs/MEMORY.md` + 10 câu "không có đáp án" (phải trả rỗng). Gắn vào `scripts/bench/memory-gate.mjs`.
- P0.2 Bộ gold cho index: mở rộng `scripts/bench/runGold.mjs` với 5 loại query (symbol export, symbol không export, error string, path, câu tự nhiên Anh/Việt). Ghi baseline hiện tại.
- P0.3 Tìm và sửa nguyên nhân M-h để `retrieval.query` / `memory.retrieved` thực sự xuống đĩa từ CLI ngắn hạn. Thêm test chạy CLI thật rồi đọc segment.
- Gate: baseline được commit; telemetry memory có event sau một lần recall.

### Phase 1 — Sửa chất lượng, rủi ro thấp (S–M)

Memory:
- P1.1 Xếp hạng: thêm IDF, bỏ `created_at/now`, thêm ngưỡng điểm tối thiểu; token thuộc template episode không được tính điểm (M-d, M-e).
- P1.2 Lane hook: chấm điểm toàn bộ record đủ điều kiện rồi mới cắt; ưu tiên `project_rule`/`procedure`/`derived_fact` trước episode (M-f).
- P1.3 `skill-router.sh` dùng chung lane v2 hoặc bỏ lane memory riêng của nó (M-g).
- P1.4 Episode mới có nội dung; episode rỗng không ghi. 457 episode cũ: archive (không xoá), có backup qua `storeBackup.js` (M-b).

Index:
- P1.5 Công thức điểm: exact symbol > mọi tổng token; cap đóng góp symbol mỗi file; IDF cho token; path prior cho `src/` so với mirror/test; substring chỉ áp dụng cho token ≥ 3 ký tự (I-c, I-d, I-e).
- P1.6 Regex bổ sung: `function` không export, class method, TS `interface`/`type`/`enum` (I-a).
- Gate: gold memory không còn false positive ở nhóm "không có đáp án"; gold index top-1 cho query symbol tăng so với baseline, không loại query nào giảm.

### Phase 2 — Mở rộng nguồn (M)

- P2.1 Recall đọc `docs/MEMORY.md` theo bullet (mục 2, điểm 1), có nhãn `[stale]` khi file đổi. Áp dụng cho cả CLI và hook.
- P2.2 Index thêm lane nội dung: dùng `boundedSourceSearch` (ripgrep) sẵn có làm lane cho query dạng error string/chuỗi, hợp nhất bằng RRF (I-d).
- P2.3 Ngôn ngữ ngoài JS: regex pack cho Python, Go, Java, C#, PHP trước (không thêm dependency, giữ mirror standalone); tree-sitter WASM là lựa chọn sau, sau cờ (I-b).
- Gate: câu hỏi gold từ `docs/MEMORY.md` đạt recall@3 theo ngưỡng chốt ở P0; fixture đa ngôn ngữ có symbol.

### Phase 3 — Vòng phản hồi và hạ tầng (M–L)

- P3.1 Port các lane + RRF của `retriever.js` vào `index-core.mjs`; `query-index` phát lane event (I-f).
- P3.2 Tín hiệu hit: query → file được Read ngay sau đó; cùng cơ chế cho memory (record được inject → task có verify ok). Nuôi `learning/tuning` (I-i, M-j).
- P3.3 Vòng học: chữ ký failure-pattern gồm file test/lớp lỗi thay vì 2 token đầu của lệnh; candidate `pending` quá hạn tự hết hiệu lực; 9 candidate hiện tại bị loại (M-i).
- P3.4 Lưu trữ: JSON minify, hook git dùng `--changed`, rebuild co-change/codegraph khi refresh và dùng làm boost; inverted index lưu đĩa chỉ khi đo thấy cần ở repo lớn (I-g, I-h).
- Gate: ≥ 50 lane event thật sau một tuần dùng; latency query không tăng so với baseline.

## 4. Rủi ro và ràng buộc

- Mirror drift: mọi thay đổi ở `src/index/`, `src/core/memory/` phải đi kèm bản mirror trong `template_project/.claude/ukit/` và parity test tương ứng.
- Token: P2.1 làm recall trả nội dung thật nên tốn token hơn "không trả gì"; giữ `memory.maxInjectionTokens` và cắt theo điểm.
- P1.4 thay đổi dữ liệu người dùng đã cài: chỉ archive, không xoá; migration idempotent.
- Hook deadline: không thêm sync fs vào đường hook (quyết định 2026-09-19 trong `docs/MEMORY.md`).

## 5. Chưa kiểm chứng

- Nguyên nhân gốc của M-h (mới là nghi vấn).
- Exec-ledger có đủ trường (prompt, file đã sửa) để viết episode có nội dung hay cần lấy thêm từ route state.
- Hành vi index ở repo 50k file và trên Windows/copy install (chỉ suy luận từ code).
