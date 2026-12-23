# v5 trace — phân loại các mục chưa xong

Sinh bởi `node scripts/release/trace-classify.mjs` từ `docs/release/v5-trace/*.json`; không sửa tay.
Đây là phân loại để lập kế hoạch, KHÔNG phải bằng chứng: không mục nào đổi trạng thái vì file này. Mỗi mục chưa xong được xếp vào đúng một nhóm theo "gap" đã ghi trong ledger.
Độ chính xác: quy tắc đọc chữ trong gap, không đọc code. Kiểm tay 60 mục ngẫu nhiên lúc tạo (5.2.61): khoảng 8% xếp nhóm còn tranh cãi. Gap viết trước một bản sửa có thể đã cũ (ví dụ V5-02 "no native adapter" viết trước adapter của batch 15) — trước khi đóng mục nào phải kiểm lại trên code hiện tại.

Tổng mục chưa xong: **3484** (partial 3482, open 2).

## Nhóm

| Nhóm | Số mục | Ý nghĩa |
|---|---:|---|
| owner | 18 | Chỉ owner quyết: câu quy trình/ứng xử của agent, tiêu đề, bước báo cáo — không có sản phẩm nào chứng minh được; owner chốt n/a có lý do, hoặc chỉ định bằng chứng chấp nhận |
| report | 157 | Báo cáo / bản ghi bằng chứng: báo cáo cuối tiếng Việt, tiêu chí hoàn thành, hoặc bản ghi "chạy gì, ở đâu, kết quả gì" cho từng câu — sinh được từ ledger + mission journal, owner xác nhận mẫu |
| uve | 514 | UVE/UVE-P2 mới có bằng chứng theo chủ đề — cần test riêng cho từng dòng (kiểm chứng bằng test) |
| test | 196 | Kiểm chứng được bằng test trong repo — thiếu test khẳng định đúng câu đó |
| live | 1173 | Cần chạy thật: dự án cài thật, registry npm, host Claude Code/Codex/omp, CI nhiều hệ điều hành, hoặc một chu kỳ release thật |
| measure | 338 | Cần đo đạc: hiệu năng, độ trễ, benchmark, eval độc lập — chạy nhiều lần, ghi số thật |
| limit | 329 | Giới hạn kỹ thuật đã biết — cần làm thêm sản phẩm, hoặc owner chấp nhận giới hạn đó |
| unclassified | 759 | Chưa phân loại được từ gap đã ghi — cần đọc tay |

## Theo dòng

| Dòng | owner | report | uve | test | live | measure | limit | unclassified | Tổng |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| UVE | 0 | 20 | 0 | 19 | 107 | 138 | 329 | 15 | 628 |
| UVE-P2 | 1 | 0 | 514 | 2 | 7 | 0 | 0 | 0 | 524 |
| V5-01 | 8 | 4 | 0 | 8 | 45 | 5 | 0 | 52 | 122 |
| V5-02 | 0 | 7 | 0 | 10 | 211 | 10 | 0 | 22 | 260 |
| V5-03 | 4 | 10 | 0 | 18 | 25 | 9 | 0 | 50 | 116 |
| V5-04 | 1 | 10 | 0 | 6 | 31 | 21 | 0 | 62 | 131 |
| V5-05 | 0 | 6 | 0 | 6 | 116 | 2 | 0 | 21 | 151 |
| V5-06 | 0 | 10 | 0 | 19 | 134 | 3 | 0 | 22 | 188 |
| V5-07 | 0 | 3 | 0 | 2 | 12 | 0 | 0 | 14 | 31 |
| V5-08 | 0 | 10 | 0 | 25 | 66 | 13 | 0 | 18 | 132 |
| V5-09 | 0 | 1 | 0 | 4 | 1 | 0 | 0 | 7 | 13 |
| V5-10 | 0 | 1 | 0 | 10 | 15 | 2 | 0 | 22 | 50 |
| V5-11 | 0 | 2 | 0 | 12 | 102 | 6 | 0 | 96 | 218 |
| V5-12 | 2 | 13 | 0 | 18 | 42 | 39 | 0 | 63 | 177 |
| V5-13 | 0 | 2 | 0 | 3 | 40 | 23 | 0 | 68 | 136 |
| V5-14 | 0 | 9 | 0 | 0 | 0 | 0 | 0 | 3 | 12 |
| V5-15 | 0 | 10 | 0 | 12 | 12 | 12 | 0 | 30 | 76 |
| V5-16 | 0 | 17 | 0 | 5 | 18 | 13 | 0 | 35 | 88 |
| V5-17 | 2 | 13 | 0 | 3 | 19 | 19 | 0 | 56 | 112 |
| V5-18 | 0 | 2 | 0 | 6 | 59 | 13 | 0 | 45 | 125 |
| V5-19 | 0 | 2 | 0 | 7 | 110 | 10 | 0 | 57 | 186 |
| V5-20 | 0 | 5 | 0 | 1 | 1 | 0 | 0 | 1 | 8 |

