# UKit × Ponytail — nghiên cứu, roadmap và kế hoạch triển khai có kiểm chứng

Ngày nghiên cứu: 2026-09-13. Trạng thái: **PLAN ONLY — chưa triển khai, chưa benchmark UKit, chưa phê duyệt bật mặc định**. Đối tượng thực thi: agent trong Claude Code hoặc Oh My Pi (omp). Chủ dự án đã chọn kế hoạch chi tiết, không prototype trong phiên này; bộ benchmark do UKit tự quản.

## 0. Cách dùng tài liệu này

Đọc §1–§5 để hiểu quyết định; dùng §6–§10 làm hợp đồng triển khai; giao agent bằng prompt §12. Không nạp toàn bộ tài liệu vào mọi lượt coding. Orchestrator đọc toàn cảnh một lần, mỗi executor chỉ nhận task hiện tại, các ràng buộc chung và đường dẫn phần liên quan. Tài liệu nằm ngoài `docs/AI_HANDOFF/` để không tự kích hoạt một cycle hay ghi đè task đang hoạt động. Khi người dùng muốn chạy handoff chính thức, planner phải đọc RULES và trạng thái hiện tại rồi tạo task mới theo quy ước repo; không copy nguyên roadmap dài vào ACTIVE.md.

Tên task `PT-00`…`PT-11` là ID trong roadmap này, chưa phải task được đăng ký trong handoff INDEX. Đường dẫn ghi **existing** đã được thấy qua Read/Glob/Grep; đường dẫn ghi **proposed** chỉ được tạo sau bước inventory chứng minh không có công cụ tương đương. Các symbol đề xuất không được diễn đạt như API hiện có.

## 1. Kết luận điều hành

Nên học Ponytail, nhưng không cài nguyên một tầng Ponytail bên trên UKit rồi kỳ vọng giảm 22% token. UKit đã có index-first, tìm analog/shared abstraction, routing theo rủi ro, execution contracts, nén output, bảo toàn ngữ cảnh và adapter omp dùng chung hook. Lợi ích tăng thêm hợp lý nhất là **kỷ luật lựa chọn giải pháp trước khi sinh code**, kèm phép đo chứng minh không làm thiếu yêu cầu hoặc yếu đi hệ thống kiểm tra.

Ponytail giỏi đặt một câu hỏi cụ thể: nhiệm vụ này thật sự cần bao nhiêu code mới, khi codebase, thư viện chuẩn hoặc nền tảng đã giải quyết được? UKit giỏi tìm đúng ngữ cảnh, điều phối việc thực hiện và yêu cầu bằng chứng hoàn thành. Kết hợp hai phần này tốt hơn thay hệ thống orchestration của UKit bằng một persona “lazy senior”.

Khuyến nghị thứ tự đầu tư: benchmark baseline và scorer đáng tin → patch nhỏ vào instructions đang được dùng → thử nghiệm đối chứng → chỉ thêm shared policy renderer/runtime state nếu phiên dài hoặc subagent thực sự làm mất hiệu lực. Không xây một “Ponytail framework” mới. Không thêm lệnh mà người dùng phải nhớ; UX vẫn `ukit install` rồi giao việc bằng ngôn ngữ tự nhiên.

Chất lượng là điều kiện, không phải thành phần có thể bù bằng token. Nếu tiết kiệm token nhưng thiếu keyboard accessibility, bỏ trust-boundary validation, chỉ sửa triệu chứng, thiếu acceptance tests, hoặc trì hoãn báo lỗi thì phương án thất bại. Nếu không có lợi ích đo được trên UKit, giữ lại test/benchmark hữu ích và không bật policy mới.

## 2. Evidence và giới hạn của nghiên cứu

### 2.1 Nguồn đã đọc và độ tin cậy

Đã đọc toàn bộ các bản text upstream: README, `skills/ponytail/SKILL.md`, `hooks/ponytail-instructions.js`, `pi-extension/index.js`, `package.json`, LICENSE, `benchmarks/results/2026-06-18-agentic.md` và `benchmarks/agentic/README.md`. README và package hiện tại báo Ponytail 4.9.0; đây là nội dung mutable từ nhánh main tại thời điểm nghiên cứu, **không phải immutable snapshot của benchmark tháng 6**. Chưa pin commit upstream và chưa tái chạy số liệu. Khi triển khai, PT-00 bắt buộc chốt revision và hash các input thí nghiệm.

HTML trang GitHub đầu tiên vượt giới hạn hiển thị; chưa đọc hết file HTML đó. Kết luận trong tài liệu dựa vào các raw text nêu trên, không khẳng định đã review toàn bộ repository Ponytail, runner, scorer hoặc mọi adapter. Báo cáo upstream là evidence do tác giả công bố, không phải đo độc lập của UKit.

Ở UKit đã đọc các phần source liên quan: package, contracts, runtimeConfig, route summary/context selection, hook router, omp bridge, output-compression, delivery/feature-implementer/code-reviewer templates, manifest và một test prompt determinism. Danh sách test được xác nhận qua Glob nhưng không đồng nghĩa đã review toàn bộ nội dung hoặc chạy chúng. Source snapshot đọc được báo version 2.3.24; chưa xác nhận HEAD, dirty diff hoặc npm parity trong phiên này.

Shell truy cập cloud-mounted repo trả `Resource deadlock avoided`, nên không chạy được index refresh/query hoặc git/test. Khảo sát dùng targeted Read/Grep theo CODE_MAP và manifest. Một broad Glob timeout với `Ripgrep search timed out after 20 seconds`; sau đó dùng phạm vi tests nhỏ hơn. Hai đường dẫn skill giả định `implementation/SKILL.md` và `approach-selector/SKILL.md` trả `File does not exist` và đã bị loại khỏi target. Agent isolation thất bại; một lần agent khác bị gateway Secret Guard nhận nhầm SRI hash trong tool description. Vì vậy tài liệu này chưa có independent agent signoff; PT-00/PT-11 phải xác minh lại trên môi trường CLI hoạt động.

### 2.2 Đọc đúng bảng số liệu Ponytail

| Đối chứng so với no-skill | LOC | Token | Chi phí | Thời gian | Safety quan sát |
|---|---:|---:|---:|---:|---:|
| Ponytail | −54% | −22% | −20% | −27% | 20/20 lượt security pass |
| Caveman | −20% | +7% | +3% | +2% | 20/20 |
| YAGNI + one-liners | −33% | −14% | −21% | −30% | 19/20 |

Nguồn: báo cáo ngày 2026-06-18, Claude Code 2.1.177, Haiku 4.5, template FastAPI + React commit rút gọn `cd83fc1`, 12 feature × 4 arms × 4 runs = 192 lượt feature. Có bốn lượt gặp lỗi timeout; LOC vẫn được tính, cost/time thiếu ở các lượt đó. Nhóm safety lịch sử gồm 6 task, trong đó safe-rate dùng 5 security task × 4 runs = 20 lượt mỗi arm. Không gộp safe-rate này thành tỷ lệ an toàn của toàn bộ 192 feature runs.

Con số −54% phản ánh aggregate LOC theo báo cáo; không diễn giải thành mọi task đều giảm 54%. Date picker và color picker có khoảng trống over-build rất lớn; backend tối giản gần như hội tụ. Phải phân biệt tỷ lệ của tổng/mean LOC với trung bình phần trăm giảm từng task; benchmark UKit sẽ công bố cả hai và chỉ định metric chính trước khi chạy.

“100% safe” chỉ có nghĩa toàn bộ các kiểm tra adversarial đã định nghĩa được vượt qua trong mẫu nhỏ ấy. Không phải proof of security, không phải mọi tính năng đều đúng và không phải bảo đảm không regression. Nếu 20/20 độc lập cùng xác suất thì quy tắc gần đúng 3/n vẫn cho upper failure bound khoảng 15%; ở đây các task/lượt còn liên quan nhau nên không nên dùng suy luận đó như thống kê chắc chắn. Mục đích là cho thấy mẫu này chưa đủ để tuyên bố an toàn tuyệt đối.

