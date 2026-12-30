// playbook-registry.mjs — playbook registry + playbookId route resolution
// (C84 TASK-007, BL-009 + BL-012).
//
// Installed mirror of src/index/playbookRegistry.js. A natural prompt
// resolves to a playbook with no /playbook command: the registry scans
// project .ukit/playbooks > ~/.ukit/playbooks > packaged
// template_user/playbooks (frontmatter `id:` + `lanes:`; malformed → skipped
// with reason), and the ARCH §Routing Decision Table resolves playbookId —
// confusable pairs split on discriminator signals, never trigger text alone.
//
// Unknown/malformed/missing ids degrade: playbookId stays null and a `reason`
// rides the route — routing never blocks on playbook resolution (ARCH
// §Failure Modes / GAP M01). Escalation triggers reuse the shared resolver's
// deriveRiskFloor + deriveEscalationTriggers so the hook and helper compute
// the identical signal set.
//
// Parity is locked by tests/consistency/registryParity.test.js.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isRunAllRequest } from '../runtime/handoff-intent.mjs';
import { repairAsFix } from './lane-signals.mjs';
import { isStandingPolicyPrompt, squeezeRuns } from './publication-intent.mjs';
import { deriveEscalationTriggers, deriveRiskFloor } from './route-resolver.mjs';

const PLAYBOOK_NAME_RE = /\.md$/i;
// The mirror is four dirs below the project root — '../../../..' lands on
// the checkout root so the repo resolves the same template_user tree; on a
// real installed project the walk lands outside the project (no
// template_user dir), ENOENT skips the tier, and the ~/.ukit seed is the
// effective builtin. The canonical twin (src/index/) walks two dirs.
// Install-aware callers may pass `builtinDir` explicitly.
const PACKAGE_BUILTIN_PLAYBOOK_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..', '..', '..', '..',
  'template_user', 'playbooks',
);

// SPEC §14 + BL-020: `issue-implementation.md` renamed to
// `feature-implementation.md`; the old id stays a reverse alias so user-dir
// installs seeded under the pre-rename filename still resolve the canonical row.
export const PLAYBOOK_ID_ALIASES = Object.freeze({
  'issue-implementation': 'feature-implementation',
});

