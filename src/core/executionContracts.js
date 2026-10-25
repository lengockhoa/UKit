// Single source of truth for UKit execution contracts (WS-D contract table unification).
//
// Every routing decision that is keyed on an execution contract derives from the tables in
// this file:
//   - src/index/taskRouting.js  (in-process routing: contracts + risk profiles + mode order)
//   - src/core/runtimeConfig.js (config defaults: contracts minus runtime-only keys)
//   - template_project/ukit/storage/config.json (literal mirror of the config defaults)
//   - template_project/.claude/ukit/index/route-task.mjs (shipped standalone CLI: contracts + tiers)
//
// route-task.mjs runs inside target projects and cannot import from src/, so it keeps a
// literal copy — tests/consistency/executionContractSync.test.js locks that copy to these
// tables so the four can never drift again (the local-build completionEvidence drift that
// motivated this module is the failure mode it exists to prevent).

export const EXECUTION_MODE_ORDER = [
  'tiny-fix',
  'local-fix',
  'local-build',
  'find-cause',
  'shared-edit',
  'map-impact',
  'review-release',
];

export const EXECUTION_CONTRACTS = {
  'tiny-fix': {
    maxReadPasses: 0,
    maxContextPulls: 0,
    verificationPolicy: 'minimal-or-targeted',
    completionRule: 'never-claim-done-without-write',
    delegationPolicy: 'disallow',
    completionEvidence: ['write-evidence'],
  },
  'local-fix': {
    maxReadPasses: 1,
    maxContextPulls: 1,
    verificationPolicy: 'targeted-if-covered',
    completionRule: 'require-write',
    delegationPolicy: 'disallow',
    completionEvidence: ['write-evidence'],
  },
  'local-build': {
    maxReadPasses: 2,
    maxContextPulls: 1,
    verificationPolicy: 'targeted-if-covered',
    completionRule: 'require-write-and-verification',
    delegationPolicy: 'disallow-by-default',
    completionEvidence: ['write-evidence', 'verification-evidence'],
  },
  'find-cause': {
    maxReadPassesBeforeReassess: 3,
    verificationPolicy: 'root-cause-then-targeted',
    completionRule: 'never-claim-fixed-without-write-and-verification',
    delegationPolicy: 'allow-specialized-debug-lane',
    completionEvidence: ['write-evidence', 'verification-evidence'],
  },
  'shared-edit': {
    maxReadPasses: 2,
    maxContextPulls: 2,
    verificationPolicy: 'targeted-then-widen-on-risk',
    completionRule: 'require-write-and-verification',
    delegationPolicy: 'allow-qualified-sidecar',
    completionEvidence: ['write-evidence', 'verification-evidence'],
    mirrorConsistencyRequired: true,
  },
  'map-impact': {
    maxReadPasses: 3,
    maxContextPulls: 3,
    verificationPolicy: 'impact-first-then-targeted-then-widen-on-risk',
    completionRule: 'require-impact-evidence-before-edit-claim',
    delegationPolicy: 'allow-impact-sidecar',
    completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'],
    mirrorConsistencyRequired: true,
  },
  'review-release': {
    verificationPolicy: 'evidence-first',
    completionRule: 'report-findings-not-implementation',
    delegationPolicy: 'allow-review-sidecar',
    completionEvidence: ['verification-evidence'],
  },
};

export const MODEL_TIER_BY_CONTRACT = {
  'tiny-fix': 'lite',
  'local-fix': 'code',
  'local-build': 'code',
  'find-cause': 'code',
  'shared-edit': 'code',
  'map-impact': 'code',
  'review-release': 'smart',
};

// Decision table v2 (V3_RESHAPE §5): MODEL_TIER_BY_CONTRACT stays the base row;
// resolveModelTier adds the (riskFloor, hostCapabilities) columns. Deterministic —
// no registry, no leases, no outbound capability calls.
export const ROUTE_EFFORTS = new Set(['low', 'medium', 'high']);

// Tier, effort and risk are independent decisions. Effort is Medium for every tier (Low for chores);
// High needs complexity evidence (`complexityEvidence` below), never risk or tier alone.
const MODEL_TIER_EFFORT = {
  lite: 'low',
  code: 'medium',
  smart: 'medium',
};

/**
 * Resolves {tier, effort, advisoryOnly} for a route. A 'high-risk' floor lifts a Tier 1 chore to the
 * Tier 2 executor (lite→code) and goes no further: smart is the orchestrator / acceptance tier and is
 * reached only through its own contract (review-release) or failure evidence, never through risk, so
 * risk cannot turn the orchestrator into the implementation worker. Risk raises verification rigor
 * (the route's riskFloor / rigor), not the tier ceiling or the effort. Effort is 'high' only with
 * `complexityEvidence`. Unknown mode → {tier:null, effort:null, advisoryOnly:true}. Missing/unknown
 * riskFloor → 'none'. Missing hostCapabilities → advisoryOnly:true (the route text is all the host
 * gets when it cannot bind model and effort).
 */
