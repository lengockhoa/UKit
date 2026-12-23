# v5 trace — phân loại các mục chưa xong

Sinh bởi `node scripts/release/trace-classify.mjs` từ `docs/release/v5-trace/*.json`; không sửa tay.
Đây là phân loại để lập kế hoạch, KHÔNG phải bằng chứng: không mục nào đổi trạng thái vì file này. Mỗi mục chưa xong được xếp vào đúng một nhóm theo "gap" đã ghi trong ledger.
Độ chính xác: quy tắc đọc chữ trong gap, không đọc code. Kiểm tay 60 mục ngẫu nhiên lúc tạo (5.2.61): khoảng 8% xếp nhóm còn tranh cãi. Gap viết trước một bản sửa có thể đã cũ (ví dụ V5-02 "no native adapter" viết trước adapter của batch 15) — trước khi đóng mục nào phải kiểm lại trên code hiện tại.

Tổng mục chưa xong: **392** (partial 392, open 0).

## Nhóm

| Nhóm | Số mục | Ý nghĩa |
|---|---:|---|
| owner | 3 | Chỉ owner quyết: câu quy trình/ứng xử của agent, tiêu đề, bước báo cáo — không có sản phẩm nào chứng minh được; owner chốt n/a có lý do, hoặc chỉ định bằng chứng chấp nhận |
| report | 118 | Báo cáo / bản ghi bằng chứng: báo cáo cuối tiếng Việt, tiêu chí hoàn thành, hoặc bản ghi "chạy gì, ở đâu, kết quả gì" cho từng câu — sinh được từ ledger + mission journal, owner xác nhận mẫu |
| uve | 0 | UVE/UVE-P2 mới có bằng chứng theo chủ đề — cần test riêng cho từng dòng (kiểm chứng bằng test) |
| test | 14 | Kiểm chứng được bằng test trong repo — thiếu test khẳng định đúng câu đó |
| live | 114 | Cần chạy thật: dự án cài thật, registry npm, host Claude Code/Codex/omp, CI nhiều hệ điều hành, hoặc một chu kỳ release thật |
| measure | 28 | Cần đo đạc: hiệu năng, độ trễ, benchmark, eval độc lập — chạy nhiều lần, ghi số thật |
| limit | 0 | Giới hạn kỹ thuật đã biết — cần làm thêm sản phẩm, hoặc owner chấp nhận giới hạn đó |
| unclassified | 115 | Chưa phân loại được từ gap đã ghi — cần đọc tay |

## Theo dòng

| Dòng | owner | report | uve | test | live | measure | limit | unclassified | Tổng |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| UVE | 2 | 0 | 0 | 5 | 12 | 11 | 0 | 21 | 51 |
| UVE-P2 | 0 | 22 | 0 | 1 | 19 | 7 | 0 | 37 | 86 |
| V5-01 | 0 | 1 | 0 | 0 | 27 | 0 | 0 | 4 | 32 |
| V5-02 | 0 | 0 | 0 | 0 | 2 | 2 | 0 | 2 | 6 |
| V5-03 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 3 |
| V5-04 | 0 | 0 | 0 | 1 | 0 | 2 | 0 | 3 | 6 |
| V5-05 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 2 | 3 |
| V5-06 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 2 | 3 |
| V5-07 | 0 | 1 | 0 | 0 | 4 | 0 | 0 | 6 | 11 |
| V5-08 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 1 | 3 |
| V5-09 | 0 | 1 | 0 | 2 | 1 | 0 | 0 | 4 | 8 |
| V5-10 | 0 | 1 | 0 | 2 | 2 | 1 | 0 | 3 | 9 |
| V5-11 | 1 | 11 | 0 | 0 | 10 | 0 | 0 | 3 | 25 |
| V5-12 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 3 |
| V5-13 | 0 | 2 | 0 | 0 | 13 | 3 | 0 | 11 | 29 |
| V5-14 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 3 | 11 |
| V5-15 | 0 | 9 | 0 | 1 | 1 | 0 | 0 | 2 | 13 |
| V5-16 | 0 | 11 | 0 | 1 | 5 | 1 | 0 | 7 | 25 |
| V5-17 | 0 | 12 | 0 | 0 | 4 | 0 | 0 | 0 | 16 |
| V5-18 | 0 | 16 | 0 | 0 | 1 | 0 | 0 | 1 | 18 |
| V5-19 | 0 | 18 | 0 | 0 | 4 | 1 | 0 | 2 | 25 |
| V5-20 | 0 | 5 | 0 | 0 | 0 | 0 | 0 | 1 | 6 |

## Lý do lặp lại nhiều nhất trong từng nhóm

Các mục cùng một lý do thường đóng được bằng CÙNG một lần chạy hoặc CÙNG một quyết định của owner.

### owner — 3 mục, 3 lý do khác nhau

