# v5 trace — phân loại các mục chưa xong

Sinh bởi `node scripts/release/trace-classify.mjs` từ `docs/release/v5-trace/*.json`; không sửa tay.
Đây là phân loại để lập kế hoạch, KHÔNG phải bằng chứng: không mục nào đổi trạng thái vì file này. Mỗi mục chưa xong được xếp vào đúng một nhóm theo "gap" đã ghi trong ledger.
Độ chính xác: quy tắc đọc chữ trong gap, không đọc code. Kiểm tay 60 mục ngẫu nhiên lúc tạo (5.2.61): khoảng 8% xếp nhóm còn tranh cãi. Gap viết trước một bản sửa có thể đã cũ (ví dụ V5-02 "no native adapter" viết trước adapter của batch 15) — trước khi đóng mục nào phải kiểm lại trên code hiện tại.

Tổng mục chưa xong: **6526** (partial 6521, open 5).

## Nhóm

| Nhóm | Số mục | Ý nghĩa |
|---|---:|---|
| owner | 1277 | Chỉ owner quyết: câu quy trình/ứng xử của agent, tiêu đề, bước báo cáo — không có sản phẩm nào chứng minh được; owner chốt n/a có lý do, hoặc chỉ định bằng chứng chấp nhận |
| report | 287 | Báo cáo / bản ghi bằng chứng: báo cáo cuối tiếng Việt, tiêu chí hoàn thành, hoặc bản ghi "chạy gì, ở đâu, kết quả gì" cho từng câu — sinh được từ ledger + mission journal, owner xác nhận mẫu |
| uve | 665 | UVE/UVE-P2 mới có bằng chứng theo chủ đề — cần test riêng cho từng dòng (kiểm chứng bằng test) |
| test | 1219 | Kiểm chứng được bằng test trong repo — thiếu test khẳng định đúng câu đó |
| live | 1707 | Cần chạy thật: dự án cài thật, registry npm, host Claude Code/Codex/omp, CI nhiều hệ điều hành, hoặc một chu kỳ release thật |
| measure | 959 | Cần đo đạc: hiệu năng, độ trễ, benchmark, eval độc lập — chạy nhiều lần, ghi số thật |
| limit | 330 | Giới hạn kỹ thuật đã biết — cần làm thêm sản phẩm, hoặc owner chấp nhận giới hạn đó |
| unclassified | 82 | Chưa phân loại được từ gap đã ghi — cần đọc tay |

## Theo dòng

| Dòng | owner | report | uve | test | live | measure | limit | unclassified | Tổng |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| UVE | 30 | 0 | 0 | 38 | 107 | 138 | 329 | 6 | 648 |
| UVE-P2 | 0 | 0 | 665 | 2 | 7 | 0 | 0 | 0 | 674 |
| V5-01 | 142 | 10 | 0 | 18 | 40 | 12 | 0 | 7 | 229 |
| V5-02 | 45 | 13 | 0 | 24 | 211 | 34 | 0 | 4 | 331 |
| V5-03 | 53 | 32 | 0 | 56 | 26 | 43 | 0 | 8 | 218 |
| V5-04 | 108 | 19 | 0 | 20 | 28 | 35 | 0 | 6 | 216 |
| V5-05 | 32 | 10 | 0 | 46 | 114 | 0 | 0 | 0 | 202 |
| V5-06 | 42 | 16 | 0 | 75 | 131 | 1 | 0 | 0 | 265 |
| V5-07 | 16 | 14 | 0 | 90 | 70 | 15 | 0 | 11 | 216 |
| V5-08 | 8 | 16 | 0 | 87 | 72 | 19 | 0 | 7 | 209 |
| V5-09 | 21 | 15 | 0 | 139 | 40 | 24 | 0 | 2 | 241 |
| V5-10 | 36 | 0 | 0 | 111 | 53 | 18 | 0 | 1 | 219 |
| V5-11 | 35 | 0 | 0 | 86 | 233 | 0 | 0 | 2 | 356 |
| V5-12 | 73 | 20 | 0 | 11 | 33 | 125 | 0 | 5 | 267 |
| V5-13 | 19 | 0 | 0 | 64 | 34 | 213 | 0 | 5 | 335 |
| V5-14 | 44 | 28 | 0 | 61 | 56 | 32 | 0 | 1 | 222 |
| V5-15 | 49 | 28 | 0 | 74 | 45 | 46 | 0 | 0 | 242 |
| V5-16 | 184 | 28 | 0 | 39 | 28 | 24 | 0 | 7 | 310 |
| V5-17 | 236 | 19 | 0 | 12 | 5 | 13 | 1 | 6 | 292 |
| V5-18 | 34 | 0 | 0 | 57 | 45 | 163 | 0 | 2 | 301 |
| V5-19 | 33 | 0 | 0 | 62 | 237 | 1 | 0 | 0 | 333 |
| V5-20 | 37 | 19 | 0 | 47 | 92 | 3 | 0 | 2 | 200 |