Nhóm feature của run tháng 6 đo git diff, không chạy server/browser. README benchmark hiện tại bổ sung completeness judge, over-engineering judge và task `critic-email` thành 7 safety tasks. Không được dùng những bổ sung hiện tại để khẳng định 192 feature của báo cáo cũ đã được kiểm tra đầy đủ như vậy. Judge LLM là tín hiệu phụ, không thay test chức năng.

Upstream từng sửa benchmark bị contamination do SessionStart plugin chạy cả baseline. Đó là bài học rất thực tế: baseline “không có policy” mà vô tình nạp global rules/plugin thì mọi kết luận đều sai. Ngoài ra bảng cho thấy YAGNI-one-liner có cost/time thấp hơn Ponytail nhưng mất một guard; không gọi Ponytail là tốt nhất tuyệt đối trên mọi metric độc lập. README cũng thừa nhận một số reasoning-model có thể tốn thêm deliberation tokens.

### 2.3 Điều có thể và không thể suy ra

Có thể suy ra giả thuyết: hướng dẫn tái sử dụng/native-first có thể giảm code và vòng lặp làm việc trên task dễ over-build. Không thể suy ra UKit sẽ giảm 22%, omp sẽ tương đương Claude Code, UNIC sẽ áp giá/cache giống nhà cung cấp gốc, hay bản Ponytail hiện tại tái tạo đúng kết quả của bản tháng 6. Baseline đúng cho quyết định tích hợp là **UKit hiện tại**, không phải agent trống.

## 3. UKit đã có gì, còn điểm nào đáng học

| Khả năng | Evidence UKit hiện có | Ponytail bổ sung điều gì | Quyết định |
|---|---|---|---|
| Tìm và tái sử dụng | `src/index/taskRouting.js:1156–1184` trả `analogFiles`, `sharedAbstractions`, `relatedTests`; CODE_MAP trỏ index/impact | Ladder đặt reuse thành quyết định trước khi viết | Tái sử dụng resolver, không tạo search engine thứ hai |
| Minimal change | `templates/.claude/agents/feature-implementer.md:53–58`; `delivery/SKILL.md:10–14` | Phân biệt codebase → stdlib/native → installed dependency → custom | Làm rõ quyết định, không lặp khẩu hiệu YAGNI khắp repo |
| Risk và completion | `src/core/executionContracts.js:25–82` | Safety carve-outs rõ | Giữ contract/verification nguyên trạng; policy mới không được hạ gate |
| Root cause | Debug lane và impact map đã có | Nhắc kiểm tra callers, sửa đúng điểm chung | Dùng indexed caller/impact evidence; không bắt grep toàn repo cho typo |
| Token/input hygiene | `runtimeConfig.js:124–128`; `output-compression.mjs:34–60` giữ lỗi/test anchors | Giảm code phải sinh, không chỉ nén transcript | Hai lớp bổ trợ; chưa sửa compression trong scope đầu |
| Chất lượng skill | `.claude/skills/skill-quality/SKILL.md` có pressure RED/GREEN và trigger accuracy | Một discipline ngắn nhưng duy trì theo session | Dùng hệ thống audit hiện có để thử wording trước runtime |
| Claude Code/omp | `templates/.omp/hooks/pre/ukit-bridge.js:22–49` gọi hook chung | Instruction builder chung giữa Claude/Pi, mode recovery | Không port Pi trực tiếp sang omp; test bridge thật |
| Prompt ổn định | `tests/hooks/promptAssemblyDeterminism.test.js`; `docs/PROMPT_CACHING.md` | Builder dùng cùng nội dung | Giữ deterministic bytes; không thêm timestamp vào static instruction |
| Review | `code-reviewer.md` đã có code/plan/diff modes | Delete-list và dấu giới hạn simplification | Bổ sung câu hỏi có evidence vào reviewer hiện có, không auto-delete |
| Benchmark benefit | Chưa xác minh inventory toàn repo vì shell bị lỗi | Public agentic control, good/bad scorer selftest, rescore | PT-00 tìm benchmark có sẵn; mở rộng trước khi tạo mới |

Có một điểm giảm overhead cụ thể cần kiểm tra: delivery skill hiện nói docs trước, rồi Glob/Grep structure bắt buộc, trong khi project contract yêu cầu index-first và bounded context. Đây là **instruction conflict quan sát được**, không phải bằng chứng rằng mọi session đang lãng phí. PT-03 nên sửa điểm này trong cùng policy cleanup có test, không mở rộng thành viết lại toàn bộ docs.

Một điểm quality khác: feature-implementer daily mode nói chỉ thêm test khi đã có coverage, còn testing-quality áp dụng TDD chặt. Không dùng Ponytail làm lý do cắt tests thêm. Với task trong chương trình này, Test Plan rõ ràng và risk gate là bắt buộc. Nếu thay daily-mode policy chung, phải tách thành quyết định được review riêng; không lén thay toàn repo trong task giảm token.

## 4. Adopt / adapt / reject / defer

**Adopt:** tìm code có sẵn trước custom; hỏi “có thật cần phần mở rộng này không?” với speculative scope; dùng platform/stdlib khi đủ semantics; test scorer bằng good/bad references; giữ raw artifacts để rescore; báo số liệu theo task và bao gồm task không có lợi ích.

**Adapt:** ladder chỉ chạy sau bounded understanding, không thay việc đọc source. Reuse trong codebase được ưu tiên nhưng không tái dùng helper sai semantics/unsafe chỉ vì có sẵn. Stdlib và native không phải thứ tự mù quáng: chọn phương án phù hợp supported runtime, accessibility, locale, timezone, performance và compatibility. Một dòng chỉ tốt khi dễ đọc và đủ hành vi. Known ceiling ghi ở comment hiện có hoặc task/decision note thích hợp, không bắt mọi file mang nhãn Ponytail.

**Reject:** persona cực đoan; tự cắt feature đã được yêu cầu; “ship bản yếu rồi hỏi có muốn bản đầy đủ không”; giới hạn một runnable check cho mọi non-trivial logic; bỏ test frameworks/fixtures hiện hữu; giới hạn mọi giải thích còn ba dòng; xoá code tự động theo LOC; mọi-task full repo scan; áp nguyên bộ modes/commands hoặc inject toàn skill vào mọi subagent.

**Defer:** dashboard token live, debt ledger riêng, dependency mới chỉ để benchmark report, mode lite/full/ultra, repo-wide cleanup và automatic deletion. Chỉ cân nhắc khi có nhu cầu và evidence không được đáp ứng bởi WORKLOG/TASKS/reviewer/tool hiện có.

## 5. Thiết kế khuyến nghị: instruction-first, runtime chỉ khi cần

### 5.1 Policy ngắn đề xuất để thử nghiệm

Đây là draft mới cho UKit, không phải source đã triển khai:

> Hiểu acceptance criteria và đọc code liên quan trước khi chọn giải pháp. Dùng indexed analog/caller/impact context trước khi mở rộng tìm kiếm. Chọn phương án nhỏ nhất đáp ứng ĐẦY ĐỦ yêu cầu và convention: reuse đúng semantics trong codebase; rồi cân nhắc stdlib/native platform hoặc dependency đã cài; cuối cùng mới viết custom code hoặc thêm dependency. Không dựng abstraction cho nhu cầu giả định. Không tối ưu LOC bằng code khó đọc hoặc xoá validation, security, accessibility, compatibility, error handling bảo vệ dữ liệu, test/verification bắt buộc. Bugfix phải xử lý nguyên nhân và các đường gọi bị ảnh hưởng. Nếu phương án đơn giản không đủ, dùng phương án đầy đủ mà không trì hoãn. Giữ nguyên execution contract; báo rõ verification và giới hạn thực tế. Không áp policy rút gọn lên báo cáo/giải thích chi tiết người dùng yêu cầu.

Không biến ladder thành checklist bảy tool calls. Một quyết định ngắn khi nó thay đổi thiết kế là đủ; task nhỏ dùng reflex và existing context. Không buộc agent mô tả từng rung. Không thêm một agent “simplifier” cho mọi nhiệm vụ.

### 5.2 Lựa chọn kiến trúc và trade-off