export function resolveModelTier({
  executionMode = null,
  riskFloor = null,
  hostCapabilities = null,
  complexityEvidence = false,
} = {}) {
  const baseTier = MODEL_TIER_BY_CONTRACT[executionMode] ?? null;
  if (!baseTier) {
    return { tier: null, effort: null, advisoryOnly: true };
  }
  const highRisk = riskFloor?.floor === 'high-risk';
  const tier = highRisk && baseTier === 'lite' ? 'code' : baseTier;
  return {
    tier,
    effort: complexityEvidence === true ? 'high' : MODEL_TIER_EFFORT[tier],
    advisoryOnly: !(hostCapabilities?.canBindModel === true && hostCapabilities?.canBindEffort === true),
  };
}

export const CONTRACT_RISK_PROFILES = {
  'tiny-fix': { riskLevel: 'minimal', contextPolicy: 'confirm-target-only' },
  'local-fix': { riskLevel: 'local', contextPolicy: 'bounded-local' },
  'local-build': { riskLevel: 'local', contextPolicy: 'bounded-with-related-files' },
  'find-cause': { riskLevel: 'investigation', contextPolicy: 'trace-then-bounded-context' },
  'shared-edit': { riskLevel: 'shared', contextPolicy: 'bounded-with-related-tests' },
  'map-impact': { riskLevel: 'wide', contextPolicy: 'impact-map-first' },
  'review-release': { riskLevel: 'release', contextPolicy: 'evidence-review-only' },
};

const CONFIG_EXCLUDED_KEYS = new Set(['modelTier', 'completionEvidence', 'mirrorConsistencyRequired']);

/** The user-facing config subset of a contract: runtime-only bookkeeping keys stripped. */
export function stripContractForConfig(contract = {}) {
  return Object.fromEntries(
    Object.entries(contract).filter(([key]) => !CONFIG_EXCLUDED_KEYS.has(key))
  );
}

export function buildExecutionContract(executionMode = null) {
  if (!executionMode) {
    return null;
  }
  const contract = EXECUTION_CONTRACTS[executionMode];
  if (!contract) {
    return null;
  }
  return { ...contract, modelTier: MODEL_TIER_BY_CONTRACT[executionMode] };
}

/** Config-default shape: contracts without modelTier/completionEvidence/mirror keys. */
export function buildConfigContracts() {
  return Object.fromEntries(
    Object.entries(EXECUTION_CONTRACTS).map(([mode, contract]) => [mode, stripContractForConfig(contract)])
  );
}

// What exactly was ordered, so a receipt for a DIFFERENT verb/service/probe cannot discharge it.
// Unnamed specifics stay empty (any proven receipt of the domain counts); named ones are required.
const NOT_A_SERVICE = new Set(['it', 'this', 'that', 'them', 'the', 'all', 'everything', 'service', 'services', 'again', 'now', 'to', 'and', 'then']);
function nativeOperationGoal(domain, actionable, text) {
  const goal = { domain, target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: [] };
  const clauses = actionable.join(' . ');
  if (domain === 'git-integrity') {
    const verbs = [...clauses.matchAll(/\bgit\s+(push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)\b/g)].map((m) => m[1]);
    if (/\bpush\s+(?:to\s+)?origin\b/.test(clauses)) verbs.push('push');
    goal.requiredTargets = [...new Set(verbs)];
    goal.check = /\bfsck\b/.test(text) ? 'fsck' : /\bdiff\s+--check\b/.test(text) ? 'diff-check' : null;
    return goal;
  }
  const services = [...clauses.matchAll(/\b(?:restart|redeploy|deploy|khoi dong lai|trien khai)\s+(?:the\s+|lai\s+)?([a-z0-9][\w.-]*)/g)]
    .map((m) => m[1]).filter((name) => !NOT_A_SERVICE.has(name));
  goal.requiredTargets = [...new Set(services)];
  const probePath = text.match(/(?:^|\s)(\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*)/)?.[1] || null;
  const probeStatus = text.match(/\b(?:returns?|returning|responds?(?:\s+with)?|http|status(?:\s+code)?)\s+([1-5]\d\d)\b/)?.[1] || null;
  if (probePath || probeStatus) goal.probe = { path: probePath, status: probeStatus };
  return goal;
}