- 1 · UVE · Node programs (what they ran and what they opened) and the main process of pytest are observed in a learning run. Not observed: compiled car
- 1 · UVE · Recovery after process termination is tested (lN-recovery), but its time and resource use were not benchmarked, and a complete system restar
- 1 · V5-11 · The Windows path of the registry question is covered with an injected process only. Needs a real run on Windows and Linux.

### report — 118 mục, 34 lý do khác nhau

- 31 · V5-17, V5-18, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. The evidence it can cite is docs/release/e
- 23 · V5-07, V5-09, V5-10, V5-13, V5-14, V5-15, V5-16, V5-20 · Batch N re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "…"
- 18 · UVE-P2 · Section "…" belongs to the final report at the final candidate; it is not written yet.
- 7 · V5-16 · Final-report/done-criteria instruction (Vietnamese summary, evidence listing); not a product behavior and VN-N closure is open (TN)
- 4 · V5-11, V5-17, V5-18, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. All mandatory VN-N rows must be done on th
- 3 · V5-20 · No VN-N definition-of-done Vietnamese report linked to AN-AN/AN/AN-AN evidence.
- 2 · V5-11, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can be claimed only when no recoverable VN
- 2 · V5-11, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Needs the final commit; host limit to stat
- 2 · V5-11, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Needs the results of the final verificatio
- 2 · UVE-P2 · The report itself, written in Vietnamese, belongs to the final report at the final candidate; it is not written yet.
- 1 · UVE-P2 · Belongs to the final report: sections A to R (LN-LN) are written at the final candidate, and nothing checks that structure yet.
- 1 · V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can cite AN and AN (tests/trace/bN/lN-acce
- 1 · V5-17 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can cite docs/release/evidence/vN-bN-lN-me
- 1 · V5-11 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can cite docs/release/evidence/vN-bN-lN-up
- 1 · V5-11 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can cite the cost scenario of docs/release
- … 19 lý do khác, 19 mục

### test — 14 mục, 14 lý do khác nhau

- 1 · UVE · Callers use one engine inside this repository. Not shown: a run of a project from a N.N.x installation to the current one in which every UKi
- 1 · V5-04 · config cap resolved; actual host/provider limits and resource bounds not resolved at admission
- 1 · V5-08 · Integration, the release verification and delivery happen on the merged candidate, which does not exist yet; this lane neither pushes nor pu
- 1 · V5-09 · no report test carries remaining workstream proof for permission, release, adapters and final acceptance
- 1 · V5-10 · no report test carries the rest of workstream proof
- 1 · V5-15 · no test body demonstrating this behaviour: 'Prove intended result delivered with traceable constraints and verified benefit at the actual su
- 1 · V5-09 · no test exercises AN-AN equivalent scopes together; scenarios exist in aNScenario and vNJourney
- 1 · V5-10 · no test records AN/AN without inventing approval or policy
- 1 · UVE · On this repository the kernel (N ms) is no faster than the JavaScript version (N ms), so an improvement of a real workflow is not shown.
- 1 · V5-16 · Sentence not directly covered by a specific test; no product artifact proves it
- 1 · UVE-P2 · The environment check reports and rebuilds single parts on request; rebuilding a whole release environment without manual steps is not shown
- 1 · UVE · The evaluation of existing designs is recorded in docs/release/uve-isolation.md (N-N-N), written after the code it judges. Only the native s
- 1 · UVE · The kernel fills the lanes with the longest file first and keeps priorities and limits (UVE:N). No test depends on another test, so there is
- 1 · UVE · The rank study (vN-bN-lN-rank-study.json) trains on the git history only, in order. Its label is "…", a stand-in for a caught regression; no

### live — 114 mục, 73 lý do khác nhau

- 12 · V5-13 · No test asserts: "…"; integration/delivery/report step; needs the real release cycle
- 7 · UVE-P2 · Instruction about how the work is carried out; no authentic record with a check that reads it exists. Needs the closing record of the whole 
- 7 · V5-01 · needs a real installed /ukit:sol-review run in a disposable consumer on a live host with captured host version; only source-level fixtures e
- 7 · V5-01 · no integrated VN-N journey through normal entry points with recorded environment/result
- 5 · UVE-P2 · Seen live in Codex and omp, which ran `run --changed` unasked; the Claude Code run fixed the defect and tested it without the engine. Needs 
- 3 · UVE · covered by tests/trace/bN/lN-graph-change.test.js, which adapts to the volume it runs on; seen on macOS only, needs a run on Windows and on 
- 3 · UVE-P2 · Needs a run on the target platform (windows-latest); the platform-neutral test is tests/trace/bN/lN-platform.test.js.
- 2 · V5-03, V5-12 · Integration, the release verification and delivery happen on the merged candidate, which does not exist yet. The implementation and its inst
- 2 · V5-01 · no live observation exists to distinguish from the deterministic restore fixtures
- 2 · V5-09, V5-10 · no test binds each material VN-N claim to evidence on the integrated result
- 2 · V5-16 · Process/delivery/ release-state sentence (npm/Git/registry/consumer); the VN-N slice is part of the open vN integration, no per-slice artifa
- 1 · V5-11 · A clean consumer without a compiler was run on darwin-armN only. Needs the same test on the Windows and Linux runners.
- 1 · UVE · A live evaluation on five synthetic hidden-dependency cases exists, but its deterministic baseline is a stub and it predates the current can
- 1 · V5-01 · all admission proof is controlled fixtures; no live observation to distinguish
- 1 · V5-01 · all resume proof is deterministic fixtures; no actual live session change
- … 58 lý do khác, 58 mục

### measure — 28 mục, 28 lý do khác nhau

- 1 · UVE-P2 · A rule on how to present the targets; the targets LN-LN are not all measured at the final candidate.
- 1 · UVE-P2 · Measured at eNaN (median N ms of N samples on a loaded machine), not at the final candidate. Needs scripts/bench/uve-real-repo.mjs at the re
- 1 · UVE-P2 · Measured at eNaN (N files, N cases, N files not readable), not at the final candidate. Needs scripts/bench/uve-real-repo.mjs at the release 
- 1 · V5-02 · Measured live in vN-bN-lN-delivery: the candidate had a median of N.N s against N.N s for N.N.N, ratio N.N, over the limit of N.N set before
- 1 · UVE · No recorded comparison of every existing workflow, policy and integration before and after UVE on the final candidate.
- 1 · UVE · No recorded comparison of features and integrations before and after the security changes on the final candidate.
- 1 · UVE · No recorded comparison of product functions before and after the security changes on the final candidate.
- 1 · V5-10 · no report test states before/after measurements
- 1 · UVE · No stress size above the listed ones was measured with the shipped commands. Needed: uve-scale-run.mjs with a size above N,N on a machine wh
- 1 · UVE-P2 · Not met on the measured machine, which was loaded: the shared-core run took about N minutes at N,N cases, but the full run took N minutes at
- 1 · V5-19 · Overhead was measured on a package of a lane commit. Rerun scripts/eNe/vN-bN-telemetry-journey.mjs --only overhead on the integrated master 
- 1 · UVE · Peak memory, processes, disk and CPU are measured for synthetic projects only, not for a release verification.
- 1 · V5-16 · Strict re-audit (bN) reopened: A whole-suite test-batches run with elapsed time, peak RAM and warm/cold comparison.
- 1 · V5-04 · Strict re-audit (bN) reopened: Comparison of real alternative cancel/fence/restore primitives in goal.mjs with repeated samples and a record
- 1 · V5-04 · Strict re-audit (bN) reopened: Fair measured comparison of shipped write-ownership primitives in goal.mjs/schedule.mjs with identical owner 
- … 13 lý do khác, 13 mục

### unclassified — 115 mục, 73 lý do khác nhau

- 17 · V5-01, V5-07, V5-09, V5-10, V5-13, V5-14, V5-15, V5-16 · Batch N kept partial — remaining gap: "…"
- 15 · UVE-P2 · Needs a run on the target platform (every supported target; one step of the same file); the platform-neutral test is tests/trace/bN/lN-platf
- 4 · V5-02, V5-04, V5-05, V5-06 · Integration, full verification and delivery belong to the final candidate. Needs release:verify on it and the post-publish check that Git, G
- 4 · V5-02, V5-04, V5-05, V5-06 · Needs every mandatory row of VN-N done or n/a, then the full suite and the ledger check on the final merged candidate.
- 3 · UVE-P2 · Nothing shipped starts `uve shadow`, so a new project runs every test until someone opens the gate; needs an owner decision on starting that
- 3 · V5-11, V5-13, V5-16 · Reopened (bN full trace run): the delivery-scope determination now refuses to call a slice final while the ledger has open rows, so the earl
- 2 · UVE-P2 · Needs a run on the target platform (every supported target); the platform-neutral test is tests/trace/bN/lN-platform.test.js.
- 2 · UVE-P2 · Needs the full suite, timed, at the final candidate; this lane may run targeted tests only.
- 1 · UVE-P2 · A statement of priorities over the whole work; cross-platform use and a full compatibility run are still open (LN-LN, LN).
- 1 · UVE · After a change every release phase runs again, by the owner's rule that both gates judge the exact candidate. The next check of the same byt
- 1 · UVE-P2 · All seventeen areas have a test file in the release suite, but four of those files are not in the recorded run (vN-bN-lN-suites.json) yet.
- 1 · V5-14 · Batch N kept partial: checkOwnerReport enforces the three Vietnamese sections (done / verified / remaining) but the product has no delivery-
- 1 · V5-09 · Batch N kept partial: The product binds one owner STOP to one mission, and all sessions of a root share that mission (existing contract test
- 1 · UVE · Can only be shown on the published package (final list).
- 1 · UVE-P2 · Checked with planted faults in generated projects only (N comparisons, N detected, none missed); the corpus on the UKit repository itself wa
- … 58 lý do khác, 58 mục

