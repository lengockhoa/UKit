# PLAN — Subagent Orchestrator (queued, chưa active)

## 1. Intent / quyết định đã chốt

Người dùng muốn một orchestrator tạo/giao subagent tiết kiệm token lãng phí nhưng giữ best-quality result, roadmap tên `subagent orchestrator`, file nằm trong `docs/AI_HANDOFF/`, và đủ chi tiết để AI thực hiện đúng, không tự thiết kế lại trên đường đi. Không bật mặc định theo phỏng đoán. Quy tắc chất lượng > bảo toàn chứng cứ > độ tin cậy > token > latency. Mọi thay đổi áp dụng vào owner UKit hiện hữu; không lập router/Stop gate/evidence store thứ hai. ROADMAP.md trong cùng folder giải thích inventory/trade-off; SPEC.md là hợp đồng thực thi, task hiện hành là đơn vị thực hiện.

**Queue safety:** `docs/AI_HANDOFF/RUN.md` đang `Phase: implement` cho C85. Bộ này chưa được đăng ký vào active INDEX, không đổi RUN, ACTIVE, SPEC, PLAN hoặc `tasks/` tại root. Chỉ kích hoạt sau khi C85 hoàn tất và được archive/clear theo `RULES.md`; lúc đó planner re-check HEAD/stages, copy PLAN/SPEC/INDEX và từng task từ gói này vào root `docs/AI_HANDOFF/` (giữ provenance), cấp lại ID nếu trùng, rà `Target Files` và coverage map, ghi RUN cursor của cycle mới. **Không chạy `handoff-fullstack` khi RUN C85 còn sống**; không coi trạng thái `ready` trong gói queued là active. Nếu C85 sửa cùng owner, rebase task vào source mới trước khi executor bắt đầu; không sửa file C85 trong lúc chờ.

## 2. Scope / non-scope

In scope trong cycle đầu: baseline đo được/unknown rõ ràng, runtime contract additive, artifact-backed bounded result envelope, host capability matrix, typed delegation recommendation ở shadow, isolated/curated context có provenance, golden eval và gated rollout proposal. Ngoài cycle đầu: fork thật (chỉ làm khi capability probe chứng minh), model downgrade reasoner, semantic pruning, learned policy, prompt cache provider claim, SQLite metadata DB, unrestricted nested spawn, PB-U16 activate, tự promote Agent VM. Không được thay model main giữa turn; strong orchestrator chỉ là chính sách advisory nếu host không hỗ trợ cấu hình.

## 3. Architecture / ownership / waves

Luồng: user → `taskRouting`+`executionContracts` (deterministic authority) → `unic-decision` optional bounded suggestion → host-native handoff or `agentRuntime` owned runner (stage-gated) → role + task contract/context manifest → journal/artifact/observability → result envelope + referenced originals → reviewer/Stop gate hiện hữu → main synthesis. `decisionRuntime.*` còn shadow; không gọi agent spawn từ model decision. Role v1 chỉ retriever/reasoner/reviewer; extractor/executor specialist dùng profile có sẵn khi chứng minh cần. Phân wave: W0=SO-001 source/capability inventory + benchmark fixture; W1=SO-002 telemetry sau W0; W2=SO-003 handoff contract sau W1; W3=SO-004 host feasibility + SO-005 decision shadow có thể làm song song sau W2 nếu không chạm file chung; W4=SO-006 context selection sau W3; W5=SO-007 golden quality gates và rollout verdict. Một task thất bại không nới gate; giữ status blocked, các task độc lập vẫn tiếp tục theo RULES.

## 4. Test Plan tổng

TDD: mỗi task ghi RED output thực trước code, chạy GREEN đúng surface và reviewer model khác executor rerun lệnh. Corpus gồm trivial local, bounded retrieval, multi-file root cause, reviewer seeded defect, missing user constraint, deep continuation, secret/evidence ref, auth-rejected/timeout, host missing capability, EN/VI. Baseline arms freeze trước khi policy active: A current handoff, B single-strong, C orchestration without pruning, D từng tối ưu riêng. Chấm quality theo task class (correctness, completeness, evidence, critical regressions, rework), không gộp token tiết kiệm làm điểm thay thế. Usage/cost unknown giữ unknown; chars/4 `ESTIMATED`.

## 5. Verification commands và gates

Per-task lệnh ở task file; tại mỗi wave boundary chạy `yarn test` và `yarn test:handoff` (test script handoff tự install, cần kiểm soát repo diff), `yarn docs:render:check` nếu đụng instructions, `git diff --check`; `yarn test:artifact` nếu sửa shipped artifact/integrity. `package.json` không định nghĩa `lint` hay `typecheck`: ghi N/A, không bịa lệnh. Feature mới dùng existing stage off→shadow→canary→default và source/template parity tests. Promotion `decisionRuntime` bị khóa bởi `promotion.js` và P6 BL-031, không coi SO-007 report là giấy phép thay flag. Chỉ canary khi có real host E2E, provenance đầy đủ và non-inferiority per class; bất kỳ critical failure → NO-GO/rollback.

## 6. Acceptance / stop predicate

Task files SO-001..007 có target, 3 test cases khác loại, concrete test path, test/lệnh, interface và deps. Source changes có test RED→GREEN, fresh reviewer, all tasks approved/done, no dirty diff, evidence/corpus frozen, final verdict GO/NO-GO ghi rõ. Nếu API host không có thật thì mark unsupported và skip feature đó có test/manifest, không giả vờ đã triển khai. Không chạy một chương trình 12 sprint trong một cycle: SO-008 adaptive budgets/model routing và SO-009 experiments là backlog riêng, chỉ mở theo dữ liệu SO-007. Chỉ marker `HANDOFF FULLSTACK COMPLETE` khi toàn bộ task của cycle active và docs/archive done theo RULES; plan queued không tự làm Stop gate sống.

## Planner Self-Audit

Đã tách queued package khỏi active C85; các quyết định chất lượng, fallback, host-limit và thứ tự thực hiện đều chốt. Tại activation bắt buộc xác thực git HEAD và `.cache/index/tests-map.json` trước khi đổi task từ queued sang root; task thiếu mapping chính xác được cập nhật trong phase plan, không để executor tự đoán. Không coi proposed interface là API đang có.