const ASKS_THEN_ORDERS_FIX = /\?\s{0,16}(?:(?:and|then|so|please|pls|just|r\u1ed3i|roi)\s+){0,3}(?:(?:fix|repair)\s+(?:it|this|that)(?:\s+(?:please|now))?|(?:s\u1eeda|sua|fix)(?:\s+(?:n\u00f3|no|gi\u00fap|giup))?\s+(?:\u0111i|di|lu\u00f4n|luon|nh\u00e9|nhe))\s{0,16}[.!]?\s*$/i;
// --- Shared signal vocabulary ------------------------------------------------
// Compiled once; every row's discriminator reads the same normalized signals so
// confusable pairs split on the discriminator column, never trigger text.
const CREATE_VERB_RE = /\b(create|add|write|build|implement|scaffold|tạo|thêm)\b|(?<![\p{L}\p{N}_])(?:viết|viet)(?![\p{L}\p{N}_])|\b(?:them|tao)\s+(?:nut|tinh\s+nang|chuc\s+nang|man\s+hinh|trang|cot|truong)\b/iu;
// Vietnamese words never match `\b` (JS word chars are ASCII-only — 'sửa' ends
// in a non-word char, 'đổi' starts with one), so the diacritic alternates use
// explicit lookarounds instead. Same word list as the original literal.
const CHANGE_VERB_RE = /(?:\b(?:fix|update|modify|change|rename|refactor|restructure|remove|delete|move|migrate|improve|patch|rework)\b|(?<![A-Za-z0-9_])(?:tái\s+cấu\s+trúc|tai\s+cau\s+truc|cấu\s+trúc\s+lại|cau\s+truc\s+lai|sửa|sua|đổi|doi|cập\s+nhật|cap\s+nhat|thay\s+thế|thay\s+the|thay|chỉnh(?:\s+sửa|\s+sua)?|chinh(?:\s+sua)?|xóa|xoa)(?![A-Za-z0-9_]))/i;
const INVESTIGATION_TRIGGER_RE = /\b(how does|how do|why does|why do|why is|why are|explain|what happens|investigate|understand how|validate the assumption|tại sao|như thế nào|thế nào)\b/i;
const DEFECT_TRIGGER_RE = /\b(fix|bug|defect|broken|crash(?:es|ed)?|regression|not working|doesn['’]?t work|won['’]?t work|fails?|failing|không hoạt động|lỗi|(?:sua|bi)\s+loi)\b/i;
// A standing/conditional instruction ("fix bug trong quá trình code và test", "fix bugs during development")
// names no defect: it is a working policy, not a defect order. Only a clause of this shape counts, and only
// when no OTHER defect trigger remains once it is removed ("fix bug trong quá trình" + "login crashes" stays a defect).
const STANDING_CONDITIONAL_RE = /\b(?:fix|sửa|sua)\s+(?:các\s+|cac\s+)?(?:bugs?|lỗi|loi)\s+(?:trong\s+(?:quá|qua)\s+(?:trình|trinh)|during|while|as you|in the course of)\s+(?:(?:the|your|my|mình|minh|của\s+bạn|cua\s+ban|code|coding|test|tests|testing|dev|development|implementation|implementing|build|building|làm|lam|viết|viet|chạy|chay|và|va|and|or|hoặc|hoac|work|working|it)\s*)+(?=$|[\n.,;!?])/i;
function isStandingConditionalDefect(text) {
  const raw = String(text || '');
  return STANDING_CONDITIONAL_RE.test(raw) && !DEFECT_TRIGGER_RE.test(raw.replace(STANDING_CONDITIONAL_RE, ' '));
}
const CHECK_VERB_RE = /\b(verify|check|confirm|prove|validate|assert)\b|kiểm tra|rà soát/iu;
// A check verb under a negation ("the form doesn't validate email", "không validate email", "never check
// stock") names the defect, not a request to run a check: it must not make the ask a verification order.
const NEGATED_CHECK_RE = /((?:\b(?:doesn['’]?t|does\s+not|don['’]?t|do\s+not|didn['’]?t|did\s+not|never|isn['’]?t|aren['’]?t|not|without|fails?\s+to|failed\s+to|no\s+longer)|(?<![\p{L}\p{N}_])(?:không|khong|chưa|chua|chẳng)(?![\p{L}\p{N}_]))\s+(?:(?:even|ever|properly|correctly|hề|bao\s+giờ|đúng)\s+)?)(verify|check|confirm|prove|validate|assert|kiểm tra)(?![\p{L}\p{N}_])/giu;
// Running a named check is the check itself: "run the tests and report the result", "chạy test và báo kết quả".
// It counts only when the prompt orders no change or build, so "run the tests and fix what fails" stays a fix.
// "thời gian chạy test" is the run time of the tests, not a run order ("giảm thời gian chạy test …" stays performance).
const RUN_CHECK_RE = /\b(?:re-?run|run|execute)\s+(?:(?:the|all|all\s+the|my|our|every)\s+)?(?:(?:unit|integration|e2e|full|whole|existing)\s+)?(?:tests?|test\s+suite|suite|lint(?:er)?|linting|typecheck|type[- ]check(?:s|ing)?|tsc|eslint|(?:yarn|npm|pnpm)\s+(?:run\s+)?(?:test|lint|typecheck|check)[\w:-]*)\b|(?<![\p{L}\p{N}_])(?<!(?:thời|thoi)\s+gian\s+)(?:chạy|chay)\s+(?:lại\s+|lai\s+)?(?:(?:toàn\s+bộ|toan\s+bo|tất\s+cả|tat\s+ca|hết|het|các|cac)\s+)?(?:unit\s+)?(?:tests?|kiểm\s+thử|kiem\s+thu|lint|typecheck|(?:yarn|npm|pnpm)\s+(?:run\s+)?(?:test|lint|typecheck|check)[\w:-]*)(?![\p{L}\p{N}_])/iu;
const withoutNegatedChecks = (text) => text.replace(NEGATED_CHECK_RE, (_m, lead, word) => lead + ' '.repeat(word.length));
// "giải thích" is Vietnamese for "explain": without it a Vietnamese explanation ask got no investigation playbook.
const EXPLAIN_ASK_RE = /\b(how|why|explain|understand)\b|(?<![\p{L}\p{N}_])(?:giải\s+thích|giai\s+thich)(?![\p{L}\p{N}_])/iu;
const INTERMITTENT_RE = /(?:\b(?:sometimes|intermittent|flaky|occasionally|random|sporadic|hangs?|hang|leak|in 5|one in \d+|about \d+ in \d+)\b|(?<![\p{L}\p{N}_])(?:thỉnh thoảng|đôi khi|treo|bị treo|không trả về)(?![\p{L}\p{N}_]))/iu;
const TEST_HARNESS_RE = /\b(spec|test|tests|assertion)\b/i;
const CONTRACT_SIGNAL_RE = /\b(oauth|sso|jwt|api|contract|schema|public|persistent|multi[- ]?(?:screen|file|step)|complex[- ]?state|auth\b|password|token|session|payment|billing|checkout|hard[- ]to[- ]reverse|irreversible|reset[- ]all|user[- ]data|destructive|delete all)\b/i;
const MULTI_SURFACE_RE = /\b(across files|multi(?:ple)? files|multi[- ]?screen|several screens|end[- ]?to[- ]?end|wiring)\b/i;
// BL-033: a spike ask that also demands wiring/shipping/integration into a
// shipped surface is a feature ask wearing spike vocabulary — the disposable
// signal does not apply. Confusable pair 5's feature-side veto.
const WIRE_OR_SHIP_RE = /\b(?:wir(?:e|ed|ing)|integrat\w*|ship|deploy)\b(?:\s+[\w-]{1,20}){0,4}\s+into\b/i;
const FORENSICS_TRIGGER_RE = /\b(hangs?|leaks?|leaking|memory (?:keeps )?growing|cpuprofile|heap\s*(?:dump|snapshot|profile)|memory profile|dropped (?:a )?(?:cpu|heap|profile) artifact)\b/i;
// V5-13 Lean Code orders: dead code, or a consolidate/dedupe verb aimed at code (never files/pages).
// V5-13 Lean Code: the object of the consolidate/dedupe/merge verb must be code (no preposition in between, so
// "dedupe the rows in the import function" is data work), or the prompt names dead/unused/duplicated code.
const LEAN_CODE_TRIGGER_RE = /\bdead[- ]code\b|\b(?:consolidat\w*|de-?duplicat\w*|dedupe|merge)\s+(?:(?!(?:in|of|on|to|from|into|for|at|within|with|across)\b)[\w.$()'-]+\s+){0,4}?(?:helpers?|functions?|modules?|logic|code|implementations?|classes|methods?|copies|twins?|utils?|utilities)\b|\bduplicat(?:e|ed)\s+(?:code|helpers?|functions?|logic|implementations?|modules?)\b|\bunused\s+(?:code|functions?|exports?|imports?|helpers?|methods?|variables?|modules?|classes|files?)\b|\b(?:two|both|duplicate[d]?)\s+copies\s+of\b|(?<![\p{L}\p{N}_])(?:code|mã|hàm|logic)\s+(?:bị\s+)?trùng(?:\s+lặp)?(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])code\s+(?:chết|thừa)(?![\p{L}\p{N}_])/iu;
// The imperative that makes a Lean trigger an order (not "consolidated", "deduplication", "find dead code").
const LEAN_ORDER_VERB_RE = /\b(?:consolidate|de-?duplicate|dedupe|merge|remove|delete|drop|prune|strip|clean\s+up|get\s+rid\s+of)\b|(?<![\p{L}\p{N}_])(?:xóa|xoá|gộp|loại\s+bỏ|dọn(?:\s+dẹp)?)(?![\p{L}\p{N}_])/iu;
// A read-only ask about dead/duplicated code ("list it, do not change anything") never takes a mutating playbook.
const READ_ONLY_ASK_RE = /\b(?:do\s+not|don['’]?t|dont|without)\s+(?:change|chang(?:e|ing)|modify|modifying|edit|editing|touch|touching|delete|deleting|remove|removing)\b|\bread[- ]only\b|(?<![\p{L}\p{N}_])(?:đừng|không\s+được)\s+(?:sửa|xóa|xoá|thay\s+đổi)(?![\p{L}\p{N}_])/iu;
const REFACTOR_TRIGGER_RE = /\b(extract|rename|restructure|refactor|split|move (?:this|the) (?:function|module|file|class|logic))\b/i;
// Vietnamese pairs of "refactor/restructure", "move the data", "optimize … slow". A button or feature that
// carries the word is a feature, "khi chuyển dữ liệu …" reports when something happens, and unaccented
// "cham cong/diem" is attendance or scoring, not "chậm".
// "đổi tên" is "rename" and "tách <file|hàm|module…> thành/ra" is "split … into": the Vietnamese pair of the English
// rename/split triggers.
const VI_REFACTOR_RE = /(?<![\p{L}\p{N}_])(?<!(?:nút|nut|tính năng|tinh nang|chức năng|chuc nang)\s)(?:tái\s+cấu\s+trúc|tai\s+cau\s+truc|cấu\s+trúc\s+lại|cau\s+truc\s+lai|đổi\s+tên|doi\s+ten|(?:tách|tach)\s+(?:file|tệp|tep|hàm|ham|module|component|class|lớp|lop|service)(?=(?:[^.;!?\n]|\.(?=\S)){0,60}?(?<![\p{L}\p{N}_])(?:thành|thanh|ra)(?![\p{L}\p{N}_])))(?![\p{L}\p{N}_])/iu;
const VI_DATA_MOVE_RE = /(?<![\p{L}\p{N}_])(?<!(?:khi|lúc|luc|nút|nut)\s)(?:di\s+)?(?:chuyển|chuyen)\s+(?:(?:toàn\s+bộ|toan\s+bo|tất\s+cả|tat\s+ca|hết|het|các|cac)\s+){0,2}(?:dữ\s+liệu|du\s+lieu|data)(?![\p{L}\p{N}_])[^.;,!?\n]{0,60}?(?<![\p{L}\p{N}_])(?:từ|tu|sang|qua)(?![\p{L}\p{N}_])/iu;
const VI_SLOW = '(?<![\\p{L}\\p{N}_])(?:chậm|cham(?!\\s+(?:công|cong|điểm|diem|sóc|soc|vào|vao)))(?![\\p{L}\\p{N}_])';
const VI_OPTIMIZE = '(?<![\\p{L}\\p{N}_])(?:tối\\s+ưu|toi\\s+uu)(?![\\p{L}\\p{N}_])';
const VI_OPTIMIZE_SLOW_RE = new RegExp(`${VI_OPTIMIZE}[^.;!?\\n]{0,60}?${VI_SLOW}|${VI_SLOW}[^.;!?\\n]{0,40}?${VI_OPTIMIZE}`, 'iu');
// A fix order over a named defect stays a bug fix when it also says a refactor or a Vietnamese data move.
// "Fix the crash in the migration" may ask for either, so that one stays a tie.
const FIX_DEFECT_RE = /^(?=[^]*(?<![\p{L}\p{N}_])(?:fix|sửa|sua)(?![\p{L}\p{N}_]))(?=[^]*(?<![\p{L}\p{N}_])(?:bug|crash(?:es|ed)?|broken|lỗi|(?:sua|bi)\s+loi|bị|duplicates|timeout|mất)(?![\p{L}\p{N}_]))/u;
// "Rename the helper and fix the crash" orders both, so it stays a tie for the owner to settle.
const STRUCTURE_THEN_FIX_RE = /^(?:(?:please|ok|now)\s+)?(?:rename|extract|refactor|restructure|split|move|migrate)\b(?:[^.;!?\n]|\.(?=\S)){0,120}?\b(?:and|then)\s+fix\b/;
const fixesDefect = (text) => FIX_DEFECT_RE.test(text) && !STRUCTURE_THEN_FIX_RE.test(text);
// "vì sao dừng? chạy tiếp đi": the order after the question is the ask.
// A bare "resume?" or "continue explaining" is still a question: the words must ask for the work that is left.
const WORK_AFTER_QUESTION_RE = /^\?\s*(?:(?:ok|giờ|gio|now|please)\s+)?(?:(?:chạy|chay|làm|lam)\s+(?:tiếp|tiep|nốt|hết|het)(?![\p{L}\p{N}_])(?!\s+(?:test|xem)(?![\p{L}]))|(?:tiếp\s+tục|tiep\s+tuc)(?=(?:\s+(?:đi|di|nhé|nhe|luôn|luon|làm|lam|chạy|chay))*\s*(?:$|[.!,;]))|(?:(?:continue|finish|resume)\s+(?:(?:all|with)\s+)?(?:the\s+)?(?:rest|remaining|work|tasks?)|(?:run|do)\s+(?:the\s+)?rest)(?![\p{L}\p{N}_]))/u;
// Only an order after the last question mark counts: a follow-up that asks again or wants an explanation is still
// a question.
const worksAfterQuestion = (text) => {
  const tail = text.slice(text.lastIndexOf('?'));
  return WORK_AFTER_QUESTION_RE.test(tail) && !/\bexplain|giải thích|giai thich/i.test(tail);
};
// "vì sao test này lỗi? chạy lại xem": a re-run order, so the "vì sao" wording does not make it an investigation.
const VI_ASK_THEN_RERUN_RE = /(?<![\p{L}\p{N}_])(?:vì sao|tai sao)(?![\p{L}\p{N}_])[^?]*\?\s*(?:(?:ok|giờ|gio)\s+)?(?:chạy|chay)\s+(?:lại|lai)(?![\p{L}\p{N}_])[^?]*$/u;
const DATA_MOVE_RE = /\b(schema|tables?|columns?|database|db|migration|data(?:base)? move|move (?:the |this )?(?:data|rows?|records?|sessions?)|migrat(?:e|ing) (?:[\w./-]*\bdata\/[\w./-]+|(?:(?!to\b|from\b|for\b)[\w-]+ ){0,3}(?:data|rows|records)(?= (?:to|from|into)\b)|[\w./-]+\.(?:json|jsonl|ndjson|csv|tsv|sqlite|db) from (?:[\w.-]+ ){1,4}to\b))\b/i;
// Vietnamese pairs of "takes 4 seconds" ("mất 4 giây", "tốn 2 phút"). A duration alone ("đếm ngược 10 giây", "hết hạn
// sau 30 phút") is a setting, not a measurement. A bare "tối ưu" is not a trigger: it needs "chậm" (VI_OPTIMIZE_SLOW_RE)
// or a measurement, so "tối ưu giao diện trang chủ" keeps no playbook.
const VI_PERF_RE = /(?<![\p{L}\p{N}_])(?:mất|mat|tốn|ton)\s+(?:(?:khoảng|khoang|gần|gan|hơn|hon|tới|toi|tận|tan|cả|ca)\s+|~\s?)?\d+(?:[.,]\d+)?\s?(?:giây|giay|phút|phut)(?![\p{L}\p{N}_])/iu;
const PERFORMANCE_TRIGGER_RE = new RegExp(`\\b(slow|perf(?:ormance)?|takes? ~?\\d|(?<!\\d)\\d+ ?(?:ms|s|seconds?|minutes?)\\b|latency|optimi[sz]e|speed up|baseline)\\b|${VI_PERF_RE.source}`, 'iu');
// G22: an ORDER to make something faster ("giảm thời gian test … apply", "làm test chạy nhanh hơn", "make the build
// faster") is performance work even before a number is stated — the playbook's step 1 builds the baseline. Speed/time
// words only: a bare "optimize"/"tối ưu" (token cost, code shape) keeps needing a measurement.
// G22: an ORDER to speed up something that exists (make X faster / speed up X / reduce X run time). Descriptive
// "faster" (add a faster export, migrate for faster builds) and config times (token expiry time) stay off (review R1).
const PERF_IMPROVE_RE = /\bmake\s+(?:[\w-]+\s+){0,4}?faster\b|\bspeed(?:\s+it)?\s+up\b|\breduce\s+(?:the\s+)?(?:[\w-]+\s+){0,2}?(?:(?:run|build|test|load|startup|response|execution|wall)[- ]?time|runtime|duration|latency)\b|(?<![\p{L}\p{N}_])(?:làm\s+(?:\S+\s+){0,5}?nhanh\s+hơn|cho\s+nhanh\s+hơn|tăng\s+tốc|giảm\s+(?:bớt\s+)?thời\s+gian\s+(?:chạy|test|build|kiểm\s+thử|phản\s+hồi|tải)|rút\s+ngắn\s+thời\s+gian\s+(?:chạy|test|build|kiểm\s+thử|phản\s+hồi|tải))(?![\p{L}\p{N}_])/iu;
// G22 review: a create verb in front of the speed phrase names a feature ("add a speed up button", "thêm tính năng tăng tốc video"), not a speed order.
const SPEED_FEATURE_RE = /\b(?:add|build|implement|create)\s+(?:(?!to\b|for\b)[\w-]+\s+){0,3}?speed[- ]?up\b|(?<![\p{L}\p{N}_])(?:thêm|tạo|làm)\s+(?:tính\s+năng|nút|chức\s+năng)\s+(?:\S+\s+){0,2}?tăng\s+tốc/iu;
const PROTOTYPE_TRIGGER_RE = /\b(spike|prototype|try (?:a|out|the)|proof[- ]of[- ]concept|poc\b|experiment with)\b/i;
const SKILL_EVAL_TRIGGER_RE = /\b(make (?:this|it)(?: [\w-]+)* a skill|(?:convert|turn|extract)[\w -]*skill|skill[- ]evaluation|did (?:this|the) [\w -]*(?:help|improve)|(?:new|the) [\w-]*skill (?:improve|help)|score (?:the|a) skill)\b/i;
// BL-026 review fix: skill-authoring asks carry defect vocabulary when they
// describe turning a past fix into a reusable skill — guards the bug-fix row.
const SKILL_ASK_RE = SKILL_EVAL_TRIGGER_RE;
// Instruction audit: an explicit ask to audit/review/reduce agent-facing guidance.
// STRONG wording (agent-facing guidance, agent rules, instruction context,
// context cost) wins when it leads the prompt. File/set objects (AGENTS.md,
// CLAUDE.md, SKILL.md, playbooks, skills) count only after a reduction verb or
// when 2+ guidance objects are named, and only when no defect/check/release/
// performance/forensics signal appears anywhere — "review CLAUDE.md",
// "review playbook-registry.mjs", "audit CLAUDE.md, the hook crashes" keep
// their routes. Owns the skill-evaluation row; competing rows yield via
// `s.instructionAudit`.
const INSTRUCTION_AUDIT_RE = /(?<![\p{L}\p{N}_])(?:audit|review|reduc(?:e|tion)|prune|trim|slim(?:\s+down)?|inventory|evaluat(?:e|ion)|kiểm toán|rà soát|rút gọn|cắt giảm|đánh giá)(?![\p{L}\p{N}_(])(?!\s*\()[^\n.]{0,100}?(?<![\p{L}\p{N}_])(?:agent[- ]skills|agent[- ](?:rules|guidance|instructions?)|agent[- ]facing\s+(?:guidance|instructions?|docs?|text|prose)|(?:agent|instruction)s?\s+context|context\s+cost|ngữ cảnh hướng dẫn|(?:hướng dẫn|quy tắc|chỉ dẫn)(?:\s+(?:dành\s+)?cho)?\s+(?:agent|tác nhân))(?![\p{L}\p{N}_])(?!\s+(?:loader|dir(?:ectory)?|folder|module|tests?|files?|code|parser|registry|router|cache|index|schema|frontmatter|endpoints?|api|data|page|ui|list|array|bundle|form|component|panel|editor|modal|button|screen|service|table|view|tab)\b)/iu;
// Reduction verb + a guidance FILE (AGENTS.md/CLAUDE.md/SKILL.md) or an agent-qualified set
// (agent skills, UKit playbooks, .claude/skills, skills for the agents). Bare skills/playbooks
// are app-domain words in installed projects and count only via DIRECT_RE (object ends the prompt).
// "review CLAUDE.md" stays a code review on purpose: only reduction verbs qualify here.
const INSTRUCTION_AUDIT_OBJECT_RE = /(?<![\p{L}\p{N}_])(?:audit|reduc(?:e|tion)|prune|trim|slim\s+down|kiểm toán|rút gọn|cắt giảm)(?![\p{L}\p{N}_(])(?!\s*\()[^\n.]{0,100}?(?<![\p{L}\p{N}_\-/.])(?:(?:agents\.md|claude\.md|skill\.md)|(?:(?:agent|ukit|claude|codex|omp)[- ](?:skills|playbooks)|\.claude\/(?:skills|playbooks)|(?:skills|playbooks)\s+(?:of|for)\s+(?:the\s+)?(?:agents?|ukit)))(?![\p{L}\p{N}_\-/]|\.[\p{L}\p{N}])(?!\s+(?:loader|dir(?:ectory)?|folder|module|tests?|files?|code|parser|registry|router|cache|index|schema|frontmatter|endpoints?|api|data|page|ui|list|array|bundle)\b)/iu;
// Any audit verb naming a guidance FILE plus a second guidance object ("rà soát AGENTS.md, CLAUDE.md và các skill").
const INSTRUCTION_AUDIT_MULTI_RE = /(?<![\p{L}\p{N}_])(?:audit|review|evaluate|kiểm toán|rà soát|đánh giá)(?![\p{L}\p{N}_(])[^\n]{0,100}?(?:(?<![\p{L}\p{N}_\-/.])(?:agents\.md|claude\.md|skill\.md)(?![\p{L}\p{N}_\-/]|\.[\p{L}\p{N}])[^\n]{1,60}?(?<![\p{L}\p{N}_\-/.])(?:(?:agents\.md|claude\.md|skill\.md)|playbooks|skills?|kỹ năng)|(?<![\p{L}\p{N}_\-/.])(?:(?:agents\.md|claude\.md|skill\.md)|playbooks|skills?|kỹ năng)(?![\p{L}\p{N}_\-/]|\.[\p{L}\p{N}])[^\n]{1,60}?(?<![\p{L}\p{N}_\-/.])(?:agents\.md|claude\.md|skill\.md))(?![\p{L}\p{N}_\-/]|\.[\p{L}\p{N}])(?!\s+(?:loader|dir(?:ectory)?|folder|module|tests?|files?|code|parser|registry|router|cache|index|schema|frontmatter|endpoints?|api|data|page|ui|list|array|bundle)\b)/iu;
// Direct object right after the verb ("Kiểm toán skill", "review the skills", "rà soát bộ kỹ năng").
const INSTRUCTION_AUDIT_DIRECT_RE = /(?<![\p{L}\p{N}_])(?:audit|review|prune|trim|slim\s+down|kiểm toán|rà soát|rút gọn|cắt giảm|đánh giá)(?:\s+lại)?\s+(?:(?:the|all|our|các|bộ|toàn bộ|những)\s+){0,2}(?:skills?|kỹ năng)\s*(?:[.!?]?\s*$|(?:of|for|của|cho)\s+(?:the\s+)?(?:agents?|tác nhân|ukit)\s*[.!?]?\s*$)/iu;
const INSTRUCTION_AUDIT_WEAK = [INSTRUCTION_AUDIT_OBJECT_RE, INSTRUCTION_AUDIT_MULTI_RE, INSTRUCTION_AUDIT_DIRECT_RE];
function instructionAuditMentioned(text) {
  return INSTRUCTION_AUDIT_RE.test(text) || INSTRUCTION_AUDIT_WEAK.some((re) => re.test(text));
}
// competingIdx: positions of defect/check/release/performance/forensics signals (-1 = absent).
// Security/vulnerability audits and questions about a guidance file are not guidance-cost audits.
const INSTRUCTION_AUDIT_EXCLUDE_RE = /\b(?:security|vulnerab\w*|secrets?|cve|whitespace|typos?|formatting|indentation)\b|bảo mật|lỗ hổng/iu;
function instructionAuditLead(text, competingIdx, { questionAsk = false } = {}) {
  if (INSTRUCTION_AUDIT_EXCLUDE_RE.test(text)) return false;
  const strong = INSTRUCTION_AUDIT_RE.exec(text);
  // The audit verb itself may also be a check verb ("rà soát"): a competing signal at an audit
  // match's own verb position is that verb, not a separate ask.
  const verbAt = new Set([strong, ...INSTRUCTION_AUDIT_WEAK.map((re) => re.exec(text))].filter(Boolean).map((m) => m.index));
  // An entry may list every position of its signal; the first one that is not an audit verb counts.
  competingIdx = competingIdx.map((j) => [].concat(j).find((k) => k !== -1 && !verbAt.has(k)) ?? -1);
  if (strong) {
    // A strong ask leads only over competing asks in LATER sentences ("…audit the agent-facing
    // guidance. Do not fix…"); a competing ask in the same sentence ("review agent guidance and
    // then publish") or earlier keeps its own route.
    const rest = text.slice(strong.index + strong[0].length);
    const stop = rest.replace(/\b(?:e\.g|i\.e|etc|vs|cf|approx)\./gi, (m) => m.replace(/\./g, '_')).search(/[.!?](?=\s|$)|\n/);
    const sentenceEnd = stop === -1 ? text.length : strong.index + strong[0].length + stop;
    if (competingIdx.every((j) => j === -1 || j >= sentenceEnd)) return true;
  }
  return !questionAsk && competingIdx.every((j) => j === -1) && INSTRUCTION_AUDIT_WEAK.some((re) => re.test(text));
}
// "phát hành" is Vietnamese for "release/publish": without it "phát hành bản 2.0.1 lên npm" got no release playbook.
const VI_RELEASE = '(?<![\\p{L}\\p{N}_])(?:phát\\s+hành|phat\\s+hanh)(?![\\p{L}\\p{N}_])';
const RELEASE_TRIGGER_RE = new RegExp(`\\b(?:publish|ship it|release|bump (?:the )?version|deploy|cut a release|tag (?:the )?release)\\b|${VI_RELEASE}`, 'iu');
// A negated mention ("do not release anything", "without publishing", "no deploy needed", "không publish") is a
// boundary on the work, not a ship order: it must not claim the release row nor make the route ambiguous.
const NEGATED_RELEASE_RE = /(?:\b(?:do\s+not|don['’]?t|dont|never|without|avoid|no|not)\s+(?:[\w-]+\s+){0,2}?|(?<![\p{L}\p{N}_])(?:không|khong|đừng|dung|chưa|chua)\s+(?:[\p{L}-]+\s+){0,2}?)(?:publish\w*|release[sd]?|deploy\w*|ship\s+it|cut\s+a\s+release|bump\s+(?:the\s+)?version|phát\s+hành|phat\s+hanh)\b/giu;
const stripNegatedRelease = (text) => String(text ?? '').replace(NEGATED_RELEASE_RE, ' ');
// "add a deploy button", "fix the release script": the word names the thing being edited, not an order to ship.
const RELEASE_AS_NOUN_RE = /\b(a|an|the|this|that|our|add|fix|update|implement|create|build|write|edit|rename|remove)\s+((?:(?:the|a|an|this|our|new)\s+)?)(?:publish|release|deploy)\s+(?=(?:button|page|screen|notes|script|docs|documentation|guide|workflow|pipeline|form|dialog|modal|icon|menu|tab|config|log|history)\b)/giu;
// "run the release script" is the ship order itself; there the noun keeps its release word.
const RUNS_IT_RE = /(?<![\p{L}\p{N}_])(?:re-?run|run|(?:re)?start|re-?trigger|trigger|execute|continue|resume|launch|invoke|kick\s+off|chạy|chay|tiếp\s+tục|tiep\s+tuc)\s+$/iu;
// Vietnamese puts the noun first: "nút phát hành" (release button), "ghi chú phát hành" (release notes).
const VI_RELEASE_AS_NOUN_RE = new RegExp(`(?<![\\p{L}\\p{N}_])(nút|nut|ghi\\s+chú|ghi\\s+chu|trang|ngày|ngay|màn\\s+hình|man\\s+hinh|tính\\s+năng|tinh\\s+nang|chức\\s+năng|chuc\\s+nang|lịch|lich)\\s+${VI_RELEASE}`, 'giu');
const stripReleaseNoun = (text) => text.replace(RELEASE_AS_NOUN_RE, (whole, lead, article, at) => (
  RUNS_IT_RE.test(text.slice(0, at)) && /^(?:script|workflow|pipeline)\b/i.test(text.slice(at + whole.length)) ? whole : `${lead} ${article}`))
  .replace(VI_RELEASE_AS_NOUN_RE, '$1 ');

// --- Routing-orchestration signals (reference/clone/SQL/reuse/run-all) -------
// Shared vocabulary for the discriminators below AND for the additive route
// summary fields route-task.mjs emits (referenceTargets/cloneIntent/sqlIntent/
// reuseFirst/goalScope). Kept here so both router surfaces read one definition.
// Reference-based ask: "like the Customer page", "làm giống trang Customer",
// "same as module Y", "using validation from Z" — resolve the named source.
const REFERENCE_TARGET_RE = /(?:\b(?:like|same\s+as|similar\s+to|based\s+on|modell?ed\s+(?:on|after))\s+(?:the\s+|this\s+|that\s+|our\s+)?(?:existing\s+)?(?:[\w-]{1,32}\s){0,2}(?:page|screen|module|component|view|flow|dropdown|select|form|report)\b)|\b(?:page|screen|module|component|view|flow)\b[^\n?]{0,32}\b(?:like|same\s+as)\b|(?<![A-Za-z0-9_])(?:giống|giong|tương\s+tự|tuong\s+tu|như)\s+(?:cái\s+)?(?:trang|page|module|component|tính\s+năng|tinh\s+nang|man\s+hình|view)|(?<![A-Za-z0-9_])(?:trang|page|module|component|man\s+hình)\s+(?:giống|giong|tương\s+tự|tuong\s+tu)|\b(?:using|reuse(?:d)?)\s+(?:the\s+)?(?:validation|logic|pattern|structure|style)\b[^\n?]{0,32}\bfrom\b/i;
// Clone ask: duplicate a named surface ("clone the Customer page", "nhân bản
// trang này", "copy the login screen"). A bare "clone the repo" (git) and a
// bare "copy" without a surface noun stay unmatched.
const CLONE_INTENT_RE = /(?:\b(?:clone|duplicate|copy)\s+(?:the\s+|this\s+|that\s+|our\s+|my\s+)?(?:existing\s+)?[\w-]{0,32}\s?(?:page|screen|module|component|feature|view|flow|form)\b)|(?<![A-Za-z0-9_])(?:nhân\s+bản|nhan\s+ban|sao\s+chép|sao\s+chep)(?![A-Za-z0-9_])/i;
// Exact-copy / parity ask (owner 2026-12-11: "y chang QAS", "giống hệt", "identical", QAS->PRD):
// the target must equal the source with nothing missed, so the route asks for a full source
// inventory up front. Counts as a clone ask; a plain "làm giống trang X" stays a reference ask.
const PARITY_INTENT_RE = /(?<![A-Za-z0-9_])(?:y\s+(?:chang|hệt|het|như\s+đúc)|giống\s+(?:hệt|y\s+(?:chang|hệt))|giong\s+(?:het|y\s+chang))(?![A-Za-z0-9_])|\b(?:identical|exact)\s+(?:copy|replica|clone|mirror)\s+of\b|\breplicate\s+(?:the\s+|this\s+|our\s+)?(?:[\w-]{1,32}\s)?(?:schema|database|db|tables?|env(?:ironment)?|setup|page|screen|module|feature|component)\b|\b(?:schema|data|env(?:ironment)?)\s+parity\b|\b(?:schema|database|db|tables?|env(?:ironment)?|data|module|page|screen)\b[^\n]{0,30}\bin\s+parity\s+with\b|\b(?:qas|uat|stag(?:e|ing)|sit)\s*(?:->|→|sang|to|qua)\s*(?:prd|prod(?:uction)?)\b|\b(?:migrate|deploy|sync|promote|copy|clone|đồng\s+bộ|dong\s+bo|chuyển|chuyen)\b[^\n]{0,40}\b(?:dev|test)\s*(?:->|→|sang|to|qua)\s*(?:prd|prod(?:uction)?)\b|\b(?:prd|prod(?:uction)?)\b[^\n]{0,40}(?:giống|giong|same\s+as)\s+(?:bên\s+|ben\s+)?(?:qas|uat|stag(?:e|ing))\b/i;

// A question about an env move ("why does the UAT to PRD job fail?") is not a copy ask unless it
// also carries a change verb; statements keep the plain regex result.
const PARITY_QUESTION_RE = /\?\s*$|^\s*(?:why|what|how|when|where|which|who|is|are|does|do|did|can|could|tại\s+sao|vì\s+sao|sao|có\s+phải)(?![\p{L}\p{N}_])/iu;
const PARITY_CHANGE_VERB_RE = /(?<![\p{L}\p{N}_])(?:create|make|copy|clone|build|migrate|deploy|sync|generate|add|port|replicate|tạo|làm|chuyển|đồng\s+bộ|dong\s+bo|nhân\s+bản|sao\s+chép)(?![\p{L}\p{N}_])/iu;
function hasParityIntent(text) {
  if (!PARITY_INTENT_RE.test(text)) return false;
  return !PARITY_QUESTION_RE.test(text) || PARITY_CHANGE_VERB_RE.test(text);
}
// Bare UI-ambiguous words (view/column/table/schema/cột/bảng) only count as SQL work
// next to SQL context: a DB word, a DDL phrase, a snake_case identifier, or a .sql file.
// "View the logs" / "a column of buttons" stay ordinary UI language.
const SQL_STRONG_RE = /(?:\.sql\b)|stored\s+(?:procedure|function)|\b(?:sql|ddl|dml|plpgsql|postgres(?:ql)?|mysql|sqlite)\b|\b(?:create|alter|drop|truncate)\s+(?:or\s+replace\s+)?(?:(?:a|an|the|new)\s+)?(?:\w+\s+)?(?:table|view|schema|function|procedure)\b/i;
const SQL_WEAK_RE = /(?<![A-Za-z0-9_])(?:view|column|table|schema|cột|bảng|cot|bang)(?![A-Za-z0-9_])/gi;
const SQL_IDENT_RE = /\b[a-z]+(?:_[a-z0-9]+){1,}\b/;
function hasSqlIntent(text) {
  const t = String(text ?? '');
  if (SQL_STRONG_RE.test(t)) return true;
  const weak = new Set((t.match(SQL_WEAK_RE) || []).map((w) => w.toLowerCase()));
  if (weak.size === 0 || /\bcolumn\s+of\b/i.test(t)) return false;
  // A column+table pair, or a bare DB word beside a snake_case identifier, is schema work.
  const pair = (weak.has('column') || weak.has('cột') || weak.has('cot')) && (weak.has('table') || weak.has('bảng') || weak.has('bang'));
  return pair || SQL_IDENT_RE.test(t);
}
// The SQL ask touches shape/data rather than a read-only query — routes the
// migration row instead of a feature build.
const SQL_SCHEMA_RE = /(?<![A-Za-z0-9_])(?:ddl|alter|drop|(?:create|alter|drop|truncate)\s+table|(?:add|drop|rename|change|modify|update|thêm|xóa|xoá|sửa|sua|(?:đổi|doi)(?:\s+(?:tên|ten))?)\s+(?:a\s+|the\s+|new\s+|một\s+)*(?:column|cột|cot)(?!\s+of\b)|kiểu\s+dữ\s+liệu|kieu\s+du\s+lieu|data\s?type|not\s+null|constraint|migration|migrate)(?![A-Za-z0-9_])/i;
// Explicit delegation order: the user themself asks for a worker/subagent to implement
// ("Delegate the implementation to a worker agent", "have a subagent implement it"). That is an
// opt-in to the orchestrated path (Tier 3 orchestrates, Tier 2 implements, integration verified by
// the orchestrator), so it lifts the small-feature fast path into feature-implementation. Live omp
// run: this exact order stayed on small-feature (explicit-local-target fast path, subagents
// suppressed) and the Tier 3 main implemented nothing of the delegation. Bare mentions of the
// words ("worker thread", "the delegate pattern") do not match; negated orders ("don't delegate")
// veto.
const DELEGATION_ORDER_RE = /\bdelegat(?:e|ing)\b[^.\n]{0,80}?\bto\s+(?:an?\s+|the\s+|your\s+)?(?:[\w-]+\s+){0,2}?(?:worker|sub-?agents?|agents?|implementer)\b|\b(?:use|spawn|dispatch|launch|assign|have|let)\s+(?:an?\s+|the\s+|your\s+)?(?:[\w-]+\s+)?(?:worker|sub-?agents?|implementer)(?:\s+agent)?\s+(?:to|for)\b|(?<![A-Za-z0-9_])giao\s+(?:việc\s+)?cho\s+(?:worker|sub-?agent|agent)/i;
const DELEGATION_NEGATED_RE = /\b(?:don['’]?t|do\s+not|never|without|avoid|no\s+need\s+to)\s+(?:[\w-]+\s+){0,2}?(?:delegat\w*|(?:use|spawn|dispatch)\s+(?:an?\s+|any\s+)?(?:worker|sub-?agents?))|\bno\s+(?:worker|sub-?agents?|delegation)\b|\b(?:inline|yourself)\s+(?:only|not)\b/i;
export function hasDelegationOrder(text) {
  const t = String(text ?? '');
  return DELEGATION_ORDER_RE.test(t) && !DELEGATION_NEGATED_RE.test(t);
}
// Reuse-first ask: "use the existing/core function", "dùng hàm có sẵn",
// "tái sử dụng" — search for the function before writing a new one.
const REUSE_FIRST_RE = /(?:\buse\s+(?:the\s+)?(?:existing|core|shared|same|current)\b)|(?:\buse\s+[\w.]+\s+from\s+(?:the\s+)?(?:core|shared|utils?|common|lib)\b)|\b(?:existing|core|shared)\s+(?:function|helper|util(?:ity|ities)?|service|component)\b|\breuse\b|(?<![A-Za-z0-9_])(?:tái\s+sử\s+dụng|tai\s+su\s+dung)|(?<![A-Za-z0-9_])(?:dùng|dung|dựa|dua)\s+(?:vào\s+|vao\s+)?(?:hàm|ham)(?:\s+(?:có\s+sẵn|co\s+san|sẵn\s+có|san\s+co|đã\s+có|da\s+co|cũ|cu))?(?![A-Za-z0-9_])/i;
// Run-all goal scope: the prompt queues the WHOLE remaining backlog, never a
// single named task (single-task refs veto below). A scope signal only — it
// must never set mutation permission by itself.

// One bounded derivation for the route summary signals. Pure — no I/O. Both
// router surfaces call this; the discriminators above read the same booleans
// through buildRouteSignals so the route fields and playbook row selection
// cannot diverge.
export function deriveRouteOrchestrationSignals({ promptText = '', commandText = '' } = {}) {
  const signalText = [promptText, commandText]
    .map((value) => squeezeRuns(value || '').trim().toLowerCase())
    .filter(Boolean)
    .join('\n');
  if (!signalText) {
    return { referenceTarget: false, cloneIntent: false, parityIntent: false, sqlIntent: false, sqlSchemaChange: false, reuseFirst: false, runAll: false };
  }
  return {
    referenceTarget: REFERENCE_TARGET_RE.test(signalText),
    cloneIntent: CLONE_INTENT_RE.test(signalText) || hasParityIntent(signalText),
    parityIntent: hasParityIntent(signalText),
    sqlIntent: hasSqlIntent(signalText),
    sqlSchemaChange: hasSqlIntent(signalText) && SQL_SCHEMA_RE.test(signalText),
    reuseFirst: REUSE_FIRST_RE.test(signalText),
    runAll: isRunAllRequest(signalText),
  };
}

// session-pickup discriminator needs the resumable-record check. ASYNC scan
// (W3-PB2): the resolve path runs inside hook processes where a sync
// readdirSync parks the event loop and can starve the hook self-deadline.
async function hasResumableRecord(projectRoot) {
  if (!projectRoot) return false;
  try {
    const runsDir = path.join(projectRoot, '.ukit', 'storage', 'runs');
    const entries = await fs.readdir(runsDir, { withFileTypes: true });
    return entries.some((entry) => entry.isFile() && entry.name.endsWith('.json'));
  } catch {
    return false;
  }
}

// ARCH §Routing Decision Table — the 15 work-group rows + the handoff-cycle
// escape row (ARCH's 16th row: multi-task cycle / gated pipeline → per-task
// playbook, never a file of its own). Row order is ARCH order; a row matches
// when any trigger hits AND its discriminator passes. Discriminators split the
// confusable pairs named in ARCH — they are the contract, triggers are hints.
export const PLAYBOOK_ROUTING_TABLE = Object.freeze([
  {
    workGroup: 'small-feature',
    playbookId: 'small-feature',
    lanes: ['local-fix', 'local-build'],
    triggers: [/create|add|write|build|implement|scaffold|tạo|thêm|update|\b(?:them|tao)\s+(?:nut|tinh\s+nang|chuc\s+nang|man\s+hinh|trang|cot|truong)\b/i],
    // confusable pair 1: no escalation trigger AND single-surface scope. The
    // `!s.escalated` clause is the BL-010 fast-path guard — any derived
    // floor-raising trigger (the six listed triggers map to risk codes +
    // contract signals) escalates to feature-implementation. Reference-driven,
    // clone, reuse-first and SQL-schema asks take the same escape: they name a
    // source of truth or a data contract the small path must not gloss over.
    discriminator: (s) => !s.instructionAudit && !s.escalated && !s.contractSignal && !s.multiSurface && !s.sqlSchemaChange && !s.referenceTarget && !s.cloneIntent && !s.reuseFirst && !s.delegationOrdered && !s.perfImproveOrder && s.changeVerbOrCreate
      // "update the parser to fix the crash": a defect with no create verb is a bug-fix order, not a small feature.
      && !(s.defectIdx !== -1 && s.createIdx === -1),
    fastPath: 'small-feature',
  },
  {
    workGroup: 'feature-implementation',
    playbookId: 'feature-implementation',
    lanes: ['local-build', 'shared-edit', 'map-impact'],
    triggers: [
      /implement|add|create|build|integrat|ship|deliver|wir(?:e|ed|ing)/i,
      REFERENCE_TARGET_RE,
      CLONE_INTENT_RE,
      PARITY_INTENT_RE,
      REUSE_FIRST_RE,
    ],
    // confusable pairs 1/5/8: articulated contract OR ≥1 escalation trigger OR
    // a reference/clone/reuse-driven ask — and the ask is not a disposable
    // spike nor the ship chain itself. The reference/clone/reuse clauses only
    // claim when no defect verb leads the ask ("fix login like signup" stays
    // bug-fix); an escalation raised by SQL schema work yields to the
    // migration row instead of capturing the build lane.
    discriminator: (s) => !s.instructionAudit && (
      (s.contractSignal || s.multiSurface || (s.escalated && !s.sqlSchemaChange) || s.wiredShipAsk)
      || ((s.referenceTarget || s.cloneIntent || s.reuseFirst || s.delegationOrdered) && s.defectIdx === -1)
    ) && !s.disposable && !s.releaseAsk && !(s.defectIdx !== -1 && s.createIdx === -1),
  },
  {
    workGroup: 'bug-fix',
    playbookId: 'bug-fix',
    lanes: ['find-cause'],
    triggers: [/fix|bug|defect|broken|crash|regression|not working|doesn['’]?t work|won['’]?t work|fails?|failing|không hoạt động|lỗi|\b(?:sua|bi)\s+loi\b/i],
    // confusable pairs 3/4: deterministic repro (no live/intermittent signal,
    // or a test-harness repro), and a change is requested — not an
    // explanation ask, not a verification ask. ARCH §Fast-Path Separation:
    // bug-fix is the second fast path (TASK-009 owns the completion floor).
    fastPath: 'bug-fix',
    // T-026 review fix: a skill-ask that happens to mention a fix ("make this
    // repeated fix flow a skill") is skill-authoring, not a defect order.
    discriminator: (s) => !s.explanationAsk && !s.questionAsk && !s.forensicsSignal && !s.checkFirst && !s.skillAsk && !s.instructionAudit && !s.standingPolicy,
  },
  {
    workGroup: 'investigation',
    playbookId: 'investigation',
    lanes: ['find-cause', 'map-impact'],
    triggers: [/how does|how do|why does|why do|why is|why are|explain|what happens|investigate|understand how|validate the assumption|find out why|figure out (?:why|what)|where (?:does|do)\b|which (?:callers|modules|files)|who (?:calls|uses)|tại sao|tai sao|vì sao|như thế nào|thế nào|(?<![\p{L}\p{N}_])(?:giải\s+thích|giai\s+thich)(?![\p{L}\p{N}_])/iu],
    // confusable pair 4: explanation asked, no change requested.
    discriminator: (s) => !s.instructionAudit && !s.changeRequested && !s.fixOrderedAfter && !s.runAll && !worksAfterQuestion(s.signalText) && !VI_ASK_THEN_RERUN_RE.test(s.signalText) && !s.forensicsSignal && !(s.measurable && PERFORMANCE_TRIGGER_RE.test(s.signalText)) && !s.perfImproveOrder,
  },
  {
    workGroup: 'runtime-forensics',
    playbookId: 'runtime-forensics',
    lanes: ['find-cause'],
    triggers: [/\bhangs?\b|\bleaks?\b|\bleaking\b|memory (?:keeps )?growing|sometimes|thỉnh thoảng|đôi khi|(?<![\p{L}\p{N}_])treo(?![\p{L}\p{N}_])|intermittent|flaky|occasionally|about \d+ in \d+|\bin 5\b|cpuprofile|\bheap\b|dropped.*artifact/iu],
    // confusable pair 3: no deterministic repro — a named test-harness
    // failure IS a repro and stays bug-fix.
    discriminator: (s) => !s.instructionAudit && !s.testHarness && !s.questionAsk,
  },
  {
    workGroup: 'refactor',
    playbookId: 'refactor',
    lanes: ['shared-edit', 'map-impact'],
    // V5-13 Lean Code: consolidating duplicated code or deleting dead code is a structure-only change.
    triggers: [/extract|rename|restructure|refactor|split|migrate all callers/i, LEAN_CODE_TRIGGER_RE, VI_REFACTOR_RE],
    // confusable pair 7: behavior must not change — no data/contract move. A Lean-only hit claims the row
    // only as a Lean order (no defect/create/question/perf/read-only ask) so it never collides with the
    // bug-fix, small-feature, investigation or performance rows.
    discriminator: (s) => !s.instructionAudit && !s.dataMove && !s.sqlSchemaChange && !fixesDefect(s.signalText)
      && (/extract|rename|restructure|refactor|split|migrate all callers/i.test(s.signalText) || VI_REFACTOR_RE.test(s.signalText) || s.leanCodeOrder),
  },
  {
    workGroup: 'performance',
    playbookId: 'performance',
    lanes: ['local-build', 'find-cause'],
    triggers: [/slow|perf|takes? ~?\d|latency|optimi[sz]e|speed up|(?<!\d)\d+ ?(?:ms|s|seconds?|minutes?)\b|baseline/i, PERF_IMPROVE_RE, VI_OPTIMIZE_SLOW_RE, VI_PERF_RE],
    // confusable pair: measured baseline exists or is step 1 — a live/
    // intermittent symptom is runtime-forensics, not performance. BL-022:
    // unmeasured slowness (trigger hit, !measurable, no other row claim)
    // emits the investigation playbookId in resolvePlaybookId below — this
    // row still refuses it here so measurable stays the split column.
    // G22: a speed-improvement order with no defect verb claims the row unmeasured too (baseline is step 1).
    discriminator: (s) => !s.instructionAudit && (s.measurable || s.perfImproveOrder) && !s.forensicsSignal,
  },
  {
    workGroup: 'architecture-decision',
    playbookId: 'architecture-decision',
    lanes: ['map-impact', 'shared-edit'],
    triggers: [/should we|choose between|which is better|design fork|pick between|versus|\bvs\b/i],
    // a decision must be recorded, not prototyped — and an explanation ask
    // ("how does X pick") is investigation, not a fork.
    discriminator: (s) => !s.instructionAudit && !s.explanationAsk && !s.disposable,
  },
  {
    workGroup: 'prototype',
    playbookId: 'prototype',
    lanes: ['local-build'],
    triggers: [/spike|prototype|try (?:a|out|the)|proof[- ]of[- ]concept|\bpoc\b|experiment/i],
    // confusable pair 5: a disposable artifact settles the fork — a spike ask
    // that demands wiring/shipping is a feature ask, not disposable.
    discriminator: (s) => !s.instructionAudit && s.disposable,
  },
  {
    workGroup: 'migration',
    playbookId: 'migration',
    lanes: ['shared-edit', 'map-impact'],
    triggers: [
      /migrat|move (?:the |this |all )?[\w-]*|new schema|port (?:the|to)/i,
      VI_DATA_MOVE_RE,
      // SQL schema work pairs a change verb with a shape noun even without a
      // "migrate" verb — "sửa cột so_created_date trong view", "alter the
      // users table". A bare noun ("fix the users table") is not enough —
      // defect-led asks stay bug-fix.
      /(?:\b(?:alter|drop|add|remove|rename|modify|change|resize)\b[^\n]{0,24}?\b(?:column|table)s?\b)|(?<![A-Za-z0-9_])(?:sửa|sua|(?:đổi|doi)(?:\s+(?:tên|ten))?|thay|chỉnh|chinh|thêm|them|xóa|xoa|cập\s+nhật|cap\s+nhat)\s+(?:cột|bảng|cot|bang)/i,
    ],
    // confusable pair 7: behavior change + data/contract move (rollback needed).
    // A SQL ask that touches shape (column/table/schema vocabulary) is the same
    // class even without an explicit move verb — unless a defect verb leads the
    // ask ("fix the users table" stays bug-fix).
    discriminator: (s) => !s.instructionAudit && !(VI_DATA_MOVE_RE.test(s.signalText) && fixesDefect(s.signalText)) && (s.dataMove || (s.sqlIntent && s.sqlSchemaChange && s.defectIdx === -1)),
  },
  {
    workGroup: 'verification',
    playbookId: 'verification',
    lanes: ['local-fix', 'review-release'],
    // "kiểm tra" is "check"; "rà soát" is "review" and, like English review, does not make a defect ask a check ("rà soát lỗi đăng nhập" stays bug-fix).
    triggers: [/\bverify\b|\bcheck\b|\bconfirm\b|\bprove\b|\bvalidate\b|\bassert\b|kiểm tra/iu, RUN_CHECK_RE],
    // the ask IS a check — a check verb leads, or no defect verb exists at all.
    // A build/create verb that leads the ask makes the check its closing step ("implement X … then run the
    // tests and confirm"), not the ask itself — the build row owns it instead of tying into ambiguity.
    discriminator: (s) => !s.instructionAudit && s.checkIdx !== -1 && (s.checkFirst || s.defectIdx === -1) && !s.buildLeadsCheck,
  },
  {
    workGroup: 'skill-evaluation',
    playbookId: 'skill-evaluation',
    lanes: ['local-build', 'review-release'],
    triggers: [/make (?:this|it)(?: [\w-]+)* a skill|(?:convert|turn|extract)[\w -]*skill|did (?:this|the|a) [\w -]*(?:help|improve)|skill[- ]evaluation|(?:new|the) [\w-]*skill (?:improve|help)|score (?:the|a) skill/i, INSTRUCTION_AUDIT_RE, ...INSTRUCTION_AUDIT_WEAK],
    // confusable pair 6: measuring a behavior change, not checking an artifact.
    // A guidance audit mentioned after a leading fix/check/release ask is a step of that ask.
    discriminator: (s) => s.skillAsk || s.instructionAudit || !s.instructionAuditMention,
  },
  {
    workGroup: 'session-pickup',
    playbookId: 'session-pickup',
    lanes: ['local-fix', 'local-build'],
    triggers: [/làm tiếp|resume|continue|pick (?:it|this) back up/i],
    // confusable pair 2: a prior resumable record must exist — never
    // fabricate continuity on a fresh goal.
    // An instruction audit that says "continue" incidentally stays skill-evaluation.
    discriminator: (s) => s.hasResumableRecord && !s.instructionAudit,
  },
  {
    workGroup: 'autonomous-run',
    playbookId: 'autonomous-run',
    lanes: ['shared-edit', 'map-impact'],
    triggers: [/finish (?:this|the) backlog|bounded (?:long )?goal|finish the (?:task|list|queue)/i],
    // confusable pair 2: a fresh bounded goal — a prior resumable record
    // would make this session-pickup territory.
    discriminator: (s) => !s.hasResumableRecord,
  },
  {
    workGroup: 'release',
    playbookId: 'release',
    lanes: ['review-release'],
    triggers: [/publish|ship it|release|bump (?:the )?version|cut a release|tag (?:the )?release|deploy/i, new RegExp(VI_RELEASE, 'iu')],
    // confusable pair 8: the ask IS the ship chain — "add changelog entry"
    // stays small-feature.
    discriminator: (s) => !s.instructionAudit && s.releaseAsk && !s.questionAsk && !s.checkGatesRelease,
  },
  {
    // ARCH row 16: multi-task cycle / gated change → per-task playbook inside
    // the handoff pipeline. There is no file for this row; it resolves a
    // workGroup so the route names the pipeline instead of a playbook.
    workGroup: 'handoff-cycle',
    playbookId: null,
    lanes: [],
    triggers: [/handoff|multi[- ]?task cycle|task pipeline|execute the (?:plan|pipeline)/i],
    path: 'handoff',
    discriminator: () => true,
  },
]);

const PLAYBOOK_TO_WORKGROUP = Object.freeze(Object.fromEntries(
  PLAYBOOK_ROUTING_TABLE
    .filter((row) => row.playbookId)
    .map((row) => [row.playbookId, row.workGroup]),
));

// C88 FR-009: sub-playbooks are file-level records on an existing work
// group's row — they ship no routing-table row of their own (SPEC §3), so
// this map is the bridge from record id to host workGroup. Record hygiene
// only: `loadRegistry` would otherwise emit `workGroup: null` for these
// files; routing never resolves them as targets.
export const SUB_PLAYBOOK_WORKGROUP = Object.freeze({
  hillclimb: 'performance',
  shipping: 'release',
  'autopilot-full': 'release',
  'worktree-cleanup': 'session-pickup',
});

const PERFORMANCE_ROW = PLAYBOOK_ROUTING_TABLE.find((row) => row.workGroup === 'performance');
const INVESTIGATION_ROW = PLAYBOOK_ROUTING_TABLE.find((row) => row.workGroup === 'investigation');

function matchFirst(text, regexes) {
  for (const regex of regexes) {
    const index = text.search(regex);
    if (index !== -1) return index;
  }
  return -1;
}

// "thêm" is both the order "add" and the adverb "more/additional". The order
// leads its clause ("thêm nút Save", "giúp tôi thêm …"); the adverb trails a
// verb/noun ("học hỏi gì thêm", "tích hợp thêm ý tưởng") or is the word under
// discussion ("thêm cũng có nghĩa là more"). Only the order counts as create.
const THEM_ORDER_LEAD = new Set(['hãy', 'hay', 'giúp', 'giùm', 'cho', 'tôi', 'mình', 'em', 'anh', 'bạn', 'và', 'rồi', 'thì', 'cần', 'lại', 'luôn', 'lòng', 'please']);
function stripAdverbialThem(text) {
  return text
    .replace(/(^|[\s.,;:!?])thêm(?=\s+(?:cũng|có nghĩa|nghĩa là|là|nữa)(?![\p{L}\p{N}_]))/giu, '$1 ')
    .replace(/(?<!\S)(\S{1,40})(\s+)thêm(?![\p{L}\p{N}_])/giu, (match, prev, space) => {
      if (/[.,;:!?]$/.test(prev) || THEM_ORDER_LEAD.has(prev.toLowerCase())) return match;
      return `${prev}${space}    `;
    });
}

// Lane-implied playbook when no table row claimed the prompt: the lane definition
// (not the wording) names the work class — a local defect fix is bug-fix, a local
// build is small-feature, a shared-surface change is feature-implementation, an
// impact map of a data/platform change is migration, a root-cause hunt on a
// defect symptom is bug-fix. Questions never take a fallback.
const IMPACT_MIGRATION_RE = /\b(?:upgrade|migrat\w*|drop|convert|switch|move)\b|nâng|chuyển|(?:đổi|doi)\s+(?:format|định dạng|schema)/iu;
const FAULT_SYMPTOM_RE = /\b(?:error|exception|throws?|crash\w*|fail\w*|timeouts?|broken)\b|lỗi|báo lỗi|\b(?:sua|bi)\s+loi\b/iu;
// Symptom wording of a misbehaving feature ("returns 500", "never responds", "doesn't save",
// "wrong total", "không lưu được", "hiển thị sai"); also vetoes the standing-policy early return.
const SYMPTOM_RE = /\b(?:returns?\s+(?:null|undefined|nothing|empty|[45]\d\d)\b|(?:never|not|n't|fails?\s+to)\s+(?:responds?|save[sd]?|work(?:s|ing)?|load(?:s|ed|ing)?|show(?:s|n)?|updates?)|doesn't\s+\w+|does\s+not\s+\w+|wrong|incorrect|empty|null|undefined|blank\s+(?:page|screen)|white\s+(?:page|screen)|produces?\s+(?:an?\s+)?(?:empty|blank|wrong))\b|(?<![\p{L}\p{N}_])(?:sai|trắng trang|không\s+(?:hề\s+)?(?:lưu|hoạt động|chạy|hiển thị|load|phản hồi|hiện|validate|kiểm tra|check|verify)|hiển thị sai)(?![\p{L}\p{N}_])/iu;
// Local-fix defect signal from expected-behavior wording: drops the policy/preference words
// (instead, only, when, if, after) that also appear in plain change orders.
const LOCAL_FIX_BEHAVIOR_RE = /\b(?:should|must|before|restrict|empty|null|undefined)\b|(?<![\p{L}\p{N}_])(?:nên|khi|chưa|bị|chặn|lại|trước khi|sau khi)(?![\p{L}\p{N}_])/iu;
function laneFallbackRow(s) {
  // Only a concrete order qualifies: a fallback never fires on a question, a
  // standing policy, a bare resume, or a prompt with no change/create verb.
  if (s.questionAsk || s.explanationAsk || s.standingPolicy) return null;
  // Standing-policy wording ("always/never/from now on …") is a rule, not a defect or task.
  if (/\b(?:always|never|from now on|going forward)\b|luôn luôn|không bao giờ/iu.test(s.signalText)
    && !FAULT_SYMPTOM_RE.test(s.signalText) && !SYMPTOM_RE.test(s.signalText)) return null;
  // The local-fix lane is itself the order to change existing behavior ("make X do Y", "chặn lại").
  if (s.executionMode !== 'local-fix' && !s.changeVerbOrCreate) return null;
  const byGroup = (g) => PLAYBOOK_ROUTING_TABLE.find((row) => row.workGroup === g) ?? null;
  switch (s.executionMode) {
    case 'local-fix': return s.defectIdx !== -1 || FAULT_SYMPTOM_RE.test(s.signalText) || SYMPTOM_RE.test(s.signalText) || LOCAL_FIX_BEHAVIOR_RE.test(s.signalText) ? byGroup('bug-fix') : null;
    case 'local-build': return s.createIdx !== -1 ? byGroup('small-feature') : null;
    case 'shared-edit': return (s.changeRequested || s.createIdx !== -1) && !/\bmove\b/i.test(s.signalText) ? byGroup('feature-implementation') : null;
    case 'map-impact': return byGroup(IMPACT_MIGRATION_RE.test(s.signalText) ? 'migration' : 'investigation');
    case 'find-cause': return FAULT_SYMPTOM_RE.test(s.signalText) || (s.changeRequested && SYMPTOM_RE.test(s.signalText)) ? byGroup('bug-fix') : null;
    default: return null;
  }
}

// V5-13: a Lean trigger is a structure-only order only when a Lean imperative leads (before any explain ask),
// the prompt is not a question, and no defect, create, performance or read-only ask competes.
function leanCodeOrder(signalText, verbScanText, s) {
  if (!LEAN_CODE_TRIGGER_RE.test(signalText)) return false;
  if (s.defectIdx !== -1 || s.createIdx !== -1 || s.explanationAsk || s.consultLead) return false;
  if (FAULT_SYMPTOM_RE.test(signalText) || PERFORMANCE_TRIGGER_RE.test(signalText) || PERF_IMPROVE_RE.test(signalText)) return false;
  if (READ_ONLY_ASK_RE.test(signalText) || /\?\s*$/.test(signalText)) return false;
  const verbIdx = verbScanText.search(LEAN_ORDER_VERB_RE);
  if (verbIdx === -1 || (s.explainIdx !== -1 && s.explainIdx < verbIdx)) return false;
  return !s.questionAsk || verbIdx === verbScanText.search(/\S/);
}

// "add pagination to the table" is screen work on a table widget, not a schema or data move.
function isUiTableAsk(text) {
  return /\b(?:pagination|paging|sorting|tooltip|button|header|footer|checkbox|hover|padding|border|styling)\b/i.test(text)
    && !/\b(?:database|db|schema|migrat\w*|sql|ddl|columns?|postgres\w*|mysql|mariadb|sqlite|mssql|oracle|mongo\w*|supabase)\b|\b(?:drop|alter|truncate)\b/i.test(text);
}

async function buildRouteSignals({
  signalText,
  rawPromptText = '',
  executionMode,
  escalationTriggers,
  projectRoot,
}) {
  // C85-019b: question-tagged mutation verbs are asks, not orders. Strip
  // interrogative clauses from the verb scan BEFORE computing changeIdx —
  // "should I fix X?" and "X … chưa?" mention the verb as subject matter,
  // never as an imperative. A real order ("sửa file X cho tôi?") survives
  // because no consult pattern consumes its clause.
  const verbScanText = signalText
    .replace(/(?:^|[.!;\n][^\S\n]*)(?:should|shall|do|does|did|can|could|would|will|is|are|am)\s+(?:i|we|you)\s+[^\n?]*/g, ' ')
    .replace(/[^\n.,;?]{0,80}\b(?:chưa|chua|được không|duoc khong|đúng không|dung khong|không nhỉ|khong nhi|không|khong|rồi|roi|nhỉ|nhi|ạ|a)\s{0,16}[?.!]?\s{0,16}$/g, ' ')
    .replace(/\b(?:có|co)\s+(?:nên|nen|cần|can|phải|phai)\s+[^\n?]*/g, ' ')
    // A mid-prompt question clause ("học hỏi gì thêm … vậy.", "apply có tốt hơn
    // không, …") is an ask too — only true question particles close it here
    // ('rồi' stays out: "fix X rồi, chạy test" means "then").
    .replace(/[^\n.,;?]{0,80}(?:\b(?:không|khong|chưa|chua|được không|duoc khong|đúng không|dung khong|nhỉ)|(?<![A-Za-z0-9_])vậy)\s*[?.!,;]/g, ' ');
  const changeIdx = verbScanText.search(CHANGE_VERB_RE);
  // "fix the build": there `build` is the thing that is broken, not a create order.
  const createIdx = stripAdverbialThem(verbScanText)
    .replace(/\b(the|a|this|our|my|ci|broken|failing)(\s+(?:(?:ci|broken|failing)\s+)?)build\b/gi, '$1$2     ')
    // "tại sao build bị lỗi", "build fail": the build is what broke.
    .replace(/\bbuild(?=\s+(?:(?:bị|bi)\s+(?:lỗi|loi|fail)|fails?\b|failed\b|failing\b)(?!\s+(?:tests?|cases?)\b))/gi, '     ')
    .search(CREATE_VERB_RE);
  const explainIdx = signalText.search(EXPLAIN_ASK_RE);
  const defectIdx = signalText.search(DEFECT_TRIGGER_RE);
  const checkVerbIdx = withoutNegatedChecks(signalText).search(CHECK_VERB_RE);
  const runCheckIdx = changeIdx === -1 && createIdx === -1 ? verbScanText.search(RUN_CHECK_RE) : -1;
  const checkIdx = [checkVerbIdx, runCheckIdx].filter((i) => i !== -1).sort((a, b) => a - b)[0] ?? -1;
  const investigationIdx = signalText.search(INVESTIGATION_TRIGGER_RE);
  const consultLead = /(?:^|[.!;\n][^\S\n]*)(?:should|shall|do|does|did|can|could|would|will|is|are|am)\s+(?:i|we|you)\s+/
    .test(signalText)
    || /\b(?:co|có)\s+(?:nên|nen|cần|can|phải|phai)\s+/.test(signalText)
    || /\b(?:chưa|chua|được không|duoc khong|đúng không|dung khong|không nhỉ|khong nhi|nhỉ|nhi|rồi|roi)\s{0,16}[?.!]?\s{0,16}$/.test(signalText);
  const firstVerbIdx = [changeIdx, createIdx].filter((i) => i !== -1).sort((a, b) => a - b)[0] ?? -1;
  // "why is it broken? fix it": the question is followed by an order of its own, which is what the turn asks for.
  const fixOrderedAfter = ASKS_THEN_ORDERS_FIX.test(signalText);
  const explanationAsk = !fixOrderedAfter && explainIdx !== -1 && (firstVerbIdx === -1 || explainIdx < firstVerbIdx);
  const changeRequested = !consultLead && firstVerbIdx !== -1 && (explainIdx === -1 || firstVerbIdx < explainIdx);
  const checkFirst = checkIdx !== -1 && (defectIdx === -1 || checkIdx < defectIdx);
  const buildLeadsCheck = changeRequested && checkIdx !== -1 && firstVerbIdx !== -1 && firstVerbIdx < checkIdx;
  // C85-019: a QUESTION about a defect is not a defect order. The bug-fix floor
  // demands repro+root-cause receipts — demanding them on a "did it get fixed
  // yet?" turn forces edits nobody asked for (user-reported lock). Question
  // shape = '?', a leading/standalone interrogative in English or Vietnamese
  // (diacritics break \b, so Vietnamese particles test raw substrings), or a
  // status-check ask ('đã … chưa', '… or not'). Any interrogative shape with
  // NO change verb before it is a consult, never a fix order; 'fix X' without
  // a question mark still routes bug-fix.
  const questionShaped = /\?\s*$/.test(signalText)
    || /\b(how|why|what|when|which|where|who|is|are|does|do|did|can|could|would|should|will)\b/.test(signalText)
    || /(?:có|co)\s+(?:phải|phai)\s+/.test(signalText)
    || /(?:chưa|chua|được không|duoc khong|đúng không|dung khong|không nhỉ|khong nhi|thế nào|the nao|như thế nào|nhu the nao|tại sao|tai sao|là gì|la gi|bao giờ|bao gio|khi nào|khi nao|ở đâu|o dau|không biết|khong biet)/.test(signalText)
    || /(?:chưa|chua|đúng không|dung khong|không|khong)\s{0,16}[?.!]?\s{0,16}$/.test(signalText);
  const questionAsk = !fixOrderedAfter && questionShaped && !changeRequested;
  const referenceTarget = REFERENCE_TARGET_RE.test(signalText);
  const cloneIntent = CLONE_INTENT_RE.test(signalText) || hasParityIntent(signalText);
  const sqlIntent = hasSqlIntent(signalText);
  const reuseFirst = REUSE_FIRST_RE.test(signalText);
  return {
    signalText,
    executionMode,
    changeIdx,
    createIdx,
    explainIdx,
    defectIdx,
    checkIdx,
    investigationIdx,
    explanationAsk,
    fixOrderedAfter,
    changeRequested,
    questionAsk,
    checkFirst,
    buildLeadsCheck,
    changeVerbOrCreate: changeIdx !== -1 || createIdx !== -1,
    referenceTarget,
    cloneIntent,
    sqlIntent,
    sqlSchemaChange: sqlIntent && SQL_SCHEMA_RE.test(signalText),
    reuseFirst,
    delegationOrdered: hasDelegationOrder(signalText) && changeRequested,
    contractSignal: CONTRACT_SIGNAL_RE.test(signalText) || /\boauth\b/i.test(signalText),
    multiSurface: MULTI_SURFACE_RE.test(signalText),
    escalated: Array.isArray(escalationTriggers) && escalationTriggers.length > 0,
    disposable: (PROTOTYPE_TRIGGER_RE.test(signalText) || /\b(spike|disposable|throwaway)\b/i.test(signalText))
      && !WIRE_OR_SHIP_RE.test(signalText),
    wiredShipAsk: WIRE_OR_SHIP_RE.test(signalText),
    releaseAsk: RELEASE_TRIGGER_RE.test(stripReleaseNoun(stripNegatedRelease(signalText))),
    checkGatesRelease: checkFirst && /(?:trước khi|truoc khi|before)\s+(?:[\w-]+\s+){0,2}(?:release|publish|ship|deploy|phát hành)/i.test(signalText),
    forensicsSignal: FORENSICS_TRIGGER_RE.test(signalText)
      || (INTERMITTENT_RE.test(signalText) && !TEST_HARNESS_RE.test(signalText)),
    testHarness: TEST_HARNESS_RE.test(signalText),
    measurable: /\d/.test(signalText) || MEASURABLE_RE.test(signalText),
    perfImproveOrder: PERF_IMPROVE_RE.test(signalText) && !SPEED_FEATURE_RE.test(signalText) && defectIdx === -1 && !questionAsk && !explanationAsk,
    dataMove: (DATA_MOVE_RE.test(signalText) || VI_DATA_MOVE_RE.test(signalText)) && !isUiTableAsk(signalText),
    leanCodeOrder: leanCodeOrder(signalText, verbScanText, { defectIdx, createIdx, explainIdx, consultLead, questionAsk, changeRequested, explanationAsk }),
    hasResumableRecord: await hasResumableRecord(projectRoot),
    // BL-026 review fix: ask to convert/author a skill — beats defect verbs in
    // the same sentence ("make this repeated fix flow a skill").
    skillAsk: SKILL_ASK_RE.test(signalText),
    instructionAuditMention: instructionAuditMentioned(signalText),
    // Competing asks: any of these anywhere blocks a weak match; a strong match must come first.
    instructionAudit: instructionAuditLead(signalText, [defectIdx,
    [...signalText.matchAll(new RegExp(CHECK_VERB_RE.source, 'giu'))].map((m) => m.index), changeIdx, createIdx,
      stripReleaseNoun(stripNegatedRelease(signalText)).search(RELEASE_TRIGGER_RE), signalText.search(PERFORMANCE_TRIGGER_RE),
      signalText.search(FORENSICS_TRIGGER_RE), signalText.search(REFACTOR_TRIGGER_RE),
      signalText.search(DATA_MOVE_RE), signalText.search(/\bmemory usage\b/i),
      signalText.search(/\b(?:resume|left off|pick up where)\b|làm tiếp/i)], { questionAsk }),
    // A standing owner policy about bugs in general names no defect: it must not mint the bug-fix floor.
    standingPolicy: isStandingPolicyPrompt(rawPromptText || signalText) || isStandingConditionalDefect(rawPromptText || signalText),
  };
}

// BL-022: measurable = a stated or referenced measurement — a unit-bearing
// duration, a named measure (latency/baseline/benchmark/profile), or an
// explicit resource (cpu/memory/heap). Bare "slow"/"faster" vocabulary is a
// symptom, not a measurement: those asks route investigation instead.
const MEASURABLE_RE = /\b(latency|baseline|benchmark|profile|cpu|memory|heap|takes?|in (?<!\d)\d+ ?(?:ms|s|seconds?|minutes?)|(?<!\d)\d+ ?(?:ms|s|seconds?|minutes?)|seconds?|minutes?|ms\b)\b/i;

// --- Playbook file frontmatter (registry-strict variant) ---------------------
// Same fence grammar as src/core/userPlaybooks.js but `id:` + `lanes:` are
// REQUIRED — a registry file without them is malformed (FR-007), where the
// workflow-policy loader tolerates filename-stem ids.
function parsePlaybookMeta(raw, filePath) {
  // W3-PB1: normalize CRLF before fence matching — a Windows-authored
  // frontmatter block is still frontmatter, not malformed.
  const text = String(raw).replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) {
    return null;
  }
  const fenceIndex = text.indexOf('\n---', 3);
  if (fenceIndex === -1) {
    return null; // unterminated frontmatter
  }
  const metaText = text.slice(4, fenceIndex);
  const meta = {};
  for (const line of metaText.split('\n')) {
    const match = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (match) {
      meta[match[1]] = match[2].trim();
    }
  }
  const id = typeof meta.id === 'string' && meta.id !== '' ? meta.id : null;
  if (id === null) {
    return null; // no usable id
  }
  const lanesValue = meta.lanes ?? '';
  const inner = lanesValue.startsWith('[') && lanesValue.endsWith(']')
    ? lanesValue.slice(1, -1)
    : lanesValue;
  const lanes = inner
    .split(',')
    .map((lane) => lane.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
  // `lanes:` is REQUIRED for registry files — absent or empty means the file
  // declares no lane ownership and is malformed, not "any lane".
  if (lanes.length === 0) {
    return null;
  }
  const body = text.slice(fenceIndex + 4).replace(/^\n/, '');
  if (body.trim() === '') {
    return null; // empty body → not a playbook
  }
  return { id, lanes };
}

function registryCandidateDirs({ projectRoot, homeDir, builtinDir } = {}) {
  const candidates = [];
  if (projectRoot) {
    candidates.push({ dir: path.join(projectRoot, '.ukit', 'playbooks'), source: 'project' });
  }
  if (homeDir !== null) {
    const base = homeDir || os.homedir();
    candidates.push({ dir: path.join(base, '.ukit', 'playbooks'), source: 'user' });
  }
  const resolvedBuiltinDir = builtinDir ?? PACKAGE_BUILTIN_PLAYBOOK_DIR;
  candidates.push({ dir: resolvedBuiltinDir, source: 'builtin' });
  return candidates;
}

function inferWorkGroup(playbookId, recordId) {
  return PLAYBOOK_TO_WORKGROUP[playbookId]
    ?? Object.entries(PLAYBOOK_ID_ALIASES).find(([, fileId]) => fileId === recordId)?.[0]
    // BL-020 reverse alias: a record id that IS an alias (pre-rename user-dir
    // file) resolves the workGroup through its canonical playbook id.
    ?? PLAYBOOK_TO_WORKGROUP[PLAYBOOK_ID_ALIASES[recordId]]
    // C88 FR-009: sub-playbook records (no routing row) resolve their host
    // work-group through the frozen map.
    ?? SUB_PLAYBOOK_WORKGROUP[recordId]
    ?? null;
}

// Scan the three precedence dirs, first-wins per playbookId. Returns
// PlaybookRecord[] — valid records deduplicated by id (project > user >
// builtin); malformed files appear with frontmatterValid: false + reason so
// `ukit doctor` can warn without the route path paying for them.
export async function loadRegistry({ projectRoot = null, homeDir = null, builtinDir = null } = {}) {
  const byId = new Map();
  const records = [];
  for (const { dir, source } of registryCandidateDirs({ projectRoot, homeDir, builtinDir })) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue; // missing/unreadable tier — fall through
    }
    for (const entry of entries) {
      if (!entry.isFile() || !PLAYBOOK_NAME_RE.test(entry.name)) {
        continue;
      }
      const filePath = path.join(dir, entry.name);
      let raw;
      try {
        raw = await fs.readFile(filePath, 'utf8');
      } catch {
        continue;
      }
      const meta = parsePlaybookMeta(raw, filePath);
      if (meta === null) {
        records.push({
          playbookId: null,
          file: filePath,
          workGroup: null,
          lanes: [],
          frontmatterValid: false,
          source,
          reason: 'malformed-frontmatter',
        });
        continue;
      }
      if (byId.has(meta.id)) {
        continue; // higher-precedence tier already registered this id
      }
      const record = {
        playbookId: meta.id,
        file: filePath,
        workGroup: inferWorkGroup(meta.id, meta.id),
        lanes: meta.lanes,
        frontmatterValid: true,
        source,
      };
      byId.set(meta.id, record);
      records.push(record);
    }
  }
  return records;
}

// Delivery: the playbook body (frontmatter stripped, CRLF normalized) for
// injection into the routed turn. Bounded so a hand-edited user playbook can
// never flood the context; null on any read/parse failure (fail-open).
export const PLAYBOOK_BODY_MAX_CHARS = 2400;
export async function readPlaybookBody(filePath, { maxChars = PLAYBOOK_BODY_MAX_CHARS } = {}) {
  if (typeof filePath !== 'string' || filePath === '') return null;
  let raw;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
  const text = String(raw).replace(/\r\n/g, '\n');
  let body = text;
  if (text.startsWith('---\n')) {
    const fenceIndex = text.indexOf('\n---', 3);
    if (fenceIndex === -1) return null;
    body = text.slice(fenceIndex + 4).replace(/^\n/, '');
  }
  // A body cannot close the <ukit-playbook> wrapper early.
  body = body.trim().replace(/<\/ukit-playbook>/gi, '&lt;/ukit-playbook>');
  if (body === '') return null;
  if (body.length <= maxChars) return body;
  // Cut on a code-point boundary (never split a surrogate pair).
  // V5-06: the Reply contract is what the turn's reply is checked against, so it survives the cut.
  const replyAt = body.search(/^Reply:/m);
  const reply = replyAt >= 0 ? body.slice(replyAt).split(/\n[ \t]*\n|\nAsk the human\b/)[0].trim() : '';
  const tail = reply && replyAt > maxChars - reply.length - 1 && reply.length < maxChars / 2 ? `\n${reply}` : '';
  const room = maxChars - tail.length;
  const cut = Array.from(body.slice(0, room + 1)).slice(0, -1).join('').slice(0, room);
  return `${cut.trimEnd()}\n[…truncated — full text: ${filePath}]${tail}`;
}

// A project's own Playbook file outranks the ~/.ukit copy. Every line that sends an agent to read a Playbook by path
// carries this note, so the owner's version is the one that gets read. '' when the project has none (or on any failure).
export async function projectPlaybookNote({ projectRoot = null, skip = null } = {}) {
  if (!projectRoot) return '';
  try {
    const own = (await loadRegistry({ projectRoot, homeDir: null, builtinDir: '' }))
      .filter((r) => r.frontmatterValid && r.playbookId !== skip && r.playbookId !== (PLAYBOOK_ID_ALIASES[skip] ?? skip)).slice(0, 6);
    return own.length ? `This project has its own Playbook file; read it instead of the ~/.ukit copy: ${own.map((r) => `${r.playbookId} → ${r.file}`).join(' · ')}` : '';
  } catch {
    return '';
  }
}

function findRegistryRecord(records, playbookId) {
  const direct = records.find((r) => r.frontmatterValid && r.playbookId === playbookId);
  if (direct) return direct;
  // Aliases work both directions (BL-020): canonical → file name, and file
  // name → canonical when the record itself carries the pre-rename id.
  const aliasId = PLAYBOOK_ID_ALIASES[playbookId];
  if (aliasId) {
    const viaAlias = records.find((r) => r.frontmatterValid && r.playbookId === aliasId);
    if (viaAlias) return viaAlias;
  }
  const reverse = records.find(
    (r) => r.frontmatterValid && PLAYBOOK_ID_ALIASES[r.playbookId] === playbookId,
  );
  return reverse ?? null;
}

// resolvePlaybookId({promptText, executionMode, intentMode, escalationTriggers,
// projectRoot, homeDir, builtinDir, registry}) →
//   { playbookId|null, workGroup|null, lane, reason?, file?, source? }.
// Never throws on IO failure — the degrade contract is part of the shape.
export async function resolvePlaybookId({
  promptText = '',
  commandText = '',
  targetFile = null,
  executionMode = null,
  intentMode = null,
  escalationTriggers = [],
  projectRoot = null,
  homeDir = null,
  builtinDir = null,
  registry = null,
  riskSignals = [],
} = {}) {
  const lane = executionMode ?? null;
  try {
    // NFC first: every Vietnamese pattern here is written composed, and macOS input can arrive decomposed.
    const signalText = [repairAsFix(String(promptText || '').normalize('NFC')), commandText]
      .map((value) => String(value || '').normalize('NFC').trim().toLowerCase())
      .filter(Boolean)
      .join('\n');
    if (signalText === '') {
      return { playbookId: null, workGroup: null, lane, path: null, fastPath: null, reason: 'no-route-match' };
    }
    // Merge caller-supplied triggers with the deterministic derive — a caller
    // that computed none (schema stages off) must not blind the contract
    // discriminators to real escalation signals in the prompt.
    const floor = deriveRiskFloor({
      promptText,
      commandText,
      targetFile,
      executionMode,
      riskSignals,
    });
    const mergedTriggers = [...new Set([
      ...(Array.isArray(escalationTriggers) ? escalationTriggers : []),
      ...deriveEscalationTriggers(floor),
    ])];
    // A trivial lane (typo/label/constant) never carries a playbook ceremony.
    if (lane === 'tiny-fix' && mergedTriggers.length === 0) {
      return { playbookId: null, workGroup: null, lane, path: 'direct', fastPath: 'none', reason: 'trivial-lane' };
    }
    const signals = await buildRouteSignals({
      signalText,
      rawPromptText: String(promptText || '').normalize('NFC'),
      executionMode,
      escalationTriggers: mergedTriggers,
      projectRoot,
    });
    const matched = PLAYBOOK_ROUTING_TABLE.filter((row) => {
      if (matchFirst(signalText, row.triggers) === -1) {
        return false;
      }
      try {
        return row.discriminator(signals) === true;
      } catch {
        return false;
      }
    });
    // BL-022 (SPEC §14): unmeasured slowness — the performance trigger hit but
    // the row refused (!measurable / !forensicsSignal) and no other row
    // claimed the prompt — resolves through the investigation row instead of
    // degrading: the honest next step is "measure first". Emitted here rather
    // than as an investigation-row trigger so prompts that name slowness AND
    // hit a second row (e.g. "why is the migration slow") keep their existing
    // resolution instead of turning ambiguous.
    const unmeasuredSlowness =
      matched.length === 0
      && matchFirst(signalText, PERFORMANCE_ROW.triggers) !== -1
      && !signals.measurable
      && !signals.forensicsSignal;
    const laneFallback = matched.length === 0 && !unmeasuredSlowness ? laneFallbackRow(signals) : null;
    if (matched.length === 0 && !unmeasuredSlowness && !laneFallback) {
      // BL-010: a real prompt that no row claims is still a direct-in-session
      // route (ARCH §Routing Decision Table Path column) — path: 'direct',
      // fastPath: 'none' rather than null so route state records it honestly.
      return { playbookId: null, workGroup: null, lane, path: 'direct', fastPath: 'none', reason: 'no-route-match' };
    }
    if (matched.length > 1) {
      return {
        playbookId: null,
        workGroup: null,
        lane,
        path: 'direct',
        fastPath: 'none',
        reason: 'ambiguous-route',
        candidates: matched.map((row) => row.workGroup),
      };
    }
    const row = unmeasuredSlowness ? INVESTIGATION_ROW : (laneFallback ?? matched[0]);
    const resolvedLane = row.lanes.includes(executionMode)
      ? executionMode
      : (row.lanes[0] ?? lane);
    if (!row.playbookId) {
      // handoff-cycle: a pipeline row, never a file.
      return { playbookId: null, workGroup: row.workGroup, lane: resolvedLane, path: 'handoff', fastPath: 'none', reason: 'handoff-pipeline' };
    }
    const records = registry ?? await loadRegistry({ projectRoot, homeDir, builtinDir });
    const record = findRegistryRecord(records, row.playbookId);
    if (!record) {
      // Row matched but the file is not registered (deleted post-install, or
      // a playbook this cycle does not ship) — degrade to plain mode with the
      // group named; the route record notes playbookLoad: missing.
      return {
        playbookId: null,
        workGroup: row.workGroup,
        lane: resolvedLane,
        path: row.path ?? 'direct',
        // The route STILL resolves the fast path — the playbook file may be
        // deleted post-install, but the work group and its ceremony class are
        // what the escalation trigger contract operates on.
        fastPath: row.fastPath ?? 'none',
        reason: 'playbook-missing',
      };
    }
    return {
      playbookId: row.playbookId,
      workGroup: record.workGroup ?? row.workGroup,
      lane: resolvedLane,
      path: row.path ?? 'direct',
      fastPath: row.fastPath ?? 'none',
      file: record.file,
      source: record.source,
    };
  } catch {
    return { playbookId: null, workGroup: null, lane, path: null, fastPath: null, reason: 'registry-error' };
  }
}

// Call-site helper: derive escalation triggers from the route signals and
// resolve the playbook in one step. Both router surfaces merge the result into
// the route record — playbookId/workGroup on state + audit rows.
export async function resolvePlaybookRoute({
  promptText = '',
  commandText = '',
  targetFile = null,
  executionMode = null,
  intentMode = null,
  escalationTriggers = [],
  projectRoot = null,
  homeDir = null,
  builtinDir = null,
  registry = null,
} = {}) {
  const floor = deriveRiskFloor({
    promptText,
    commandText,
    targetFile,
    executionMode,
  });
  const mergedTriggers = [...new Set([
    ...(Array.isArray(escalationTriggers) ? escalationTriggers : []),
    ...deriveEscalationTriggers(floor),
  ])];
  const resolution = await resolvePlaybookId({
    promptText,
    commandText,
    targetFile,
    executionMode,
    intentMode,
    escalationTriggers: mergedTriggers,
    projectRoot,
    homeDir,
    builtinDir,
    registry,
  });
  return {
    playbookId: resolution.playbookId ?? null,
    workGroup: resolution.workGroup ?? null,
    lane: resolution.lane ?? executionMode ?? null,
    // BL-010 (ARCH Task Contract): `path` = direct|handoff, `fastPath` =
    // none|small-feature|bug-fix. Route state names the enum `fastPathKind`
    // because routeSummary.fastPath already carries the FR-004 eligibility
    // object — one field, two consumers, no collision.
    path: resolution.path ?? null,
    fastPath: resolution.fastPath ?? null,
    reason: resolution.reason ?? null,
    playbookLoad: resolution.reason === 'playbook-missing' ? 'missing' : null,
    // Delivery fields: the resolved file lets the hook inject the playbook body
    // (agents never Read a relative `playbooks/<id>.md` that does not exist in
    // the project); ambiguous candidates let the agent pick instead of losing
    // the playbook entirely (pstack posture — the model chooses on ties).
    file: resolution.file ?? null,
    candidates: Array.isArray(resolution.candidates) ? resolution.candidates : null,
  };
}
