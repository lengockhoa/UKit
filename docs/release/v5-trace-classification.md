# v5 trace — phân loại các mục chưa xong

Sinh bởi `node scripts/release/trace-classify.mjs` từ `docs/release/v5-trace/*.json`; không sửa tay.
Đây là phân loại để lập kế hoạch, KHÔNG phải bằng chứng: không mục nào đổi trạng thái vì file này. Mỗi mục chưa xong được xếp vào đúng một nhóm theo "gap" đã ghi trong ledger.
Độ chính xác: quy tắc đọc chữ trong gap, không đọc code. Kiểm tay 60 mục ngẫu nhiên lúc tạo (5.2.61): khoảng 8% xếp nhóm còn tranh cãi. Gap viết trước một bản sửa có thể đã cũ (ví dụ V5-02 "no native adapter" viết trước adapter của batch 15) — trước khi đóng mục nào phải kiểm lại trên code hiện tại.

Tổng mục chưa xong: **730** (partial 730, open 0).

## Nhóm

| Nhóm | Số mục | Ý nghĩa |
|---|---:|---|
| owner | 7 | Chỉ owner quyết: câu quy trình/ứng xử của agent, tiêu đề, bước báo cáo — không có sản phẩm nào chứng minh được; owner chốt n/a có lý do, hoặc chỉ định bằng chứng chấp nhận |
| report | 120 | Báo cáo / bản ghi bằng chứng: báo cáo cuối tiếng Việt, tiêu chí hoàn thành, hoặc bản ghi "chạy gì, ở đâu, kết quả gì" cho từng câu — sinh được từ ledger + mission journal, owner xác nhận mẫu |
| uve | 138 | UVE/UVE-P2 mới có bằng chứng theo chủ đề — cần test riêng cho từng dòng (kiểm chứng bằng test) |
| test | 30 | Kiểm chứng được bằng test trong repo — thiếu test khẳng định đúng câu đó |
| live | 158 | Cần chạy thật: dự án cài thật, registry npm, host Claude Code/Codex/omp, CI nhiều hệ điều hành, hoặc một chu kỳ release thật |
| measure | 63 | Cần đo đạc: hiệu năng, độ trễ, benchmark, eval độc lập — chạy nhiều lần, ghi số thật |
| limit | 2 | Giới hạn kỹ thuật đã biết — cần làm thêm sản phẩm, hoặc owner chấp nhận giới hạn đó |
| unclassified | 212 | Chưa phân loại được từ gap đã ghi — cần đọc tay |

## Theo dòng

| Dòng | owner | report | uve | test | live | measure | limit | unclassified | Tổng |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| UVE | 3 | 0 | 0 | 7 | 13 | 22 | 2 | 65 | 112 |
| UVE-P2 | 1 | 0 | 138 | 8 | 16 | 7 | 0 | 52 | 222 |
| V5-01 | 1 | 4 | 0 | 2 | 30 | 5 | 0 | 13 | 55 |
| V5-02 | 0 | 3 | 0 | 0 | 5 | 2 | 0 | 1 | 11 |
| V5-03 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 3 |
| V5-04 | 0 | 8 | 0 | 1 | 6 | 2 | 0 | 9 | 26 |
| V5-05 | 0 | 3 | 0 | 0 | 3 | 0 | 0 | 3 | 9 |
| V5-06 | 0 | 6 | 0 | 0 | 2 | 0 | 0 | 2 | 10 |
| V5-07 | 0 | 1 | 0 | 0 | 4 | 0 | 0 | 6 | 11 |
| V5-08 | 1 | 0 | 0 | 1 | 1 | 0 | 0 | 1 | 4 |
| V5-09 | 0 | 1 | 0 | 2 | 1 | 0 | 0 | 4 | 8 |
| V5-10 | 0 | 1 | 0 | 2 | 2 | 1 | 0 | 3 | 9 |
| V5-11 | 1 | 11 | 0 | 0 | 10 | 0 | 0 | 3 | 25 |
| V5-12 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 3 |
| V5-13 | 0 | 2 | 0 | 1 | 30 | 12 | 0 | 18 | 63 |
| V5-14 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 3 | 11 |
| V5-15 | 0 | 9 | 0 | 5 | 12 | 2 | 0 | 12 | 40 |
| V5-16 | 0 | 12 | 0 | 1 | 8 | 9 | 0 | 13 | 43 |
| V5-17 | 0 | 12 | 0 | 0 | 4 | 0 | 0 | 0 | 16 |
| V5-18 | 0 | 16 | 0 | 0 | 1 | 0 | 0 | 1 | 18 |
| V5-19 | 0 | 18 | 0 | 0 | 4 | 1 | 0 | 2 | 25 |
| V5-20 | 0 | 5 | 0 | 0 | 0 | 0 | 0 | 1 | 6 |

