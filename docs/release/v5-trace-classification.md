# v5 trace — phân loại các mục chưa xong

Sinh bởi `node scripts/release/trace-classify.mjs` từ `docs/release/v5-trace/*.json`; không sửa tay.
Đây là phân loại để lập kế hoạch, KHÔNG phải bằng chứng: không mục nào đổi trạng thái vì file này. Mỗi mục chưa xong được xếp vào đúng một nhóm theo "gap" đã ghi trong ledger.
Độ chính xác: quy tắc đọc chữ trong gap, không đọc code. Kiểm tay 60 mục ngẫu nhiên lúc tạo (5.2.61): khoảng 8% xếp nhóm còn tranh cãi. Gap viết trước một bản sửa có thể đã cũ (ví dụ V5-02 "no native adapter" viết trước adapter của batch 15) — trước khi đóng mục nào phải kiểm lại trên code hiện tại.

Tổng mục chưa xong: **3637** (partial 3635, open 2).

## Nhóm

| Nhóm | Số mục | Ý nghĩa |
|---|---:|---|
| owner | 1 | Chỉ owner quyết: câu quy trình/ứng xử của agent, tiêu đề, bước báo cáo — không có sản phẩm nào chứng minh được; owner chốt n/a có lý do, hoặc chỉ định bằng chứng chấp nhận |
| report | 187 | Báo cáo / bản ghi bằng chứng: báo cáo cuối tiếng Việt, tiêu chí hoàn thành, hoặc bản ghi "chạy gì, ở đâu, kết quả gì" cho từng câu — sinh được từ ledger + mission journal, owner xác nhận mẫu |
| uve | 514 | UVE/UVE-P2 mới có bằng chứng theo chủ đề — cần test riêng cho từng dòng (kiểm chứng bằng test) |
| test | 501 | Kiểm chứng được bằng test trong repo — thiếu test khẳng định đúng câu đó |
| live | 1418 | Cần chạy thật: dự án cài thật, registry npm, host Claude Code/Codex/omp, CI nhiều hệ điều hành, hoặc một chu kỳ release thật |
| measure | 370 | Cần đo đạc: hiệu năng, độ trễ, benchmark, eval độc lập — chạy nhiều lần, ghi số thật |
| limit | 329 | Giới hạn kỹ thuật đã biết — cần làm thêm sản phẩm, hoặc owner chấp nhận giới hạn đó |
| unclassified | 317 | Chưa phân loại được từ gap đã ghi — cần đọc tay |

## Theo dòng

| Dòng | owner | report | uve | test | live | measure | limit | unclassified | Tổng |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| UVE | 0 | 20 | 0 | 19 | 107 | 138 | 329 | 15 | 628 |
| UVE-P2 | 1 | 0 | 514 | 2 | 7 | 0 | 0 | 0 | 524 |
| V5-01 | 0 | 4 | 0 | 28 | 32 | 11 | 0 | 15 | 90 |
| V5-02 | 0 | 7 | 0 | 30 | 202 | 18 | 0 | 6 | 263 |
| V5-03 | 0 | 10 | 0 | 32 | 18 | 35 | 0 | 18 | 113 |
| V5-04 | 0 | 10 | 0 | 25 | 23 | 20 | 0 | 15 | 93 |
| V5-05 | 0 | 6 | 0 | 6 | 109 | 0 | 0 | 12 | 133 |
| V5-06 | 0 | 10 | 0 | 19 | 126 | 1 | 0 | 17 | 173 |
| V5-07 | 0 | 12 | 0 | 21 | 64 | 2 | 0 | 24 | 123 |
| V5-08 | 0 | 10 | 0 | 25 | 65 | 10 | 0 | 16 | 126 |
| V5-09 | 0 | 8 | 0 | 54 | 36 | 15 | 0 | 20 | 133 |
| V5-10 | 0 | 2 | 0 | 18 | 47 | 12 | 0 | 23 | 102 |
| V5-11 | 0 | 1 | 0 | 11 | 122 | 0 | 0 | 20 | 154 |
| V5-12 | 0 | 13 | 0 | 42 | 26 | 54 | 0 | 12 | 147 |
| V5-13 | 0 | 1 | 0 | 4 | 31 | 6 | 0 | 19 | 61 |
| V5-14 | 0 | 10 | 0 | 14 | 53 | 2 | 0 | 10 | 89 |
| V5-15 | 0 | 10 | 0 | 24 | 38 | 1 | 0 | 15 | 88 |
| V5-16 | 0 | 26 | 0 | 44 | 21 | 24 | 0 | 12 | 127 |
| V5-17 | 0 | 12 | 0 | 43 | 12 | 10 | 0 | 8 | 85 |
| V5-18 | 0 | 2 | 0 | 6 | 51 | 7 | 0 | 26 | 92 |
| V5-19 | 0 | 2 | 0 | 7 | 142 | 2 | 0 | 3 | 156 |
| V5-20 | 0 | 11 | 0 | 27 | 86 | 2 | 0 | 11 | 137 |