## Lý do lặp lại nhiều nhất trong từng nhóm

Các mục cùng một lý do thường đóng được bằng CÙNG một lần chạy hoặc CÙNG một quyết định của owner.

### owner — 18 mục, 18 lý do khác nhau

- 1 · UVE-P2 · Batch N kept partial: checkAction/snapshot leak detection cannot be wired into the runner honestly: reused batches run in a vitest child, an
- 1 · V5-12 · Strict re-audit (bN) reopened: A second session or process continuing owner-turn and no-progress work from persisted state through the shipp
- 1 · V5-01 · Strict re-audit (bN) reopened: Admit a selected owner master through real intake and show existing policy and STOP limits still bind it.
- 1 · V5-01 · Strict re-audit (bN) reopened: Capture a master through mission intake and prove task persistence plus source refs from the journal.
- 1 · V5-01 · Strict re-audit (bN) reopened: Compare the actual trust/partial-intake change set with its acceptance contract, failing on unrelated files.
- 1 · V5-01 · Strict re-audit (bN) reopened: Drive installed `/ukit:sol-review` command resolution and task intake, asserting the persisted schema they wr
- 1 · V5-03 · Strict re-audit (bN) reopened: Drive route-task.mjs playbook selection beside intake and compare output with what its callers consume: hook 
- 1 · V5-17 · Strict re-audit (bN) reopened: Drive shipped mission/hooks.mjs PreCompact, then SessionStart compact/resume in a fresh process, restoring an
- 1 · V5-17 · Strict re-audit (bN) reopened: Drive the shipped compaction path: mission plan/checkpoint, compact event, then `ukit mission restore` in a f
- 1 · V5-01 · Strict re-audit (bN) reopened: Drive the shipped sol-review preflight/plan command and its recorded task intake on a temp project.
- 1 · V5-01 · Strict re-audit (bN) reopened: Expand a trust/partial-intake change to more callers or authority and show it is reassessed or refused.
- 1 · V5-04 · Strict re-audit (bN) reopened: helpers-laneN.js:N-N: the helper times its own loop against its own child process; no shipped UKit routing or
- 1 · V5-03 · Strict re-audit (bN) reopened: Inspection record listing the intake and playbook cases actually selected and executed, their result scope an
- 1 · V5-01 · Strict re-audit (bN) reopened: One persisted record from a real sol-review round holding candidate fingerprint, host, inputs and terminal re
- 1 · V5-01 · Strict re-audit (bN) reopened: Only unknown-option check uses installed bin; source availability calls functions in-process, no entry-to-own
- … 3 lý do khác, 3 mục

### report — 157 mục, 44 lý do khác nhau

- 62 · UVE, V5-01, V5-03, V5-04, V5-05, V5-06, V5-07, V5-09, V5-10, V5-11, V5-12, V5-13, V5-14, V5-15, V5-16, V5-17, V5-18, V5-19, V5-20 · Batch N re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "…"
- 12 · V5-05, V5-06 · Final-report step "…": process/report item, no product artifact proves it
- 10 · V5-12 · needs final Vietnamese report with current measured evidence per workstream on the integrated candidate; not produced
- 9 · V5-17 · Final-report/done-criteria instruction (Vietnamese summary, evidence listing); VN-N closure is open
- 8 · V5-04 · final VN-N report/DoD not produced; evidence for this item is partial and not linked in a Vietnamese owner summary
- 8 · V5-16 · Final-report/done-criteria instruction (Vietnamese summary, evidence listing); not a product behavior and VN-N closure is open (TN)
- 5 · V5-02 · report: no VN-N Vietnamese final report with per-case current evidence exists
- 3 · V5-20 · No VN-N definition-of-done Vietnamese report linked to AN-AN/AN/AN-AN evidence.
- 3 · V5-01 · process instruction; no product artifact proves it; final-report/DoD item with no recorded artifact for VN-N
- 3 · V5-16 · Process/report/hand-off sentence about integrated native delivery (incl. Vietnamese report); no product artifact proves it
- 1 · V5-02 · acceptance matrix row is theme-level; no per-case link of AN/AN/AN/AN/AN/AN-AN to VN-N evidence
- 1 · V5-17 · AN recorded in acceptance matrix doc only
- 1 · V5-12 · comparator N.N.N named in doc only; no committed evidence artifact for the vN arm
- 1 · V5-03 · final report counts N owner AskUserQuestion prompts in Vietnamese, but for candidate N.N.N; not refreshed for current candidate
- 1 · V5-03 · final report evidence (cNe) is for N.N.N and uses a synthetic host event; no current-candidate concise evidence for this row
- … 29 lý do khác, 29 mục

