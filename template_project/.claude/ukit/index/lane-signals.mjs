// Folded-text lane cues shared by deriveExecutionScores/deriveExecutionMode.
// Single source: consumed by src/index/taskRouting.js, route-task.mjs and the skill-router.sh hook.
// No imports on purpose (the hook loads this once at start).
export function foldLaneText(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd');
}

// "Repair X" and "khắc phục X" order the same work as "fix X": every router word list knows "fix", so the order is read
// as that word. Only the verb counts: "a repair function" and "hướng dẫn khắc phục" stay as they are.
const REPAIR_ORDER = /(^|[.!?;:\n][^\S\n]*(?:[-*+•]\s+|\d+[.)]\s+)?|\b(?:and|then|please|to|must|now|should|just|also|not|don['’]?t|never|you|let['’]?s|hãy|và|rồi|không|đừng|phải|cần|xin)\s+)repair(?=\s+(?!(?:shops?|orders?|jobs?|tickets?|status|costs?|history|requests?|kits?|services?|manuals?|guides?|reports?|logs?)\b)\S|\s*$)/giu;
const KHAC_PHUC_ORDER = /(?<!(?:hướng dẫn|tài liệu|cách|kế hoạch|quy trình|bước|biện pháp|phương án|hành động|huong dan|tai lieu|cach|ke hoach|quy trinh|buoc|bien phap|phuong an)\s+)(?<![\p{L}\p{N}_])(?:khắc phục|khac phuc)(?![\p{L}\p{N}_])/giu;
export function repairAsFix(text) {
  const raw = String(text ?? '');
  if (!/repair|kh[ắa]c ph[ụu]c/i.test(raw)) return raw;
  return raw.replace(REPAIR_ORDER, '$1fix').replace(KHAC_PHUC_ORDER, 'sửa');
}

// A mechanical edit names its own change: a typo/punctuation fix, "from <n> to <m>" constant bump or
// a flag flip. A bare "fix" verb on such a request is not a failure signal.
export function hasMechanicalEditCue(text) {
  const f = foldLaneText(text);
  return /\b(?:typos?|misspell\w*|spelling|chinh\s+ta)\b/.test(f)
    || /\b(?:from|tu)\s+(?:\d[\w.%]*|"[^"\n]*"|'[^'\n]*')\s+(?:to|len|thanh|xuong|sang)\s+(?:\d[\w.%]*|"[^"\n]*"|'[^'\n]*')/.test(f)
    || (/\b(?:flip|toggle|turn\s+(?:on|off)|bat|tat)\b/.test(f) && /\b(?:flag|switch|option|toggle)\b/.test(f))
    || /\b(?:flag|option|setting)\b[^.\n]{0,30}\b(?:to|thanh)\s+(?:true|false)\b/.test(f)
    || /\b(?:them|xoa|bo|add|remove|drop)\s+(?:a\s+|the\s+)?(?:dau\s+(?:cham|phay|hai\s+cham|ngoac)|period|comma|colon|semicolon|trailing\s+(?:comma|space|period))\b/.test(f);
}

// The cause is not known yet: a why-question, intermittent/hanging/leaking symptoms, an explicit ask to investigate.
export function hasUnknownCauseCue(text) {
  const f = foldLaneText(text);
  return /\b(?:why|tai\s+sao|vi\s+sao|nguyen\s+nhan|root\s+cause|investigat\w*|dieu\s+tra|tim\s+(?:ra|hieu)|figure\s+out|work\s+out|find\s+out|diagnos\w*|leak(?:s|ing|ed)?|ro\s+ri|hangs|hanging|hung|freez\w*|stall\w*|deadlock\w*|treo|intermittent\w*|sporadic\w*|flaky|thinh\s+thoang|chap\s+chon|only\s+on\s+ci|on\s+ci\s+but|tren\s+ci\s+nhung|passes?\s+(?:locally|on\s+my)|chua\s+ro)\b/.test(f);
}

export function hasFailureSymptomCue(text) {
  const f = foldLaneText(text);
  return /\b(?:fail\w*|crash\w*|hangs?|hung|treo|leak(?:s|ing|ed)?|ro\s+ri|stall\w*|freez\w*|slow|cham|errors?|loi|exception|flaky|intermittent\w*|thinh\s+thoang|climb\w*|grow\w*|tang\s+dan|timeouts?|khong\s+(?:chay|hoat\s+dong))\b/.test(f);
}