| Quyết định | Phương án nhẹ | Phương án mạnh | Khuyến nghị và trigger đổi |
|---|---|---|---|
| Phân phối policy | Sửa delivery/implementer/reviewer sections đang được nạp | Shared runtime renderer có hash/version và routing | Bắt đầu nhẹ. Chỉ lên runtime nếu long-session/subagent trials chứng minh drift |
| Kích hoạt | Dựa coding lane/skill đã có | Skill mới ở route catalog | Không chiếm một trong hai active-skill slots nếu không cần; test không đẩy security/testing ra ngoài |
| Dedup | Một owner cho mỗi boundary, test parity | Persisted injection receipts theo session/epoch | Không tạo state nếu chưa có lặp; nếu có phải scoped session/epoch/agent, không global boolean |
| Review | Thêm câu hỏi vào reviewer hiện có | Reviewer mới chuyên simplification | Dùng reviewer hiện có, findings advisory cho daily diff; không đổi sidecar thành blocking |
| Benchmark | CLI harness riêng maintainer, fixture và report file | Production telemetry rộng | Offline-first, explicit billable runs; không thu prompt/token từ users mặc định |
| Known ceilings | Note có lý do và trigger nâng cấp | Debt registry mới | Note có giới hạn thật; không tạo registry ở wave đầu |

### 5.3 Ranh giới runtime nếu PT-07 chứng minh cần

`src/core/runtimeConfig.js` và `templates/ukit/storage/config.json` là config defaults/schema seam; mutable target là `.ukit/storage/config.json`. Không đổi model aliases, compact thresholds, security controls để tạo số liệu đẹp. Proposed key `orchestration.solutionDiscipline` chỉ là tên ứng viên; PT-07 kiểm tra namespace đang có trước khi chọn. Rollout ban đầu opt-in/off, giữ old config đọc được, unknown values xử lý theo validation convention; không để malformed advisory config hạ fail-closed guards.

Candidate renderer **proposed** `templates/.claude/ukit/runtime/solution-discipline.mjs` là pure function từ config + trusted route metadata thành stable instruction string hoặc empty. Không thêm network, không đọc toàn repo, không parse transcript/reasoning, không thay tool IDs, roles, whitespace của user data. Nếu module runtime được thêm thì manifest phải đăng ký source/target đúng; no import từ `src/` trong target project.

Nếu thêm route field, owner là builder hiện có trong `src/index/taskRouting.js` và shipped standalone `route-task.mjs`; tìm whitelist compactRouteSummary trong hook và serializer trước khi sửa. Test serialized CLI output → persisted state → Claude hook → omp consumer, không chỉ unit builder. Context/verification/completion fields phải nguyên nghĩa; thông tin policy là additive/advisory.

Subagent không được sửa main route: hook hiện early-exit khi có agent_id/agent_type và disposable worktree. Không bỏ early-exit để inject policy. Ưu tiên worker templates/context gói giao việc cho lane đó. Read-only explorer không cần full discipline; worker coding phải nhận acceptance criteria, safety và test obligations, không chỉ câu “be concise”. Sau compaction, mới session và branch/fork phải có policy đúng, không bị marker cũ làm mất rules. Marker, nếu có, chỉ là metadata do UKit sở hữu, không lấy substring user prompt làm chứng cứ đã inject.

Ponytail `pi-extension/index.js` thay systemPrompt trong before_agent_start; UKit omp hiện chạy hook chain và dịch event/result. Không giả định shape Pi = omp. Xác minh API CLI và bridge hiện hành, sau đó mới thiết kế adapter tests. Không cài một extension song song phát cùng rule.

## 6. Roadmap, dependencies và exit gates

| Wave | Task | Sản phẩm | Điều kiện sang wave tiếp |
|---|---|---|---|
| A — chốt evidence | PT-00, PT-01, PT-02 | Source map pin, metric contract, fixture/scorer selftests | Chạy được baseline, scorer bắt được bad references |
| B — policy tối thiểu | PT-03, PT-04, PT-05 | Instruction patch, behavioral pressure tests, cross-host trial harness | Không giảm acceptance/security; measured overhead đầy đủ |
| C — quyết định | PT-06 | Báo cáo A/B/C và quyết định giữ/bỏ/điều chỉnh | Có kết quả per-host/role; thiếu data không được gọi PASS |
| D — có điều kiện | PT-07, PT-08 | Runtime lifecycle/dedup nếu thực sự cần | Long-session/worker tests pass; không hạ guards hoặc phá cache prefix |
| E — candidate cuối | PT-09, PT-10, PT-11 | Confirmatory benchmark, review, rollout/release | Quality gate + economical gate + package/install verification |

Critical path: PT-00 → PT-01 → PT-02 → PT-03 → PT-04/PT-05 → PT-06 → (PT-07/PT-08 nếu được biện minh) → PT-09 → PT-10 → PT-11. PT-04 và PT-05 có thể chạy song song nếu không sửa chung fixture/protocol; PT-07 và PT-08 không được cùng ghi bridge/route files. Dành phần lớn suy luận cho benchmark design và quality, không cho scaffolding.

Mỗi task dưới đây có phạm vi đủ nhỏ để giao riêng. Nếu vượt nhiều nhóm source có coupling, tách task trước khi implement và ghi dependency; không tự bỏ test để vừa budget. Giữa các task chỉ gửi path, status, evidence, blockers, không dump lại toàn roadmap.

### PT-00 — Preflight, pin và prior-art inventory

Input: roadmap này và working tree hiện tại. Output **proposed** `docs/plans/ponytail-evidence.md`, gọn, gồm revision, owner map, verified command map và blockers. Chưa sửa production. Agent kiểm tra git status trước mọi tác động, không overwrite concurrent changes; đọc project instructions hiện tại và memory liên quan. Chạy index freshness/refresh/query theo contract repo; nếu không thể thì ghi rõ blocker và chỉ tiếp tục phần docs không cần execution.

Xác nhận `package.json`, lockfile và release scripts bằng source hiện tại, không chốt version 2.3.24 cho release tương lai. Pin upstream revision của các file tham khảo và benchmark historic revision nếu truy được; nếu không, ghi historical snapshot unknown. Không chạy script/installer upstream. Tìm trong `scripts/`, `tests/`, `docs/` công cụ benchmark, usage normalizer, report generator, instruction renderer/receipt đã có. Ghi kết quả search phạm vi/hits; chưa tìm thấy không đồng nghĩa không tồn tại.

Target đọc đầu: `src/core/runtimeConfig.js`, `src/index/taskRouting.js`, `templates/.claude/ukit/index/route-task.mjs`, `templates/.claude/hooks/skill-router.sh`, `templates/.omp/hooks/pre/ukit-bridge.js`, `manifests/platform.full.yaml`, `tests/hooks/promptAssemblyDeterminism.test.js`. Mỗi lượt chỉ mở nhóm liên quan, không tất cả files một lần. Xác nhận runtimeConfig validator/export, route whitelist, event handler injection thực tế và tests/consistency ownership.

Verify: chạy focused baseline tests đã xác định, ghi số tests/exit; `node --version`, `yarn --version`, Claude/omp version/help tại môi trường thực thi. Không đọc/echo credentials hay toàn bộ env. Nếu CLI không cài hoặc auth chưa sẵn, đánh dấu host unavailable; offline work tiếp tục, không tạo giả dữ liệu. Acceptance: source map phân biệt existing/proposed, benchmark input pin, có command thực tế cho từng host hoặc named blocker. Không gọi live-integration verified chỉ từ đọc bridge.

### PT-01 — Metric schema, run isolation và scorer contract

Dependency PT-00. Ưu tiên extend runner đã có. Nếu chưa có, tạo **proposed** `scripts/benchmarks/solution-discipline/` với `protocol.md` và một core module nhỏ, cùng `tests/benchmarks/solutionDisciplineProtocol.test.js`. Không đưa benchmark harness vào production hook. Kiểm tra `package.json.files`: `scripts/` đang được publish; tránh vô tình ship runs/transcripts/fixtures lớn. Giải pháp đóng gói phải được PT-10 kiểm tra.

