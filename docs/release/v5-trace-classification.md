# v5 trace — phân loại các mục chưa xong

Sinh bởi `node scripts/release/trace-classify.mjs` từ `docs/release/v5-trace/*.json`; không sửa tay.
Đây là phân loại để lập kế hoạch, KHÔNG phải bằng chứng: không mục nào đổi trạng thái vì file này. Mỗi mục chưa xong được xếp vào đúng một nhóm theo "gap" đã ghi trong ledger.
Độ chính xác: quy tắc đọc chữ trong gap, không đọc code. Kiểm tay 60 mục ngẫu nhiên lúc tạo (5.2.61): khoảng 8% xếp nhóm còn tranh cãi. Gap viết trước một bản sửa có thể đã cũ (ví dụ V5-02 "no native adapter" viết trước adapter của batch 15) — trước khi đóng mục nào phải kiểm lại trên code hiện tại.

Tổng mục chưa xong: **5035** (partial 5033, open 2).

## Nhóm

| Nhóm | Số mục | Ý nghĩa |
|---|---:|---|
| owner | 1 | Chỉ owner quyết: câu quy trình/ứng xử của agent, tiêu đề, bước báo cáo — không có sản phẩm nào chứng minh được; owner chốt n/a có lý do, hoặc chỉ định bằng chứng chấp nhận |
| report | 636 | Báo cáo / bản ghi bằng chứng: báo cáo cuối tiếng Việt, tiêu chí hoàn thành, hoặc bản ghi "chạy gì, ở đâu, kết quả gì" cho từng câu — sinh được từ ledger + mission journal, owner xác nhận mẫu |
| uve | 514 | UVE/UVE-P2 mới có bằng chứng theo chủ đề — cần test riêng cho từng dòng (kiểm chứng bằng test) |
| test | 757 | Kiểm chứng được bằng test trong repo — thiếu test khẳng định đúng câu đó |
| live | 1659 | Cần chạy thật: dự án cài thật, registry npm, host Claude Code/Codex/omp, CI nhiều hệ điều hành, hoặc một chu kỳ release thật |
| measure | 803 | Cần đo đạc: hiệu năng, độ trễ, benchmark, eval độc lập — chạy nhiều lần, ghi số thật |
| limit | 329 | Giới hạn kỹ thuật đã biết — cần làm thêm sản phẩm, hoặc owner chấp nhận giới hạn đó |
| unclassified | 336 | Chưa phân loại được từ gap đã ghi — cần đọc tay |

## Theo dòng

| Dòng | owner | report | uve | test | live | measure | limit | unclassified | Tổng |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| UVE | 0 | 20 | 0 | 19 | 107 | 138 | 329 | 15 | 628 |
| UVE-P2 | 1 | 0 | 514 | 2 | 7 | 0 | 0 | 0 | 524 |
| V5-01 | 0 | 68 | 0 | 28 | 39 | 12 | 0 | 15 | 162 |
| V5-02 | 0 | 12 | 0 | 44 | 206 | 33 | 0 | 8 | 303 |
| V5-03 | 0 | 36 | 0 | 32 | 19 | 42 | 0 | 20 | 149 |
| V5-04 | 0 | 59 | 0 | 25 | 25 | 35 | 0 | 16 | 160 |
| V5-05 | 0 | 7 | 0 | 26 | 114 | 0 | 0 | 13 | 160 |
| V5-06 | 0 | 12 | 0 | 39 | 131 | 1 | 0 | 18 | 201 |
| V5-07 | 0 | 12 | 0 | 35 | 64 | 12 | 0 | 25 | 148 |
| V5-08 | 0 | 11 | 0 | 26 | 66 | 15 | 0 | 18 | 136 |
| V5-09 | 0 | 13 | 0 | 54 | 36 | 20 | 0 | 23 | 146 |
| V5-10 | 0 | 7 | 0 | 45 | 47 | 12 | 0 | 26 | 137 |
| V5-11 | 0 | 2 | 0 | 45 | 230 | 0 | 0 | 22 | 299 |
| V5-12 | 0 | 24 | 0 | 42 | 29 | 124 | 0 | 10 | 229 |
| V5-13 | 0 | 2 | 0 | 35 | 37 | 208 | 0 | 19 | 301 |
| V5-14 | 0 | 36 | 0 | 30 | 55 | 25 | 0 | 10 | 156 |
| V5-15 | 0 | 35 | 0 | 39 | 40 | 39 | 0 | 16 | 169 |
| V5-16 | 0 | 131 | 0 | 44 | 28 | 24 | 0 | 12 | 239 |
| V5-17 | 0 | 122 | 0 | 43 | 12 | 10 | 0 | 9 | 196 |
| V5-18 | 0 | 7 | 0 | 30 | 53 | 49 | 0 | 26 | 165 |
| V5-19 | 0 | 4 | 0 | 47 | 227 | 2 | 0 | 3 | 283 |
| V5-20 | 0 | 16 | 0 | 27 | 87 | 2 | 0 | 12 | 144 |