// A defect report: something crashes, fails, throws or stopped working. "Text", "comment" or "label" in such a prompt is
// where the defect shows, not a one-word edit ("crash when pasting text", "fails on a comment with an emoji").
// An error *message/text/label* is copy, not a defect.
export function hasDefectReportCue(text) {
  const f = foldLaneText(text);
  return /\b(?:crash\w*|exceptions?|throws?|broken|bugs?|fail(?:s|ed|ing|ure|ures)?|freez\w*|hangs?|hung|regress\w*|not\s+working|(?:does\s*n['’]?t|does\s+not|did\s*n['’]?t|did\s+not|won['’]?t|will\s+not|stopped)\s+work\w*|bi\s+(?:crash|treo|loi|vang)|khong\s+(?:chay|hoat\s+dong))\b/.test(f)
    || /\berrors?\b(?!\s+(?:messages?|text|labels?|copy|strings?|wording|colou?rs?|banners?|toasts?|icons?|states?|pages?)\b)/.test(f)
    || /\bloi\b(?!\s+chinh\s+ta)/.test(f);
}

// Analysis-first: what would a change touch / which callers break / upgrade plan / enumerate users before removal.
export function hasImpactAnalysisCue(text) {
  const f = foldLaneText(text);
  const hypo = /\b(?:if|when|once|before|neu|khi|truoc\s+khi)\b[^.?\n]{0,60}\b(?:renam\w*|drop\w*|remov\w*|delet\w*|deprecat\w*|upgrad\w*|migrat\w*|replac\w*|chang\w*|bump\w*|swap\w*|split|merge|move|doi|bo|xoa|nang|thay|chuyen|tach|gop)\b/.test(f);
  const plan = /\b(?:upgrade|migration|migrate|nang\s+cap)\b/.test(f) && /\b(?:plan|map|list|check|break|affected|ke\s+hoach|kiem\s+tra|liet\s+ke|anh\s+huong)\b/.test(f);
  const effect = /\b(?:break|breaks|affect\w*|impact\w*|ripple|downstream|touch)\b/.test(f);
  return /\bwhat\s+(?:else\s+)?(?:would|will|could|might|may)\s+(?:that|it|this|they)\s+(?:touch|affect|break|impact|change|hit)\b/.test(f)
    || /\bwhat\s+(?:could|would|might|may|will)\s+break\b/.test(f)
    || (effect && /\b(?:which|what|who|list|map|enumerate|identify)\b/.test(f) && (hypo || plan))
    || /\b(?:neu|khi)\b[^.?\n]{0,60}\banh\s+huong\b/.test(f)
    || /\bnang\s+(?:cap\s+)?[^.?\n]{1,40}?\s+(?:len|toi|sang)\s+[^.?\n]*\b(?:kiem\s+tra|anh\s+huong|break)\b/.test(f)
    || (/\b(?:liet\s+ke|list|enumerate|find\s+all|show\s+all)\b[^.?\n]{0,60}\b(?:cho|noi|usages?|uses|users?|callers?|call\s*sites?|references?|consumers?|dependents?)\b/.test(f)
      && /\b(?:truoc\s+khi|before)\b[^.?\n]*\b(?:drop|remove|delete|deprecat\w*|rename|bo|xoa|doi\s+ten)\b/.test(f))
    || /\bmap\s+out\b[^.?\n]*\b(?:tables?|services?|modules?|dependenc\w+|involved|touch\w*|depend\w*)\b/.test(f)
    || /\b(?:renam\w*|doi\s+ten)\b[^.?\n]*\b(?:everywhere|across\s+the\s+(?:repo|codebase)|khap\s+noi)\b/.test(f);
}

// Release / ship chain: publish, cut a release, push a tag, or verify before shipping.
export function hasReleaseOrderCue(text) {
  const f = foldLaneText(text);
  return /\bnpm\s+publish\b|\bpublish\b[^.\n]{0,30}\b(?:npm|registry)\b|\b(?:phat\s+hanh|xuat\s+ban)\b/.test(f)
    || /\b(?:cut|tag|prepare|make|tao|chuan\s+bi)\s+(?:the\s+|a\s+|new\s+|1\s+)?(?:release|ban\s+phat\s+hanh)\b/.test(f)
    || /\bpush\s+(?:the\s+)?tags?\b|\bgit\s+tag\b|\bship\s+it\b/.test(f)
    || /\b(?:then|and\s+then|roi|sau\s+do)\s+(?:ship|release|publish|deploy)\b/.test(f)
    || (/\b(?:truoc\s+khi|before)\s+(?:we\s+|i\s+)?(?:ship|release|publish|merge|deploy|len\s+prod\w*|dua\s+len)\b/.test(f)
      && /\b(?:verify|verification|kiem\s+tra|check|test|tests|review|audit|soat|validate|run|chay)\b/.test(f));
}