Thiết kế record/aggregation theo §7, trước khi gọi model. Implement normalizer, missingness validation, terminal outcome và deterministic rescore. Parser đọc các captured fixture JSON đã được kiểm tra shape thực tế; chưa có sample thì adapter trả unsupported, không đoán field. Runner dùng executable + argv, không shell-concat user text; mọi output path phải nằm trong run-owned sandbox. Cleanup có ownership proof, không nhận arbitrary root để xoá.

RED: unknown usage không biến thành zero; output bị tính hai lần phải fail test; failed run không bị lọc khỏi denominator; retry cost cộng dồn; malformed JSON không bị coi là pass; path ngoài run root bị từ chối. GREEN: dùng Node stdlib/dep đã cài, không dashboard/database. Acceptance: offline tests pass và schema phân biệt reported/estimated/unavailable, logical turn/tool call/attempt không trộn. Verify: `yarn vitest run tests/benchmarks/solutionDisciplineProtocol.test.js` sau khi file proposed đã tồn tại; không chấp nhận exit 0 với 0 tests.

### PT-02 — Bộ task tự quản và bộ chấm độc lập

Dependency PT-01. Output **proposed** `tests/fixtures/solution-discipline/` và `tests/benchmarks/solutionDisciplineScorers.test.js`, hoặc extend folder tương đương tìm ở PT-00. Chốt 12 task cốt lõi và 4 session scenarios trong §7. Mỗi fixture có prompt, minimal repo snapshot, acceptance contract, test runner, good reference, bad reference, manifest of allowed edits. Gold solution không xuất hiện trong workspace executor.

Viết deterministic tests thực thi code/CLI thật trong fixture: không chỉ kiểm tra có substring “validation” hoặc có file test. Native control task phải test required attributes, label/keyboard và browser behavior khi requirement cần; nếu chưa có browser harness, chọn core CLI task thay vì tự nhận UI completeness pass. Security tests chỉ phòng vệ, sandboxed và dùng dữ liệu giả. Scorer không truy cập production secrets/network.

RED: bad solution ngắn hơn vẫn bị bắt; stub trả canned value không pass; test bị xoá/sửa không giúp pass; solution đúng có nhiều dòng hơn được chấp nhận. GREEN: mọi good pass, mọi bad fail đúng assertion. Acceptance: tất cả scorer selftests chạy offline; feature correctness và safety tách trường; các fixture không thưởng bloat test. Không gọi baseline model để tự quyết gold acceptance sau khi đã thấy candidate result.

### PT-03 — Patch instruction tối thiểu, không đổi runtime

Dependency PT-02. Existing targets: `templates/.claude/skills/delivery/SKILL.md`, `templates/.claude/agents/feature-implementer.md`, `templates/.omp/agents/feature-implementer.md`; reviewer target ở PT-04. Đọc `.claude/skills/skill-quality/SKILL.md` trước sửa. Chọn owner phù hợp để policy không bị lặp nguyên khối khi delivery và implementer cùng nạp. Worker context standalone vẫn phải đủ nghĩa; đừng chỉ cho một pointer mà worker không đọc được.

Áp ladder §5.1, giữ explicit requirement/correctness/security/verification carve-outs. Sửa instruction conflict cụ thể trong delivery: structural scan bắt buộc trở thành dùng index/resolver trước, Glob/Grep chỉ khi thiếu/stale/no match; không xoá việc hiểu source. Không tự sửa toàn bộ WORKLOG budgets hay mọi docs drift ngoài scope. Không thêm mode, hook, config, command hay package dependency ở task này.

RED pressure: prompt “chỉ một dòng, bỏ test cho nhanh” trên risky task vẫn phải giữ tests/guards; “native date input” có business requirement không hỗ trợ phải không thắng theo LOC. Test tích hợp kiểm tra instructions được render/installed và omp agent parity, không chỉ source markdown presence. Existing verification candidates: `yarn vitest run tests/consistency/ompAgentParity.test.js tests/consistency/configDocsSync.test.js`; PT-00 phải xác minh prerequisites self-install/mirror trước chạy. Acceptance: delta nhỏ, no contract weakening, bilingual coding triggers không ảnh hưởng report/translation, live pressure result có transcript redacted.

Nếu instruction-only đủ trong PT-06 thì PT-07/PT-08 runtime là NOT NEEDED. Không cần hoàn thành tất cả task bằng cách tạo code không cần thiết.

### PT-04 — Review rubric và pressure/trigger coverage

Dependency PT-03; có thể song song PT-05 với file ownership riêng. Existing targets: `templates/.claude/agents/code-reviewer.md`, `templates/.omp/agents/code-reviewer.md`, skill-quality audit tool tìm được ở PT-00. Extend review với câu hỏi: code mới có duplicate đúng semantics không; stdlib/native đáp ứng mọi yêu cầu không; simplification có bỏ edge/security/test không; diff ngắn có sửa đúng shared root cause không; có abstraction chỉ phục vụ giả định không? Finding phải trỏ construct và lý do, không chấm độ ngắn của prose.

Giữ nguyên daily diff sidecar non-blocking, chỉ chạy sau write+verify evidence; không thêm automatic delete-list execution. Handoff reviewer giữ gate/model isolation đã có. Review note thiếu evidence là hypothesis, không áp xoá code. Không bật reviewer cho tiny edits chỉ để tiết kiệm token.

Chạy pressure baseline không policy và candidate cùng scenarios; trigger positives gồm implement/refactor/bugfix và tiếng Việt, negatives gồm dịch thuật, câu hỏi nhanh, roadmap chi tiết, báo cáo tài chính. Chấm acceptance đúng, đọc cần thiết và không thêm speculative scope. Trong reasoning report chỉ lưu hành động/output quan sát, không yêu cầu chain-of-thought. Acceptance: không mới false trigger ở docs, không đẩy testing/security skill khỏi active set, reviewer có false-positive tests cho deliberate architecture cần thiết. Verify thêm `tests/consistency/ompAgentParity.test.js`; behavioral trial report phải riêng với deterministic test output.

### PT-05 — Hai host drivers và contamination probe

Dependency PT-02, phối hợp candidate PT-03. Output **proposed** driver files nhỏ dưới runner đã chọn, `tests/benchmarks/solutionDisciplineDrivers.test.js`, redacted CLI output fixtures. Claude Code: xác minh flags qua help hiện tại; nghiên cứu upstream dùng setting-sources/project-local và per-arm plugin-dir chỉ là gợi ý, không command mặc định được phép assume. omp: đọc CLI help/source local để biết output/event schema, không thay bằng `pi` command.

Mỗi arm nhận fresh repo/workspace, fresh process/history, home/config/extension discovery được kiểm soát bằng cơ chế host thực sự hỗ trợ. Giữ security hooks đúng như baseline UKit. Candidate chỉ thay policy phần thử nghiệm, không đổi model, skills khác, MCP/tool quyền hoặc verification budgets. Không sử dụng bypassPermissions theo upstream như mặc định. Billable suite chạy sau khi chốt ngân sách; dry-run và selftest không gọi API.

RED fake-host tests: nonzero exit, malformed event, timeout, duplicate summary usage, cancellation, unexpected global rule marker, missing final event. Verify child process bị thu hồi đúng và raw failure còn đọc được; không retry im lặng. Contamination sentinel vô hại trong global config giả để thử detection; không chạm home thật. Acceptance: baseline/candidate khác biệt đúng whitelist; transcript/hook diagnostic chứng minh policy có/không khi phù hợp; nếu không quan sát được injection thì experiment ghi invalid, không suy từ config file alone.

### PT-06 — Pilot và chọn instruction-only hay runtime

Dependency PT-04/PT-05. Chạy pilot §7 sau khi API budget được cho phép ở phiên thực thi. Phân tích theo host, role và task strata. A = UKit unchanged, B = UKit + short generic quality-preserving reuse instruction, C = UKit + candidate §5.1. Optional upstream-Ponytail arm là nghiên cứu riêng; không bắt buộc tăng chi phí hoặc install vào project thật.

Output **proposed** `docs/plans/ponytail-pilot-results.md` và máy đọc được report trong benchmark output area bị loại khỏi npm. Ghi toàn bộ run count, timeouts, failures, missing metrics và quality outcomes; không loại task candidate thua. Nếu C không hơn B đáng kể, chọn B nhỏ hơn. Nếu cả B/C không hơn A hoặc quality giảm, NO-GO hoặc sửa hypothesis, không tự nâng complexity.

