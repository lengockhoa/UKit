# v5 trace — phân loại các mục chưa xong

Sinh bởi `node scripts/release/trace-classify.mjs` từ `docs/release/v5-trace/*.json`; không sửa tay.
Đây là phân loại để lập kế hoạch, KHÔNG phải bằng chứng: không mục nào đổi trạng thái vì file này. Mỗi mục chưa xong được xếp vào đúng một nhóm theo "gap" đã ghi trong ledger.
Độ chính xác: quy tắc đọc chữ trong gap, không đọc code. Kiểm tay 60 mục ngẫu nhiên lúc tạo (5.2.61): khoảng 8% xếp nhóm còn tranh cãi. Gap viết trước một bản sửa có thể đã cũ (ví dụ V5-02 "no native adapter" viết trước adapter của batch 15) — trước khi đóng mục nào phải kiểm lại trên code hiện tại.

Tổng mục chưa xong: **52** (partial 52, open 0).

## Nhóm

| Nhóm | Số mục | Ý nghĩa |
|---|---:|---|
| owner | 0 | Chỉ owner quyết: câu quy trình/ứng xử của agent, tiêu đề, bước báo cáo — không có sản phẩm nào chứng minh được; owner chốt n/a có lý do, hoặc chỉ định bằng chứng chấp nhận |
| report | 8 | Báo cáo / bản ghi bằng chứng: báo cáo cuối tiếng Việt, tiêu chí hoàn thành, hoặc bản ghi "chạy gì, ở đâu, kết quả gì" cho từng câu — sinh được từ ledger + mission journal, owner xác nhận mẫu |
| uve | 0 | UVE/UVE-P2 mới có bằng chứng theo chủ đề — cần test riêng cho từng dòng (kiểm chứng bằng test) |
| test | 0 | Kiểm chứng được bằng test trong repo — thiếu test khẳng định đúng câu đó |
| live | 7 | Cần chạy thật: dự án cài thật, registry npm, host Claude Code/Codex/omp, CI nhiều hệ điều hành, hoặc một chu kỳ release thật |
| measure | 13 | Cần đo đạc: hiệu năng, độ trễ, benchmark, eval độc lập — chạy nhiều lần, ghi số thật |
| limit | 0 | Giới hạn kỹ thuật đã biết — cần làm thêm sản phẩm, hoặc owner chấp nhận giới hạn đó |
| unclassified | 24 | Chưa phân loại được từ gap đã ghi — cần đọc tay |

## Theo dòng

| Dòng | owner | report | uve | test | live | measure | limit | unclassified | Tổng |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| UVE | 0 | 0 | 0 | 0 | 0 | 4 | 0 | 4 | 8 |
| UVE-P2 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 5 | 8 |
| V5-01 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 |
| V5-02 | 0 | 0 | 0 | 0 | 1 | 2 | 0 | 1 | 4 |
| V5-03 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 2 |
| V5-04 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 |
| V5-05 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 |
| V5-06 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 |
| V5-07 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 |
| V5-08 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 1 |
| V5-09 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 |
| V5-10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 |
| V5-11 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 2 |
| V5-12 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 1 |
| V5-13 | 0 | 0 | 0 | 0 | 2 | 2 | 0 | 4 | 8 |
| V5-14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 |
| V5-15 | 0 | 1 | 0 | 0 | 0 | 1 | 0 | 1 | 3 |
| V5-16 | 0 | 2 | 0 | 0 | 0 | 1 | 0 | 1 | 4 |
| V5-17 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| V5-18 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| V5-19 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |

## Lý do lặp lại nhiều nhất trong từng nhóm

Các mục cùng một lý do thường đóng được bằng CÙNG một lần chạy hoặc CÙNG một quyết định của owner.

### report — 8 mục, 5 lý do khác nhau

- 4 · V5-11, V5-17, V5-18, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. All mandatory VN-N rows must be done on th
- 1 · V5-15 · Batch N re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "…"
- 1 · V5-11 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can cite the publish record of N.N.N, the 
- 1 · V5-16 · Final-report/done-criteria instruction (Vietnamese summary, evidence listing); not a product behavior and VN-N closure is open (TN)
- 1 · V5-16 · Process/report/hand-off sentence about integrated native delivery (incl. Vietnamese report); no product artifact proves it

### live — 7 mục, 6 lý do khác nhau

