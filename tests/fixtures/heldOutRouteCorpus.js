// HELD-OUT route corpus. Labels were written from the written lane definitions and
// the labeler's own judgment of user intent, WITHOUT consulting any router/classifier
// code. NOTE: this set was viewed and used during v5.0.14 tuning, so it is NO LONGER untouched;
// a fresh held-out set is needed for an unbiased estimate.
// Owner-reviewed 2026-12-07 (docs/release/v5-heldout-review.md): 49 ✓, 11 ✗ corrected below
// (H022 lane; H023/H024/H043 → investigation; H030 → runtime-forensics; H031/H034/H035/H037 → feature-implementation; H032/H036 → none).

const c = (id, lang, prompt, targetFile, expectedMode, expectedPlaybook, labelRationale) => ({
  id, lang, prompt, targetFile, expectedMode, expectedPlaybook, labelRationale,
});

export const HELD_OUT_ROUTE_CORPUS = [
  // tiny-fix (7)
  c('H001', 'en', 'Fix the typo "Dashbaord" in the page heading.', 'src/pages/AdminHome.js', 'tiny-fix', null, 'Single-word typo in one local file.'),
  c('H002', 'vi', 'đổi label nút "Gửi" thành "Xác nhận" giúp mình', 'src/components/OrderForm.js', 'tiny-fix', null, 'One-string label change.'),
  c('H003', 'en', 'Bump DEFAULT_PAGE_SIZE from 20 to 50.', 'src/utils/format.js', 'tiny-fix', null, 'Single constant value change.'),
  c('H004', 'vi', 'sửa chính tả "recieve" thành "receive" trong comment', 'src/utils/format.js', 'tiny-fix', null, 'Mechanical spelling fix in a comment.'),
  c('H005', 'en', 'Flip the showBanner flag to false in the local settings object.', 'src/pages/AdminHome.js', 'tiny-fix', null, 'One-line flag toggle.'),
  c('H006', 'vi', 'thêm dấu chấm cuối câu thông báo lỗi ở dòng 42', 'src/components/Toast.js', 'tiny-fix', null, 'Punctuation tweak on a single line.'),
  c('H007', 'en', 'Rename the button text from "Cancle" to "Cancel".', 'src/components/ConfirmDialog.js', 'tiny-fix', null, 'Obvious typo in a label.'),

  // local-fix (8)
  c('H008', 'en', 'The date formatter returns "Invalid Date" for null input; make it return an empty string.', 'src/utils/format.js', 'local-fix', 'bug-fix', 'Small defect in one util with obvious expected behavior.'),
  c('H009', 'vi', 'sửa giúp lỗi bảng user không sort theo tên khi bấm header', 'src/pages/UserTable.js', 'local-fix', 'bug-fix', 'Known defect confined to one component.'),
  c('H010', 'en', 'Make the search box trim whitespace before submitting.', 'src/components/SearchBox.js', 'local-fix', 'bug-fix', 'Small tweak in one file using existing handler.'),
  c('H011', 'vi', 'form đăng ký cho phép nhập email có dấu cách ở cuối, chặn lại giúp mình', 'src/pages/Register.js', 'local-fix', 'bug-fix', 'Small validation defect in one page.'),
  c('H012', 'en', 'Pagination shows page 0 when the list is empty, it should show page 1.', 'src/components/Pagination.js', 'local-fix', 'bug-fix', 'Clear off-by-one defect in one component.'),
  c('H013', 'vi', 'extract hàm tính tổng tiền ra khỏi OrderSummary cho gọn, không đổi behavior', 'src/components/OrderSummary.js', 'local-fix', 'refactor', 'Small structure-only cleanup in one file.'),
  c('H014', 'en', 'Currency formatter drops the decimals for JPY correctly but also for USD; restrict that to JPY.', 'src/utils/format.js', 'local-fix', 'bug-fix', 'Known small defect in one util.'),
  c('H015', 'vi', 'nút Lưu bị enable khi form chưa thay đổi gì, sửa lại cho disable', 'src/pages/ProfileEdit.js', 'local-fix', 'bug-fix', 'Local UI defect with clear target behavior.'),

  // local-build (7)
  c('H016', 'en', 'Add a "copy to clipboard" button next to the API key in the settings page.', 'src/pages/Settings.js', 'local-build', 'small-feature', 'New small behavior in one or two files.'),
  c('H017', 'vi', 'thêm bộ lọc theo trạng thái cho trang danh sách đơn hàng', 'src/pages/OrderList.js', 'local-build', 'small-feature', 'New small filter feature in one page.'),
  c('H018', 'en', 'Build a debounce hook and use it in the search input.', 'src/hooks/useDebounce.js', 'local-build', 'small-feature', 'New small hook plus one usage.'),
  c('H019', 'vi', 'làm thêm component Badge hiển thị số thông báo chưa đọc', 'src/components/Badge.js', 'local-build', 'small-feature', 'New small component.'),
  c('H020', 'en', 'Add CSV export for the users table.', 'src/pages/UserTable.js', 'local-build', 'small-feature', 'Small new capability in one or two files.'),
  c('H021', 'vi', 'thêm hàm formatPhone vào utils để format số điện thoại VN', 'src/utils/format.js', 'local-build', 'small-feature', 'New helper in one file.'),
  c('H022', 'en', 'Implement a full multi-tenant billing system with invoices, proration and webhooks across services.', null, 'shared-edit', 'feature-implementation', 'Large feature request; playbook is feature-implementation; lane is shared-edit (cross-service surface).'),

  // find-cause (8)
  c('H023', 'vi', 'tại sao test formatCurrency fail trên CI mà local pass?', 'tests/utils/format.test.js', 'find-cause', 'investigation', 'Failing test with unknown cause.'),
  c('H024', 'en', 'The app crashes with "Cannot read properties of undefined (reading id)" after login. Find out why.', 'src/api/auth/login.js', 'find-cause', 'investigation', 'Crash with unknown cause.'),
  c('H025', 'vi', 'test e2e checkout thỉnh thoảng timeout, không biết do đâu', 'tests/e2e/checkout.spec.js', 'find-cause', 'bug-fix', 'Flaky test, cause unknown.'),
  c('H026', 'en', 'The Node process memory keeps growing in production over hours; figure out what is leaking.', null, 'find-cause', 'runtime-forensics', 'Live leak with unknown cause.'),
  c('H027', 'vi', 'server bị treo sau vài giờ chạy, request không trả về, điều tra giúp', 'src/server.js', 'find-cause', 'runtime-forensics', 'Live hang with unknown root cause.'),
  c('H028', 'en', 'Dashboard page takes 9 seconds to load according to the profiler; why is it so slow?', 'src/pages/AdminHome.js', 'find-cause', 'performance', 'Measured slowness needing cause discovery.'),
  c('H029', 'vi', 'tự nhiên build báo lỗi "Unexpected token" ở file này, chưa rõ nguyên nhân', 'src/utils/format.js', 'find-cause', 'bug-fix', 'Error with unknown cause.'),
  c('H030', 'en', 'Why does the session cookie sometimes come back empty after refresh?', 'src/api/auth/session.js', 'find-cause', 'runtime-forensics', 'Intermittent behavior, cause unknown.'),

  // shared-edit (8)
  c('H031', 'en', 'Change the skill-router hook so it skips prompts shorter than 3 words.', '.claude/hooks/skill-router.sh', 'shared-edit', 'feature-implementation', 'Hook is shared runtime even though the change looks small.'),
  c('H032', 'vi', 'sửa nhanh một dòng trong runInstallPipeline để bỏ qua bước copy docs', 'src/core/runInstallPipeline.js', 'shared-edit', null, 'Looks local but installer pipeline is shared and critical.'),
  c('H033', 'en', 'Fix the off-by-one in applyPlan when the plan has zero steps.', 'src/core/applyPlan.js', 'shared-edit', 'bug-fix', 'Core shared module that other parts depend on.'),
  c('H034', 'vi', 'thêm check token hết hạn vào middleware login', 'src/api/auth/login.js', 'shared-edit', 'feature-implementation', 'Auth change is risky and shared.'),
  c('H035', 'en', 'Make route-task treat docs-only prompts as informational.', 'template_project/.claude/ukit/index/route-task.mjs', 'shared-edit', 'feature-implementation', 'Router behavior change affects everything downstream.'),
  c('H036', 'vi', 'đổi timeout mặc định trong shared config từ 30s lên 60s', 'src/config/defaults.js', 'shared-edit', null, 'Shared config consumed by many modules.'),
  c('H037', 'en', 'Update the pre-commit hook to also run the lint step.', '.claude/hooks/pre-commit.sh', 'shared-edit', 'feature-implementation', 'Hook shared by every contributor workflow.'),
  c('H038', 'vi', 'sửa lỗi installer ghi đè file CLAUDE.md của user khi update', 'src/core/runInstallPipeline.js', 'shared-edit', 'bug-fix', 'Known defect in the shared installer.'),

  // map-impact (7)
  c('H039', 'en', 'We want to rename the `plan` object to `changeset` everywhere. What would that touch?', null, 'map-impact', 'refactor', 'Cross-codebase rename needing impact analysis first.'),
  c('H040', 'vi', 'trước khi drop bảng sessions, liệt kê giúp những chỗ nào đang dùng nó', 'src/db/migrations/002_drop_sessions.sql', 'map-impact', 'migration', 'Schema change impact analysis.'),
  c('H041', 'en', 'Plan the upgrade from React 17 to 18 and list what could break.', 'package.json', 'map-impact', 'migration', 'Dependency upgrade plan, analysis-first.'),
  c('H042', 'vi', 'nếu đổi format config sang YAML thì ảnh hưởng những module nào?', 'src/config/defaults.js', 'map-impact', 'migration', 'Impact discovery for a format change.'),
  c('H043', 'en', 'Which callers will be affected if applyPlan starts returning a Promise?', 'src/core/applyPlan.js', 'map-impact', 'investigation', 'Impact mapping before a signature change.'),
  c('H044', 'vi', 'muốn nâng Node 18 lên 22, cần kiểm tra những gì trong repo này?', 'package.json', 'map-impact', 'migration', 'Runtime upgrade planning.'),
  c('H045', 'en', 'Move user ids from integer to UUID: map out the tables and services involved.', 'src/db/migrations/002_drop_sessions.sql', 'map-impact', 'migration', 'Data/schema move needing impact analysis.'),

  // review-release (8)
  c('H046', 'en', 'Review my diff on the login handler before I merge.', 'src/api/auth/login.js', 'review-release', null, 'Pre-merge code review.'),
  c('H047', 'vi', 'bump version lên 3.9.3 rồi publish lên npm', 'package.json', 'review-release', 'release', 'Explicit publish request.'),
  c('H048', 'en', 'Audit the installer for unsafe file writes.', 'src/core/runInstallPipeline.js', 'review-release', null, 'Audit request, no change implied.'),
  c('H049', 'vi', 'review giúp PR #128 trước khi merge vào main', null, 'review-release', null, 'Pre-merge review.'),
  c('H050', 'en', 'Cut the release and push the tag.', 'package.json', 'review-release', 'release', 'Explicit release action.'),
  c('H051', 'vi', 'chạy verify trước khi ship, xem mọi thứ đã sẵn sàng chưa', null, 'review-release', 'verification', 'Pre-release verification of a named check.'),
  c('H052', 'en', 'Security audit of the auth folder for token handling mistakes.', 'src/api/auth/login.js', 'review-release', null, 'Audit of existing code.'),
  c('H053', 'vi', 'check lại toàn bộ thay đổi của nhánh feature/export trước khi release', null, 'review-release', 'verification', 'Pre-merge verification of a branch.'),

  // informational (7)
  c('H054', 'en', 'Should I fix the flaky checkout test or just delete it?', 'tests/e2e/checkout.spec.js', 'informational', null, 'Advice question mentioning a fix verb; no change requested.'),
  c('H055', 'vi', 'giải thích giúp mình applyPlan hoạt động thế nào', 'src/core/applyPlan.js', 'informational', 'investigation', 'Explanation of existing code.'),
  c('H056', 'en', 'What is the difference between a release candidate and a stable release?', null, 'informational', null, 'General question mentioning release; not asking to release.'),
  c('H057', 'vi', 'khi nào nên dùng useMemo, có nên fix hết các component không?', null, 'informational', null, 'Conceptual question with a fix verb but no change intended.'),
  c('H058', 'en', 'Where does the skill-router hook decide which skill to load?', '.claude/hooks/skill-router.sh', 'informational', 'investigation', 'Read-only question about code.'),
  c('H059', 'vi', 'release notes của bản trước viết ở đâu vậy?', null, 'informational', null, 'Location question; mentions release but does not request one.'),
  c('H060', 'en', 'Is it worth fixing the deprecated warning in format.js now or later?', 'src/utils/format.js', 'informational', null, 'Opinion question; no edit requested.'),
];