## Lý do lặp lại nhiều nhất trong từng nhóm

Các mục cùng một lý do thường đóng được bằng CÙNG một lần chạy hoặc CÙNG một quyết định của owner.

### owner — 1 mục, 1 lý do khác nhau

- 1 · UVE-P2 · Batch N kept partial: checkAction/snapshot leak detection cannot be wired into the runner honestly: reused batches run in a vitest child, an

### report — 636 mục, 122 lý do khác nhau

- 450 · UVE, V5-01, V5-02, V5-03, V5-04, V5-05, V5-06, V5-07, V5-09, V5-10, V5-11, V5-12, V5-13, V5-14, V5-15, V5-16, V5-17, V5-18, V5-19, V5-20 · Batch N re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "…"
- 12 · V5-05, V5-06 · Final-report step "…": process/report item, no product artifact proves it
- 12 · V5-16 · Process/report/hand-off sentence about integrated native delivery (incl. Vietnamese report); no product artifact proves it
- 10 · V5-12 · needs final Vietnamese report with current measured evidence per workstream on the integrated candidate; not produced
- 9 · V5-17 · Final-report/done-criteria instruction (Vietnamese summary, evidence listing); VN-N closure is open
- 8 · V5-04 · final VN-N report/DoD not produced; evidence for this item is partial and not linked in a Vietnamese owner summary
- 8 · V5-16 · Final-report/done-criteria instruction (Vietnamese summary, evidence listing); not a product behavior and VN-N closure is open (TN)
- 5 · V5-20 · No matched final Vietnamese reports compared against a ledger (AN).
- 5 · V5-02 · report: no VN-N Vietnamese final report with per-case current evidence exists
- 3 · V5-20 · No VN-N definition-of-done Vietnamese report linked to AN-AN/AN/AN-AN evidence.
- 3 · V5-01 · process instruction; no product artifact proves it; final-report/DoD item with no recorded artifact for VN-N
- 1 · V5-02 · acceptance matrix row is theme-level; no per-case link of AN/AN/AN/AN/AN/AN-AN to VN-N evidence
- 1 · V5-09 · agent step (confirm repo/worktree/branch/candidate state); no product artifact proves it
- 1 · V5-09 · agent step (observe a supported caller before consolidation); no artifact proves it
- 1 · V5-09 · agent step; no artifact proves inspecting task/source state before an effectful change
- … 107 lý do khác, 107 mục

### uve — 514 mục, 1 lý do khác nhau

- 514 · UVE-P2 · Theme-level UVE coverage only; no line-specific proof recorded for this entry.

### test — 757 mục, 263 lý do khác nhau

- 255 · UVE, V5-01, V5-02, V5-03, V5-04, V5-05, V5-06, V5-07, V5-08, V5-09, V5-10, V5-11, V5-12, V5-13, V5-15, V5-16, V5-17, V5-18, V5-19, V5-20 · Batch N re-triage (product, not n/a): no direct test yet — needs "…"
- 63 · V5-05, V5-06 · No test shows this sentence: "…"; needs a test of the named behaviour, not found in tests/
- 46 · V5-19 · Implement directive "…": existing vNTelemetry/dispatchSpan/delay tests do not pin this exact behaviour
- 26 · V5-18 · Implement directive "…": no test pins this exact behaviour; related index/safe-patch tests do not cover i
- 20 · V5-10 · no test proves, as a distinct case: "…"
- 13 · V5-02 · verify native Goal: no native adapter exists to exercise or observe for this clause
- 8 · V5-13 · No test asserts: "…"; caller/ownership inventory beyond the dead-module audit not proven
- 8 · V5-11 · No test asserts: "…"; delivery audit/final status not proven
- 8 · V5-11 · No test asserts: "…"; ownership classification/preservation beyond fixtures not proven
- 6 · UVE · no lean pass over UVE modules; upgrade from N.N.x state not tested in migration-check
- 6 · V5-13 · No test asserts: "…"; final lean acceptance not proven
- 6 · V5-13 · No test asserts: "…"; managed retirement via real updater not proven
- 5 · V5-09, V5-10 · scope-minimisation instruction; no test proves it
- 4 · V5-20 · No inspection of generated Goal/worker/Sol/verification artifacts for English context.
- 4 · V5-20 · No owner-steering amendment test for language policy (new VI steering, effective revision).
- … 248 lý do khác, 279 mục

### live — 1659 mục, 534 lý do khác nhau

