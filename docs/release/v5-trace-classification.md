# v5 trace — phân loại các mục chưa xong

Sinh bởi `node scripts/release/trace-classify.mjs` từ `docs/release/v5-trace/*.json`; không sửa tay.
Đây là phân loại để lập kế hoạch, KHÔNG phải bằng chứng: không mục nào đổi trạng thái vì file này. Mỗi mục chưa xong được xếp vào đúng một nhóm theo "gap" đã ghi trong ledger.
Độ chính xác: quy tắc đọc chữ trong gap, không đọc code. Kiểm tay 60 mục ngẫu nhiên lúc tạo (5.2.61): khoảng 8% xếp nhóm còn tranh cãi. Gap viết trước một bản sửa có thể đã cũ (ví dụ V5-02 "no native adapter" viết trước adapter của batch 15) — trước khi đóng mục nào phải kiểm lại trên code hiện tại.

Tổng mục chưa xong: **144** (partial 144, open 0).

## Nhóm

| Nhóm | Số mục | Ý nghĩa |
|---|---:|---|
| owner | 0 | Chỉ owner quyết: câu quy trình/ứng xử của agent, tiêu đề, bước báo cáo — không có sản phẩm nào chứng minh được; owner chốt n/a có lý do, hoặc chỉ định bằng chứng chấp nhận |
| report | 47 | Báo cáo / bản ghi bằng chứng: báo cáo cuối tiếng Việt, tiêu chí hoàn thành, hoặc bản ghi "chạy gì, ở đâu, kết quả gì" cho từng câu — sinh được từ ledger + mission journal, owner xác nhận mẫu |
| uve | 0 | UVE/UVE-P2 mới có bằng chứng theo chủ đề — cần test riêng cho từng dòng (kiểm chứng bằng test) |
| test | 2 | Kiểm chứng được bằng test trong repo — thiếu test khẳng định đúng câu đó |
| live | 35 | Cần chạy thật: dự án cài thật, registry npm, host Claude Code/Codex/omp, CI nhiều hệ điều hành, hoặc một chu kỳ release thật |
| measure | 15 | Cần đo đạc: hiệu năng, độ trễ, benchmark, eval độc lập — chạy nhiều lần, ghi số thật |
| limit | 0 | Giới hạn kỹ thuật đã biết — cần làm thêm sản phẩm, hoặc owner chấp nhận giới hạn đó |
| unclassified | 45 | Chưa phân loại được từ gap đã ghi — cần đọc tay |

## Theo dòng

| Dòng | owner | report | uve | test | live | measure | limit | unclassified | Tổng |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| UVE | 0 | 0 | 0 | 0 | 2 | 5 | 0 | 5 | 12 |
| UVE-P2 | 0 | 22 | 0 | 0 | 9 | 4 | 0 | 6 | 41 |
| V5-01 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 2 |
| V5-02 | 0 | 0 | 0 | 0 | 1 | 2 | 0 | 2 | 5 |
| V5-03 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 3 |
| V5-04 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 2 |
| V5-05 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 2 |
| V5-06 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 2 |
| V5-07 | 0 | 1 | 0 | 0 | 2 | 0 | 0 | 2 | 5 |
| V5-08 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 1 | 3 |
| V5-09 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 2 |
| V5-10 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 2 |
| V5-11 | 0 | 5 | 0 | 0 | 6 | 0 | 0 | 2 | 13 |
| V5-12 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 3 |
| V5-13 | 0 | 1 | 0 | 0 | 4 | 3 | 0 | 8 | 16 |
| V5-14 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 2 | 3 |
| V5-15 | 0 | 2 | 0 | 1 | 0 | 0 | 0 | 2 | 5 |
| V5-16 | 0 | 3 | 0 | 0 | 3 | 1 | 0 | 2 | 9 |
| V5-17 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 2 |
| V5-18 | 0 | 4 | 0 | 0 | 0 | 0 | 0 | 1 | 5 |
| V5-19 | 0 | 3 | 0 | 0 | 1 | 0 | 0 | 1 | 5 |
| V5-20 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1 | 2 |

## Lý do lặp lại nhiều nhất trong từng nhóm