## Lý do lặp lại nhiều nhất trong từng nhóm

Các mục cùng một lý do thường đóng được bằng CÙNG một lần chạy hoặc CÙNG một quyết định của owner.

### owner — 1277 mục, 255 lý do khác nhau

- 165 · V5-17 · Process/hand-off sentence; no product artifact proves it
- 79 · V5-04 · generic process/evidence-hygiene clause; no VN-N-specific test or commit proves this obligation for the subagent scheduler
- 70 · V5-01, V5-03, V5-04, V5-11, V5-13 · process instruction; no product artifact proves it
- 40 · V5-16, V5-17 · Process/conduct instruction to the implementing agent; no product artifact proves it
- 38 · V5-05, V5-06 · Baseline/investigation step "…": an agent action; no repo test or artifact records it
- 35 · V5-10 · heading/process wording; no product artifact or test proves it
- 34 · V5-18, V5-19 · Conduct/intake instruction to the implementing agent; no product artifact or test proves "…"
- 32 · V5-18, V5-19 · Baseline/reproduction step with no stored artifact or test for this sentence: "…"
- 32 · V5-05, V5-06 · Process/conduct sentence "…": no product artifact or test proves it
- 24 · V5-16, V5-17 · Section heading
- 23 · V5-12 · process instruction; no product artifact proves it (agent conduct for this VN-N run)
- 20 · UVE · baseline only in the Sol plan; no repo-shipped audit artifact
- 19 · V5-01 · process instruction; no product artifact proves it; baseline/process step with no product artifact proving it for VN-N
- 17 · V5-03 · process instruction; no product artifact proves it for this row
- 16 · V5-20 · process instruction; no product artifact proves it (row-level orchestration/scope directive).
- … 240 lý do khác, 633 mục

### report — 287 mục, 156 lý do khác nhau

- 26 · V5-05, V5-06 · Final-report step "…": process/report item, no product artifact proves it
- 18 · V5-12 · needs final Vietnamese report with current measured evidence per workstream on the integrated candidate; not produced
- 17 · V5-04 · final VN-N report/DoD not produced; evidence for this item is partial and not linked in a Vietnamese owner summary
- 17 · V5-17 · Final-report/done-criteria instruction (Vietnamese summary, evidence listing); VN-N closure is open
- 13 · V5-16 · Final-report/done-criteria instruction (Vietnamese summary, evidence listing); not a product behavior and VN-N closure is open (TN)
- 12 · V5-16 · Process/report/hand-off sentence about integrated native delivery (incl. Vietnamese report); no product artifact proves it
- 11 · V5-02 · report: no VN-N Vietnamese final report with per-case current evidence exists
- 9 · V5-01 · process instruction; no product artifact proves it; final-report/DoD item with no recorded artifact for VN-N
- 8 · V5-20 · No VN-N definition-of-done Vietnamese report linked to AN-AN/AN/AN-AN evidence.
- 5 · V5-20 · No matched final Vietnamese reports compared against a ledger (AN).
- 4 · V5-20 · Final Vietnamese report rendering is only an injected instruction; no report-from-proof test.
- 3 · V5-03 · no specific test or commit demonstrates this requirement (Definition of done and Vietnamese report); only theme-level coverage
- 1 · V5-02 · acceptance matrix row is theme-level; no per-case link of AN/AN/AN/AN/AN/AN-AN to VN-N evidence
- 1 · V5-09 · agent step (add regression proof); regression tests exist but nothing proves the step was done for each gap
- 1 · V5-09 · agent step (capture representative failure); no product artifact proves it
- … 141 lý do khác, 141 mục

### uve — 665 mục, 1 lý do khác nhau

- 665 · UVE-P2 · Theme-level UVE coverage only; no line-specific proof recorded for this entry.

### test — 1219 mục, 733 lý do khác nhau

- 110 · V5-05, V5-06 · No test shows this sentence: "…"; needs a test of the named behaviour, not found in tests/
- 62 · V5-19 · Implement directive "…": existing vNTelemetry/dispatchSpan/delay tests do not pin this exact behaviour
- 48 · V5-10 · no test proves, as a distinct case: "…"
- 44 · V5-18 · Implement directive "…": no test pins this exact behaviour; related index/safe-patch tests do not cover i
- 20 · UVE · no lean pass over UVE modules; upgrade from N.N.x state not tested in migration-check
- 18 · V5-20 · No owner-steering amendment test for language policy (new VI steering, effective revision).
- 17 · V5-16 · Sentence not directly covered by a specific test; no product artifact proves it
- 16 · V5-13 · No test asserts: "…"; caller/ownership inventory beyond the dead-module audit not proven
- 15 · V5-13 · No test asserts: "…"; baseline/entry-point resolution for the lean pass not proven
- 15 · V5-11 · No test asserts: "…"; ownership classification/preservation beyond fixtures not proven
- 15 · V5-11 · No test asserts: "…"; upgrade graph from real vN predecessor via ukit update to candidate not proven
- 13 · V5-02 · verify native Goal: no native adapter exists to exercise or observe for this clause
- 11 · V5-11 · No test asserts: "…"; delivery audit/final status not proven
- 9 · V5-20 · No inspection of generated Goal/worker/Sol/verification artifacts for English context.
- 9 · V5-20 · No steering-during-active-work verification for new VI content handled once.
- … 718 lý do khác, 797 mục

