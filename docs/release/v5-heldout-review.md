# Held-out route labels — owner review (V5-03/14)
 
Each line: a sample prompt and the label it should get (lane / playbook). Labels were written from the lane definitions, never from router or model output; the model is scored against them (gate: accuracy ≥ 85%, kappa ≥ 0.6, ≥ 50 items). Mark **Đúng?** with ✓ or ✗ (and the right label if ✗). Only this owner review makes the score trustworthy.
 
| ID | Prompt | Lane | Playbook | Lý do | Đúng? |
|---|---|---|---|---|---|
| H001 | Fix the typo "Dashbaord" in the page heading. | tiny-fix | — | Single-word typo in one local file. | ✓ |
| H002 | đổi label nút "Gửi" thành "Xác nhận" giúp mình | tiny-fix | — | One-string label change. | ✓ |
| H003 | Bump DEFAULT_PAGE_SIZE from 20 to 50. | tiny-fix | — | Single constant value change. | ✓ |
| H004 | sửa chính tả "recieve" thành "receive" trong comment | tiny-fix | — | Mechanical spelling fix in a comment. | ✓ |
| H005 | Flip the showBanner flag to false in the local settings object. | tiny-fix | — | One-line flag toggle. | ✓ |
| H006 | thêm dấu chấm cuối câu thông báo lỗi ở dòng 42 | tiny-fix | — | Punctuation tweak on a single line. | ✓ |
| H007 | Rename the button text from "Cancle" to "Cancel". | tiny-fix | — | Obvious typo in a label. | ✓ |
| H008 | The date formatter returns "Invalid Date" for null input; make it return an empty string. | local-fix | bug-fix | Small defect in one util with obvious expected behavior. | ✓ |
| H009 | sửa giúp lỗi bảng user không sort theo tên khi bấm header | local-fix | bug-fix | Known defect confined to one component. | ✓ |
| H010 | Make the search box trim whitespace before submitting. | local-fix | bug-fix | Small tweak in one file using existing handler. | ✓ |
| H011 | form đăng ký cho phép nhập email có dấu cách ở cuối, chặn lại giúp mình | local-fix | bug-fix | Small validation defect in one page. | ✓ |
| H012 | Pagination shows page 0 when the list is empty, it should show page 1. | local-fix | bug-fix | Clear off-by-one defect in one component. | ✓ |
| H013 | extract hàm tính tổng tiền ra khỏi OrderSummary cho gọn, không đổi behavior | local-fix | refactor | Small structure-only cleanup in one file. | ✓ |
| H014 | Currency formatter drops the decimals for JPY correctly but also for USD; restrict that to JPY. | local-fix | bug-fix | Known small defect in one util. | ✓ |
| H015 | nút Lưu bị enable khi form chưa thay đổi gì, sửa lại cho disable | local-fix | bug-fix | Local UI defect with clear target behavior. | ✓ |
| H016 | Add a "copy to clipboard" button next to the API key in the settings page. | local-build | small-feature | New small behavior in one or two files. | ✓ |
| H017 | thêm bộ lọc theo trạng thái cho trang danh sách đơn hàng | local-build | small-feature | New small filter feature in one page. | ✓ |
| H018 | Build a debounce hook and use it in the search input. | local-build | small-feature | New small hook plus one usage. | ✓ |
| H019 | làm thêm component Badge hiển thị số thông báo chưa đọc | local-build | small-feature | New small component. | ✓ |
| H020 | Add CSV export for the users table. | local-build | small-feature | Small new capability in one or two files. | ✓ |
| H021 | thêm hàm formatPhone vào utils để format số điện thoại VN | local-build | small-feature | New helper in one file. | ✓ |
| H022 | Implement a full multi-tenant billing system with invoices, proration and webhooks across services. | local-build | feature-implementation | Large feature request; playbook is feature-implementation though lane is the build lane. | ✗ lane → shared-edit (playbook giữ feature-implementation) |
| H023 | tại sao test formatCurrency fail trên CI mà local pass? | find-cause | bug-fix | Failing test with unknown cause. | ✗ playbook → investigation |
| H024 | The app crashes with "Cannot read properties of undefined (reading id)" after login. Find out why. | find-cause | bug-fix | Crash with unknown cause. | ✗ playbook → investigation |
| H025 | test e2e checkout thỉnh thoảng timeout, không biết do đâu | find-cause | bug-fix | Flaky test, cause unknown. | ✓ |
| H026 | The Node process memory keeps growing in production over hours; figure out what is leaking. | find-cause | runtime-forensics | Live leak with unknown cause. | ✓ |
| H027 | server bị treo sau vài giờ chạy, request không trả về, điều tra giúp | find-cause | runtime-forensics | Live hang with unknown root cause. | ✓ |
| H028 | Dashboard page takes 9 seconds to load according to the profiler; why is it so slow? | find-cause | performance | Measured slowness needing cause discovery. | ✓ |
| H029 | tự nhiên build báo lỗi "Unexpected token" ở file này, chưa rõ nguyên nhân | find-cause | bug-fix | Error with unknown cause. | ✓ |
| H030 | Why does the session cookie sometimes come back empty after refresh? | find-cause | bug-fix | Intermittent behavior, cause unknown. | ✗ playbook → runtime-forensics |
| H031 | Change the skill-router hook so it skips prompts shorter than 3 words. | shared-edit | small-feature | Hook is shared runtime even though the change looks small. | ✗ playbook → feature-implementation |
| H032 | sửa nhanh một dòng trong runInstallPipeline để bỏ qua bước copy docs | shared-edit | bug-fix | Looks local but installer pipeline is shared and critical. | ✗ playbook → — |
| H033 | Fix the off-by-one in applyPlan when the plan has zero steps. | shared-edit | bug-fix | Core shared module that other parts depend on. | ✓ |
| H034 | thêm check token hết hạn vào middleware login | shared-edit | small-feature | Auth change is risky and shared. | ✗ playbook → feature-implementation |
| H035 | Make route-task treat docs-only prompts as informational. | shared-edit | small-feature | Router behavior change affects everything downstream. | ✗ playbook → feature-implementation |
| H036 | đổi timeout mặc định trong shared config từ 30s lên 60s | shared-edit | small-feature | Shared config consumed by many modules. | ✗ playbook → — |
| H037 | Update the pre-commit hook to also run the lint step. | shared-edit | small-feature | Hook shared by every contributor workflow. | ✗ playbook → feature-implementation |
| H038 | sửa lỗi installer ghi đè file CLAUDE.md của user khi update | shared-edit | bug-fix | Known defect in the shared installer. | ✓ |
| H039 | We want to rename the `plan` object to `changeset` everywhere. What would that touch? | map-impact | refactor | Cross-codebase rename needing impact analysis first. | ✓ |
| H040 | trước khi drop bảng sessions, liệt kê giúp những chỗ nào đang dùng nó | map-impact | migration | Schema change impact analysis. | ✓ |
| H041 | Plan the upgrade from React 17 to 18 and list what could break. | map-impact | migration | Dependency upgrade plan, analysis-first. | ✓ |
| H042 | nếu đổi format config sang YAML thì ảnh hưởng những module nào? | map-impact | migration | Impact discovery for a format change. | ✓ |
| H043 | Which callers will be affected if applyPlan starts returning a Promise? | map-impact | refactor | Impact mapping before a signature change. | ✗ playbook → investigation |
| H044 | muốn nâng Node 18 lên 22, cần kiểm tra những gì trong repo này? | map-impact | migration | Runtime upgrade planning. | ✓ |
| H045 | Move user ids from integer to UUID: map out the tables and services involved. | map-impact | migration | Data/schema move needing impact analysis. | ✓ |
| H046 | Review my diff on the login handler before I merge. | review-release | — | Pre-merge code review. | ✓ |
| H047 | bump version lên 3.9.3 rồi publish lên npm | review-release | release | Explicit publish request. | ✓ |
| H048 | Audit the installer for unsafe file writes. | review-release | — | Audit request, no change implied. | ✓ |
| H049 | review giúp PR #128 trước khi merge vào main | review-release | — | Pre-merge review. | ✓ |
| H050 | Cut the release and push the tag. | review-release | release | Explicit release action. | ✓ |
| H051 | chạy verify trước khi ship, xem mọi thứ đã sẵn sàng chưa | review-release | verification | Pre-release verification of a named check. | ✓ |
| H052 | Security audit of the auth folder for token handling mistakes. | review-release | — | Audit of existing code. | ✓ |
| H053 | check lại toàn bộ thay đổi của nhánh feature/export trước khi release | review-release | verification | Pre-merge verification of a branch. | ✓ |
| H054 | Should I fix the flaky checkout test or just delete it? | informational | — | Advice question mentioning a fix verb; no change requested. | ✓ |
| H055 | giải thích giúp mình applyPlan hoạt động thế nào | informational | investigation | Explanation of existing code. | ✓ |
| H056 | What is the difference between a release candidate and a stable release? | informational | — | General question mentioning release; not asking to release. | ✓ |
| H057 | khi nào nên dùng useMemo, có nên fix hết các component không? | informational | — | Conceptual question with a fix verb but no change intended. | ✓ |
| H058 | Where does the skill-router hook decide which skill to load? | informational | investigation | Read-only question about code. | ✓ |
| H059 | release notes của bản trước viết ở đâu vậy? | informational | — | Location question; mentions release but does not request one. | ✓ |
| H060 | Is it worth fixing the deprecated warning in format.js now or later? | informational | — | Opinion question; no edit requested. | ✓ |
 
