# v5 trace — phân loại các mục chưa xong

Sinh bởi `node scripts/release/trace-classify.mjs` từ `docs/release/v5-trace/*.json`; không sửa tay.
Đây là phân loại để lập kế hoạch, KHÔNG phải bằng chứng: không mục nào đổi trạng thái vì file này. Mỗi mục chưa xong được xếp vào đúng một nhóm theo "gap" đã ghi trong ledger.
Độ chính xác: quy tắc đọc chữ trong gap, không đọc code. Kiểm tay 60 mục ngẫu nhiên lúc tạo (5.2.61): khoảng 8% xếp nhóm còn tranh cãi. Gap viết trước một bản sửa có thể đã cũ (ví dụ V5-02 "no native adapter" viết trước adapter của batch 15) — trước khi đóng mục nào phải kiểm lại trên code hiện tại.

Tổng mục chưa xong: **1257** (partial 1255, open 2).

## Nhóm

| Nhóm | Số mục | Ý nghĩa |
|---|---:|---|
| owner | 4 | Chỉ owner quyết: câu quy trình/ứng xử của agent, tiêu đề, bước báo cáo — không có sản phẩm nào chứng minh được; owner chốt n/a có lý do, hoặc chỉ định bằng chứng chấp nhận |
| report | 140 | Báo cáo / bản ghi bằng chứng: báo cáo cuối tiếng Việt, tiêu chí hoàn thành, hoặc bản ghi "chạy gì, ở đâu, kết quả gì" cho từng câu — sinh được từ ledger + mission journal, owner xác nhận mẫu |
| uve | 138 | UVE/UVE-P2 mới có bằng chứng theo chủ đề — cần test riêng cho từng dòng (kiểm chứng bằng test) |
| test | 42 | Kiểm chứng được bằng test trong repo — thiếu test khẳng định đúng câu đó |
| live | 258 | Cần chạy thật: dự án cài thật, registry npm, host Claude Code/Codex/omp, CI nhiều hệ điều hành, hoặc một chu kỳ release thật |
| measure | 180 | Cần đo đạc: hiệu năng, độ trễ, benchmark, eval độc lập — chạy nhiều lần, ghi số thật |
| limit | 329 | Giới hạn kỹ thuật đã biết — cần làm thêm sản phẩm, hoặc owner chấp nhận giới hạn đó |
| unclassified | 166 | Chưa phân loại được từ gap đã ghi — cần đọc tay |

## Theo dòng

| Dòng | owner | report | uve | test | live | measure | limit | unclassified | Tổng |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| UVE | 0 | 20 | 0 | 19 | 107 | 138 | 329 | 15 | 628 |
| UVE-P2 | 1 | 0 | 138 | 8 | 16 | 7 | 0 | 52 | 222 |
| V5-01 | 1 | 4 | 0 | 2 | 30 | 5 | 0 | 13 | 55 |
| V5-02 | 0 | 3 | 0 | 0 | 5 | 2 | 0 | 1 | 11 |
| V5-03 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 3 |
| V5-04 | 0 | 8 | 0 | 1 | 11 | 3 | 0 | 10 | 33 |
| V5-05 | 0 | 3 | 0 | 0 | 3 | 0 | 0 | 3 | 9 |
| V5-06 | 0 | 6 | 0 | 0 | 3 | 0 | 0 | 2 | 11 |
| V5-07 | 0 | 1 | 0 | 0 | 4 | 0 | 0 | 6 | 11 |
| V5-08 | 1 | 0 | 0 | 1 | 1 | 0 | 0 | 1 | 4 |
| V5-09 | 0 | 1 | 0 | 2 | 1 | 0 | 0 | 4 | 8 |
| V5-10 | 0 | 1 | 0 | 2 | 2 | 1 | 0 | 3 | 9 |
| V5-11 | 1 | 11 | 0 | 0 | 10 | 0 | 0 | 3 | 25 |
| V5-12 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 3 |
| V5-13 | 0 | 2 | 0 | 1 | 30 | 12 | 0 | 19 | 64 |
| V5-14 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 3 | 11 |
| V5-15 | 0 | 9 | 0 | 5 | 12 | 2 | 0 | 13 | 41 |
| V5-16 | 0 | 12 | 0 | 1 | 8 | 9 | 0 | 14 | 44 |
| V5-17 | 0 | 12 | 0 | 0 | 4 | 0 | 0 | 0 | 16 |
| V5-18 | 0 | 16 | 0 | 0 | 1 | 0 | 0 | 1 | 18 |
| V5-19 | 0 | 18 | 0 | 0 | 4 | 1 | 0 | 2 | 25 |
| V5-20 | 0 | 5 | 0 | 0 | 0 | 0 | 0 | 1 | 6 |

## Lý do lặp lại nhiều nhất trong từng nhóm

Các mục cùng một lý do thường đóng được bằng CÙNG một lần chạy hoặc CÙNG một quyết định của owner.

### owner — 4 mục, 4 lý do khác nhau