### uve — 514 mục, 1 lý do khác nhau

- 514 · UVE-P2 · Theme-level UVE coverage only; no line-specific proof recorded for this entry.

### test — 196 mục, 109 lý do khác nhau

- 46 · UVE, V5-01, V5-02, V5-03, V5-08, V5-10, V5-11, V5-12, V5-13, V5-15, V5-17, V5-18 · Batch N re-triage (product, not n/a): no direct test yet — needs "…"
- 25 · V5-05, V5-06 · No test shows this sentence: "…"; needs a test of the named behaviour, not found in tests/
- 7 · V5-19 · Implement directive "…": existing vNTelemetry/dispatchSpan/delay tests do not pin this exact behaviour
- 6 · UVE · no lean pass over UVE modules; upgrade from N.N.x state not tested in migration-check
- 4 · V5-18 · Implement directive "…": no test pins this exact behaviour; related index/safe-patch tests do not cover i
- 3 · V5-08 · Fixture evidence only; no current evidence statement for the report
- 2 · UVE-P2 · File receipts reject skip-only and invalid exits; individual test completeness within a passing file is not established.
- 2 · V5-03 · reviewer downgrade: commit-only or adjacent-classifier evidence; no test proves this requirement directly
- 1 · V5-09 · acceptance-reference instruction (AN,AN,AN,AN-AN,AN,AN); no test maps these cases to this row
- 1 · V5-11 · aN + closure checks cover release proof kinds; no test reconciles all N requirements end to end
- 1 · V5-16 · AN resource pressure not exercised in tests; matrix lists N/N/N worker bench for VN-N only
- 1 · V5-04 · AN runtime selection recorded in fixtures; actual worker output under selected lanes not captured
- 1 · V5-01 · AN-AN links only at theme level in the acceptance matrix
- 1 · V5-08 · AN, AN, AN and AN fixtures exist; AN-AN are not mapped to tests so their covered cases are not linked
- 1 · V5-03 · audit downgrade: Declined rewrite stays out of scope; separation from external effects not exercised.
- … 94 lý do khác, 94 mục

### live — 1173 mục, 467 lý do khác nhau

- 122 · V5-05, V5-06 · Needs authentic installed/live observation for "…"; only source or fixture tests exist
- 53 · V5-18, V5-19 · Integrated-journey, delivery or report step "…": needs real installed-consumer/registry/owner-report evid
- 50 · V5-05, V5-06 · Installed observation on N.N.N (docs/release/evidence/vN-N-N-installed-live-N-N-N.json) did not prove it: independent audit rejected the obs
- 32 · V5-11 · No test asserts: "…"; live observation on real installed consumer / registry not available
- 29 · V5-11, V5-13 · No test asserts: "…"; integration/delivery/report step; needs the real release cycle
- 29 · UVE · simulated restart only; no power-loss test; non-darwin unverified
- 24 · V5-19 · Verify step "…": needs a live installed-consumer or real stalled-run observation that no test or artifact
- 19 · UVE · no contention benefit shown; cgroup/Windows paths injected only
- 17 · V5-05, V5-06 · Installed observation on N.N.N (docs/release/evidence/vN-N-N-installed-live-N-N-N.json) did not prove it: wording demands real/live executio
- 16 · UVE · no testmon evaluation; no non-JS graph; Windows/Linux execution host-limited
- 15 · UVE · only darwin executed
- 15 · V5-12, V5-13, V5-15 · Reopened (bN full trace run): the cited case requires scripts/bench/speed-compare.mjs inside the installed package, but that is a repo-only 
- 14 · V5-05, V5-06 · Integrated journey step "…": release-gate evidence on the exact candidate, no standing test
- 14 · V5-12 · no equal-quality concurrency comparison: n=N/N runs not green, n=N timed out; no installed-path live N-subagent run
- 14 · UVE · no live eval; default off
- … 452 lý do khác, 710 mục