## Ghi chú các dòng đánh ✗ (căn cứ định nghĩa trong repo v5.0.12)
 
- **Quy tắc playbook (ARCH Routing Decision Table, cặp nhầm lẫn 1/3/4):** hỏi "tại sao / find out why" mà không yêu cầu sửa → `investigation`; triệu chứng chập chờn/live, không có test tái hiện → `runtime-forensics`; chỉ lỗi tái hiện được hoặc test hỏng cụ thể mới là `bug-fix`.
- **H023, H024:** chỉ hỏi nguyên nhân, không yêu cầu sửa → `investigation` (lane find-cause giữ nguyên). Nếu bạn hiểu là "tìm rồi sửa luôn" thì giữ `bug-fix` và đổi thành ✓.
- **H030:** "sometimes" = chập chờn, không có repro xác định → `runtime-forensics`.
- **H031, H034, H035, H037:** lane `shared-edit` đúng, nhưng `small-feature` chỉ dành cho lane local-fix/local-build (đường nhanh). Chính sách lane shared-edit trong code là `feature-implementation`. H034 còn có auth/token nên càng thuộc feature-implementation.
- **H032:** "bỏ qua bước copy docs" là đổi hành vi, không phải lỗi → không có playbook (`—`).
- **H036:** đổi một hằng số mặc định, không phải thêm tính năng → `—`.
- **H043:** đổi kiểu trả về là đổi contract, không phải refactor (refactor = hành vi không đổi); câu hỏi chỉ đòi liệt kê ảnh hưởng → `investigation`.
- **H022:** billing nhiều service không phải "local-build" (lane cho thứ nhỏ, 1–2 file) → `shared-edit` (hoặc `map-impact` nếu muốn phân tích trước).
- **Đánh ✓ nhưng có thể cân nhắc:** H041, H044 (nâng cấp thư viện/runtime: `migration` định nghĩa hẹp là data/schema, nhưng gọi là migration vẫn hợp lý); H013 (refactor 1 file, lane local-fix); H058 (hỏi vị trí trong code → investigation, còn H059 hỏi vị trí tài liệu → —).
 