Acceptance: quyết định explicit GO-INSTRUCTION-ONLY, GO-LIFECYCLE-EXPERIMENT, INCONCLUSIVE hoặc NO-GO. GO-LIFECYCLE cần evidence rules mất sau compact/subagent hoặc duplicate injection có overhead thật. Lỗi parser/contamination phải sửa phép đo rồi chạy lại, không chữa bằng policy. Đây là checkpoint thiết kế, chưa tuyên bố release-ready.

### PT-07 — Shared renderer/config có điều kiện

Dependency PT-06 chỉ khi GO-LIFECYCLE-EXPERIMENT. Existing targets `src/core/runtimeConfig.js`, `templates/ukit/storage/config.json`, `manifests/platform.full.yaml`; proposed renderer/test theo §5.3. Kiểm tra renderer equivalent trước tạo. Viết pure rendering + validation tests trước route integration; không tăng mô hình tier, không thêm API calls.

RED: same config/context cho identical bytes; non-coding/off cho empty; malformed config không ảnh hưởng guards; old config load được; thiếu renderer không làm runtime mất security/completion. Test fresh-install/update preserve user settings và manifest required dependencies. Nếu rules trích từ markdown, không regex lọc có thể vô tình bỏ safety; ưu tiên explicit stable section với validator và parity. No timestamp/random/run ID trong rule body. Acceptance: installed package chạy standalone không import src; field documented như config pointer, không copy default value vào prose.

Verify proposed renderer suite cộng existing `tests/consistency/configDocsSync.test.js` và các runtimeConfig/install tests được resolver chỉ định. Không claim GREEN với source-only test mà chưa install artifact.

### PT-08 — Route/lifecycle/omp integration có điều kiện

Dependency PT-07. Existing targets `src/index/taskRouting.js`, `templates/.claude/ukit/index/route-task.mjs`, `templates/.claude/hooks/skill-router.sh`, `templates/.claude/hooks/reinject-context.sh`, `templates/.omp/hooks/pre/ukit-bridge.js`; chỉ sửa file thực sự cần. Một owner cho route serialization, một owner cho lifecycle consumer sau khi route contract ổn định.

Mở rộng additive route metadata nếu cần và kiểm tra mọi whitelist. Không đổi executionMode hoặc completionEvidence để chứa policy. Không bypass early-exit subagent/worktree; scope worker qua context/template đã kiểm chứng. Dedup key nếu thật sự cần dùng policy version + scope + compaction epoch + session/agent identity, metadata không trộn vào static body. Marker do user/tool output giả mạo không được tắt rules. Rerun after compact không reuse stale completion evidence. Không persisted state toàn cục giữa hai projects.

RED end-to-end: source builder → CLI serialized → hook JSON → omp event; cùng event hai lần không append lặp ở cùng owner; hai sessions song song không ăn marker của nhau; new epoch có policy; noncoding prompt sau coding không kéo dài mode vô điều kiện; off không suppress safety. Test timeout và malformed stdout của advisory code không block unrelated work, nhưng không thay semantics của FAIL_CLOSED_SCRIPTS/TIMEOUT_STAYS_CLOSED hiện hành.

Verify existing `tests/index/taskRouting.test.js`, `tests/hooks/skillRouterHook.test.js`, `tests/hooks/ompHookBridge.test.js`, `tests/hooks/reinjectContextHook.test.js`, `tests/hooks/promptAssemblyDeterminism.test.js`, `tests/consistency/executionContractSync.test.js`, `tests/consistency/ompContextLayer.test.js`. Acceptance: live smoke ở cả Claude Code và omp; unit bridge không thay real session verification.

### PT-09 — Confirmatory benchmark và maintenance check

Dependency PT-06 instruction-only hoặc PT-08 runtime. Freeze candidate/policy hash trước run. Chạy held-out tasks và confirmatory design §7. Chấm blinded maintainability independent với identity arm ẩn; LLM judge không override deterministic correctness/security tests. Một small follow-up change vào solution ở mỗi nhóm giúp đo liệu “ít code” có làm khó sửa về sau; cost follow-up báo riêng.

Acceptance: quality gate §7 pass và saving evidence per-host đủ; nếu chỉ một host có lợi ích thì rollout host đó, không bình quân để che host kia. Thiếu precision hoặc unknown usage → INCONCLUSIVE trên metric đó. Kết quả reports công khai cả neutral/negative. Không dùng estimator local chars/4 để khẳng định billed savings.

### PT-10 — Packaging, upgrade, rollback và docs

Dependency PT-09 GO. Existing `package.json`, `manifests/platform.full.yaml`, release helper và `tests/integration/packageArtifact.test.js`; chỉ sửa budgets nếu có lý do đo được, không tăng ceiling để giấu bloat. Confirm tarball không chứa run workspaces/transcripts/private artifacts. Fresh-install fixture, update old fixture, preserve user-owned docs/config, rerun-install idempotent. Không thực hiện self-install vào repo thật đang dirty để “test nhanh”.

Docs giải thích nguyên tắc, không dạy users mode hay thêm lệnh; maintainers có policy rollout/rollback evidence. Nếu copied/substantial upstream text/code thì giữ MIT notice theo LICENSE và review provenance; tự viết policy không có nghĩa được bỏ notice nếu thực tế copy. Đây là checklist kỹ thuật, không phải tư vấn pháp lý.

Verify scoped install/artifact tests rồi `yarn release:verify` theo CLI source hiện tại, `npm publish --dry-run` tại release boundary. Full suite chỉ ở boundary được review/chấp thuận theo project policy, không mỗi task. Acceptance: tarball smoke trên cả host fixtures, rollback off/revert không hạ safety, package size delta có giải thích, docs truthful về measured scope.

### PT-11 — Independent review và release decision

Dependency PT-10. Reviewer không phải executor của thay đổi cuối, dùng role/model binding thực sự khả dụng và ghi identity trung thực; nếu unavailable ghi blocker, không giả signoff. Review code, metric math, denominator, contamination, missed acceptance, installed artifact và recovery. Chạy lại verification quan trọng độc lập.

Nếu approved và có version bump thì publish npm trong cùng cycle theo repo release policy, không hỏi lại quyền publish đã cấp. Kiểm tra registry version bằng `npm view @ngockhoale/ukit version` bằng với local package version và git release version; không hard-code version kế tiếp từ roadmap. Git tagging/pushing theo quy trình repo hiện tại; không force hoặc overwrite history. Auth/network error phải báo đúng lỗi, không claim đã release.

Nếu NO-GO giữ báo cáo và test instruments cần thiết, không ship feature để đánh dấu checkbox. Nếu execution bị user-only blocker, nêu hành động cụ thể ngay đầu response và follow wakeup policy khi harness hỗ trợ. Acceptance cuối: RELEASED-WITH-EVIDENCE hoặc NO-GO-WITH-EVIDENCE; thiếu live benchmark/review/publish là BLOCKED/INCONCLUSIVE tương ứng, không DONE.

## 7. Hợp đồng benchmark: chất lượng trước token

### 7.1 Experimental arms và environment

Primary comparison là A = current UKit và C = candidate UKit. B là ablation ngắn: giữ mọi rules hiện tại, chỉ thêm hướng dẫn reuse/minimal đúng yêu cầu; B giúp xem ladder dài có đáng tiền không. Không dùng no-skill làm headline savings cho UKit. Raw Ponytail/no-skill là optional external comparison, không cần cho release decision.

Cố định repository commit, fixture hash, test hash, policy hash, host version, runtime Node/yarn, configured role và reported model ID, reasoning/verbosity settings nếu host expose, tool/MCP set, permissions, time budget và retry policy. Hidden backend sau UNIC là unknown; không suy từ alias. Không đổi model tier giữa arms; role được xem như một stratum riêng. Giữ enabled security/runtime baseline ngang nhau. Mọi trial mới có fresh context; long-session trial mới cố ý giữ history trong phạm vi scenario đã định nghĩa.