Các mục cùng một lý do thường đóng được bằng CÙNG một lần chạy hoặc CÙNG một quyết định của owner.

### report — 47 mục, 16 lý do khác nhau

- 18 · UVE-P2 · Section "…" belongs to the final report at the final candidate; it is not written yet.
- 9 · V5-07, V5-09, V5-10, V5-13, V5-14, V5-15, V5-16, V5-20 · Batch N re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "…"
- 4 · V5-11, V5-17, V5-18, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. All mandatory VN-N rows must be done on th
- 2 · V5-11, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can be claimed only when no recoverable VN
- 2 · V5-11, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Needs the results of the final verificatio
- 2 · UVE-P2 · The report itself, written in Vietnamese, belongs to the final report at the final candidate; it is not written yet.
- 1 · UVE-P2 · Belongs to the final report: sections A to R (LN-LN) are written at the final candidate, and nothing checks that structure yet.
- 1 · V5-11 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can cite the native scenario of docs/relea
- 1 · V5-11 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can cite the publish record of N.N.N, the 
- 1 · V5-18 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Integration, review and publication come b
- 1 · V5-18 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. The evidence it can cite is docs/release/e
- 1 · V5-16 · Final-report/done-criteria instruction (Vietnamese summary, evidence listing); not a product behavior and VN-N closure is open (TN)
- 1 · V5-16 · Process/report/hand-off sentence about integrated native delivery (incl. Vietnamese report); no product artifact proves it
- 1 · UVE-P2 · The separation of verified results from estimates, belongs to the final report at the final candidate; it is not written yet.
- 1 · V5-18 · Title sentence of the workstream: it follows from the other VN-N rows, of which integration, release and the final report are open.
- … 1 lý do khác, 1 mục

### test — 2 mục, 2 lý do khác nhau

- 1 · V5-08 · Integration, the release verification and delivery happen on the merged candidate, which does not exist yet; this lane neither pushes nor pu
- 1 · V5-15 · no test body demonstrating this behaviour: 'Prove intended result delivered with traceable constraints and verified benefit at the actual su

### live — 35 mục, 25 lý do khác nhau

- 7 · UVE-P2 · Instruction about how the work is carried out; no authentic record with a check that reads it exists. Needs the closing record of the whole 
- 4 · V5-13 · No test asserts: "…"; integration/delivery/report step; needs the real release cycle
- 2 · V5-03, V5-12 · Integration, the release verification and delivery happen on the merged candidate, which does not exist yet. The implementation and its inst
- 1 · V5-08 · All VN-N outcomes have to be checked against the integrated release candidate, which does not exist yet; they were checked on the package of
- 1 · V5-12 · All VN-N outcomes have to be checked against the integrated release candidate, which does not exist yet. On this branch lN-speed-*.test.js c
- 1 · V5-03 · All VN-N outcomes have to be checked against the integrated release candidate, which does not exist yet. On this branch the journey, slice a
- 1 · V5-16 · AN and the update half of AN are recorded for macOS armN, glibc and musl Linux armN from N.N.N and N.N.N-rc.N. Missing: an update of this ca
- 1 · V5-11 · Claims are bound to requirements and scenarios (VN-N:N), but the outcome of the slice includes the npm release of the final integrated versi
- 1 · V5-07 · Evidence bound to HEAD and diff hash; no test ties Sol evidence to the final integrated source and packed artifact
- 1 · V5-19 · Final-delivery item: integration, independent review and release of the exact candidate are owner/coordinator steps after this lane; the ins
- 1 · V5-11 · Needs the final check and release evidence of the integrated version; the open VN-N rows are listed with their own gap.
- 1 · V5-11 · Needs the real release of the final version through npm. The predecessor update and the installed consumer are proven for N.N.N and for the 
- 1 · UVE · No evidence for darwin-xN, and musl was only run in a local container. Needs the published package installed and run on every supported targ
- 1 · V5-07 · No report carrying remaining workstream proof for reviewer recovery, authority, advisor compatibility and integrated review
- 1 · V5-16 · Process/delivery/ release-state sentence (npm/Git/registry/consumer); the VN-N slice is part of the open vN integration, no per-slice artifa
- … 10 lý do khác, 10 mục