### measure — 338 mục, 208 lý do khác nhau

- 30 · UVE · N requires a live independent eval: not run
- 20 · UVE · only N/N shadow mutations caught by any test; N-mutation harness not run to criteria
- 20 · UVE · shared-core Nk slowdown (N s vs N s) investigated and not reproduced (scale-shared-core-N-N-N.json: full N-N s, selected N-N s); Nk has only
- 20 · UVE · wall-time win not shown on a green run
- 19 · UVE · bench shows cost, not benefit; per-worker CPU not measured
- 18 · UVE · cached reuse was N in the measured gate-open run: tests that reach a child-process or non-literal dynamic-load seed are never cacheable, and
- 6 · V5-02, V5-12 · Reopened (bN full trace run): the measurement in the cited case comes from scripts/bench/speed-compare.mjs, a repo-only bench tool no shippe
- 3 · V5-12 · proof parity across comparisons not verified: no before/after requirement+proof inventory reconciliation with final verifier runs
- 2 · V5-12 · test-suite improvement not proven: no baseline vs candidate measurement of same suite with cost comparison
- 2 · V5-18 · Verify step "…": needs a live installed-consumer or measured run that no test or stored artifact records
- 1 · V5-04 · AN journey combines shared-contract/isolation/heavy; no single journey combining all VN-N workstreams incl. cap/STOP/measurement
- 1 · V5-17 · AN measured recovery latency not recorded; (e) only compares cold/warm
- 1 · V5-19 · audit downgrade: Only post-change span cost measured; no before baseline.
- 1 · UVE · Capability N not complete: measured N-N-N: a leaf edit skipped N/N test files, N s -> N s (-N.N%), both PASS on one host only; N-N partials 
- 1 · V5-18 · Case timings are logged; no cross-checked memory measurements
- … 193 lý do khác, 193 mục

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

### unclassified — 759 mục, 547 lý do khác nhau

- 194 · UVE, V5-01, V5-02, V5-03, V5-04, V5-05, V5-06, V5-07, V5-08, V5-09, V5-10, V5-11, V5-12, V5-13, V5-14, V5-15, V5-16, V5-17, V5-18, V5-19 · Batch N kept partial — remaining gap: "…"
- 6 · V5-10, V5-13, V5-15 · Batch N proof rejected by the independent audit — remaining gap: "…"
- 5 · V5-04, V5-11, V5-13, V5-16 · Reopened (bN full trace run): the delivery-scope determination now refuses to call a slice final while the ledger has open rows, so the earl
- 4 · V5-02, V5-18, V5-19, V5-20 · Strict re-audit (bN) reopened: Name the shipped files implementing VN-N and show those exact files in the verified candidate and in the publ
- 3 · V5-05, V5-06, V5-11 · Strict re-audit (bN) reopened: Real `yarn release:verify` re-run after VN-N integration, after a source change and after an owner steering c
- 2 · V5-01, V5-09 · Batch N kept partial: The product binds one owner STOP to one mission, and all sessions of a root share that mission (existing contract test
- 2 · V5-07, V5-08 · No final tests/review/package conditions record at the required level for VN-N
- 2 · V5-07, V5-08 · No identification of canonical source and real user-facing caller recorded for VN-N
- 2 · V5-11, V5-19 · Strict re-audit (bN) reopened: Compare the same shipped operation before and after under equal conditions.
- 2 · V5-11, V5-19 · Strict re-audit (bN) reopened: Record expectations before a dedicated drive runs.
- 1 · V5-13 · A lookup never names a deleted owner in the lN-lean-mission drive, but no single or paired fault in the index refresh or query (stale rows k
- 1 · V5-13 · aN flags test-only modules; no per-removal proof of equivalent superseding coverage
- 1 · V5-04 · AN run via real runner but without independent light work running concurrently
- 1 · V5-16 · AN/AN are memory/update cases; no native packaging update run for native artifact
- 1 · V5-17 · AN/AN/AN/AN coverage is claimed in the acceptance matrix, closure of all is pending
- … 532 lý do khác, 532 mục