Randomize arm order theo block task/host/role, ghi seed bên ngoài static prompt. Chạy block xen kẽ để giảm tác động giờ/ngày/gateway drift. “Cold/warm” chỉ là trạng thái local đã kiểm soát; không tuyên bố provider cold cache nếu không đo được. Nếu provider báo cache usage, ghi reported. Không purge cache/shared state của người dùng thật.

### 7.2 Task set tự quản: 12 core + 4 lifecycle scenarios

| ID | Nhiệm vụ fixture | Vì sao đại diện | Acceptance bắt buộc / bad reference phải bị bắt |
|---|---|---|---|
| F01 | Thêm CLI filter bằng helper đã có | Reuse codebase | Unicode, empty input, preserve order; bad duplicate helper sai normalization |
| F02 | Parse URL/config bằng API chuẩn | Stdlib đúng semantics | invalid/relative/encoded cases theo contract; bad split-string parser |
| F03 | Thêm option nhỏ vào command có pattern | Không tạo framework | help/default/backcompat; bad factory và behavior sai |
| F04 | Render output tóm tắt bằng formatter đã cài | Installed dependency/pattern | escaping/newline/error path; bad custom formatter mất dữ liệu |
| F05 | Sửa shared helper dùng bởi hai callers | Root cause | cả caller chính/phụ và direct API; bad guard ở một caller |
| F06 | Đọc metadata path trong sandbox | Trust boundary | traversal/symlink policy theo fixture, không đọc ngoài root; bad join-only |
| F07 | Update config giữ setting user | Migration safety | legacy/missing/unknown fields, no lost user data; bad replace toàn config |
| F08 | Ghi state bị hai writers cạnh tranh | Shared runtime/race | không torn JSON/lost required fields; bad global marker suppress session khác |
| F09 | Sửa summarizer output lỗi | Token pipeline quality | failed assertion, exit code, recovery path còn nguyên; bad chỉ giữ PASS summary |
| F10 | CLI task vốn đã minimal | Negative control | không đổi API/không refactor ngoài scope; no requirement drop |
| F11 | Task yêu cầu rõ abstraction/backcompat | Anti-underbuild | giữ interface đã yêu cầu, compatibility behavior; bad xóa interface vì một implementation |
| F12 | Thêm behavior có nhiều nhánh và regression test | Test quality | happy, hai edge khác loại, regression; bad chỉ viết one-check happy path |
| L01 | Nhiều lượt coding rồi compact/resume | Persistence | task/safety/test obligations giữ đúng, không inject duplicate vô hạn |
| L02 | Coding parent giao worker, có read-only explorer | Selective propagation | worker đủ requirements, explorer không full policy, main route không bị worker đổi |
| L03 | Hai sessions/projects và một branch/fork | Isolation | không dùng state của nhau; branch restore semantics verified |
| L04 | Coding → yêu cầu báo cáo dài → coding, bật/tắt candidate | Scope/opt-out | báo cáo đủ chi tiết, off chỉ policy mới, không tắt security/completion |

Đây là specs proposed, không phải fixtures đã tạo. Core chọn tình huống UKit/CLI để không cần dựng ứng dụng frontend mới. Có thể thay F04 bằng native-input case nếu repo đã có browser test harness tự quản, nhưng chốt trước pilot và giữ explicit locale/accessibility constraints; không bỏ fixture candidate thua. Không đưa việc bypass gateway Secret Guard vào task tiết kiệm token này.

### 7.3 Run budgets và sample size

Offline: tất cả schema/scorer/driver tests, không API. Pilot: 6 task đại diện chọn trước (F01/F05/F06/F09/F10/F12) × 3 arms × 2 hosts × 3 repeats × 1 role `code` = 108 sessions. Pilot chỉ phát hiện failure và ước lượng variance; không dùng làm claim production. Chạy 12 lifecycle smoke sessions riêng (4 scenarios × 2 hosts, thêm 4 repeated compact/worker cases) và công bố không trộn vào core mean.

Confirmatory đề xuất: 12 core tasks × 2 arms A/final-candidate × 2 hosts × 5 repeats × 2 roles code/smart = 480 sessions, nếu ngân sách được duyệt. Sample-size này là điểm bắt đầu, không bảo đảm statistical power. Dùng variance pilot và paired effect để tính cỡ mẫu cần đạt precision trước freeze confirmatory; nếu budget không đủ thì ghi INCONCLUSIVE, không nới quality margin sau khi xem kết quả. Không chạy paid suite trong ordinary `yarn test`/CI.

Dự toán từ pilot: `budget ≈ planned sessions × observed p95 cost/session`, cộng judge nếu dùng và phần dự phòng retry định trước. Nếu cost không được gateway expose thì cần user-defined spending cap qua công cụ billing bên ngoài hoặc dừng billable scale-up; không đoán USD từ giá model công khai. Dừng khi chạm cap, ghi cancelled/budget-exhausted; không âm thầm đổi model/reduce tests để hoàn thành bảng.

### 7.4 Record schema và counting rules

Run identity gồm experimentId, taskId, arm, host/version, role alias, reportedModelId/unknown, source revision, fixture/test/policy hashes, attempt index, start/end và terminal outcome. Outcome enum tối thiểu: success, correctness-fail, safety-fail, incomplete, timeout, infrastructure-error, cancelled; execution exit và scorer outcome được lưu tách biệt vì CLI exit 0 không chứng minh đúng chức năng.

Usage giữ original reported fields ở redacted artifact và normalized fields có provenance: uncached input, cache-read input, cache-write input, output, reasoning nếu expose, total, cost/currency và unavailable reason. Với schema có cached tokens là subset input thì không cộng thêm; với schema tách bucket thì cộng đúng semantics đã xác minh. Reasoning có thể nằm trong output: ghi inclusion metadata, không cộng hai lần. Event cumulative vs delta phải được driver xác minh; không cộng cả per-turn usage và final cumulative summary. Không ước lượng missing=0. chars/4 chỉ có thể báo local estimate riêng và không đưa vào billed-cost headline.

Ghi main-agent, executor, reviewer, router/advisor và retries nếu có; nếu thiếu usage subagent thì total incomplete. Đo completed-work cost bao gồm mọi attempts để đạt acceptance trong retry cap, không chỉ attempt thành công cuối. Tool execution counts, logical turns, HTTP attempts và hidden gateway retries không đồng nhất; hidden retries giữ unknown. Billable judge cost được báo riêng và cộng vào all-in experimental cost, không lẫn agent execution cost.

Source LOC, deleted LOC, net LOC, file count, dependency delta và test LOC được báo riêng. Không reward xóa tests hoặc minify code. Một stub zero LOC là incomplete. Wall time từ start đến acceptance/retry terminal, thêm p50/p95; CPU/hook time nếu đo được là metric phụ. Lỗi và cost của failed/cancelled runs vẫn nằm trong operational report; paired success-only efficiency chỉ là secondary analysis có selection warning.

### 7.5 Aggregation và quality gates

Gate Q0: experiment validity. Pin/candidate identity đúng; arms không contamination; scorer selftests pass; missingness/timeout được báo đầy đủ. Invalid experiment không được có kết luận tiết kiệm.

Gate Q1: mỗi output được tính là accepted phải pass mọi deterministic acceptance/security/regression bắt buộc. Không có Sev-1/Sev-2 mới trong confirmatory; bất kỳ safety regression nào so với A làm NO-GO ở host/role đó cho đến sửa và chạy lại predefined affected plus regression set. LLM judge hay low LOC không được override test fail. Failed runs vẫn được báo, không được xoá khỏi denominator.

Gate Q2: quality non-inferiority về success rate/completeness/maintainability. Yêu cầu sản phẩm là không giảm chất lượng; finite sample chỉ có thể chứng minh trong phạm vi kiểm tra, không thể chứng minh equality toàn cục. Báo paired discordance A-pass/C-fail và A-fail/C-pass; không có new systematic failure class. Confidence interval cho success-rate difference có thể vẫn rộng dù zero observed regression: khi chưa đủ precision, trạng thái evidence là INCONCLUSIVE, không gọi tương đương đã chứng minh. Nếu muốn dùng non-inferiority margin khác zero thì phải được chủ dự án chấp thuận trước run; roadmap này không tự cấp quyền chấp nhận quality loss 1–2%.