// Task semantics are independent of source execution strategy and observed progress.
// P1-A (forensic false block): the clause splitter below cuts at commas, so a negation only reached the
// FIRST item of an enumeration ("Do not implement fixes, modify source code, restart services, ...") and
// the later items became actionable orders (MIXED + service-runtime). English negators now scope to the
// sentence end (', and'/', or' continue the list; a bare 'and <verb>' or but/then starts a new clause);
// Vietnamese negators scope to the sentence end as well. Noun uses of verbs ("write/verification advisory", "each proposed
// fix", "state change") name things, not orders. Neutralised spans become blanks, never new orders.
const NON_ORDER_VERBS = 'implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|restart|sua|viet|chinh|them|tao|xoa';
// Declared verification purpose ("Mục tiêu: xác nhận ...", "Goal: verify ..."). Under that declaration a
// conditional repair/release branch ("Nếu phát hiện lỗi ... sửa ...", "Neu co source fix ... publish") is a
// branch the check MAY take, not an unconditional order, and disposable test-project setup ("Tạo project thử
// nghiệm độc lập") is scaffolding of the check. Unconditional orders in the same request keep blocking.
const VERIFICATION_GOAL = /(?:^|\n)[ \t*#_-]*(?:muc tieu|goal|purpose|objective)\s*:[^\n]*\b(?:xac nhan|verify|confirm|kiem tra|validate|double-?check|re-?run)\b/;
const CONDITIONAL_BRANCH = /(?:^|\n|\.\s+)[ \t]*(?:\d+[.)]\s*)?(?:neu\s+(?:phat hien\s+(?:false-block|loi|bug|defect)|co\s+(?:source fix|sua doi))|if\s+(?:(?:a\s+)?(?:bug|defect|failure)\s+is\s+found|(?:you\s+)?find\s+(?:a\s+)?(?:bug|defect)))\b[^\n]*?(?=\.\s+|$|\n)/g;
const GOAL_LABEL = /\b(?:muc tieu|goal|purpose|objective)\s*:/g;
const DISPOSABLE_SETUP = /\b(?:tao|create)\s+(?:mot\s+)?(?:project|du an)\s+(?:thu nghiem|test|disposable|doc lap)\b(?:\s+(?:doc lap|independent))?/g;
// Round-2b (FS-01 B5): a bare "no <verb>, <verb>, ..." enumeration names operations that are NOT
// ordered ("no commit, release, publish"). The clause splitter cuts at commas, so without this the
// tails ("release", "publish") would look like separate imperative clauses to the request-wide order
// guard. Only a "no"-headed verb list is consumed; a real order never starts with "no". Built lazily
// because ORDER_VERBS is declared below this function.
const noVerbList = () => new RegExp(`\\bno\\s+(?:${ORDER_VERBS})\\b(?:\\s*,\\s*(?:${ORDER_VERBS})\\b)*`, 'g');
function neutralizeNonOrders(text) {
  let source = String(text).replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  if (VERIFICATION_GOAL.test(source)) source = source.replace(GOAL_LABEL, ' ').replace(CONDITIONAL_BRANCH, '\n').replace(DISPOSABLE_SETUP, ' ');
  return source.replace(noVerbList(), ' ')
    // A list item that DESCRIBES test cases ("Negative controls: yêu cầu thực sự chỉnh config/restart/deploy ...") is
    // specification of the work, not an order; it runs to the next bullet or blank line.
    .replace(/^[ \t]*(?:[-*+\u2022]|\d+[.)])[ \t]*(?:negative|positive)\s+controls?\b[^\n]*(?:\n(?![ \t]*(?:[-*+\u2022]|\d+[.)])|[ \t]*\n)[^\n]*)*/gm, ' ')
    // A header that negates the list under it ("Authorization ... không cho phép:", "Prohibitions:", "not allowed:")
    // makes every bullet an item of the prohibition, not an order.
    .replace(/(?:^|(?<=[.;][ \t]))[^.;\n]*\b(?:khong\s+(?:cho\s+phep|duoc|lam)|(?:does|do|did|is|are)\s+not\s+(?:allow|permit|authori[sz]e)\w*|not\s+(?:allowed|permitted|authori[sz]ed)|prohibitions?|prohibited(?:\s+actions?)?|forbidden(?:\s+actions?)?|banned|must\s+not\s+do)\s*:[ \t]*(?:\n[ \t]*(?:[-*+\u2022]|\d+[.)])[^\n]*)+/gm, ' ')
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|shall\\s+not)\\s+[^.;\\n]*?(?=(?<!,)\\s+(?:and|va)\\s+(?:${NON_ORDER_VERBS})\\b|\\s+(?:but|nhung|then|however)\\b|[.;\\n]|$)`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:khong|chua)\\s+[^.;\\n]*?(?=\\s+(?:nhung|tuy nhien)\\b|[.;\\n]|$)`, 'g'), ' ')
    .replace(/"[^"\n]*\s[^"\n]*"|`[^`\n]*\s[^`\n]*`|\u201c[^\u201d\n]*\u201d/g, ' ')
    .replace(/\b(?:uu tien|prefer(?:red)?)\s+(?:a\s+|an\s+)?(?:configuration|config|cau hinh)\s+(?:change|changes|update|thay doi)\b/g, ' ')
    .replace(/\b(?:neu\s+(?:chi\s+)?(?:phai|can|thieu|khong du|bang chung chua du)(?![^.;\n]*\b(?:restart|deploy|xoa|delete|remove|cancel)\b)|if\s+(?:needed|necessary|required|evidence is insufficient))\b[^.;\n]*/g, ' ')
    .replace(/[^.;\n]*\b(?:nao|gi|sao|the nao|bao nhieu)\b[^.;\n]*\?/g, ' ')
    .replace(/\bchinh\s+(?:xac|sach)\b|\b(?:phuong an|cach|de xuat|ban)\s+(?:sua|fix)\b|\b(?:diem|cho|muc|phan)\s+(?:phai|can|nen)\s+(?:sua|fix)\b/g, ' ')
    .replace(/\bwrite\s*\/\s*verification\b|\bverification\s*\/\s*write\b|\bwrite\s+(?:or|and)\s+verification\b/g, ' ')
    .replace(/\bwrite\s+permission\b/g, 'permission')
    .replace(/\b(?:state|status)\s+changes?\b/g, ' ')
    .replace(/\b(?:proposed|suggested|recommended|minimal|each|the|an?|any|that|this|no|which|exact|smallest|possible)\s+fix(?:es)?\b/g, ' ')
    // An output/deliverable spec ("Output: fix direction", "each: title, fix direction", "Output:
    // fixes / fix list / acceptance to close") NAMES the artifacts the answer must contain; inside
    // such a clause "fix" is a deliverable noun, not a mutation order, so a read-only audit with a
    // fix-shaped deliverable list must not owe write evidence (FS-07, src twin of the FS-01 fix in
    // route-resolver.mjs). A determiner object inside the span ("Output: fix the bug in parser.ts")
    // stays a real order - fail closed.
    // Round-2 (FS-01 B1-B4, src twin): a span runs through a file-extension dot ("fix items.ts"), a bare
    // singular "fix" is an order (never a noun), and a span keeps its order unless EVERY fix token in it is a
    // deliverable noun and no order verb / "then" remains in the clause ("fix list, commit and push").
    .replace(/(?:^|[\n.;])[ \t]*(?:[-*+•]|\d+[.)])?[ \t]*(?:outputs?|reports?|deliverables?|each|lists?|includes?|fields?|format|sections?|columns?)(?:\s+\w+){0,3}?\s*:(?:[^\n.;]|\.(?=\w))*/g,
      (span) => {
        const fixNouns = /\bfix(?:es)?(?:\s+applied\b|\s+(?:directions?|lists?|plans?|suggestions?|proposals?|items?|entries?|notes?|findings?|acceptance|recommendations?)\b)(?=\s*(?:,|$))|\bfixes\b(?=\s*(?:,|$))/g;
        const residual = span.replace(fixNouns, ' ');
        if (residual === span) return span;
        if (new RegExp(`\\b(?:then|${NON_ORDER_VERBS}|${ORDER_VERBS})\\b`).test(residual)) return span;
        return residual;
      });
}