## Lý do lặp lại nhiều nhất trong từng nhóm

Các mục cùng một lý do thường đóng được bằng CÙNG một lần chạy hoặc CÙNG một quyết định của owner.

### owner — 1 mục, 1 lý do khác nhau

- 1 · UVE-P2 · Batch N kept partial: checkAction/snapshot leak detection cannot be wired into the runner honestly: reused batches run in a vitest child, an

### report — 187 mục, 58 lý do khác nhau

- 65 · UVE, V5-01, V5-03, V5-04, V5-05, V5-06, V5-07, V5-09, V5-10, V5-11, V5-12, V5-13, V5-14, V5-15, V5-16, V5-17, V5-18, V5-19, V5-20 · Batch N re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "…"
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
- … 43 lý do khác, 43 mục

### uve — 514 mục, 1 lý do khác nhau

- 514 · UVE-P2 · Theme-level UVE coverage only; no line-specific proof recorded for this entry.

### test — 501 mục, 197 lý do khác nhau

- 243 · UVE, V5-01, V5-02, V5-03, V5-04, V5-07, V5-08, V5-09, V5-10, V5-11, V5-12, V5-13, V5-15, V5-16, V5-17, V5-18, V5-20 · Batch N re-triage (product, not n/a): no direct test yet — needs "…"
- 25 · V5-05, V5-06 · No test shows this sentence: "…"; needs a test of the named behaviour, not found in tests/
- 7 · V5-19 · Implement directive "…": existing vNTelemetry/dispatchSpan/delay tests do not pin this exact behaviour
- 6 · UVE · no lean pass over UVE modules; upgrade from N.N.x state not tested in migration-check
- 6 · V5-10 · no test proves, as a distinct case: "…"
- 4 · V5-18 · Implement directive "…": no test pins this exact behaviour; related index/safe-patch tests do not cover i
- 4 · V5-20 · No inspection of generated Goal/worker/Sol/verification artifacts for English context.
- 4 · V5-20 · No owner-steering amendment test for language policy (new VI steering, effective revision).
- 4 · V5-09 · scope-minimisation instruction; no test proves it
- 3 · V5-08 · Fixture evidence only; no current evidence statement for the report
- 3 · V5-20 · Propagation to Goal/Playbook/Sol/review in English not proven; only subagent-brief advisory is tested.
- 2 · V5-20 · Durable reuse across sessions/compaction/fan-out not proven beyond per-mission file store.
- 2 · UVE-P2 · File receipts reject skip-only and invalid exits; individual test completeness within a passing file is not established.
- 2 · V5-20 · Generic English fast-path obligation; no direct test beyond capture-level zero-normalization.
- 2 · V5-20 · No failure-injection/recovery test for normalization beyond input rejection.
- … 182 lý do khác, 184 mục

### live — 1418 mục, 516 lý do khác nhau

