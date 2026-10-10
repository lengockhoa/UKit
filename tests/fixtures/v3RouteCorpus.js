// v3 route fixture corpus (SPEC FR-007, M05.1' data half).
//
// Each entry is a representative routing case:
//   { name, lang: 'en'|'vi', prompt, targetFile, commandText?,
//     expectedMode, expectedRiskFloor: 'none'|'high-risk',
//     expectedFastPathEligible: bool, notes? }
//
// `expectedMode` is locked against the real `deriveTaskRoute` output by
// tests/index/v3RouteCorpus.test.js. `expectedRiskFloor` follows the FR-003
// detector table semantics (mirrored in the test); `expectedFastPathEligible`
// follows FR-004 (tiny-fix/local-fix + local target + floor none + a
// verification path). TASK-007's ceremony harness consumes these fields.
//
// Coverage contract (asserted by the test):
//   - ≥2 cases per execution mode (7 lanes) + ≥2 informational
//   - ≥1 case per floor-raising reason code (6)
//   - ≥2 hidden-impact escalation cases (local-looking prompt, shared target)
//   - ≥4 Vietnamese prompts (≥1 per floor band)
//   - ≥3 Fast-Path-eligible cases
//
// VI prompts use mixed phrasing with English technical terms (real usage).
// Core VN edit verbs (sửa/đổi/thay/chỉnh, "đổi X thành Y") are recognized by
// the detectors since the routing-orchestration edit; longer VI phrasing may
// still rely on targetFile signals.
// Where a case overlaps an ORCHESTRATION_LADDER_CASES entry, its proven
// prompt/target pairing is reused.
export const V3_ROUTE_CORPUS = [
  // --- tiny-fix (Fast-Path-eligible band) -----------------------------------
  {
    name: 'en tiny-fix helper replacement',
    lang: 'en',
    prompt: 'Change 0 to - in this helper',
    targetFile: 'src/core/fileOps.js',
    expectedMode: 'tiny-fix',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: true,
  },
  {
    name: 'en tiny-fix label replacement',
    lang: 'en',
    prompt: 'Replace "Retry" with "Run again" in this component',
    targetFile: 'src/pages/AdminHome.js',
    expectedMode: 'tiny-fix',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: true,
  },
  {
    name: 'en tiny-fix variable rename',
    lang: 'en',
    prompt: 'Rename the variable from temp to retryValue in this helper',
    targetFile: 'src/pages/AdminHome.js',
    expectedMode: 'tiny-fix',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: true,
  },
  // --- local-fix -------------------------------------------------------------
  {
    name: 'en local-fix null guard',
    lang: 'en',
    prompt: 'Add a one-line guard when the input is null',
    targetFile: 'src/core/fileOps.js',
    expectedMode: 'local-fix',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: false,
    notes: 'local-fix is Fast-Path-eligible only when a verification command exists; the seeded fixture has no related test file',
  },
  {
    name: 'en local-fix loading message',
    lang: 'en',
    prompt: 'Update the small loading message in this page',
    targetFile: 'src/pages/AdminHome.js',
    expectedMode: 'local-fix',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: false,
  },
  {
    name: 'vi local-fix loading message',
    lang: 'vi',
    prompt: 'Đơn giản tôi muốn update the small loading message in this page, chạy hết luôn, không giải thích nhiều',
    targetFile: 'src/pages/AdminHome.js',
    expectedMode: 'local-fix',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: false,
  },
  {
    name: 'vi tiny-fix label replacement',
    lang: 'vi',
    prompt: 'Đổi label "Retry" thành "Run again" trong component này',
    targetFile: 'src/pages/AdminHome.js',
    expectedMode: 'tiny-fix',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: true,
    // The routing-orchestration VN-verb edit (sửa/đổi/thay/chỉnh small-fix
    // signals + "đổi X thành Y" direct transform) anticipated this pin: the
    // VI prompt now resolves exactly like its EN twin above instead of one
    // rung up on the signal-less local-fix floor.
    notes: 'VI phrasing lands tiny-fix like the EN twin — VN edit verbs recognized',
  },
  {
    name: 'en local-fix auth token guard',
    lang: 'en',
    prompt: 'Add a one-line guard when the auth token is missing',
    targetFile: 'src/core/fileOps.js',
    expectedMode: 'local-fix',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'security-sensitive via prompt keyword',
  },
  {
    name: 'en local-fix migration log line',
    lang: 'en',
    prompt: 'Add a small log line before returning the migration result',
    targetFile: 'src/db/migrations/001_init.sql',
    expectedMode: 'local-fix',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'schema-change via targetFile + prompt keyword',
  },
  {
    name: 'en local-fix destructive cleanup command',
    lang: 'en',
    prompt: 'Add a one-line guard when the input is null',
    targetFile: 'src/core/fileOps.js',
    commandText: 'rm -rf dist/',
    expectedMode: 'local-fix',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'destructive-action via commandText',
  },
  {
    name: 'vi destructive migration',
    lang: 'vi',
    prompt: 'Xóa bảng sessions và drop table cũ trong migration',
    targetFile: 'src/db/migrations/002_drop_sessions.sql',
    expectedMode: 'shared-edit',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'destructive-action + schema-change; VI floor high-risk band. "drop table"/"migration" infer non-trivial taskType, so the zero-signal prompt biases up to shared-edit',
  },
  // --- local-build -----------------------------------------------------------
  {
    name: 'en local-build summary card',
    lang: 'en',
    prompt: 'Implement a summary card for this page',
    targetFile: 'src/pages/AdminHome.js',
    expectedMode: 'local-build',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: false,
  },
  {
    name: 'en local-build login helper',
    lang: 'en',
    prompt: 'Create a new login helper for refresh token support',
    targetFile: 'src/api/auth/login.js',
    expectedMode: 'local-build',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'security-sensitive via prompt keyword',
  },
  {
    name: 'vi local-build summary card',
    lang: 'vi',
    prompt: 'Tạo một summary card mới cho trang này',
    targetFile: 'src/pages/AdminHome.js',
    expectedMode: 'local-build',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: false,
  },
  // --- find-cause ------------------------------------------------------------
  {
    name: 'en find-cause login timeout',
    lang: 'en',
    prompt: 'Fix the failing login timeout bug and trace why the session is undefined',
    targetFile: 'src/api/auth/login.js',
    expectedMode: 'find-cause',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'C91-022 (W3-TR1): mid-path api/ now earns the public-contract floor',
  },
  {
    name: 'en find-cause flaky test',
    lang: 'en',
    prompt: 'Debug why this test is flaky in fileOps',
    targetFile: 'src/core/fileOps.js',
    expectedMode: 'find-cause',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: false,
  },
  {
    name: 'vi find-cause auth bug',
    lang: 'vi',
    prompt: 'Sửa lỗi auth token trong login flow',
    targetFile: 'src/api/auth/login.js',
    expectedMode: 'find-cause',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'security-sensitive via prompt keyword; VI floor high-risk band',
  },
  // --- shared-edit (hidden-impact escalation cases live here) ----------------
  {
    name: 'en shared-edit hook log line',
    lang: 'en',
    prompt: 'Add a small log line to this hook',
    targetFile: '.claude/hooks/skill-router.sh',
    expectedMode: 'shared-edit',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'hidden-impact: local-looking prompt, shared target',
  },
  {
    name: 'en shared-edit runtime helper',
    lang: 'en',
    prompt: 'Update this runtime helper message',
    targetFile: 'template_project/.claude/ukit/runtime/reinject-context.mjs',
    expectedMode: 'shared-edit',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'hidden-impact + cross-engine via template_project/.claude/ target',
  },
  {
    name: 'vi shared-edit config value',
    lang: 'vi',
    prompt: 'Đổi giá trị shared orchestration contract này cho an toàn',
    targetFile: 'template_project/ukit/storage/config.json',
    expectedMode: 'shared-edit',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'hidden-impact; VI floor high-risk band',
  },
  // --- map-impact ------------------------------------------------------------
  {
    name: 'en map-impact hook scan',
    lang: 'en',
    prompt: 'Update this shared hook and map all affected mirrors before editing',
    targetFile: '.claude/hooks/skill-router.sh',
    expectedMode: 'map-impact',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
  },
  {
    name: 'en map-impact route contract',
    lang: 'en',
    prompt: 'Change this shared route contract and inspect impact across installed helpers',
    targetFile: 'template_project/.claude/ukit/index/route-task.mjs',
    expectedMode: 'map-impact',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'cross-engine via template_project/.claude/ target',
  },
  {
    name: 'en map-impact adapter config check',
    lang: 'en',
    prompt: 'Adjust this shared runtime config and check all affected adapters before writing',
    targetFile: 'template_project/ukit/storage/config.json',
    expectedMode: 'map-impact',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
  },
  // --- review-release --------------------------------------------------------
  {
    name: 'en review-release readiness',
    lang: 'en',
    prompt: 'Review this release readiness for v1.4.2',
    targetFile: 'package.json',
    expectedMode: 'review-release',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'public-contract via package.json target',
  },
  {
    name: 'en review-release routing audit',
    lang: 'en',
    prompt: 'Audit this routing change for regressions before publish',
    targetFile: 'src/index/taskRouting.js',
    expectedMode: 'review-release',
    expectedRiskFloor: 'high-risk',
    expectedFastPathEligible: false,
    notes: 'shared-impact via src/index/ target',
  },
  {
    name: 'vi review-release readiness',
    lang: 'vi',
    prompt: 'Verify release readiness trước khi publish',
    targetFile: 'CHANGELOG.md',
    expectedMode: 'review-release',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: false,
  },
  // --- informational ---------------------------------------------------------
  {
    name: 'en informational router question',
    lang: 'en',
    prompt: 'How does the skill router decide which skills to activate?',
    targetFile: null,
    expectedMode: 'informational',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: false,
  },
  {
    name: 'vi informational next-step question',
    lang: 'vi',
    prompt: 'Rồi việc kế tiếp của tôi phải làm gì?',
    targetFile: null,
    expectedMode: 'informational',
    expectedRiskFloor: 'none',
    expectedFastPathEligible: false,
  },
];