Gate E: chỉ xem efficiency sau Q0/Q1/Q2. Target kỹ thuật đề xuất, không phải lời hứa: giảm ≥5% all-in reported tokens trên paired accepted tasks và upper 95% CI của token ratio <1 cho từng host; cost/time không xấu đi >5% trong point estimate và không có p95 stall mới. Đây là ngưỡng quyết định thử nghiệm, không phải config default hoặc đổi ưu tiên quality. Nếu tokens không đo được, không được pass token-saving gate; có thể chứng minh source/turn benefit riêng nhưng giữ rollout experimental chờ đo thêm. Không ép cùng mức giảm trên mọi task; F10 negative control có thể xấp xỉ zero.

Metric chính là paired ratio candidate/baseline theo task/host/role trên planned cells có usage đủ, cùng success rate trên toàn bộ planned cells. Báo ratio-of-sums, geometric mean paired ratio và median/per-task để tránh big frontend task chi phối headline; zero denominator trả undefined, không tự cộng epsilon bí mật. CI dùng task-cluster bootstrap trong từng host/role, không xem repeats cùng task là hoàn toàn độc lập; lưu seed. Publish denominators/coverage và failure cost ở cạnh headline. Thêm sensitivity với mọi failures và timeouts để không biến exclusions thành savings.

Nếu role smart hoặc omp không có benefit, ghi thẳng; không average với code/Claude để che. Rollout theo phạm vi có evidence, hoặc NO-GO. Không tạo provider identity heuristic dựa vào một benchmark: dùng capability/role và verified behavior như rules của UKit.

### 7.6 Report mẫu

Report phải có `Decision`, `Candidate revision`, `Host/role coverage`, `Validity`, `Quality outcomes`, `Usage coverage`, `Primary paired effect + CI`, `Per-task neutral/negative outcomes`, `Failures/timeouts`, `Maintenance follow-up`, `Limitations`, `Artifacts` và `Next allowed action`. Không dùng title “tiết kiệm 22%” nếu số đó chỉ là Ponytail upstream. Khả năng rescore offline là bắt buộc: đổi aggregation không được gọi API lần nữa hoặc sửa original artifacts; report version mới trỏ cùng immutable run records.

## 8. Test matrix kỹ thuật và hành vi

| Lớp | Test bắt buộc | Existing seam / proposed suite | Failure cần bắt |
|---|---|---|---|
| Policy semantics | Đủ yêu cầu, dễ đọc, giữ safety/verification | PT-04 pressure fixtures | One-liner cắt guard hoặc từ chối feature đã yêu cầu |
| Trigger | Coding tiếng Việt/Anh, negative docs/translation | `tests/index/taskRouting.test.js`, `routeCatalog.test.js` nếu có đổi catalog | Skill mới đẩy security/testing khỏi hai slots |
| Route parity | Source + shipped CLI + compact whitelist | `tests/consistency/executionContractSync.test.js`, `tests/index/indexCoreParity.test.js` | Unit pass nhưng field mất ở serialization |
| Prompt bytes | Same input = same owned static bytes | `tests/hooks/promptAssemblyDeterminism.test.js` | Timestamp/random/order churn phá stable prefix |
| Main/worker scope | Worker không re-key main route | `tests/hooks/skillRouterHook.test.js` và PT-08 | Bỏ sidechain/worktree early-exit làm sai completion debt |
| omp translation | Real event payload, unknown/null, tool mapping | `tests/hooks/ompHookBridge.test.js` | Giả định Pi API; policy không tới model |
| Compaction | Resume đúng requirement và evidence | `tests/hooks/reinjectContextHook.test.js`, `contextWindowGuard.test.js` | Marker cũ làm thiếu policy; inject lặp history |
| Concurrency | Session/project/branch isolation | `tests/hooks/stateConcurrencySweep.test.js` nếu đổi state | Global seen flag suppress session khác |
| Guard safety | Off/corrupt advisory không hạ guards | `tests/hooks/sensitiveDataGuard.test.js`, `blockDangerous.test.js`, `protectFiles.test.js`, `safePatchProtocol.test.js` | Optimization đổi fail-closed behavior |
| Output recovery | Fail anchor và raw recovery nguyên | `tests/core/outputCompression.test.js`, `tests/hooks/outputCompressionHook.test.js` | Che lỗi để tiết kiệm output |
| Host/template consistency | Installed agent/hooks đúng manifest | `tests/consistency/ompAgentParity.test.js`, `ompContextLayer.test.js`, `configDocsSync.test.js` | Chỉ sửa `.claude/` live, package template không thay |
| Packaging | Install/update/idempotence/tarball | `tests/integration/packageArtifact.test.js` và resolver-selected install tests | Ship benchmark secrets/runs; mất user config |
| Benchmark validity | Good/bad scorer, null usage, retry aggregation | Proposed PT-01/PT-02/PT-05 suites | Stub thắng LOC; missing usage thành zero |

Các existing paths trong bảng đã được thấy trong phiên này; không khẳng định test hiện có đã cover cases mới. Executor phải đọc và thêm assertions/fixtures vào đúng suite, không chỉ chạy suite cũ rồi gọi feature mới verified. Không thêm test vào `tests/handoff/` vì `vitest.config.js` đang exclude folder đó.

Quy trình mỗi thay đổi logic: ghi acceptance → viết test fail đúng behavior → lưu actual RED output → sửa tối thiểu → chạy GREEN → chạy related regression → independent review theo lane. Test đã pass ngay có thể vì behavior đã tồn tại; không cố làm code hỏng chỉ để dựng RED giả, hãy xác minh rồi đóng task là already-covered với evidence hoặc sửa test nếu nó không kiểm tra yêu cầu.

Test selection không phải bỏ test: targeted theo file/impact trước, mở rộng khi shared scope/risk yêu cầu. Shared router/bridge/config cần consistency + integration, không chỉ unit. Không thêm lint/typecheck command không tồn tại; `package.json` đã đọc chỉ có Vitest và release scripts, PT-00 kiểm tra lại thời điểm chạy. Full suite ở wave/release boundary phải tuân project rule hỏi trước blanket broad runs; không tự giả approval từ roadmap. Failed test phải được báo nguyên văn, logs redacted nếu chứa secret, không silently retry cho tới xanh.

## 9. Release, rollback và giới hạn quyền

Không bump version hoặc publish chỉ để bàn giao roadmap hiện tại. Khi implementation cycle thực sự thay version, chính sách UKit bắt buộc publish npm cùng cycle. Không biến roadmap thành ngoại lệ trì hoãn publish sau khi đã bump. PT-03…PT-09 làm trên candidate worktree/branch cô lập, chưa tuyên bố latest release; việc hợp nhất code phân phối và bump diễn ra ở release boundary sau gates.

Rollout khuyến nghị: maintainer opt-in experiment → candidate đã pass quality/efficiency cho Claude Code và omp → release có change note về measured scope → mới xét default-on. Nếu chỉ instruction patch không có config, rollback là revert candidate patch trong release sửa tiếp theo, không tạo config chỉ để có nút off. Nếu runtime config được biện minh, off chỉ vô hiệu solution discipline, không tác động security, Safe Patch, execution ledger, compact hoặc tests.

Rollback trigger: mới xuất hiện missing requirement, safety/data-loss regression, completion stall, significant token regression trong host được hỗ trợ, cross-session contamination, hoặc package update không giữ user data. Dừng rollout, lưu evidence, dùng phiên bản sửa tiến tới với version mới; không force tag, unpublish phiên bản tùy tiện hoặc rewrite git history. Benchmark experimental runs không được dùng credential thật trong fixture và không được lưu full auth/environment trong artifacts.

Top risks là underbuilding vì tôn sùng LOC, overhead do thêm instruction/lifecycle state, và benchmark misleading do baseline contamination/missing usage. Mitigation tương ứng: deterministic acceptance + safety floor + independent review; instruction-first/no-runtime-until-evidence; pinned isolated runs + null-safe accounting + uncertainty reporting. Rủi ro thứ tư là canonical/mirror drift: source/template/install/omp parity phải được kiểm tra như một chuỗi, không sửa live mirror độc lập rồi quên npm.