## Lý do lặp lại nhiều nhất trong từng nhóm

Các mục cùng một lý do thường đóng được bằng CÙNG một lần chạy hoặc CÙNG một quyết định của owner.

### owner — 7 mục, 7 lý do khác nhau

- 1 · UVE-P2 · Disk I/O was sampled for every scheduling arm, but the macOS block counters read N in every run, so no usable disk figure exists; needs a Li
- 1 · V5-08 · Heading row without an obligation of its own; na:heading proposed in na-lN.
- 1 · UVE · Node programs (what they ran and what they opened) and the main process of pytest are observed in a learning run. Not observed: compiled car
- 1 · UVE · Recovery after process termination is tested (lN-recovery), but its time and resource use were not benchmarked, and a complete system restar
- 1 · V5-01 · Strict re-audit (bN) reopened: Compare the actual trust/partial-intake change set with its acceptance contract, failing on unrelated files.
- 1 · V5-11 · The Windows path of the registry question is covered with an injected process only. Needs a real run on Windows and Linux.
- 1 · UVE · Version, package identity and release process at the start are recorded and checked (docs/release/evidence/vN-bN-lN-baseline.json, lN-baseli

### report — 120 mục, 33 lý do khác nhau

- 31 · V5-17, V5-18, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. The evidence it can cite is docs/release/e
- 26 · V5-01, V5-04, V5-07, V5-09, V5-10, V5-13, V5-14, V5-15, V5-16, V5-20 · Batch N re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "…"
- 9 · V5-05, V5-06 · Final-report step "…": process/report item, no product artifact proves it
- 7 · V5-04 · final VN-N report/DoD not produced; evidence for this item is partial and not linked in a Vietnamese owner summary
- 7 · V5-16 · Final-report/done-criteria instruction (Vietnamese summary, evidence listing); not a product behavior and VN-N closure is open (TN)
- 4 · V5-11, V5-17, V5-18, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. All mandatory VN-N rows must be done on th
- 3 · V5-20 · No VN-N definition-of-done Vietnamese report linked to AN-AN/AN/AN-AN evidence.
- 3 · V5-01 · process instruction; no product artifact proves it; final-report/DoD item with no recorded artifact for VN-N
- 3 · V5-02 · report: no VN-N Vietnamese final report with per-case current evidence exists
- 2 · V5-11, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can be claimed only when no recoverable VN
- 2 · V5-11, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Needs the final commit; host limit to stat
- 2 · V5-11, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Needs the results of the final verificatio
- 1 · V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can cite AN and AN (tests/trace/bN/lN-acce
- 1 · V5-17 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can cite docs/release/evidence/vN-bN-lN-me
- 1 · V5-11 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. Can cite docs/release/evidence/vN-bN-lN-up
- … 18 lý do khác, 18 mục

### uve — 138 mục, 1 lý do khác nhau

- 138 · UVE-P2 · Theme-level UVE coverage only; no line-specific proof recorded for this entry.

### test — 30 mục, 26 lý do khác nhau

- 4 · V5-01, V5-13, V5-15 · Batch N re-triage (product, not n/a): no direct test yet — needs "…"
- 2 · UVE-P2 · No check covers the whole history of the capability; the lean scan covers what ships now and still names two unused files (uve-worker-protoc
- 1 · UVE · A release check script of the user is kept byte for byte by an update. Not shown: a list of UKit-managed orchestration layers that were repl
- 1 · UVE · Callers use one engine inside this repository. Not shown: a run of a project from a N.N.x installation to the current one in which every UKi
- 1 · V5-04 · config cap resolved; actual host/provider limits and resource bounds not resolved at admission
- 1 · V5-08 · Integration, the release verification and delivery happen on the merged candidate, which does not exist yet; this lane neither pushes nor pu
- 1 · UVE · No adapter for a JVM test runner exists.
- 1 · UVE-P2 · No check compares a performance choice against correctness in general; single cases are covered (runner support files, unnamed file reads an
- 1 · UVE-P2 · No check shows that finished work was not overwritten across the whole history of the capability; only the test deletions of this lane were 
- 1 · V5-09 · no report test carries remaining workstream proof for permission, release, adapters and final acceptance
- 1 · V5-10 · no report test carries the rest of workstream proof
- 1 · V5-15 · no test body demonstrating this behaviour: 'Compare a broader alternative only if already within authorized assessment.'
- 1 · V5-15 · no test body demonstrating this behaviour: 'Include launch, verification, review, and rework cost where applicable.'
- 1 · V5-15 · no test body demonstrating this behaviour: 'Prove intended result delivered with traceable constraints and verified benefit at the actual su
- 1 · V5-15 · no test body demonstrating this behaviour: 'Verify that the chosen implementation of developer and release verification respects concrete pr
- … 11 lý do khác, 11 mục

### live — 158 mục, 101 lý do khác nhau

- 13 · V5-13 · No test asserts: "…"; integration/delivery/report step; needs the real release cycle
- 13 · V5-13, V5-15 · Reopened (bN full trace run): the cited case requires scripts/bench/speed-compare.mjs inside the installed package, but that is a repo-only 
- 8 · V5-01 · no integrated VN-N journey through normal entry points with recorded environment/result
- 7 · UVE-P2 · Instruction about how the work is carried out; no authentic record with a check that reads it exists. Needs the closing record of the whole 
- 7 · V5-01 · needs a real installed /ukit:sol-review run in a disposable consumer on a live host with captured host version; only source-level fixtures e
- 5 · UVE-P2 · Seen live in Codex and omp, which ran `run --changed` unasked; the Claude Code run fixed the defect and tested it without the engine. Needs 
- 3 · UVE · covered by tests/trace/bN/lN-graph-change.test.js, which adapts to the volume it runs on; seen on macOS only, needs a run on Windows and on 
- 3 · V5-02, V5-05, V5-06 · Integration into the release branch, release verification and delivery happen outside this lane. Needs the VN-N files compared byte for byte
- 3 · UVE-P2 · Needs a run on the target platform (windows-latest); the platform-neutral test is tests/trace/bN/lN-platform.test.js.
- 2 · V5-03, V5-12 · Integration, the release verification and delivery happen on the merged candidate, which does not exist yet. The implementation and its inst
- 2 · V5-01 · no live observation exists to distinguish from the deterministic restore fixtures
- 2 · V5-09, V5-10 · no test binds each material VN-N claim to evidence on the integrated result
- 2 · V5-16 · Process/delivery/ release-state sentence (npm/Git/registry/consumer); the VN-N slice is part of the open vN integration, no per-slice artifa
- 1 · V5-11 · A clean consumer without a compiler was run on darwin-armN only. Needs the same test on the Windows and Linux runners.
- 1 · UVE · A live evaluation on five synthetic hidden-dependency cases exists, but its deterministic baseline is a stub and it predates the current can
- … 86 lý do khác, 86 mục

### measure — 63 mục, 62 lý do khác nhau

- 2 · V5-15, V5-16 · The installed index build takes the native path without regard to project size; it is faster on N files and not on N to N short files (vN-bN
- 1 · V5-13 · `ukit mission close-check` now names a decision whose recorded files gained callers, public names or authority, but it does not re-measure: 
- 1 · UVE-P2 · A rule on how to present the targets; the targets LN-LN are not all measured at the final candidate.
- 1 · V5-16 · An enlarged scope is named for reassessment by close-check, but the native decision itself has not been re-evaluated from new measurements a
- 1 · UVE · At N,N cases a small change took N s wall and a shared-core change N s (vN-bN-lN-scale-run.json, busy machine), but this repository's own fu
- 1 · UVE · docs/release/uve-benchmark-report.md holds measurements of later versions; there is no report of the state before UVE.
- 1 · UVE · Every published speed figure is compared with a measurement by lN-speed-claims (UVE:N). What is left is a statement of priority for the whol
- 1 · UVE · Grouping by shared fixture works and is separate from process reuse (UVE:N), but it is off by default. The runner does not measure the set-u
- 1 · V5-16 · Growth of the prebuilt matrix is not seen: decision-scope.mjs compares callers, exported names and authority, and a new supported target is 
- 1 · UVE · In generated projects that declare what their tests read, the same narrow change costs N to N s at N,N, N,N and N,N cases (vN-bN-lN-narrow-r
- 1 · UVE · Listing is measured cold and warm (vN-bN-lN-incremental-discovery) on this version, not on the baseline before UVE.
- 1 · UVE · Listing N,N tests and querying their graph is measured (vN-bN-lN-impact-memory); a full verification at that size is not.
- 1 · UVE-P2 · Measured at eNaN (median N ms of N samples on a loaded machine), not at the final candidate. Needs scripts/bench/uve-real-repo.mjs at the re
- 1 · UVE-P2 · Measured at eNaN (N files, N cases, N files not readable), not at the final candidate. Needs scripts/bench/uve-real-repo.mjs at the release 
- 1 · V5-02 · Measured live in vN-bN-lN-delivery: the candidate had a median of N.N s against N.N s for N.N.N, ratio N.N, over the limit of N.N set before
- … 47 lý do khác, 47 mục

### limit — 2 mục, 2 lý do khác nhau

- 1 · UVE · File reads of a computation are not recorded; what a computation depends on is fixed in code.
- 1 · UVE · Measured in docs/release/evidence/vN-bN-lN-schedule-bench.json: on a busy machine the worker budget holds processor use down (N of N asked w

### unclassified — 212 mục, 150 lý do khác nhau

- 27 · V5-01, V5-02, V5-04, V5-05, V5-06, V5-07, V5-09, V5-10, V5-13, V5-14, V5-15, V5-16 · Batch N kept partial — remaining gap: "…"
- 15 · UVE-P2 · Needs a run on the target platform (every supported target; one step of the same file); the platform-neutral test is tests/trace/bN/lN-platf
- 9 · UVE-P2 · No dated inspection record of the state before Part N with this category exists that a test reads; the trace shows today's open rows only.
- 5 · V5-04, V5-11, V5-13, V5-16 · Reopened (bN full trace run): the delivery-scope determination now refuses to call a slice final while the ledger has open rows, so the earl
- 4 · UVE-P2 · Nothing shipped starts `uve shadow`, so a new project runs every test until someone opens the gate; needs an owner decision on starting that
- 4 · UVE-P2 · The engine uses uve-worker-protocol.mjs for requests and receipts, but its executeRequest, executeWithPolicy and runProcess still start a ba
- 2 · V5-05, V5-06 · Can only be confirmed after every other VN-N row is closed; some VN-N rows are still partial.
- 2 · UVE-P2 · Needs a run on the target platform (every supported target); the platform-neutral test is tests/trace/bN/lN-platform.test.js.
- 2 · UVE-P2 · Needs the full suite, timed, at the final candidate; this lane may run targeted tests only.
- 2 · UVE-P2 · No caller migration from an older engine to this one was recorded with a parity result; needs that record.
- 1 · UVE · A changed comment still makes dependent tests run; equality is decided on the bytes of the file.
- 1 · UVE · A changed public result is followed like any other change; public contracts are not marked apart from internals.
- 1 · UVE · A failed release phase leads to a new run of all phases; no phase result is carried over.
- 1 · V5-13 · A lookup never names a deleted owner in the lN-lean-mission drive, but no single or paired fault in the index refresh or query (stale rows k
- 1 · UVE · A release needs release:verify and an independent review of the exact candidate, but neither is a security verification with a result of its
- … 135 lý do khác, 135 mục