// Explicit scope declaration (intent ownership): when the request itself declares it is read-only
// ("READ-ONLY audit", "chi doc", "make no source changes") and carries no explicit order to change
// anything, verbs and operation names inside it are descriptions (a "git stash" that already ran, "a
// worklog edit", "confirmed fixes"), not orders - so they must not demand write or operation proof.
// An explicit order (imperative-initial or modal request) keeps the request MIXED/IMPLEMENTATION:
// the declaration never overrides a real instruction, and fenced/quoted/blockquoted text is never one.
// A bare verb with no object is the tail of a negated list ("no commit, release, publish"), not an order.
const READ_ONLY_DECLARATION = /\bread[\s-]*only(?:\s+\w+){0,3}?\s+(?:audit|investigation|review|analysis|inspection|inventory|task|request|session|pass|check|diagnos\w+|verification|forensics?|reports?)\b|(?:^|\n)[\s*#>_-]*read[\s-]*only\s*[.:!—-]|\b(?:audit|investigation|review|analysis|inventory)[\s-]*only\b|[(,]\s*read[\s-]*only\s*[).]|\bchi\s+(?:doc|audit|kiem tra|kiem ke|phan tich|dieu tra)\b|\bkhong\s+sua\b|\b(?:make|with)\s+no\s+(?:source\s+|code\s+|file\s+)?(?:changes|edits|modifications)\b|\b(?:do\s+not|don't|dont|never)\s+(?:\w+\s+){0,2}edits?\b/;
const ORDER_VERBS = 'implement|fix|apply|refactor|modify|edit|write|update|add|create|build|install|deploy|redeploy|restart|push|commit|rename|remove|delete|replace|change|sua|viet|chinh|them|tao|xoa|enable|disable|set|toggle|configure|migrate|upgrade|publish|release|trien khai|khoi dong lai|(?:run|execute)\\s+(?:git\\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)|(?:npm|yarn)\\s+publish)|git\\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)';
const IMPERATIVE_ORDER = new RegExp(`^(?:[-*+\\u2022>\\d.)\\s]*)(?:(?:please|hay|vui long|now|also|first|then)\\s+)*(?:${ORDER_VERBS})\\b\\s+\\S`);
const MODAL_ORDER = new RegExp(`\\b(?:please|hay|vui long|need to|needs to|must|should|want(?:\\s+you)? to|toi muon|can phai|yeu cau)\\s+(?:[\\w-]+\\s+){0,2}(?:${ORDER_VERBS})\\b`);
function hasExplicitOrder(clauses) {
  return clauses.some((clause) => IMPERATIVE_ORDER.test(clause) || MODAL_ORDER.test(clause));
}
// Round-2b (FS-01 B5): a clause AFTER the output span still orders a change ("Output: fix lists\ncommit
// the changes", "Output: fix lists; commit"). Order detection must be request-wide, not span-local: any
// non-negated clause whose command position is an ORDER verb - with or without an object, so a bare
// trailing "commit" counts - is an explicit order. The vocabulary is the order class the read-only
// declaration must never absorb (git/publish/release/apply/run-implementation); noun-ish scaffolding
// ("tao timeline ...", "create a list") is NOT an order and must not defeat a read-only audit.
// Negated lists ("no commit, release, publish", "Khong npm publish, git push, release") are blanked
// first by neutralizeNonOrders, so their bare tails never read as orders.
const CLAUSE_ORDER_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:commit|push(?!\s+back\b)|publish|release(?!\s+(?:notes?|process|works?|plan|candidate|checklist)\b)|apply|(?:run|execute)\s+(?:the\s+)?(?:implementation|build|migration|deploy(?:ment)?|publish|release|script|command))\b/;
function ordersChangeAcrossClauses(clauses) {
  return clauses.some((clause) => CLAUSE_ORDER_LEAD.test(clause));
}
function declaredReadOnly(promptText, releasePolicy) {
  if (releasePolicy) return false;
  const plain = String(promptText).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  if (!READ_ONLY_DECLARATION.test(plain)) return false;
  const text = neutralizeNonOrders(plain);
  const clauses = text.split(/\s*(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b)\s*/)
    .map((clause) => clause.split(/\bwithout\b/)[0])
    .filter((clause) => !/\b(?:do not|don't|never|khong)\b|^[\s*+•>\d.)-]*(?:(?:vui long|xin|hay|please)\s+)*dung\b/.test(clause));
  return /\b(?:audit|inspect|review|analyze|analyse|explain|read|investigate|investigation|inventory|forensic|root cause|kiem tra|kiem ke|phan tich|dieu tra|doc log|tim hieu)\b/.test(text)
    && !hasExplicitOrder(clauses)
    && !ordersChangeAcrossClauses(clauses);
}

// Verification-only request. Root cause of a false `write-evidence` block on a "verify / re-run /
// confirm" prompt: the vocabulary scans counted nouns and compounds ("coordinator fix", "re-run",
// "template/install", "source change") as mutation orders. Order is structural: a request whose
// command-position verbs are verification verbs, with no explicit order (hasExplicitOrder) and no
// change-leading clause, orders no change - it owes verification evidence, not a write.
const VERIFY_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:(?:keep|continue|tiep tuc)\s+)?(?:verify|re-?run|confirm|xac nhan|validate|double-?check|wait(?:ing)?|monitor|watch|cho(?=\s+(?:dung\s+)?(?:job|verifier|build|test|suite|gate|ci|run|task|ket qua|xong|output)\b))\b/;
const CHANGE_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:make|rebuild|redo|rewrite|restore|revert|correct|clean|patch|resolve|ensure|run(?!(?=[^.]*\b(?:tests?|suite|gate|checks?|lint|typecheck|pilot|smoke|e2e|verif\w*|vitest|jest|audit)\b)))\b/;
export function isVerificationOnlyRequest(promptText) {
  const plain = String(promptText ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  const clauses = neutralizeNonOrders(plain).split(/\s*(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b|\broi\b)\s*/)
    .map((clause) => clause.split(/\bwithout\b/)[0]);
  return clauses.some((clause) => VERIFY_LEAD.test(clause)) && !hasExplicitOrder(clauses)
    && !clauses.some((clause) => CHANGE_LEAD.test(clause));
}

// "Deploy and restart are banned", "Forbidden: deploy", "deploy: banned" name operations to prohibit them. The clause split on
// "and"/commas would separate the ban from the first operation, so a banned operation list is removed before splitting.
function neutralizeBannedLists(text) {
  const OP = '(?:restart|redeploy|deploy(?:ment)?|trien khai|khoi dong lai|git\\s+push|push\\s+(?:to\\s+)?origin)';
  const LIST = `${OP}(?:\\s*(?:,|/|\\band\\b|\\bor\\b|\\bva\\b|\\bhoac\\b|\\balso\\b)\\s*${OP})*`;
  const BAN = '(?:bi\\s+(?:cam|chan)|forbidden|prohibited|banned|not\\s+allowed|not\\s+permitted|disallowed)';
  const LIFT = /\b(?:was|were|previously|before|formerly|no\s+longer|even\s+though|although|though|now\s+allows?|now\s+permits?|owner\s+allows?|khong\s+bi|da\s+duoc\s+phep|except)\b/;
  const span = new RegExp(`\\b(?:(?:forbidden|prohibited|banned)\\s*:\\s*${LIST}|${LIST}\\s*:?\\s*(?:(?:is|are|remains?|van|con)\\s+)?(?:both\\s+)?${BAN})\\b`, 'g');
  return text.replace(span, (m, offset, whole) => {
    const start = Math.max(whole.lastIndexOf('.', offset), whole.lastIndexOf(';', offset), whole.lastIndexOf('\n', offset)) + 1;
    const stops = [whole.indexOf('.', offset + m.length), whole.indexOf(';', offset + m.length), whole.indexOf('\n', offset + m.length)].filter((i) => i >= 0);
    const end = stops.length ? Math.min(...stops) : whole.length;
    return LIFT.test(whole.slice(start, end)) ? m : ' ';
  });
}

export function classifyTaskSemantics({ promptText = '', targetFile = '' } = {}) {
  // A named preflight and both explicit branches are required; a failed arbitrary test is not a release policy.
  const releaseText = String(promptText).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  const preflight = releaseText.match(/\b(?:yarn\s+release:verify|npm\s+run\s+release:verify)\b/)?.[0];
  const releasePolicy = preflight && /\b(?:if|neu|only when|only if)\b[^\n.;]*(?:pass|go)\b[^\n.;]*(?:release|publish)\b/.test(releaseText)
    && /\b(?:fail|no-go)\b[^\n.;]*(?:do not publish|don't publish|no publish|khong publish|khong npm publish)\b/.test(releaseText)
    ? { kind: 'conditional-release', preflight } : null;
  const text = neutralizeBannedLists(neutralizeNonOrders(String(promptText).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()));
  const clauses = text.split(/\s*(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b)\s*/);
  // Folded đúng (correctly) is also "dung"; only command-position đừng negates an order.
  const actionable = clauses.map((clause) => clause.split(/\bwithout\b/)[0]).filter((clause) => !/\b(?:do not|don't|never|khong)\b|^[\s*+•>\d.)-]*(?:(?:vui long|xin|hay|please)\s+)*dung\b/.test(clause)
    && !/^[\s*+•>\d.)-]*(?:audit|inspect|review|analyze|analyse|explain|read|kiem tra|phan tich)\b/.test(clause));
  if (declaredReadOnly(promptText, releasePolicy)) return { taskKind: 'READ_ONLY' };
  const sourceOrder = actionable.some((clause) => /\b(?:implement|fix(?:es)?|apply|refactor|modify|edit|write|update|sua|viet|chinh)\b/.test(clause)
    && /\b(?:source|code|logic|scheduler|implementation|ma nguon)\b|\.[cm]?[jt]sx?\b/.test(clause));
  const codeChangeVerb = actionable.some((clause) => /\b(?:implement|fix(?:es)?|apply|refactor|modify|edit|write|update|sua|viet|chinh)\b/.test(clause));
  const reportArtifact = String(promptText).match(/(?:^|\s)((?:docs\/|reports\/)[A-Za-z0-9_./-]+\.(?:md|txt))(?=\s|[.,;:]|$)/)?.[1];
  const documentation = !sourceOrder && !/\b(?:implement|fix|refactor|modify|edit|update|sua|chinh)\b/.test(actionable.join(' ')) && reportArtifact && actionable.some((clause) => /\b(?:write|create|save|viet|tao|luu)\b/.test(clause))
    && /\b(?:report|bao cao|analysis|phan tich|document)\b/.test(text);
  const hasOperationId = /\b[a-f0-9]{8}(?:[a-f0-9-]{0,28})\b/.test(text);
  // A cron/job MENTION is not an operation: with a code-change verb in the request, an
  // operation needs a concrete target id; otherwise it is a coding task about scheduling.
  const cronOperation = actionable.some((clause) => /\b(?:delete|remove|cancel|xoa|huy|ensure|dam bao)\b/.test(clause)
    && /\bcron\b|scheduled\s+(?:cron\s+)?(?:task|job)|tac vu\s+(?:cron|dinh ky)/.test(clause))
    && (!codeChangeVerb || hasOperationId);
  // Non-source operations (git history/push, service restart/deploy): ordered only by an
  // actionable clause (negated/deferred/audit clauses are already filtered out). Git and
  // runtime are separate domains with separate proof; a prompt naming both stays a coding
  // task rather than being half-verified. A code-change verb anywhere keeps write evidence.
  // A clause that STATES an operation is prohibited ("production deploy vẫn bị cấm", "forbidden deploy") or merely lists a
  // production operation as a bare noun item ("* Production restart.") names it; it does not order it.
  const operationNotOrdered = (clause) => {
    const OP = '(?:restart|redeploy|deploy(?:ment)?|trien khai|khoi dong lai|git\\s+push|push\\s+(?:to\\s+)?origin)';
    const BAN = '(?:bi\\s+(?:cam|chan)|forbidden|prohibited|banned|not\\s+allowed|not\\s+permitted|disallowed)';
    // A lift or past marker ("was prohibited, owner now allows", "even though it is not allowed", "khong bi chan")
    // means the prohibition is history or lifted: the clause still orders the operation.
    if (/\b(?:was|were|previously|before|formerly|no\s+longer|even\s+though|although|though|now\s+allows?|now\s+permits?|owner\s+allows?|khong\s+bi|da\s+duoc\s+phep|except)\b/.test(clause)) return false;
    if (/^[\s*+•>\d.)-]*(?:production|prod|staging)\s+(?:restart|redeploy|deploy(?:ment)?)\s*$/.test(clause)) return true;
    // Evaluated per operation occurrence: the clause orders nothing only when EVERY operation in it is prohibited.
    // The ban must attach to its own operation: no parenthesis, dash, colon, conjunction, relative pronoun or second operation in between.
    const gap = `(?:(?!\\b(?:which|that|who|where|when|if|and|but|then)\\b|${OP})[^.;,()\\-:]){0,40}?`;
    const banAfter = new RegExp(`^${gap}\\b(?:(?:is|are|remains?|van|con)\\s+)?${BAN}\\b(?!\\s+(?:to|from)\\b)`);
    // "deploy/restart is forbidden", "deploy and restart are banned": operations joined as a list share one ban.
    const joined = new RegExp(`^\\s*(?:/|,|and|or|va|hoac)\\s*${OP}\\b`);
    const bannedAfter = (rest) => {
      if (banAfter.test(rest)) return true;
      const j = joined.exec(rest);
      return j ? bannedAfter(rest.slice(j[0].length)) : false;
    };
    const banBefore = /\b(?:forbidden|prohibited|banned)\s+(?:(?:production|prod)\s+)?$/;
    let total = 0;
    let banned = 0;
    for (const match of clause.matchAll(new RegExp(`\\b${OP}\\b`, 'g'))) {
      total += 1;
      if (bannedAfter(clause.slice(match.index + match[0].length)) || banBefore.test(clause.slice(0, match.index))) banned += 1;
    }
    return total > 0 && banned === total;
  };
  const gitOperation = actionable.some((clause) => !operationNotOrdered(clause) && /\bgit\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)\b|\bpush\s+(?:to\s+)?origin\b/.test(clause));
  // 'trien khai' is Vietnamese for both "deploy" and "implement": it orders a runtime operation only
  // when it names a runtime target; bare it describes work ("Tier 3 truc tiep trien khai thay Tier 2").
  // "restart"/"deploy" after a noun modifier ("process restart", "after redeploy") is a scenario, not an order.
  const runtimeOperation = actionable.some((clause) => !operationNotOrdered(clause) && /(?<!\b(?:process|crash|hard|soft|graceful|after|upon|during|across|following)\s)\b(?:restart|redeploy|deploy|khoi dong lai|trien khai\s+(?:len\s+)?(?:service|server|production|prod|staging|dich vu|may chu|moi truong))\b/.test(clause)
    && !/\.[cm]?[jt]sx?\b/.test(clause) && !/\bgit\b/.test(clause));
  const nativeDomain = cronOperation ? 'scheduled-job' : gitOperation !== runtimeOperation ? (gitOperation ? 'git-integrity' : 'service-runtime') : null;
  const operation = Boolean(nativeDomain);
  // A verification-only request orders no change; a concrete operation order (cancel/restart/push) stays operational.
  if (!releasePolicy && !operation && isVerificationOnlyRequest(promptText)) return { taskKind: 'READ_ONLY', verificationOnly: true };
  // A config MENTION is not a config change: the same clause needs a mutation verb, and a
  // request that also changes source/code is a coding task (config is part of its tests/fixtures).
  // A DIAGNOSTIC report of past changes ("which parameters/configuration has changed, if any" /
  // "tham so/cau hinh nao da thay doi, neu co") is a question about history, never an authorization
  // to mutate: only a forward order ("change X to Y") stays a config mutation.
  const CONFIG_CHANGE_REPORT_CLAUSE = /\b(?:da|has|have|had|already)\s+(?:doi|thay doi|changed?|updated?)\b|\b(?:nao|gi|which|what|report|bao cao)\b[^.;]*?\b(?:doi|thay doi|changed?|updated?)\b/;
  // A relative past-change clause inside a FORWARD imperative ("Set the config that
  // has changed to dark mode") names WHICH config — it does not make the sentence a
  // report. The override holds only when the clause's FIRST mutation word precedes
  // the config noun AND no reporting/question frame opens the clause or precedes
  // that word: in "Report what change was made to the config" the mutation word is
  // a question's noun, never an order.
  const CONFIG_MUTATION_VERB = /\b(?:set|change|toggle|enable|disable|switch|turn|configure|modify|update|edit|doi(?!\s+chieu\b)|bat(?!\s+dau\b)|tat(?!\s+ca\b)|chinh)\b/;
  const CONFIG_NOUN = /\b(?:configuration|config|toggle|cau hinh)\b/;
  const CONFIG_REPORT_FRAME = /^\s*(?:report|show|tell|list|describe|explain|summari[sz]e|bao cao|cho biet|liet ke|mo ta)\b/;
  const CONFIG_QUESTION_FRAME_PREFIX = /\b(?:what|which|how|report|bao cao|nao|gi)\b/;
  const config = !sourceOrder && actionable.some((clause) => {
    if (!CONFIG_NOUN.test(clause) || !CONFIG_MUTATION_VERB.test(clause)) return false;
    if (CONFIG_REPORT_FRAME.test(clause)) return false;
    const verb = CONFIG_MUTATION_VERB.exec(clause);
    if (CONFIG_QUESTION_FRAME_PREFIX.test(clause.slice(0, verb.index))) return false;
    const noun = CONFIG_NOUN.exec(clause);
    return !CONFIG_CHANGE_REPORT_CLAUSE.test(clause) || Boolean(noun && noun.index > verb.index);
  });
  const repository = Boolean(targetFile) || /[\w.-]+\.(?:json|ya?ml|toml|ini)\b/.test(text);
  // A status/result lookup ("check the suite output and report") orders no change: it needs a
  // lookup verb AND no mutation vocabulary anywhere in the request (fail-closed otherwise).
  const mutationWord = /\b(?:implement|fix|refactor|modify|edit|write|update|add|create|build|make|install|deploy|remove|delete|rename|replace|change|sua|viet|chinh|them|tao|xoa|doi|cai|cap nhat)\b/.test(text);
  // A bounded, recognizable reporting QUESTION about what changed ("Tham số/cấu hình
  // nào đã thay đổi, nếu có." / "which configuration has changed, if any") is a
  // status report even without a lookup verb — but ONLY when no actionable clause
  // actually orders a mutation: a mixed request ("Add a dark-mode button; report
  // which configuration changed") keeps its implementation contract and evidence.
  // The two lookbehinds keep a question's noun ("what change was made") and the
  // Vietnamese past-tense verb "thay đổi" from counting as mutation orders.
  const ACTIONABLE_MUTATION_ORDER = /(?<!\b(?:what|which|how|nao|gi)\s)(?<!thay )\b(?:implement|fix(?:es)?|refactor|modify|edit|write|update|add|create|build|make|install|deploy|remove|delete|rename|replace|change|sua|viet|chinh|them|tao|xoa|doi|cai|cap nhat)\b/;
  const configReportQuestion = !actionable.some((clause) => ACTIONABLE_MUTATION_ORDER.test(clause))
    && actionable.some((clause) => /\b(?:configuration|config|toggle|cau hinh|tham so)\b/.test(clause)
      && CONFIG_CHANGE_REPORT_CLAUSE.test(clause));
  const statusReport = (configReportQuestion || (!mutationWord
      && /\b(?:check|status|report|show|summari[sz]e|result|results|kiem tra|bao cao|trang thai|ket qua|da len chua)\b/.test(text)))
    && !operation && !config;
  // Round-2b (FS-01 B5): order detection is request-wide. A later clause that commands an order verb
  // ("Output: fix lists\ncommit the changes", "...; publish") keeps the mutation even when the output
  // span itself was neutralised to deliverable nouns; a true noun-only audit output stays read-only.
  const readOnly = (/\b(?:audit|inspect|review|analyze|analyse|explain|read|investigate|debug|forensic|root cause|kiem tra|phan tich|dieu tra|doc log|tim hieu)\b/.test(text.replace(/\bread[\s-]*only\b/g, ' ')) || statusReport)
    && !sourceOrder && !codeChangeVerb && !operation && !config && !ordersChangeAcrossClauses(actionable);
  const taskKind = operation ? (sourceOrder || (nativeDomain !== 'scheduled-job' && codeChangeVerb) ? 'MIXED' : 'OPERATIONAL')
    : config ? 'CONFIGURATION' : documentation ? 'DOCUMENTATION_OUTPUT' : readOnly ? 'READ_ONLY' : 'CODE_IMPLEMENTATION';
  const id = text.match(/\b[a-f0-9]{8}(?:[a-f0-9-]{0,28})\b/)?.[0] || null;
  return { taskKind, ...(releasePolicy ? { releasePolicy } : {}), ...(documentation ? { reportArtifact } : {}), ...(taskKind === 'READ_ONLY' && statusReport ? { statusReport: true } : {}), ...(config ? { configurationScope: repository ? 'repository' : 'external' } : {}),
    ...(operation && nativeDomain !== 'scheduled-job' ? { operationGoal: nativeOperationGoal(nativeDomain, actionable, text) } : {}),
    ...(operation && nativeDomain === 'scheduled-job' ? { operationGoal: { domain: 'scheduled-job', target: id, desiredState: /\b(?:delete|remove|cancel|xoa|huy|absent|removed|deleted|no longer|khong con)\b/.test(actionable.join(' ')) ? 'absent' : 'present',
      completionSemantics: /\b(?:ensure|dam bao)\b/.test(text) ? 'ensure-state' : 'execute-and-verify' } } : {}) };
}

export function applyTaskSemantics(contract, semantic) {
  const evidence = contract?.completionEvidence || [];
  const operationOnly = semantic.taskKind === 'OPERATIONAL'
    || (semantic.taskKind === 'CONFIGURATION' && semantic.configurationScope === 'external');
  return { ...(contract || {}), ...semantic,
    completionEvidence: semantic.taskKind === 'DOCUMENTATION_OUTPUT' ? ['report-artifact'] : operationOnly ? ['operation-verification']
      : semantic.taskKind === 'MIXED' ? [...new Set([...evidence, 'write-evidence', 'operation-verification'])]
        : semantic.taskKind === 'READ_ONLY' && semantic.statusReport ? []
        : semantic.taskKind === 'READ_ONLY' ? (semantic.verificationOnly || (evidence.length === 1 && evidence[0] === 'verification-evidence') ? ['verification-evidence'] : ['impact-evidence']) : evidence };
}
