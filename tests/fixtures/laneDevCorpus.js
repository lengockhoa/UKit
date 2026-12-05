// Dev corpus for execution-lane classification (deriveExecutionMode). Own wording, written from the
// lane definitions in src/index/taskRouting.js. Distinct from the held-out corpus, which must never be
// tuned against. Entry: { id, lang, prompt, targetFile, expectedMode }.
const F = 'src/utils/format.js';
const P = 'src/pages/AdminHome.js';
const A = 'src/core/applyPlan.js';
const R = 'src/core/runInstallPipeline.js';

export const LANE_DEV_CORPUS = [
  // tiny-fix: mechanical one-liners (a bare "fix" verb is not a failure signal)
  { id: 'D001', lang: 'en', expectedMode: 'tiny-fix', targetFile: P, prompt: 'Fix the misspelling "recieve" in the page subtitle' },
  { id: 'D002', lang: 'en', expectedMode: 'tiny-fix', targetFile: F, prompt: 'Raise MAX_RETRIES from 3 to 5' },
  { id: 'D003', lang: 'en', expectedMode: 'tiny-fix', targetFile: F, prompt: 'Set the enableBeta flag to true' },
  { id: 'D004', lang: 'vi', expectedMode: 'tiny-fix', targetFile: P, prompt: 'Sửa lỗi chính tả trong tiêu đề trang quản trị' },
  { id: 'D005', lang: 'vi', expectedMode: 'tiny-fix', targetFile: P, prompt: 'Thêm dấu hai chấm sau nhãn Tên đăng nhập' },
  { id: 'D006', lang: 'en', expectedMode: 'tiny-fix', targetFile: P, prompt: 'Fix typo in the button label: "Sumbit" should be "Submit"' },
  { id: 'D007', lang: 'vi', expectedMode: 'tiny-fix', targetFile: F, prompt: 'Tăng PAGE_SIZE từ 10 lên 25' },
  { id: 'D008', lang: 'en', expectedMode: 'tiny-fix', targetFile: F, prompt: 'Turn off the debugOverlay flag' },

  // local-fix: obvious, local bug fix (cause is known, so not find-cause)
  { id: 'D010', lang: 'en', expectedMode: 'local-fix', targetFile: F, prompt: 'The price formatter drops the minus sign for negative numbers; fix it' },
  { id: 'D011', lang: 'vi', expectedMode: 'local-fix', targetFile: P, prompt: 'Sửa giúp lỗi bảng người dùng không sắp xếp theo tên' },
  { id: 'D012', lang: 'vi', expectedMode: 'local-fix', targetFile: P, prompt: 'Nút Lưu vẫn bị enable khi form trống, sửa lại giúp tôi' },
  { id: 'D013', lang: 'en', expectedMode: 'local-fix', targetFile: P, prompt: 'The sidebar link points to the wrong route, correct it' },
  { id: 'D014', lang: 'en', expectedMode: 'local-fix', targetFile: F, prompt: 'format() returns an empty string for zero; fix that edge case' },

  // local-build: small new feature
  { id: 'D020', lang: 'vi', expectedMode: 'local-build', targetFile: P, prompt: 'Thêm bộ lọc theo trạng thái vào bảng đơn hàng' },
  { id: 'D021', lang: 'vi', expectedMode: 'local-build', targetFile: null, prompt: 'Làm thêm component hiển thị avatar người dùng' },
  { id: 'D022', lang: 'vi', expectedMode: 'local-build', targetFile: F, prompt: 'Thêm hàm chuyển đổi đơn vị byte sang MB' },
  { id: 'D023', lang: 'en', expectedMode: 'local-build', targetFile: F, prompt: 'Add a helper that truncates long strings with an ellipsis' },
  { id: 'D024', lang: 'en', expectedMode: 'local-build', targetFile: P, prompt: 'Build a small empty-state panel for the admin home page' },

  // find-cause: unknown cause
  { id: 'D030', lang: 'en', expectedMode: 'find-cause', targetFile: null, prompt: 'The job queue stalls after a few hours and nothing is logged; work out why' },
  { id: 'D031', lang: 'vi', expectedMode: 'find-cause', targetFile: null, prompt: 'Tại sao test đăng nhập fail trên CI nhưng chạy local lại pass' },
  { id: 'D032', lang: 'vi', expectedMode: 'find-cause', targetFile: null, prompt: 'Tiến trình worker bị treo sau vài phút, điều tra giúp tôi' },
  { id: 'D033', lang: 'en', expectedMode: 'find-cause', targetFile: null, prompt: 'RAM usage climbs steadily over a day, find out what is leaking' },
  { id: 'D034', lang: 'en', expectedMode: 'find-cause', targetFile: null, prompt: 'Unit test for the parser fails intermittently, investigate the cause' },
  { id: 'D035', lang: 'vi', expectedMode: 'find-cause', targetFile: null, prompt: 'Ứng dụng thỉnh thoảng crash khi mở màn hình báo cáo, chưa rõ nguyên nhân' },

  // shared-edit: runtime-critical file, no impact analysis asked
  { id: 'D040', lang: 'en', expectedMode: 'shared-edit', targetFile: A, prompt: 'Change the default backup suffix to .bak2 in this file' },
  { id: 'D041', lang: 'en', expectedMode: 'shared-edit', targetFile: R, prompt: 'Fix the off-by-one in the step counter' },
  { id: 'D042', lang: 'vi', expectedMode: 'shared-edit', targetFile: 'template_project/ukit/storage/config.json', prompt: 'Đổi timeout trong shared config từ 30 lên 60 giây' },
  { id: 'D043', lang: 'en', expectedMode: 'shared-edit', targetFile: A, prompt: 'Add a guard so applyPlan returns early on an empty plan' },

  // map-impact: analysis-first
  { id: 'D050', lang: 'en', expectedMode: 'map-impact', targetFile: null, prompt: 'If we rename the session store module, what else would that touch?' },
  { id: 'D051', lang: 'en', expectedMode: 'map-impact', targetFile: null, prompt: 'Which call sites break if applyPlan changes its return shape?' },
  { id: 'D052', lang: 'en', expectedMode: 'map-impact', targetFile: null, prompt: 'Draft the upgrade path from Jest 28 to 29 and list everything that may break' },
  { id: 'D053', lang: 'vi', expectedMode: 'map-impact', targetFile: null, prompt: 'Nếu đổi tên bảng users thì ảnh hưởng đến những service nào?' },
  { id: 'D054', lang: 'vi', expectedMode: 'map-impact', targetFile: null, prompt: 'Muốn nâng TypeScript lên bản 5 thì cần kiểm tra những gì?' },
  { id: 'D055', lang: 'vi', expectedMode: 'map-impact', targetFile: null, prompt: 'Liệt kê các chỗ đang gọi hàm formatDate trước khi tôi bỏ nó' },
  { id: 'D056', lang: 'en', expectedMode: 'map-impact', targetFile: null, prompt: 'Map out which modules and tables the billing flow depends on' },

  // review-release
  { id: 'D060', lang: 'vi', expectedMode: 'review-release', targetFile: null, prompt: 'Tăng version lên 2.4.0 rồi publish lên npm' },
  { id: 'D061', lang: 'en', expectedMode: 'review-release', targetFile: null, prompt: 'Cut the release and push the tag' },
  { id: 'D062', lang: 'vi', expectedMode: 'review-release', targetFile: null, prompt: 'Chạy kiểm tra toàn bộ trước khi phát hành' },
  { id: 'D063', lang: 'vi', expectedMode: 'review-release', targetFile: null, prompt: 'Rà soát lại toàn bộ thay đổi trước khi release' },
  { id: 'D064', lang: 'en', expectedMode: 'review-release', targetFile: null, prompt: 'Audit this diff before we merge' },
  { id: 'D065', lang: 'en', expectedMode: 'review-release', targetFile: null, prompt: 'Run the full verification suite and then ship it' },

  // informational
  { id: 'D070', lang: 'en', expectedMode: 'informational', targetFile: null, prompt: 'Where are the older changelog entries kept?' },
  { id: 'D071', lang: 'en', expectedMode: 'informational', targetFile: null, prompt: 'How does the index refresh decide a file is stale?' },
  { id: 'D072', lang: 'vi', expectedMode: 'informational', targetFile: null, prompt: 'Hook skill-router được kích hoạt vào lúc nào trong một lượt chat?' },
  { id: 'D073', lang: 'en', expectedMode: 'informational', targetFile: null, prompt: 'What is the difference between a lane and a playbook?' },
];