- 1 · UVE-P2 · Disk I/O was sampled for every scheduling arm, but the macOS block counters read N in every run, so no usable disk figure exists; needs a Li
- 1 · V5-08 · Heading row without an obligation of its own; na:heading proposed in na-lN.
- 1 · V5-01 · Strict re-audit (bN) reopened: Compare the actual trust/partial-intake change set with its acceptance contract, failing on unrelated files.
- 1 · V5-11 · The Windows path of the registry question is covered with an injected process only. Needs a real run on Windows and Linux.

### report — 140 mục, 33 lý do khác nhau

- 46 · UVE, V5-01, V5-04, V5-07, V5-09, V5-10, V5-13, V5-14, V5-15, V5-16, V5-20 · Batch N re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "…"
- 31 · V5-17, V5-18, V5-19 · Belongs to the final Vietnamese report on the exact released candidate, which does not exist yet. The evidence it can cite is docs/release/e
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

### test — 42 mục, 26 lý do khác nhau

- 11 · UVE, V5-01, V5-13, V5-15 · Batch N re-triage (product, not n/a): no direct test yet — needs "…"
- 6 · UVE · no lean pass over UVE modules; upgrade from N.N.x state not tested in migration-check
- 2 · UVE-P2 · No check covers the whole history of the capability; the lean scan covers what ships now and still names two unused files (uve-worker-protoc
- 1 · V5-04 · config cap resolved; actual host/provider limits and resource bounds not resolved at admission
- 1 · UVE · dead src modules removed; obsolete verification paths not inventoried/removed
- 1 · UVE · entrypoint reuse not separately tested
- 1 · V5-08 · Integration, the release verification and delivery happen on the merged candidate, which does not exist yet; this lane neither pushes nor pu
- 1 · UVE-P2 · No check compares a performance choice against correctness in general; single cases are covered (runner support files, unnamed file reads an
- 1 · UVE-P2 · No check shows that finished work was not overwritten across the whole history of the capability; only the test deletions of this lane were 
- 1 · UVE · no evidence expert commands stay optional
- 1 · V5-09 · no report test carries remaining workstream proof for permission, release, adapters and final acceptance
- 1 · V5-10 · no report test carries the rest of workstream proof
- 1 · V5-15 · no test body demonstrating this behaviour: 'Compare a broader alternative only if already within authorized assessment.'
- 1 · V5-15 · no test body demonstrating this behaviour: 'Include launch, verification, review, and rework cost where applicable.'
- 1 · V5-15 · no test body demonstrating this behaviour: 'Prove intended result delivered with traceable constraints and verified benefit at the actual su
- … 11 lý do khác, 11 mục

### live — 258 mục, 106 lý do khác nhau

- 29 · UVE · simulated restart only; no power-loss test; non-darwin unverified
- 19 · UVE · no contention benefit shown; cgroup/Windows paths injected only
- 16 · UVE · no testmon evaluation; no non-JS graph; Windows/Linux execution host-limited
- 15 · UVE · only darwin executed
- 14 · UVE · no live eval; default off
- 13 · V5-13 · No test asserts: "…"; integration/delivery/report step; needs the real release cycle
- 13 · V5-13, V5-15 · Reopened (bN full trace run): the cited case requires scripts/bench/speed-compare.mjs inside the installed package, but that is a repo-only 
- 10 · UVE · Windows rename/lock semantics unverified
- 8 · V5-01 · no integrated VN-N journey through normal entry points with recorded environment/result
- 7 · UVE-P2 · Instruction about how the work is carried out; no authentic record with a check that reads it exists. Needs the closing record of the whole 
- 7 · V5-01 · needs a real installed /ukit:sol-review run in a disposable consumer on a live host with captured host version; only source-level fixtures e
- 5 · UVE-P2 · Seen live in Codex and omp, which ran `run --changed` unasked; the Claude Code run fixed the defect and tested it without the engine. Needs 
- 3 · V5-02, V5-05, V5-06 · Integration into the release branch, release verification and delivery happen outside this lane. Needs the VN-N files compared byte for byte
- 3 · UVE-P2 · Needs a run on the target platform (windows-latest); the platform-neutral test is tests/trace/bN/lN-platform.test.js.
- 2 · V5-03, V5-12 · Integration, the release verification and delivery happen on the merged candidate, which does not exist yet. The implementation and its inst
- … 91 lý do khác, 94 mục

### measure — 180 mục, 58 lý do khác nhau

- 30 · UVE · N requires a live independent eval: not run
- 20 · UVE · only N/N shadow mutations caught by any test; N-mutation harness not run to criteria
- 20 · UVE · shared-core Nk slowdown (N s vs N s) investigated and not reproduced (scale-shared-core-N-N-N.json: full N-N s, selected N-N s); Nk has only
- 20 · UVE · wall-time win not shown on a green run
- 19 · UVE · bench shows cost, not benefit; per-worker CPU not measured
- 18 · UVE · cached reuse was N in the measured gate-open run: tests that reach a child-process or non-literal dynamic-load seed are never cacheable, and
- 2 · V5-15, V5-16 · The installed index build takes the native path without regard to project size; it is faster on N files and not on N to N short files (vN-bN
- 1 · V5-13 · `ukit mission close-check` now names a decision whose recorded files gained callers, public names or authority, but it does not re-measure: 
- 1 · UVE-P2 · A rule on how to present the targets; the targets LN-LN are not all measured at the final candidate.
- 1 · V5-16 · An enlarged scope is named for reassessment by close-check, but the native decision itself has not been re-evaluated from new measurements a
- 1 · UVE · Capability N not complete: measured N-N-N: a leaf edit skipped N/N test files, N s -> N s (-N.N%), both PASS on one host only; N-N partials 
- 1 · UVE · cold/warm and small/broad change timings measured on one darwin-armN host only (N timing runs); linux/winN not measured
- 1 · UVE · gate is open, but in the measured run no real-suite file was cacheable (child-process/dynamic-load seeds); warm reuse shown on the synthetic
- 1 · V5-16 · Growth of the prebuilt matrix is not seen: decision-scope.mjs compares callers, exported names and authority, and a new supported target is 
- 1 · UVE · handshake/first/warm call medians in one session; no measurement on a fresh uninitialized machine
- … 43 lý do khác, 43 mục

### limit — 329 mục, 33 lý do khác nhau

- 30 · UVE · JS/TS-only graph; dynamic/fixture edges become uncertain
- 30 · UVE · kernel is not the execution controller; warm coordinator rejected by measurement
- 30 · UVE · warm path not sub-linear; typed keys only for files
- 26 · UVE · persistent worker reuse is merged (vN/pworker is an ancestor of HEAD, commit NeNcN) but stays off by default: it needs config persistentWork
- 23 · UVE · protocol JS-side only; native impact has no cancel-ack frame
- 20 · UVE · collection takes N s; no incremental/cached discovery
- 20 · UVE · gate.json OPEN on all N platforms (run N, N comparisons each, N misses); measured N-N-N: a leaf edit skipped N/N test files, N s -> N s (-N.
- 20 · UVE · import graph JS/TS only
- 20 · UVE · no declared network access; no per-action input/env contract beyond the allow-list
- 20 · UVE · no snapshot stress test
- 20 · UVE · post-edit-verify calls selectTestsViaUve (post-edit-verify.mjs selectTestsForEdit), but only on the opt-in --json path, never in the Claude 
- 20 · UVE · Rust kernel is plan authority only; JS test-batches remains the execution controller
- 17 · UVE · ML not adopted; eval label near-circular
- 7 · UVE · gate.json OPEN on all N platforms (run N, N comparisons each, N misses); native impact was the selection authority in the measured run (meas
- 7 · UVE · Worker protocol contract tested in isolation; no production runner invokes uve-worker-protocol.mjs to establish this behavior. Native impact
- … 18 lý do khác, 19 mục

### unclassified — 166 mục, 90 lý do khác nhau

- 41 · UVE, V5-01, V5-02, V5-04, V5-05, V5-06, V5-07, V5-09, V5-10, V5-13, V5-14, V5-15, V5-16 · Batch N kept partial — remaining gap: "…"
- 15 · UVE-P2 · Needs a run on the target platform (every supported target; one step of the same file); the platform-neutral test is tests/trace/bN/lN-platf
- 9 · UVE-P2 · No dated inspection record of the state before Part N with this category exists that a test reads; the trace shows today's open rows only.
- 5 · V5-04, V5-11, V5-13, V5-16 · Reopened (bN full trace run): the delivery-scope determination now refuses to call a slice final while the ledger has open rows, so the earl
- 4 · UVE-P2 · Nothing shipped starts `uve shadow`, so a new project runs every test until someone opens the gate; needs an owner decision on starting that
- 4 · UVE-P2 · uve-worker-protocol.mjs still ships although no shipped code reaches it (only tests import it, and rows LN-LN cite it); needs a decision to 
- 2 · V5-05, V5-06 · Can only be confirmed after every other VN-N row is closed; some VN-N rows are still partial.
- 2 · UVE-P2 · Needs a run on the target platform (every supported target); the platform-neutral test is tests/trace/bN/lN-platform.test.js.
- 2 · UVE-P2 · Needs the full suite, timed, at the final candidate; this lane may run targeted tests only.
- 2 · UVE-P2 · No caller migration from an older engine to this one was recorded with a parity result; needs that record or the removal of uve-worker-proto
- 1 · V5-13 · A lookup never names a deleted owner in the lN-lean-mission drive, but no single or paired fault in the index refresh or query (stale rows k
- 1 · UVE-P2 · A statement of priorities over the whole work; cross-platform use and a full compatibility run are still open (LN-LN, LN).
- 1 · V5-16 · AN/AN are memory/update cases; no native packaging update run for native artifact
- 1 · V5-14 · Batch N kept partial: checkOwnerReport enforces the three Vietnamese sections (done / verified / remaining) but the product has no delivery-
- 1 · V5-09 · Batch N kept partial: The product binds one owner STOP to one mission, and all sessions of a root share that mission (existing contract test
- … 75 lý do khác, 75 mục