- 122 · V5-05, V5-06 · Needs authentic installed/live observation for "…"; only source or fixture tests exist
- 92 · V5-11 · No test asserts: "…"; live observation on real installed consumer / registry not available
- 71 · V5-19 · Verify step "…": needs a live installed-consumer or real stalled-run observation that no test or artifact
- 53 · V5-18, V5-19 · Integrated-journey, delivery or report step "…": needs real installed-consumer/registry/owner-report evid
- 50 · V5-05, V5-06 · Installed observation on N.N.N (docs/release/evidence/vN-N-N-installed-live-N-N-N.json) did not prove it: independent audit rejected the obs
- 33 · V5-11, V5-13 · No test asserts: "…"; integration/delivery/report step; needs the real release cycle
- 29 · UVE · simulated restart only; no power-loss test; non-darwin unverified
- 22 · V5-19 · Verify step "…": needs a live installed-consumer or real stalled-run observation that no test or artifact records
- 19 · UVE · no contention benefit shown; cgroup/Windows paths injected only
- 17 · V5-05, V5-06 · Installed observation on N.N.N (docs/release/evidence/vN-N-N-installed-live-N-N-N.json) did not prove it: wording demands real/live executio
- 16 · UVE · no testmon evaluation; no non-JS graph; Windows/Linux execution host-limited
- 15 · UVE · only darwin executed
- 15 · V5-20 · Verification aspect not directly evidenced; no live observation record for language admission.
- 14 · V5-05, V5-06 · Integrated journey step "…": release-gate evidence on the exact candidate, no standing test
- 14 · V5-12 · no equal-quality concurrency comparison: n=N/N runs not green, n=N timed out; no installed-path live N-subagent run
- … 501 lý do khác, 836 mục

### measure — 370 mục, 188 lý do khác nhau

- 30 · UVE · N requires a live independent eval: not run
- 20 · UVE · only N/N shadow mutations caught by any test; N-mutation harness not run to criteria
- 20 · UVE · shared-core Nk slowdown (N s vs N s) investigated and not reproduced (scale-shared-core-N-N-N.json: full N-N s, selected N-N s); Nk has only
- 20 · UVE · wall-time win not shown on a green run
- 19 · UVE · bench shows cost, not benefit; per-worker CPU not measured
- 18 · UVE · cached reuse was N in the measured gate-open run: tests that reach a child-process or non-literal dynamic-load seed are never cacheable, and
- 14 · V5-02 · verify installed efficiency: no AN/AN live installed run with measured delivery time for this clause
- 10 · V5-12 · fewer interactions/duplicates not measured: no before/after count of owner turns and duplicate operations
- 9 · V5-04 · N/N/N comparison exists only for test-batches workers (Nbe), not AI subagents; equivalent-workload subagent measurement missing
- 9 · V5-12 · optimization choice not verified: no comparison of a faster-looking alternative with end-to-end proof and total time
- 6 · V5-12 · repeatability not verified: no re-run on same host/config with recorded inputs reproducing the reported comparison
- 5 · V5-16 · No end-to-end profile (time/memory/repeated work) artifact for the hot paths exists; only matrix prose says hot path is JS I/O
- 4 · V5-13 · No test asserts: "…"; live measurement/consumer observation not available
- 4 · V5-12 · test-suite improvement not proven: no baseline vs candidate measurement of same suite with cost comparison
- 3 · V5-03 · no specific test or commit demonstrates this requirement (Scope and integrated measurement); only theme-level coverage
- … 173 lý do khác, 179 mục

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

### unclassified — 317 mục, 71 lý do khác nhau

- 239 · UVE, V5-01, V5-02, V5-03, V5-04, V5-05, V5-06, V5-07, V5-08, V5-09, V5-10, V5-11, V5-12, V5-13, V5-14, V5-15, V5-16, V5-17, V5-18, V5-19, V5-20 · Batch N kept partial — remaining gap: "…"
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
- … 56 lý do khác, 56 mục