### live — 1707 mục, 528 lý do khác nhau

- 167 · V5-11 · No test asserts: "…"; live observation on real installed consumer / registry not available
- 134 · V5-19 · Verify step "…": needs a live installed-consumer or real stalled-run observation that no test or artifact
- 122 · V5-05, V5-06 · Needs authentic installed/live observation for "…"; only source or fixture tests exist
- 59 · V5-18, V5-19 · Integrated-journey, delivery or report step "…": needs real installed-consumer/registry/owner-report evid
- 54 · V5-19 · Verify step "…": needs a live installed-consumer or real stalled-run observation that no test or artifact records
- 50 · V5-05, V5-06 · Installed observation on N.N.N (docs/release/evidence/vN-N-N-installed-live-N-N-N.json) did not prove it: independent audit rejected the obs
- 50 · V5-11, V5-13 · No test asserts: "…"; integration/delivery/report step; needs the real release cycle
- 29 · UVE · simulated restart only; no power-loss test; non-darwin unverified
- 24 · V5-05, V5-06 · Integrated journey step "…": release-gate evidence on the exact candidate, no standing test
- 19 · UVE · no contention benefit shown; cgroup/Windows paths injected only
- 19 · V5-16 · Process/delivery/ release-state sentence (npm/Git/registry/consumer); the VN-N slice is part of the open vN integration, no per-slice artifa
- 18 · V5-02 · baseline: no recorded live baseline trace of an ordinary long request and an installed sol-review invocation
- 18 · V5-20 · No recorded matched EN/VI installed run with normalization traces across fan-out/resume; baseline step lacks artifact.
- 17 · V5-05, V5-06 · Installed observation on N.N.N (docs/release/evidence/vN-N-N-installed-live-N-N-N.json) did not prove it: wording demands real/live executio
- 16 · UVE · no testmon evaluation; no non-JS graph; Windows/Linux execution host-limited
- … 513 lý do khác, 911 mục

### measure — 959 mục, 333 lý do khác nhau

- 159 · V5-13 · No test asserts: "…"; live measurement/consumer observation not available
- 153 · V5-18 · Verify step "…": needs a live installed-consumer or measured run that no test or stored artifact records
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
- … 318 lý do khác, 398 mục

### limit — 330 mục, 34 lý do khác nhau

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
- … 19 lý do khác, 20 mục

### unclassified — 82 mục, 79 lý do khác nhau

- 2 · V5-07, V5-08 · No final tests/review/package conditions record at the required level for VN-N
- 2 · V5-07, V5-08 · No identification of canonical source and real user-facing caller recorded for VN-N
- 2 · V5-07, V5-08 · No reusable evidence/decision record for subsequent vN workstreams
- 1 · UVE · Adapters declare isolation.reuseSafe, but the explicit persistentWorkers path in runWithReuseGate checks adapter.reuseArgs without enforcing
- 1 · V5-13 · aN flags test-only modules; no per-removal proof of equivalent superseding coverage
- 1 · V5-04 · AN run via real runner but without independent light work running concurrently
- 1 · V5-17 · aN tests run in disposable installs (guard skips if absent); other mutation tests use tmp dirs
- 1 · V5-16 · AN/AN are memory/update cases; no native packaging update run for native artifact
- 1 · V5-17 · AN/AN/AN/AN coverage is claimed in the acceptance matrix, closure of all is pending
- 1 · V5-13 · aN/deadModules tests prove tooling distinguishes callers; no pre-cleanup crosswalk of real supported usage is asserted
- 1 · V5-11 · approval source is verification + independent APPROVED review (owner grant removed by policy); guard tests cover it but master asks for a re
- 1 · V5-01 · attribution tested for dispatches, not for admission work in flight
- 1 · V5-20 · Bound to shaN + mission only; no binding to requirement revision or allowed scope.
- 1 · V5-07 · Close-check binds requirements to evidence generally; no VN-N outcome record binding each claim to evidence
- 1 · UVE · cold-state shown; no explicit performance-claim guard
- … 64 lý do khác, 64 mục