### measure — 15 mục, 15 lý do khác nhau

- 1 · UVE-P2 · Measured at eNaN (median N ms of N samples on a loaded machine), not at the final candidate. Needs scripts/bench/uve-real-repo.mjs at the re
- 1 · UVE-P2 · Measured at eNaN (N files, N cases, N files not readable), not at the final candidate. Needs scripts/bench/uve-real-repo.mjs at the release 
- 1 · UVE · Peak memory, processes, disk and CPU are measured for synthetic projects only, not for a release verification.
- 1 · V5-16 · Strict re-audit (bN) reopened: A whole-suite test-batches run with elapsed time, peak RAM and warm/cold comparison.
- 1 · V5-13 · Strict re-audit (bN) reopened: Measure an equivalent full suite before and after with time and resources showing lower overhead.
- 1 · V5-13 · Strict re-audit (bN) reopened: Run the candidate's whole suite through test-batches.mjs run against a baseline configuration, with equal inv
- 1 · UVE · The capability is not complete: open UVE rows remain, measured improvement comes from one busy or single host, not every platform has instal
- 1 · UVE · The capability is not complete: open UVE rows remain, the reuse gate has to be measured again on the integrated commit, and the N-minute goa
- 1 · UVE-P2 · The end-to-end time of a release (verification, publication, check of the registry copy) can only be measured on a real release of the final
- 1 · V5-02 · The linked record (vN-bN-lN-remaining.json, checked by lN-owner-reports.test.js VN-N:N) lists what is left. One row it names, VN-N:N (delive
- 1 · V5-02 · The ordinary and delegated routes were measured live (vN-bN-lN-delivery, N runs each): N.N s and N.N s median, a difference of N.N s against
- 1 · UVE-P2 · The table exists with N entries (vN-bN-lN-measurement-table.json), but final test count, final discovery time and final verification time be
- 1 · V5-13 · The time of the changed tests and of the installed check commands is measured with its callers; the total time of the release verifier (veri
- 1 · UVE · Vietnamese benchmark report exists; the final Capability N report waits for N/N
- 1 · UVE · Warm reuse was measured on synthetic and on two foreign projects, not on the full test corpus of this repository. Needs two full-suite runs 

### unclassified — 45 mục, 26 lý do khác nhau

- 13 · V5-01, V5-07, V5-09, V5-10, V5-13, V5-14, V5-15, V5-16 · Batch N kept partial — remaining gap: "…"
- 4 · V5-02, V5-04, V5-05, V5-06 · Integration, full verification and delivery belong to the final candidate. Needs release:verify on it and the post-publish check that Git, G
- 4 · V5-02, V5-04, V5-05, V5-06 · Needs every mandatory row of VN-N done or n/a, then the full suite and the ledger check on the final merged candidate.
- 2 · UVE-P2 · Needs the full suite, timed, at the final candidate; this lane may run targeted tests only.
- 1 · UVE-P2 · A statement of priorities over the whole work; cross-platform use and a full compatibility run are still open (LN-LN, LN).
- 1 · UVE · Can only be shown on the published package (final list).
- 1 · UVE · Decided at the end of the release: needs all final gates and the publication.
- 1 · UVE · Decided at the end of the release: needs the published package and the final gates.
- 1 · UVE-P2 · Depends on the open platform, compatibility and release rows; reuse also needs a calibration that nobody starts automatically.
- 1 · V5-08 · Final tests, review and package conditions of the released candidate do not exist yet.
- 1 · UVE-P2 · Gates A, B, E and F have evidence. Still open: C (the corpus on this repository under the present selection rules, LN), D (the timed full su
- 1 · V5-18 · Integration, review and publication of the shipped files listed in docs/release/evidence/vN-bN-lN-speed-source-change-record.json are open; 
- 1 · V5-11 · Needs the integration of the lanes, the full release verification, the independent review and the publication of the final version.
- 1 · V5-11 · Needs the npm publish of the final version through prepublishOnly after both gates. For N.N.N the record is docs/release/evidence/release-gu
- 1 · V5-07 · No final tests/review/package conditions record at the required level for VN-N
- … 11 lý do khác, 11 mục