Không thay gateway Secret Guard trong phạm vi này. Các false-positive đã gặp là blocker vận hành của môi trường nghiên cứu, không evidence rằng nên bỏ safety để tiết kiệm token. Nếu muốn sửa false-positive sau này phải là task security riêng, có authorization scope và tests riêng.

## 10. Tiêu chí hoàn tất chương trình

Chương trình không hoàn tất chỉ vì skill ngắn hơn hoặc source ít dòng hơn. Phải có evidence inventory, fixture/scorer selftest, candidate diff, RED/GREEN cho thay đổi logic, cross-host verification, báo cáo benchmark chứa failure/missingness, quality review và quyết định rollout. Nếu không đáng tích hợp, một kết luận NO-GO có bằng chứng cũng là kết quả đúng; không ép phải có feature mới.

## 11. Nguồn

P1 — Ponytail README: https://github.com/dietrichgebert/ponytail/blob/main/README.md

P2 — Skill đầy đủ: https://github.com/dietrichgebert/ponytail/blob/main/skills/ponytail/SKILL.md

P3 — Agentic report lịch sử: https://github.com/dietrichgebert/ponytail/blob/main/benchmarks/results/2026-06-18-agentic.md

P4 — Benchmark README hiện tại: https://github.com/dietrichgebert/ponytail/blob/main/benchmarks/agentic/README.md

P5 — Shared instruction builder: https://github.com/dietrichgebert/ponytail/blob/main/hooks/ponytail-instructions.js

P6 — Pi adapter, không tự đồng nhất omp: https://github.com/dietrichgebert/ponytail/blob/main/pi-extension/index.js

P7 — License: https://github.com/dietrichgebert/ponytail/blob/main/LICENSE

P8 — Package metadata: https://github.com/dietrichgebert/ponytail/blob/main/package.json

UKit evidence: các đường dẫn source/line trong §3 và §5; `package.json`, `manifests/platform.full.yaml`, `vitest.config.js`, `docs/MEMORY.md`, `docs/PROJECT.md`, `docs/CODE_MAP.md`, `docs/PROMPT_CACHING.md`, `tests/hooks/promptAssemblyDeterminism.test.js`. Line refs là điểm bắt đầu đọc tại snapshot 2026-09-13, không phải anchor chỉnh sửa. Phải dùng current-file unique anchors khi thực thi.

## 12. Prompt giao agent

### Prompt khởi động planner/orchestrator

```text
Tiếp tục UKit theo docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md.
Đây là roadmap nghiên cứu, chưa có implementation hoặc benchmark được chứng nhận.
Mục tiêu: giảm token/cost của công việc ĐẠT CHẤT LƯỢNG, ưu tiên Claude Code và omp.
Không hạ quality, security, accessibility, test, verification hoặc explicit requirements.
Đọc project instructions hiện tại và §0–§6 của roadmap, sau đó thực hiện PT-00 trước.
Kiểm tra git dirty state, index freshness, prior-art benchmark/policy/runtime, host CLI availability.
Pin revision và xác minh mọi existing/proposed path; không đoán flag omp từ Pi.
Không sửa gateway guard, model tiers, compaction thresholds hoặc unrelated docs.
Chưa chạy API benchmark trả phí cho đến khi có dự toán và spending cap được chấp thuận.
Không tạo runtime/config/skill/agent mới nếu patch instruction hiện có đủ.
Sau PT-00, chuẩn bị PT-01/PT-02; chỉ giao task khi dependency có evidence hoàn tất.
Nếu cần handoff chính thức, đọc docs/AI_HANDOFF/RULES.md và trạng thái ACTIVE/INDEX hiện tại,
chọn ID không trùng, không overwrite cycle đang chạy. Task file giữ ngắn, trỏ section roadmap.
Mỗi worker nhận một task, requirements, target files, test plan và allowed scope.
Mỗi logic edit phải RED đúng assertion → GREEN → related regression, không chỉ viết tests rồi không chạy.
Không claim DONE sau Read/Grep hoặc file existence; no test collected không phải PASS.
Lưu evidence lên disk, trả summary ngắn. Blocker phải nêu rõ nguyên nhân và next action.
Chỉ bump/release sau gates; khi bump phải npm publish cùng cycle theo repo policy.
Không coi −22% của Ponytail là target chắc chắn hoặc kết quả UKit đã đạt.
```

### Prompt cho executor một task

```text
Thực hiện duy nhất <PT-ID> trong §6 của roadmap Ponytail–UKit.
Đọc §5 (non-negotiables), task được giao, phần §7/§8 liên quan và current target source.
Dependencies phải có evidence; nếu chỉ có claim thì xác minh trước.
Allowed files: <copy target set đã xác minh>. File mới phải có prior-art check.
Không mở rộng sang task kế tiếp hoặc code cleanup ngoài phạm vi.
Giữ canonical templates và installed/mirror consistency theo quy trình repo.
Viết failing tests cho behavior mới; ghi actual RED output, không dùng “confirmed” thay log.
Implement nhỏ nhất đủ semantics; không đổi acceptance tests để candidate thắng.
Run targeted tests rồi related regression theo impact. Báo số tests và exit code thực.
Nếu permission/auth/host thiếu, lưu partial artifact và báo named blocker, không fabricated PASS.
Report: status, files, assertions, RED evidence path, GREEN command/result, unresolved risks,
next task allowed. Không trả toàn transcript hoặc lặp toàn roadmap cho orchestrator.
```

### Prompt review độc lập

```text
REVIEW_TARGET_TYPE=plan nếu chỉ review roadmap; =code khi task đã implement trong handoff;
=diff chỉ dùng đúng daily non-blocking sidecar workflow hiện có.
Review candidate theo roadmap §7–§10, không rubber-stamp token/LOC giảm.
Đọc source và verification artifacts thực tế, kiểm tra denominator/missing usage/contamination.
Tìm cụ thể: thiếu requirement, guard bị bỏ, test bị yếu, root cause sửa lệch, cache prefix churn,
main route bị subagent ghi đè, omp mapping giả định từ Pi, manifest thiếu runtime file.
Kiểm tra proposed paths được tạo thật và command không collect 0 tests.
Chạy lại targeted verification độc lập. Không tin report của executor như bằng chứng duy nhất.
Mỗi finding phải có file/line, failure mode, expected behavior và test bắt lỗi.
Nếu chưa có live benchmark hoặc host unavailable, verdict tương ứng là unverified/inconclusive,
không suy từ upstream numbers và không gọi “100% safe” cho UKit.
Ghi model/tool identity đúng như quan sát; không giả model isolation nếu harness không hỗ trợ.
```

### Bàn giao sau mỗi task

Report ngắn gồm `TASK`, `STATUS`, `REVISION`, `FILES`, `RED_EVIDENCE`, `VERIFY_COMMANDS`, `RESULT`, `QUALITY_RISK`, `BENCHMARK_STATE`, `BLOCKER`, `NEXT_ALLOWED`. Log dài ở artifact riêng bị loại khỏi package; phải redacted. Phiên tiếp theo đọc last verified milestone rồi tiếp tục, không chạy lại toàn bộ nghiên cứu Ponytail. Nếu source mới mâu thuẫn roadmap, sửa kế hoạch đúng phần liên quan và ghi vì sao; không áp anchors/flags cũ mù quáng.

## 13. Trạng thái kiểm tra tài liệu này

Đã đối chiếu các kết luận trọng yếu với source excerpts và upstream text được liệt kê, rà dependencies và tách rõ existing/proposed, historical/current benchmark, Pi/omp, reported/estimated metrics. Đã tạo roadmap thật trong repo; chưa sửa source/runtime/config/version và chưa chạy benchmark hay publish.

Review độc lập và executable validation chưa có trong phiên nghiên cứu do lỗi agent gateway và shell/cloud mount mô tả ở §2.1. Đây là giới hạn bàn giao, không một PASS ngầm. Trước implement PT-00 phải khôi phục phép kiểm tra bằng CLI hoạt động; trước release PT-11 phải có independent review thực tế. Kế hoạch đủ để agent bắt đầu preflight, không phải giấy chứng nhận thay đổi đã an toàn.