- 2 · V5-13 · No test asserts: "…"; integration/delivery/report step; needs the real release cycle
- 1 · V5-08 · All VN-N outcomes have to be checked against the integrated release candidate, which does not exist yet; they were checked on the package of
- 1 · V5-12 · All VN-N outcomes have to be checked against the integrated release candidate, which does not exist yet. On this branch lN-speed-*.test.js c
- 1 · V5-03 · All VN-N outcomes have to be checked against the integrated release candidate, which does not exist yet. On this branch the journey, slice a
- 1 · V5-03 · The final integrated acceptance runs on the merged candidate, which does not exist yet. The decision evidence to carry is docs/release/evide
- 1 · V5-02 · The recorded N.N is within the noise of five runs, and no UKit part explains it. Needs a new live capture against N.N.N with the limit N.N s

### measure — 13 mục, 13 lý do khác nhau

- 1 · UVE-P2 · Measured at eNaN (median N ms of N samples on a loaded machine), not at the final candidate. Needs scripts/bench/uve-real-repo.mjs at the re
- 1 · UVE-P2 · Measured at eNaN (N files, N cases, N files not readable), not at the final candidate. Needs scripts/bench/uve-real-repo.mjs at the release 
- 1 · V5-16 · Strict re-audit (bN) reopened: A whole-suite test-batches run with elapsed time, peak RAM and warm/cold comparison.
- 1 · V5-13 · Strict re-audit (bN) reopened: Measure an equivalent full suite before and after with time and resources showing lower overhead.
- 1 · V5-13 · Strict re-audit (bN) reopened: Run the candidate's whole suite through test-batches.mjs run against a baseline configuration, with equal inv
- 1 · UVE · The capability is not complete: open UVE rows remain, measured improvement comes from one busy or single host, not every platform has instal
- 1 · UVE · The capability is not complete: open UVE rows remain, the reuse gate has to be measured again on the integrated commit, and the N-minute goa
- 1 · V5-15 · The delivery is proven. The measurement of the native and the JavaScript run of the same tests on the released commit is still running.
- 1 · V5-02 · The linked record (vN-bN-lN-remaining.json, checked by lN-owner-reports.test.js VN-N:N) lists what is left. One row it names, VN-N:N (delive
- 1 · V5-02 · The ordinary and delegated routes were measured live (vN-bN-lN-delivery, N runs each): N.N s and N.N s median, a difference of N.N s against
- 1 · UVE-P2 · The table exists with N entries (vN-bN-lN-measurement-table.json), but final test count, final discovery time and final verification time be
- 1 · UVE · Vietnamese benchmark report exists; the final Capability N report waits for N/N
- 1 · UVE · Warm reuse was measured on synthetic and on two foreign projects, not on the full test corpus of this repository. Needs two full-suite runs 

### unclassified — 24 mục, 14 lý do khác nhau

- 8 · V5-01, V5-07, V5-09, V5-10, V5-13, V5-14, V5-15, V5-16 · Batch N kept partial — remaining gap: "…"
- 4 · V5-02, V5-04, V5-05, V5-06 · Needs every mandatory row of VN-N done or n/a, then the full suite and the ledger check on the final merged candidate.
- 1 · UVE-P2 · A statement of priorities over the whole work; cross-platform use and a full compatibility run are still open (LN-LN, LN).
- 1 · UVE · Decided at the end of the release: needs all final gates and the publication.
- 1 · UVE · Decided at the end of the release: needs the published package and the final gates.
- 1 · UVE-P2 · Depends on the open platform, compatibility and release rows; reuse also needs a calibration that nobody starts automatically.
- 1 · UVE-P2 · Gates A, B, E and F have evidence. Still open: C (the corpus on this repository under the present selection rules, LN), D (the timed full su
- 1 · UVE-P2 · Needs the full suite, timed, at the final candidate; this lane may run targeted tests only.
- 1 · UVE-P2 · Release verification was not run or timed in this lane (not allowed there); the time at the final candidate is needed.
- 1 · UVE · Statement of the whole capability: it follows from the remaining UVE rows, which are not all settled.
- 1 · UVE · Statement of the whole capability: UVE ships and runs by default, but the open rows on the execution controller and on scale are still part 
- 1 · V5-13 · Strict re-audit (bN) reopened: Capture equivalent full-suite runs with command references showing the lower overhead.
- 1 · V5-13 · Strict re-audit (bN) reopened: Link actual full-suite evidence to its requirement and retain the real remaining dependency.
- 1 · V5-13 · Strict re-audit (bN) reopened: Re-evaluate the real full-suite resource result after a real input change.