- 160 · V5-11 · No test asserts: "…"; live observation on real installed consumer / registry not available
- 134 · V5-19 · Verify step "…": needs a live installed-consumer or real stalled-run observation that no test or artifact
- 122 · V5-05, V5-06 · Needs authentic installed/live observation for "…"; only source or fixture tests exist
- 57 · V5-18, V5-19 · Integrated-journey, delivery or report step "…": needs real installed-consumer/registry/owner-report evid
- 50 · V5-05, V5-06 · Installed observation on N.N.N (docs/release/evidence/vN-N-N-installed-live-N-N-N.json) did not prove it: independent audit rejected the obs
- 46 · V5-11, V5-13 · No test asserts: "…"; integration/delivery/report step; needs the real release cycle
- 42 · V5-19 · Verify step "…": needs a live installed-consumer or real stalled-run observation that no test or artifact records
- 29 · UVE · simulated restart only; no power-loss test; non-darwin unverified
- 24 · V5-05, V5-06 · Integrated journey step "…": release-gate evidence on the exact candidate, no standing test
- 19 · UVE · no contention benefit shown; cgroup/Windows paths injected only
- 19 · V5-16 · Process/delivery/ release-state sentence (npm/Git/registry/consumer); the VN-N slice is part of the open vN integration, no per-slice artifa
- 17 · V5-05, V5-06 · Installed observation on N.N.N (docs/release/evidence/vN-N-N-installed-live-N-N-N.json) did not prove it: wording demands real/live executio
- 16 · UVE · no testmon evaluation; no non-JS graph; Windows/Linux execution host-limited
- 15 · V5-11 · No test asserts: "…"; real registry/consumer evidence not proven
- 15 · UVE · only darwin executed
- … 519 lý do khác, 894 mục

### measure — 803 mục, 299 lý do khác nhau

- 154 · V5-13 · No test asserts: "…"; live measurement/consumer observation not available
- 40 · V5-18 · Verify step "…": needs a live installed-consumer or measured run that no test or stored artifact records
- 30 · UVE · N requires a live independent eval: not run
- 20 · V5-13 · No test asserts: "…"; measured performance tradeoffs not proven
- 20 · UVE · only N/N shadow mutations caught by any test; N-mutation harness not run to criteria
- 20 · UVE · shared-core Nk slowdown (N s vs N s) investigated and not reproduced (scale-shared-core-N-N-N.json: full N-N s, selected N-N s); Nk has only
- 20 · UVE · wall-time win not shown on a green run
- 19 · UVE · bench shows cost, not benefit; per-worker CPU not measured
- 19 · V5-04 · N/N/N comparison exists only for test-batches workers (Nbe), not AI subagents; equivalent-workload subagent measurement missing
- 19 · V5-12 · no measured developer feedback comparison (representative edit -> relevant check, cold/warm) for VN-N
- 18 · UVE · cached reuse was N in the measured gate-open run: tests that reach a child-process or non-literal dynamic-load seed are never cacheable, and
- 18 · V5-13 · No test asserts: "…"; measured native replacement not proven
- 17 · V5-12 · native/deterministic improvement not verified: no measured old vs new run with behavior/failure parity on a real workload
- 15 · V5-12 · optimization choice not verified: no comparison of a faster-looking alternative with end-to-end proof and total time
- 14 · V5-02 · generic engineering-practice clause; no measured baseline-vs-candidate run on an installed consumer for this clause
- … 284 lý do khác, 360 mục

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

### unclassified — 336 mục, 72 lý do khác nhau

- 257 · UVE, V5-01, V5-02, V5-03, V5-04, V5-05, V5-06, V5-07, V5-08, V5-09, V5-10, V5-11, V5-12, V5-13, V5-14, V5-15, V5-16, V5-17, V5-18, V5-19, V5-20 · Batch N kept partial — remaining gap: "…"
- 6 · V5-10, V5-13, V5-15 · Batch N proof rejected by the independent audit — remaining gap: "…"
- 2 · V5-01, V5-09 · Batch N kept partial: The product binds one owner STOP to one mission, and all sessions of a root share that mission (existing contract test
- 2 · V5-07, V5-08 · No final tests/review/package conditions record at the required level for VN-N
- 2 · V5-07, V5-08 · No identification of canonical source and real user-facing caller recorded for VN-N
- 1 · V5-13 · aN flags test-only modules; no per-removal proof of equivalent superseding coverage
- 1 · V5-04 · AN run via real runner but without independent light work running concurrently
- 1 · V5-16 · AN/AN are memory/update cases; no native packaging update run for native artifact
- 1 · V5-17 · AN/AN/AN/AN coverage is claimed in the acceptance matrix, closure of all is pending
- 1 · V5-13 · aN/deadModules tests prove tooling distinguishes callers; no pre-cleanup crosswalk of real supported usage is asserted
- 1 · V5-11 · approval source is verification + independent APPROVED review (owner grant removed by policy); guard tests cover it but master asks for a re
- 1 · V5-01 · attribution tested for dispatches, not for admission work in flight
- 1 · V5-01 · Batch N kept partial: Binding half is proven (stored English view keyed by original sha with prompt id, owner session and mission; failed at
- 1 · V5-14 · Batch N kept partial: checkOwnerReport enforces the three Vietnamese sections (done / verified / remaining) but the product has no delivery-
- 1 · V5-20 · Batch N kept partial: Normalization records carry no candidate and the path has no workstream/candidate binding; reuse of the master record 
- … 57 lý do khác, 57 mục

