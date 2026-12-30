// Mission classifier (WP1). Pure, deterministic, no model calls, never throws. Contract:
//   foldText(s) -> lowercase, diacritics stripped (Vietnamese d-stroke handled)
//   extractRequirements(text) -> { requirements:[{text,kind,priority,files}], constraints[], prohibitions[],
//                                  files[], features[], priority:'high'|'normal' }
//        kind: feature|constraint|prohibition|test|ui|defect|question
//   classifyPrompt({text, requirements=[{id,text,kind,status,workstream}], origin='user'})
//       -> { relation:{type,targets[],score,method}, extracted }
//        type: question|supersedes|defect|priority|extends|refines|independent|ambiguous
//        origin 'system' -> { relation:null, extracted:null } (system text is never classified)
//        independent prompts of kind ui/test list the active feature reqs as targets (graph links them RELATES_TO).
//        ambiguous = keep both, graph marks status conflict, never blocks.
//   registerReclassifier(fn) -> unregister(); fn({text, base, requirements}) may return a replacement
//        {relation, extracted?} ; reclassifyPrompt(input) (async) applies them, off the hot path. Failures ignored.
//   overlapScore(aText, bText) -> 0..1 stem-overlap used for target resolution.

export function foldText(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
}

// A bare "go on" / "tiếp tục" / "ok" asks for nothing new: it resumes the recorded work.
const GO_ON = /^(?:(?:ok|okay|oke|yes|yeah|vang|co|dong y|duoc|please|continue|go on|go ahead|proceed|carry on|keep going|resume|(?:lam |chay )?tiep(?: tuc)?(?: lam)?|di|nhe|nha|thoi|nao)[\s,.!]*)+$/;
export const isBareContinuation = (text) => String(text ?? '').length <= 60 && GO_ON.test(foldText(text).trim());

// R8-5: tone-bearing words whose folded form collides with a command word (cảm/cấm, đúng/đừng,
// thấy/thay, đối/đổi, dùng/dung, lắm/lam). Rename them on the accented NFC text BEFORE folding so
// the intent regexes never see the colliding spelling; fully unaccented input is untouched.
const COLLISIONS = [[/cảm/gu, 'caam'], [/đúng/gu, 'duung'], [/thấy/gu, 'thaay'], [/đối/gu, 'dooi'], [/dùng/gu, 'duung'], [/lắm/gu, 'laam']];
export function foldIntent(s) {
  let t = String(s ?? '').normalize('NFC').toLowerCase();
  for (const [re, to] of COLLISIONS) t = t.replace(re, to);
  return foldText(t);
}

const STOP = new Set(('a an the to of in on for and or with is are be it this that these those at by from as into our my your their ' +
  'please also include plus new all some any can could should would will do does did how what why when where which who ' +
  'fix bug add implement change update make create build thay vi doi them sua tao lam cho cua va la co khong duoc cac nhung mot ' +
  'loi hay can phai voi trong khi se da dang cung bao gom nua').split(/\s+/));

function stem(w) {
  return w.replace(/(?:ations?|ation|ing|ed|es|s)$/, (m, off) => (off >= 3 ? '' : m));
}
function tokens(text) {
  return [...new Set(foldText(text).replace(/[^a-z0-9_]+/g, ' ').split(' ').filter((w) => w.length > 1 && !STOP.has(w)).map(stem).filter((w) => w.length > 1))];
}

function overlapOf(ta, b) {
  const tb = new Set(tokens(b));
  if (!ta.length || !tb.size) return 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common += 1;
  return common / Math.min(ta.length, tb.size);
}

export function overlapScore(a, b) {
  return overlapOf(tokens(a), b);
}

const RE = {
  question: /^(?:what|how|why|where|when|which|who|whom|is|are|was|were|does|do(?!\s+not\b)|did|can|could|should|would|will|la gi|tai sao|nhu the nao|o dau|bao nhieu|co phai|lam sao)\b|\?\s*$/,
  // R6-2: Vietnamese status questions rarely end with '?' — a trailing question particle marks them.
  viQuestionTail: /\b(?:chua|khong|ko|nhi|chua nhi|duoc chua|phai khong)\s*[?!.]*$/,
  // Accent-bearing tail particles are tested on the unfolded text: folded "chu"/"ha"/"a" collide with chủ/hạ/a (English article).
  viQuestionTailRaw: /(?:chứ|hả|à|vậy|phải không)\s*[?!.]*$/u,
  // Progress/status checks are questions even when they name a work verb ("đã fix chưa", "xong tới đâu rồi").
  statusQuestion: /\b(?:da|xong|fix|sua|chay|lam|done)\b.*\bchua\s*[?!.]*$|\b(?:toi dau|den dau|the nao|ra sao|sao) roi\s*[?!.]*$|\btien do\b.*\b(?:roi|the nao|ra sao)\b|\broi sao\s*[?!.]*$|^(?:sao|tai sao) (?:van|lai|chua|khong|ko|con)\b|^(?:is it|are we|is this) (?:done|finished|ready)\b/,
  imperative: /\b(?:implement|add|fix|repair|create|make|build|change|update|remove|delete|write|refactor|include|replace|rename|move|thay|doi|them|sua|xoa|tao|lam|cap nhat|viet)\b/,
  supersede: /\b(?:instead of|no longer|rather than|replace|replaced|switch from|change\b.+\bto|thay vi|khong con|doi\b.+\bsang|doi\b.+\bthanh|bo\b.+\bdung)\b/,
  // folded "trả lời" (answer) ends in the same letters as "lỗi" (error)
  defect: /\b(?:fix|repair(?! (?:orders?|shops?|jobs?|tickets?|status|services?|requests?|functions?|commands?|pages?)\b)|bug|bugs|broken|crash|crashes|regress\w*|fails?|failing|(?<!tra )loi|hong|khong chay|sua loi)\b/,
  extend: /\b(?:also|include|including|plus|additionally|as well|in addition|them|cung|bao gom|nua)\b/,
  edit: /\b(?:update|modify|change|edit|refine|improve|adjust|sua|cap nhat|chinh)\b/,
  priority: /\b(?:urgent|asap|critical|highest priority|high priority|top priority|priority|first|uu tien|gap|truoc tien)\b/,
  prohibition: /\b(?:khong duoc|never|must not|mustn't|do not|don't|should not|shouldn't|cannot|can't|no\s+\w+\s+allowed)\b|^(?:answer|reply|report|read)[ -]only[.!]?$/,
  // "Change nothing", "no subagents", "không sửa file nào" are limits only as the order itself, at the start of a clause.
  // "Fix the crash when no agent is selected" and "sửa lỗi không tạo ra kết quả gì" describe a symptom and stay work.
  limit: /^(?:(?:please|kindly|just|hay|nho|and|but|also|va|nhung|with|use|using|spawn|start|(?:i|we) want|tuyet \S+|lan nay|xem thoi|chi xem)\s+)*(?:(?:change|edit|modify|touch|write|create|delete)\s+(?:nothing|no\s+(?:files?|code|source))\b(?! (?:that|which|when|if|older|newer)\b)|no\s+(?:sub-?)?agents?(?=\s*(?:[.!)]|$)|\s+(?:please|this time|at all|for now|for this(?: \w+)?|for the rest(?: of [\w ]+)?|nhe|nha)\s*(?:[.!)]|$))|khong (?:thay doi|sua|chinh sua|cham|tao(?! ra\b)|xoa)\s+(?!duoc\b)(?:[\w-]+\s+){0,3}(?:nao|gi)\b(?! (?:khi|luc|moi khi|neu|du)\b))/,
  // "What does add() return?" asks; its "add" is a name, not an order. "What about adding …" and "Can you add …" stay orders.
  asks: /^(?!.*\b(?:can|could|would|will) (?:you|u|we)\b)(?:what(?! (?:about|if)\b)|which|who|whom|where|when|does|did|how (?:many|much|does|do|is|are|did)|why (?:is|are|does|did|was|were))\b[^?]*\?\s*$/,
  // V5-01: advisory wording. A suggestion stays context until the owner adopts it (a later imperative prompt).
  suggestion: /^(?:(?:you|we|i|one|it|ban)\s+)?(?:(?:could|might|may)\b(?!\s+(?:you|u|we|i)\b)|consider|optionally|alternatively|suggest\w*|for example|for instance|e\.?g\b|can ?nhac|goi y|co the (?:d?uung|dung|can nhac|thu)|phuong an (?:khac|thay the)|vi du)|\b(?:may|might) want to\b|\b(?:could|can) optionally\b|\bone (?:alternative|option|idea)\b|\b(?:alternative|option) (?:is|would be)\b|\b(?:we|i) (?:suggest|recommend)\b|\bnen can nhac\b|\bgoi y\b|\bphuong an (?:khac|thay the)\b/,
  decision: /^(?:(?:accepted |final )?decision|decided|agreed|(?:we|i) (?:have )?(?:decided|agreed)|it (?:is|was|has been) (?:decided|agreed)|da quyet dinh|quyet dinh|da thong nhat|thong nhat)\b/,
  example: /^(?:examples?|sample)\s*(?:\d+\s*)?[:—–-]\s*\S/,
  // Only explicit status labels remove obligations; timing imperatives can describe required runtime behavior.
  deferred: /^(?:deferred|later|future work|postponed|out of scope for now|not in this release|de sau|hoan lai)\s*[:—–-]\s*\S/,
  mandatory: /\b(?:must|shall|required?|phai|bat buoc)\b/,
  constraint: /\b(?:must|always|only|should|required?|phai|chi|bat buoc|need to|needs to)\b/,
  test: /\b(?:tests?|testing|coverage|spec|specs|e2e|kiem thu|unit)\b/,
  ui: /\b(?:ui|ux|design|layout|css|style|styling|theme|giao dien|screen|page|component)\b/,
};

// R8-5: cấm / đừng are matched on the accented text. Fully unaccented input ("dung xoa file", "cam xoa")
// has no accent to disambiguate, so it keeps the legacy reading (prohibition), except the common "cam on" (thanks).
const PROHIBIT_ACCENTED = /(?:^|[^\p{L}])(?:cấm|đừng)(?![\p{L}])/u;
// A reminder that points back to the owner or sets a condition ("run it by me first", "trước khi làm tiếp") holds work back.
const HOLDS_BACK = /\bme\b|\bbefore (?:you|we|any|anything|every|each)\b|\bfirst\b|\b(?:cho|hoi|bao|de|xin|cua|doi|voi) (?:anh|chi|em|toi|minh|sep)\b|\b(?:anh|chi|em|toi|minh|sep) (?:duyet|xem|dong y|quyet)\b|\btruoc\b|\b(?:cung phai|phai duoc|duyet|wait|owner|approv\w*)\b|\b(?:roi|va) cho\s*(?:$|[.,!;])|\b(?:chi|only)\b/;
function isProhibition(said, folded) {
  // "Do not forget to add a button" asks for the button; "do not forget to ask me" and "đừng quên anh đã bảo dừng" still hold back.
  const holds = HOLDS_BACK.test(folded); const segment = holds ? String(said) : String(said).replace(/(?:don['’]?t|do not|đừng|dung)\s+(?:forget to|quên|quen)\s+(?=(?:add|create|update|remove|delete|write|rename|change|run|test|fix|include|thêm|tạo|xóa|xoá|sửa|viết|cập nhật|chạy|them|tao|xoa|sua|viet|cap nhat|chay)\s)/giu, ''); const f = holds ? folded : folded.replace(/\b(?:don'?t|do not|dung) (?:forget to|quen) (?=(?:add|create|update|remove|delete|write|rename|change|run|test|fix|include|them|tao|xoa|sua|viet|cap nhat|chay) )/g, '');
  if (RE.prohibition.test(f) || f.split(RESTRICTION_SPLIT).some((c) => RE.limit.test(c.trim()))) return true;
  const raw = String(segment).normalize('NFC').toLowerCase();
  if (PROHIBIT_ACCENTED.test(raw)) return true;
  return raw === f && /\b(?:dung|cam(?! on\b))\b/.test(f);
}

const FILE_RE = /(?:[\w@.-]+\/)+[\w@.-]+|\b[\w-]+(?:\.[\w-]+)*\.(?:mjs|cjs|js|jsx|ts|tsx|json|md|css|scss|html|py|sh|yml|yaml|go|rs|java|sql)\b/g;
// Read one unbroken word at a time, and none longer than a path can be: over a long run of dots the pattern started again at
// every character of it.
const filesIn = (text) => (String(text).match(/[\w@./-]+/g) ?? []).flatMap((word) => (word.length > 1024 ? [] : word.match(FILE_RE) ?? []));

const cleanFiles = (a) => [...new Set((a || []).map((x) => x.replace(/(?<![.,;:])[.,;:]+$/, '')))];
// A status check only owns the segment when no other clause carries a work request:
// "da fix chua?" is a question, "them nut export, chay test chua" is still work.
// Clauses split on punctuation and conjunctions; a clause is a work order only when it
// STARTS with an imperative verb ("sua login", "them nut export") — "da sua" (past marker)
// reports status, so "da sua va chay test chua" stays a question.
const CLAUSE_SPLIT = /\s*[,;]\s*|\s+(?:va|roi|and|then|thi|sau do)\s+/;
const VI_ASK_LAM = /\blam (?:gi|sao|the nao|cach nao)\b/g;
const VI_ASKS = /\b(?:lam (?:gi|sao|the nao|cach nao)|tai sao|vi sao|nhu the nao|the nao|la gi|o dau|bao nhieu|cai gi|ra sao)\b/;
const IMPERATIVE_START = new RegExp(`^(?:(?:please|hay|giup|lam on|ok|oke|cu|tiep tuc)\\s+)*${RE.imperative.source}`);
function isStatusQuestion(f) {
  if (!RE.statusQuestion.test(f)) return false;
  const clauses = f.split(CLAUSE_SPLIT).map((c) => c.trim()).filter(Boolean);
  if (clauses.length < 2) return true;
  return !clauses.some((c) => !RE.statusQuestion.test(c) && IMPERATIVE_START.test(c));
}

// For reading only, never for what is stored: long runs of blanks make the patterns below slow and say nothing.
const tight = (text) => String(text ?? '').replace(/[^\S\n]{9,}/g, '        ');
function kindOf(segment) {
  segment = tight(segment);
  const f = foldIntent(segment);
  if (isStatusQuestion(f)) return 'question';
  if (RE.asks.test(f) && !f.split(CLAUSE_SPLIT).some((c) => IMPERATIVE_START.test(c.trim()))) return 'question';
  // The Vietnamese of RE.asks: "Hàm này làm gì?", "Làm sao để chạy test?", "Tại sao sum lại làm tròn sai?". The "làm" of
  // "làm gì / làm sao / làm thế nào" asks how or what; it is no order.
  if (/\?\s*$/.test(f) && VI_ASKS.test(f)
    && !f.replace(VI_ASK_LAM, 'x').split(CLAUSE_SPLIT).some((c) => IMPERATIVE_START.test(c.trim()))) return 'question';
  const raw = String(segment).normalize('NFC').toLowerCase();
  if ((RE.question.test(f) || RE.viQuestionTail.test(f)) && !RE.imperative.test(f)) return 'question';
  // R8-4: an accented tail particle ("... đã fix rồi chứ") is a question unless some clause STARTS with an order.
  if (RE.viQuestionTailRaw.test(raw)) {
    const clauses = f.split(CLAUSE_SPLIT).map((c) => c.trim()).filter(Boolean);
    if (!clauses.some((c) => IMPERATIVE_START.test(c))) return 'question';
  }
  if (isProhibition(segment, f)) return 'prohibition';
  // V5-01 (085): an illustration ("Example: ...") and explicitly deferred work ("Deferred: ...", "Defer X to v2") are
  // their own kinds: neither is a current obligation, and deferred work is kept visible with its reason.
  if (RE.decision.test(f)) return 'decision'; // binding (keeps its task), but recorded as an accepted decision, not a new feature
  if (RE.example.test(f)) return 'example';
  if (RE.deferred.test(f)) return 'deferred';
  if (RE.suggestion.test(f) && !RE.mandatory.test(f)) return 'suggestion';
  if (RE.defect.test(f)) return 'defect';
  if (RE.test.test(f)) return 'test';
  if (RE.ui.test(f)) return 'ui';
  if (RE.constraint.test(f)) return 'constraint';
  return 'feature';
}

// 3.5.22 review: only questions and PURE prohibitions are restrictions (no task/AC). A constraint
// ("you must implement login", "phải thêm nút") is a work order and keeps its task; a prohibition that
// also carries a positive order ("never use var, rewrite utils.js", "don't forget to add tests") is work too.
const FORGET_RE = /\b(?:forget|quen)\b/;
// Wider than CLAUSE_SPLIT (shared with the question logic): contrast/sequence connectors also start a new order.
const RESTRICTION_SPLIT = /\s*[,;!]\s*|\s*[.:](?=\s|$)\s*|\s+(?:va|roi|and|then|thi|sau do|but|however|instead|afterwards|after that|nhung|tuy nhien|thay vao do|sau khi|sau day|ma|con|plus)\s+/;
// Words that name no work of their own, also when they open a correction: "No, do not do that".
const POLITE = /^(?:please|thanks?|thank you|cam on|nhe|nha|no|nope|khong|wait|ok|okay|oke)[.!]*$/;
export function isRestrictionReq(kind, text) {
  try {
    if (kind === 'question' || kind === 'suggestion' || kind === 'example') return true;
    if (kind !== 'prohibition') return false;
    const f = foldIntent(String(text ?? ''));
    if (FORGET_RE.test(f)) return false;
    const clauses = f.split(RESTRICTION_SPLIT).map((c) => c.trim()).filter((c) => c && !POLITE.test(c));
    // Pure only when EVERY clause is itself a prohibition: any clause without one ("…, then refactor auth",
    // "…, but deploy") is a positive order, whatever its verb, so the requirement stays work.
    return clauses.length > 0 && clauses.every((c) => RE.prohibition.test(c) || isProhibition(c, c));
  } catch { return false; }
}

// Limits on how one request is answered ("answer only", "change nothing", "no subagent"). They bind the session they were
// said in; another session of the same mission does not inherit them.
const TURN_LIMIT = /^(?:answer|reply|report|read)[ -]only$|^(?:do not |don't |never )?(?:change|edit|modify|touch|write|create|delete)\s+(?:nothing|(?:no|any)\s+(?:files?|code|source)|anything)$|\b(?:no|not use(?: any| a)?|never use(?: any| a)?)\s+(?:sub-?)?agents?$/;
export function isTurnLimit(text) {
  const c = foldIntent(tight(text)).split(RESTRICTION_SPLIT).map((x) => x.replace(/[.!\s]+$/, '').trim()).filter((x) => x && !POLITE.test(x));
  return c.length > 0 && c.every((x) => TURN_LIMIT.test(x));
}

// Restrictions said in the same message as an owner STOP ("stop. do not touch the docs"). Only what outlives the STOP counts:
// the stop words, total bans, holds on going on, and holds that end at the owner's word are the STOP itself. Quoted and
// pasted text after a STOP is evidence, not an order.
const PASTED_BLOCK = /(```|~~~)[\s\S]*?(?:\1|$)|<([A-Za-z_][\w-]*)(?:\s[^>\n]*)?>[\s\S]*?(?:<\/\2>|$)/g;
const PASTED_LINE = /^[^\S\n]*(?:>|(?:error|warn(?:ing)?|info|debug|fatal|log)\s*:).*$/gim;
const REPORTED = /(?<![\p{L}])(?:says?|said|ghi|viết)\s*:[^\n]*/giu;
const ASKED = /[^.!?\n]*\?+/g;
const QUOTED = /"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|`[^`\n]*`/g;
const STOP_PREFIX = /^\s*(?:(?:ok(?:ay)?|please)[ ,]+)*(?:stop(?: (?:now|here|everything))?|halt|pause|(?:tạm )?(?:dừng|ngừng|ngưng)(?: (?:lại|ngay))?|dung lai(?: ngay)?)(?: (?:đi|nhé|nha))?(?:\s*[,:;!—–]\s*(?:(?:and|và|va)\s+)?|\s+[-–—]\s+|\s+(?:and|và|va)\s+)/iu;
// The patterns below read folded text (no accents, "don't" -> "don t").
const BAN_LEAD = String.raw`^(?:please )?(?:do not|don t|never|must not|dung|khong duoc|khong|chua|cam)`;
// A ban whose object is only generic words ("do not take any further action", "đừng sửa gì nữa") stops all work.
const BARE_WORK = new RegExp(String.raw`${BAN_LEAD}(?: (?:do|make|take|work|run|touch|change|edit|modify|continue|proceed|go|start|begin|resume|carry|keep|launch|spawn|reply|lam|sua|dung|dong|chay|tiep|tuc|bat|dau))+(?: (?:on|with|anything|any|more|further|new|other|else|it|that|this|the|a|work|working|task|tasks|action|actions|changes?|edits?|commands?|agents?|today|yet|for|now|please|at|all|going|gi|nua|them|ca|het|vao|viec|moi|khac|voi|tiep|nhe|nha|nay|do|han|di|luon))*$|^(?:please )?no (?:more|further|new) (?:changes?|edits?|work|commands?|actions?)(?: (?:please|for now|now|today))*$`);
const HOLD_ON_GOING = new RegExp(String.raw`${BAN_LEAD} (?:continue|proceed|go on|resume|carry on|keep going|tiep tuc|lam tiep|chay tiep)(?: (?:on|with|working|the|this|that|any|anything|more|task|tasks|work|job|yet|now|for|please|viec|nay|nua|them|gi))*$`);
const HOLD_ENDS = /(?<![\w./-])(?:until|till|unless|before) (?:(?:i|we)(?![a-z])|you hear|my (?:ok|okay|approval|go|word)|further)|without (?:my|owner|the owner|explicit|further) (?:ok|okay|approval|permission|go ahead|say|word|consent|notice)|(?:cho (?:den|toi) khi|truoc khi|cho (?:den|toi) luc) (?:anh|toi|minh|chi)(?![a-z])|(?<![a-z])khi (?:anh|toi|minh|chi) chua(?![a-z])/;
const unmarked = (t) => String(t).replace(/^\s*(?:[-*+•#]+|\d+[.)])\s+/, '').replace(/[\s.!]+$/, '');
const plain = (t) => foldIntent(t).replace(/[^a-z0-9./¤-]+/g, ' ').replace(/\.+(?= |$)/g, '').trim();
export function stopLimits(text, isStop = () => false) {
  const quoted = [];
  const src = String(text ?? '').normalize('NFC').replace(PASTED_BLOCK, '\n').replace(PASTED_LINE, '')
    .replace(QUOTED, (m) => `¤${quoted.push(m) - 1}¤`).replace(REPORTED, '').replace(ASKED, ' ');
  const out = [];
  for (const q of extractRequirements(src).requirements) {
    const said = unmarked(q.text).replace(STOP_PREFIX, '');
    const folded = plain(said);
    // What is left after the stop words is judged as a ban of its own.
    if ((q.kind !== 'prohibition' && said === unmarked(q.text)) || !isRestrictionReq('prohibition', said) || isStop(said) || bansAllWork(said) || isTurnLimit(said)
      || BARE_WORK.test(folded) || HOLD_ON_GOING.test(folded) || HOLD_ENDS.test(folded)) continue;
    out.push({ ...q, kind: 'prohibition', text: said.replace(/¤(\d+)¤/g, (m, i) => quoted[i] ?? m) });
  }
  return out;
}

/** Current classifier verdict for one requirement text (used to re-check requirements stored by an older version). */
export function classifyKind(text) {
  try { return kindOf(String(text ?? '')); } catch { return 'feature'; }
}

// A ban does not cancel the order beside it: "Fix src/a.js. Do not publish." is work with a limit. Read on the accented text
// ("đợi" is not "đổi"). Only a clause that STARTS with an order counts, and after a ban a plain list goes on banning ("do not
// add, remove or change files"): there the order needs its own sentence, a contrast ("but ...") or a lead word ("just ...").
const ORDER_LEAD = '(?:please|now|next|then|so|ok|okay|also|and|(?:can|could|would) you|i want you to|(?:in|at) \\S+|hãy|hay|giúp|giup|giờ|gio|bây giờ|bay gio|làm ơn|lam on|em|bạn|nhờ|trong \\S+|ở \\S+)';
const ORDER_VERB = '(?:implement|add|fix|repair|create|make(?! sure)|build|change|update|remove|delete|write|refactor|include|replace|rename|move|run|continue|resume|finish|complete|investigate|improve|optimi[sz]e|test|review|commit|push|publish|release|deploy|merge|thay(?! vì| vi)|đổi(?! ý)|doi(?! y| anh| em| toi| minh| chut| ti| da| den)|thêm(?! nữa)|them(?! nua)|sửa|sua|xóa|xoá|xoa|tạo|tao|làm(?! ơn)|lam(?! on)|cập nhật|cap nhat|viết|viet|chạy|chay|tiếp tục|tiep tuc|kiểm tra|kiem tra|hoàn thành|hoan thanh|tối ưu|toi uu|triển khai|trien khai|chỉnh|chinh|bổ sung|bo sung)';
const ORDER_AT_START = new RegExp(`^(?:${ORDER_LEAD}[\\s,]+)*${ORDER_VERB}(?:(?=\\s+\\S)|(?<=continue|resume|tiếp tục|tiep tuc)$)(?!\\s+(?:nothing|no|gì|gi|vậy|vay|thế|the nay|sau|with me|wait\\w*|to wait|dừng|dung|đợi|doi|chờ|cho den)(?![\\p{L}\\p{N}]))(?!\\s+(?:(?!what|whatever|all)\\S+\\s+)?(?:is|are|was|were|has|had|can|will|still|fails?|failed)\\s)`, 'u');
const NOT_NOW = /^(?:when|if|once|after|until|unless|khi|nếu|neu|sau khi|chờ|đợi)(?![\p{L}])|(?<![\p{L}])(?:later|tomorrow|để sau|ngày mai)(?![\p{L}])/u;
const ORDER_CLAUSE = /((?:\s*[,;:]\s+|\s+)(?:and|or|but|instead|then|và|va|hoặc|hoac|nhưng|nhung|rồi|roi|thay vào đó)\s+|\s*[,;:]\s+)/u;
const SHIP_BAN = /^(?:please\s+)?(?:do not|don['’]?t|never|đừng|dung|không|khong|chưa|chua)\s+(?:được\s+|duoc\s+)?(?:publish|release|deploy|push|commit|merge|phát hành|phat hanh)(?:\s+(?:it|this|that|yet|now|anything|npm|vội|voi|gì|gi|nhé|nhe))*$/u;
const WORK_ORDER = /^(?:fix|repair|implement|sửa|sua)\s+\S/u;
// "Test results come from me", "Release notes need my review", "Run by me first", "Test đang hỏng": the word is a noun there, or the
// owner speaks of their own work. A word that can be a noun orders only with its object behind it; in doubt the STOP stands.
const NOUN_OR_VERB = new RegExp(`^(?:${ORDER_LEAD}[\\s,]+)*(?:build|change|update|run|test|review|commit|push|publish|release|deploy|merge|fix|repair|move|write|finish)\\s+(?!(?:the|a|an|this|that|these|those|all|every|each|it|them|my|our|your|its|both|any|one|what|whatever|only|again|tests?$|npm|npx|yarn|pnpm|node|git|ukit|mọi|tất cả|lại|lỗi|file|thư mục)(?![\\p{L}\\p{N}])|\\S*[./\`_]\\S)`, 'u');
const FREE_OBJECT = /^(?:\S+\s+)*?(?:fix|repair|move|write|finish|update|change)\s+\S+(?:\s+\S+){0,12}$/u;
const TELLS = /^(?:\S+\s+){1,5}?(?:is|are|was|were|needs?|comes?|came|must|should|will|has|have|belongs?|requires?|depends?|goes|stays?|waits?|happens?|remains?|đang|là|cần|phải|chưa|đã|để|bị|của)(?![\p{L}\p{N}])/u;
const OWN_WORK = /^(?:\S+\s+){0,2}(?:by (?:me|us|the owner)|is mine|là việc của|là của|để (?:anh|chị|tôi|mình|em)|(?:anh|chị|tôi|mình) (?:tự|sẽ|làm|lo))(?![\p{L}\p{N}])|^(?:\S+\s+){1,12}?(?:(?:with|by) (?:me|us) first|is (?:mine|my (?:job|task|work))|là việc (?:của )?(?:anh|chị|tôi|mình)|để (?:anh|chị|tôi|mình)$)/u;
const NAMES_A_THING = new RegExp(`^(?:${ORDER_LEAD}[\\s,]+)*(?:(?:build|change|update|run|test|review|commit|push|publish|release|deploy|merge|fix|repair|move|write|finish|complete)\\s+(?:in|from|by|of|coming|pending|waiting|requests?|access|freeze|window|logs?|notes?|results?|mess|back|\\d+\\s+\\S+s)|(?:thay đổi|kiểm tra|cập nhật|bổ sung|chỉnh sửa) này|\\S+(?:\\s+\\S+){0,3}\\s+(?:xong|rồi) (?:anh|chị|tôi|mình))(?![\\p{L}\\p{N}])`, 'u');
const mayBeNoun = (clause) => OWN_WORK.test(clause) || NAMES_A_THING.test(clause) || (NOUN_OR_VERB.test(clause) && (!FREE_OBJECT.test(clause) || TELLS.test(clause)));
// "Do not continue.", "Đừng làm gì nữa.": a ban on all work keeps the STOP whatever the next sentence starts with. Only a clear
// resume, a contrast in the same sentence or a lead word ("just run the tests", "now fix it") lifts it.
const BAN_ON_ALL = /^(?:please\s+)?(?:do not|don['’]?t|never|must not|đừng|dung|khoan)\s+(?:có\s+|hãy\s+)?(?:continue|proceed|go on|go ahead|go further|do|run|start|work|touch|change|edit|modify|execute|make|tiếp tục|tiep tuc|bắt đầu|bat dau|thực hiện|thuc hien|thay đổi|thay doi|làm|lam|chạy|chay|đụng|dung|động|dong|sửa|sua|chỉnh|chinh|viết|viet)(?:\s+(?:anything|any|more|further|yet|now|for|changes?|work|please|at|all|vào|vao|gì|gi|nữa|nua|cả|ca|hết|het|nhé|nhe|nha|vội|voi|tiếp|tiep|việc|viec|ngay|đi|di))*$/u;
// "không chạy", "không làm gì cả" also say how things are: they ban all work only as a sentence of their own that ends in "nữa".
const NO_WORK = /^(?:không|khong)\s+(?:được\s+|duoc\s+)?(?:làm|lam|sửa|sua|đụng|thay đổi|thay doi|tiếp tục|tiep tuc|chỉnh|chinh|viết|viet)(?:\s+(?:vào|vao|thêm|them))?(?:\s+(?:gì|gi))?\s+(?:nữa|nua)(?:\s+(?:cả|ca|hết|het|nhé|nhe|nha))*$/u;
const RESUMES = /^(?:(?:please|ok|okay|now|hãy|giờ|bây giờ|em|just|only|chỉ)[\s,]+)*(?:continue|resume|go ahead|tiếp tục|tiep tuc|làm tiếp|lam tiep|(?:now|giờ|gio|bây giờ|just|only|chỉ)(?![\p{L}]))(?![\p{L}])/u;
// Beside a ban, an order lifts a STOP only when it names work. Any sign of waiting, asking, approval, a report or another day in that
// clause keeps the STOP ("run it past me", "tiếp tục giữ nguyên", "continue on Monday"). The list is wide on purpose: a STOP kept by
// mistake costs one more message, a STOP lifted by mistake is work the owner forbade. A clause that names a file is work, except when
// it waits for a word of the owner.
const HOLD_WORDS = new RegExp(`(?<![\\w./-])(?:${[
  'hold(?:ing)?', 'wait(?:ing)?', 'paus(?:e|ed|ing)', 'freez(?:e|ing)', 'frozen', 'stand(?:ing)?', 'stay(?:ing)?', 'sit(?:ting)?', 'rest(?:ing)?', 'stopped', 'idle', 'quiet', 'nothing', 'as is', 'as you are', 'watching', 'monitoring', 'observing',
  'me', 'us', 'i', 'my', 'our', 'we', 'boss', 'lead', 'owner', 'manager', 'by the team', 'with the team', 'the team (?:first|before)', 'qa', 'legal', 'approv\\w*', 'sign\\w* off', 'permission', 'confirm\\w*', 'ask', 'first', 'before', 'until', 'unless', 'word', 'whether', 'or not',
  'later', 'tomorrow', 'tonight', 'someday', 'next (?:week|month|sprint|time|year|release|version|\\w+day)', '(?:on |this )?(?:mon|tues|wednes|thurs|fri|satur|sun)day', 'after (?:lunch|dinner|work|the (?:meeting|break|holidays?|weekend|demo|release|freeze)|that|this)', 'in the (?:morning|afternoon|evening)', '(?:some ?|an)other (?:day|time)',
  'cho (?:anh|chi|toi|minh|sep|khach|duyet|em|den|toi khi|da)', 'doi (?:anh|chi|toi|minh|sep|khach|duyet|den|da)', 'giu', 'tam', 'ngung', 'nghi', 'dung', 'de (?:do|yen|nguyen|mai|sau|hom|luc|tinh|anh|chi|toi)', 'im', 'theo doi', 'tinh hinh', 'bao (?:anh|chi|toi|minh|cao|lai)', 'hoi', 'xin', 'phep', 'duyet', 'dong y', 'y kien', 'sep', 'khach', 'quyet', 'chot',
  'voi (?:anh|chi|toi|minh)', '(?:anh|chi|toi|minh) (?:da|xem|ve|bao|noi|gat|duyet|quyet|biet|tinh|sua|lam)', 'truoc', 'phai', 'mai', 'hom khac', 'luc khac', 'khi khac', 'tuan sau', 'thang sau', 'thu (?:hai|ba|tu|nam|sau|bay)', 'chu nhat', 'sau (?:nhe|nha|di|da|cung)', 'sau', 'tinh', 'hay khong', 'hay chua', 'hay thoi', 'thoi', 'vao do', 'xong',
].join('|')})(?![\\w/-])`);
const FOR_OWNER = /(?:\s+(?:giup|cho|ho)(?: (?:anh|chi|em|toi|minh))?|\s+for me|\s+de (?:anh|chi|toi) (?:xem|check|test|dung)|\s+(?:nhe|nha|di(?: em)?|voi|a|please|now|luon|ngay|truoc|first))+$/;
const RESUMES_PLAINLY = /^(?:(?:ok|okay|em|hay|gio|bay gio|please|cu)[\s,]+)*(?:tiep tuc|lam|sua|chay|continue|resume|go on)(?: (?:tiep|cho xong|lam|sua|cho het task|cong viec|working|working on it|the work))?$/;
const AFTER_A_WORD = /\b(?:when|once|after|until|unless|if|as soon as|khi|neu|cho|doi)\b.*(?:\bsign\w* (?:it |this |that )?off\b|\bapprov\w*|\bi (?:\w+ )?(?:confirm|agree|say|said|decide|ok|okay|am back|come back|return|tell)\b|\bmy (?:ok|okay|go|go-ahead|review|approval|call|decision|word)\b|\b(?:anh|chi|toi|minh|sep) (?:\S+ )?(?:duyet|dong y|bao|noi|gat|quyet|chot|ve|ok|cho phep|xac nhan)\b|\bduoc duyet\b)/;
const AT_A_TIME = /\b(?:at \d+(?::\d+)? ?(?:am|pm|h|o'?clock)?|at (?:noon|midnight)|in (?:an?|\w+) (?:hours?|minutes?|days?|weeks?|months?)|on the \d+(?:st|nd|rd|th)|when (?:ready|free|possible)|only (?:if|when|after|with)|pending|(?:at|over|on|during) the weekend|following (?:the|my|our|his|her|their)|(?:at (?:the )?)?end of (?:the )?(?:day|week|month|year)|in the new year|if .* (?:is|are) (?:green|ready|ok|done)|(?:vao |luc |vao luc )\d+ ?(?:gio|h|phut)|(?:vao )?(?:cuoi|dau|giua) (?:tuan|thang|nam|ngay)|(?:vao )?ngay (?:\d+|mai|kia|mot)|khi (?:nao|ranh|tien|san sang|on))\b/;
const NAMES_FILE = /(?:^|[\s`(])[\w@./-]*\w\.[a-z]{1,5}(?![\w])/;
// The thing a developer works on. Beside a ban an order that names none of these ("run it by Anna", "continue at 3pm") keeps the STOP.
const WORK_OBJECT = new RegExp(`(?:[\`"][^\`"]+[\`"]|(?<![\\w-])(?:${[
  '\\w+-\\w+(?:-\\w+)*', 'pages?', 'bugs?', 'tests?', 'testing', 'buttons?', 'forms?', 'login', 'logout', 'signup', 'sign-in', 'checkout', 'headers?', 'footers?', 'crash(?:es)?', 'errors?', 'issues?', 'fail(?:ures?|ing)', 'defects?', 'regressions?', 'leaks?', 'typos?', 'endpoints?', 'apis?', 'modes?', 'modules?', 'functions?', 'methods?', 'class(?:es)?', 'components?', 'columns?', 'menus?', 'navbar', 'sidebar', 'modals?', 'dialogs?', 'tables?', 'fields?', 'inputs?', 'filters?', 'search', 'quer(?:y|ies)', 'schemas?', 'migrations?', 'database', 'db', 'routes?', 'router', 'styles?', 'css', 'html', 'ui', 'code(?:base)?', 'diff', 'build', 'lint(?:er)?', 'types?', 'scripts?', 'configs?', 'settings?', 'features?', 'helpers?', 'parsers?', 'screens?', 'layouts?', 'lists?', 'charts?', 'dashboards?', 'reports? (?:page|screen|module)', 'exports?', 'imports?', 'uploads?', 'downloads?', 'hooks?', 'cli', 'commands?', 'flags?', 'docs', 'documentation', 'readme', 'changelog', 'comments?', 'logs?', 'logging', 'cache', 'auth\\w*', 'validation', 'tooltips?', 'icons?', 'images?', 'links?', 'files?', 'folders?', 'dependenc(?:y|ies)', 'packages?', 'server', 'client (?:code|app)', 'app', 'workflows?', 'pipelines?', 'refactor(?:ing)?', 'tasks?', 'todos?', 'steps?', 'work', 'everything else', 'the rest',
  'trang', 'loi', 'nut', 'ham', 'chuc nang', 'tinh nang', 'man hinh', 'giao dien', 'cot', 'bang', 'truong', 'mau', 'danh sach', 'tim kiem', 'bo loc', 'dang (?:nhap|ky|xuat)', 'noi dung', 'nguoi dung', 'khach hang', 'tinh (?:tien|tong)', 'gio hang', 'thanh toan', 'don hang', 'san pham', 'tai lieu', 'thu muc', 'cau hinh', 'co so du lieu', 'du lieu', 'bieu do', 'anh dai dien', 'hinh', 'doan', 'phan', 'viec (?:nay|do|con lai)', 'may viec', 'cac viec', 'kiem thu', 'phan con lai', 'bao mat', 'hieu nang',
].join('|')})(?![\\w-]))`);
const namesWork = (c) => NAMES_FILE.test(c) || WORK_OBJECT.test(c);
// A clause that takes the order back: "make a note and leave it", "thêm ghi chú rồi để yên".
const LEAVES_IT = /^(?:hay |cu |please |just )*(?:leave (?:it|this|that|them|everything|things)(?: (?:alone|there|here|be|as is|for now))*|de (?:yen|do|nguyen)(?: (?:do|vay|nhe|nha|da|di))*)$/;
// "after Anna agrees", "khi anh rảnh": the order waits for something. "when clicking save", "khi đăng nhập" tells where a fault shows.
const WAITS_FOR = /\b(?:after|once|when|whenever|until|unless|if|as soon as) (?!\w+ing\b|(?:the |an? )?(?:users?|page|form|app|button|server|list|file|input|field|screen|table|name|value|it|text)\b)\S|\b(?:khi|sau khi|neu|chung nao|den luc) (?!(?:dang (?:nhap|xuat|ky)|bam|nhan|mo|luu|gui|tai|chay|xoa|them|sua|click|nhap|chon|cuon|tim|thanh toan|dat hang|reload|refresh|submit|build|test|dong|bat|tat)\b)\S/;
// "review the file with Anna", "kiểm tra code với Lan": work done together with somebody waits for that person.
const WITH_SOMEBODY = /^(?:\S+ )?(?:review|check|discuss|go over|test|verify|xem|kiem tra|duyet|trao doi|ban)\b.* (?:with|by|past|voi) (?:chi |anh |ban |em )?(\S+)$/;
// A later clause that asks somebody: "nhưng hỏi chị Lan trước", "but let me see it first".
const ASKS_SOMEBODY = /^(?:please |just |hay |phai |nho |cu )*(?:ask|check with|confirm with|talk to|ping|let me|let us|hoi|xin|trao doi voi|xac nhan voi|cho (?:anh|chi|toi|minh|sep) (?:xem|duyet|check))\b/;
const WAITS_LAST = /^(?:(?:but|nhung|and|va|please|just|cu|hay|em|oh|a)[\s,]+)*(?:(?:wait|hold)(?: (?:for|until|till|on|off|a |up\b|there|please|first|now).*)?|not (?:yet|now|today)|khoan(?: .*)?|(?:doi|cho) (?:anh|chi|toi|minh|em|sep|khach|da|den|chut|ti|mot|duyet|y kien)\b.*|(?:tam )?(?:dung|ngung) (?:lai|da)\b.*)$/;
function saysHold(clause) {
  const c = foldText(clause).replace(FOR_OWNER, '').trim();
  if (AT_A_TIME.test(foldText(clause))) return true; // before "ngay" (now) is cut off: folded, it is also "ngày" (day)
  if (AFTER_A_WORD.test(c) || WAITS_FOR.test(c)) return true;
  const who = WITH_SOMEBODY.exec(c)?.[1];
  if (who && !namesWork(who)) return true;
  if (!RESUMES_PLAINLY.test(c) && !namesWork(c)) return true;
  return !NAMES_FILE.test(c) && !RESUMES_PLAINLY.test(c) && HOLD_WORDS.test(c.replace(/"[^"]*"|`[^`]*`/g, 'x').replace(FEATURE_NAME, ' '));
}
// "the wait time", "a pause button", "nút tạm dừng": the word is part of a name.
const FEATURE_NAME = /\b(?:hold|wait|pause|freeze|stop|approval|confirm|update me) (?:time|button|flag|dialog|page|screen|modal|logic|list|form|feature|state|loop|step)s?\b|\b(?:nut|trang|man hinh|hop thoai|chuc nang|form|menu) (?:tam dung|dung|duyet|xac nhan|doi|cho|hoi)\b|\bnguoi dung\b|\bnoi dung\b|\bsu dung\b|\bung dung\b|\bkhach hang\b|\btinh (?:nang|tien|tong|toan)\b|\bben phai\b|\bkhuyen mai\b|\bcau hoi\b|\bcho dung\b|\blead (?:scoring|form|list|page)\b|\b(?:my|our) (?=(?:\w+ )?(?:app|code|login|pages?|site|tests?|repo|project|api|build)\b)|\bphien dung\b/g;
const WAITS = /^(?:please\s+|hãy\s+)?(?:wait|hold|not yet|đợi|chờ|khoan|tạm dừng|để đó)(?![\p{L}])/u;
const STOPS = /^(?:please\s+|hãy\s+)?(?:stop|dừng|ngưng|ngừng|nghỉ)(?:\s+(?:all|everything|here|there|now|work|hết|lại|đây|đã|luôn|nhé|cả))*$/u;
// "Continue to hold.", "Tiếp tục đợi anh nhé.": a whole message that only asks to go on waiting. Closed list: "tiếp tục cho anh" resumes.
const HOLDS_ON = /^(?:(?:please|just|ok|okay|hãy|cứ|em|vẫn)[\s,]+)*(?:(?:continue|keep(?: on)?|stay|remain|tiếp tục|cứ|vẫn)\s+)(?:to\s+)?(?:hold(?:ing)?|wait(?:ing)?|on hold|pausing|paused|stand(?:ing)? by|giữ nguyên|đợi|chờ|tạm dừng|dừng|nghỉ)(?:\s+(?:on|off|for|me|my|approval|there|here|please|now|anh|chị|tôi|mình|em|đó|đã|nhé|nha|lại|thêm|vậy|như|cũ|về|duyệt))*$/u;
const sentencesOf = (text) => String(text ?? '').normalize('NFC').toLowerCase().replace(/```[\s\S]*?```/g, ' ').replace(/[^\S\n]+/g, ' ').split(/(?<=[.!?;])\s+|\n+/); // one space for a long run of them: the patterns below backtrack over it
const banOf = (part) => part.replace(/^\s*(?:[-*+•>#]+|\d+[.)])\s+/, '').trim().replace(/[.!?;\s]+$/, '').split(ORDER_CLAUSE).some((c, i) => i % 2 === 0 && (BAN_ON_ALL.test(c.trim()) || (i === 0 && !/^\s*[-*+•>\d]/.test(part) && NO_WORK.test(c.trim()))));
export const bansAllWork = (text) => sentencesOf(text).some(banOf);
/** "Khong publish.", "Chưa publish." as a sentence of its own holds shipping back. */
export const bansShipping = (text) => sentencesOf(text).some((x) => SHIP_BAN.test(x.trim().replace(/(?<![.!\s])[.!\s]+$/, '')));
/** "Continue to hold.", "Tiếp tục đợi anh nhé.": the whole message only asks to go on waiting. */
export const asksToHold = (text) => { const list = sentencesOf(text).map((x) => x.trim()).filter(Boolean); return list.length > 0 && list.every((x) => HOLDS_ON.test(x.replace(/(?<![.!\s])[.!\s]+$/, ''))); };
export function carriesOrder(text) {
  const parts = sentencesOf(text);
  const frozen = parts.some(banOf);
  // "Fix the login page. But wait for me.", "Sửa trang login. Khoan đã.": the last word is to wait.
  if (parts.slice(1).some((p) => WAITS_LAST.test(foldText(p).trim().replace(/[.!\s]+$/, '')))) return false;
  return parts.some((part) => {
    if (frozen && !banOf(part) && !RESUMES.test(part.replace(/^\s*(?:[-*+•>#]+|\d+[.)])\s+/, '').trim())) return false;
    const s = part.replace(/^\s*(?:[-*+•>#]+|\d+[.)])\s+/, '').trim();
    if (NOT_NOW.test(s) || (s.endsWith('?') && !/^(?:please |ok,? )?(?:can|could|would) you\b/.test(s))) return false;
    const pieces = s.replace(/[.!?;\s]+$/, '').split(ORDER_CLAUSE); // clause, joint, clause, ...
    if (pieces.some((p, k) => k % 2 === 0 && (STOPS.test(p.trim()) || LEAVES_IT.test(foldText(p).trim()) || (k > 0 && ASKS_SOMEBODY.test(foldText(p).trim()))))) return false; // "change of plan, stop everything"
    const works = (clause, i) => {
      if (!ORDER_AT_START.test(clause) || saysHold(clause)) return false;
      const joint = (pieces[i + 1] ?? '').replace(/^[\s,;:]+/, '').trim(); const next = (pieces[i + 2] ?? '').trim();
      if (/^(?:or|hoặc|hoac)$/u.test(joint) && /^(?:not|không|khong)(?![\p{L}])/u.test(next)) return false;
      return !(WAITS.test(next) && (/^(?:but|nhưng|nhung)$/u.test(joint) || (clause.split(/\s+/).length <= 2 && !NAMES_FILE.test(foldText(clause)))));
    };
    let banned = false; let turned = false; let shipping = false;
    for (let i = 0; i < pieces.length; i += 2) {
      const clause = pieces[i].trim();
      if (/but|instead|nhưng|nhung|thay vào/u.test(pieces[i - 1] ?? '')) turned = true;
      if (works(clause, i) && (!banned || turned) && !mayBeNoun(clause)) return true;
      if (banned && /^(?:just|only|please|hãy|chỉ)\s/u.test(clause) && works(clause.replace(/^(?:just|only|chỉ)\s+(?:cần\s+)?/u, ''), i) && !mayBeNoun(clause.replace(/^(?:just|only|please|hãy|chỉ)\s+(?:cần\s+)?/u, ''))) return true;
      // "Do not publish, fix the split bug": nobody bans repairing beside shipping, unless the list goes on with "or".
      if (banned && shipping && WORK_ORDER.test(clause) && works(clause, i) && !mayBeNoun(clause) && !pieces.some((p, k) => k % 2 && k > i && /\bor\b|hoặc|hoac/u.test(p))) return true;
      if (isProhibition(clause, foldIntent(clause))) { banned = true; turned = false; shipping = SHIP_BAN.test(clause); }
    }
    return false;
  });
}

// Sentences that say when, why or how ONE order is meant, not a second piece of work: a heading, the condition the work is done
// under, the symptom behind it, how to check and report it. Anything not listed here counts as an order.
const NOT_AN_ORDER = [
  /^(?:the |this |viec |cong viec )?(?:work|task|job|change|viec|cong viec)?\s*(?:is|counts as|chi)?\s*(?:done|finished|complete|xong|hoan thanh)\s+(?:only )?(?:when|once|if|khi)\b/,
  /^(?:(?:one|two|three|four|five|\d+|a few|some|mot|hai|ba|bon|vai) )(?:things?|points?|tasks?|viec|dieu|diem)\b[^.]{0,20}$/,
  /^\S+(?: \S+){0,3} (?:shows?|proves?|covers?|the hien|cho thay) (?:it|this|that|dieu nay|dieu do)$/,
  /^(?:the |cac |bo )?(?:`[^`]+`|[\w./-]+(?: [\w./-]+){0,4}?) (?:fails?|is failing|is red|bi loi|bi do)$/,
  /^(?:verify|check|test) only what\b.*$/, /^(?:tell|show|let) me (?:know )?(?:exactly )?(?:what|which|how|why)\b[^,;]*$/, /^(?:cho toi biet|bao toi biet|noi ro)\b[^,;]*$/,
];
// One order is one change. Whatever stands behind a comma, a colon, "and", "then" or a full stop is a second thing unless it is one of the
// known companions of an order: its check, its report, its reason or its limit. Read strictly on purpose: a wrong "several" costs one
// more question, a wrong "one" closes work that is missing.
const ORDER_HEAD = /^(?:(?:please|also|now|then|to|giup|hay|gio|nho|em|ban|can you|could you)\s+)*(?:implement|add|fix|repair|create|make|build|change|update|remove|delete|write|refactor|include|replace|rename|move|set|turn|switch|enable|disable|bump|improve|optimi[sz]e|convert|extract|split|merge|migrate|upgrade|install|document|run|find|sua|them|tao|xoa|doi|thay|viet|cap nhat|chinh|bo sung|toi uu|chuyen|tach|gop|cai|bat|tat|dat|lam|khac phuc|chay|tim)(?=\s)/;
const COMPANION = /^(?:(?:then|also|please|roi|hay|nho|xong|xong thi)\s+)*(?:(?:re-?)?(?:run|test|check|verify|confirm)(?:\s+(?:it|that|this|them|again|the (?:tests?|suite|checks?|results?|fix|change|patch)|all tests|tests?|npm \S+|yarn \S+|node \S+(?: \S+)?))?(?:\s+(?:works?|passes|is fixed|(?:with|by running|using) (?:the |all )?tests?))?$|make sure (?:it|the tests?|all tests)\b|(?:tell|show|let) me\b|(?:report|explain|say)\b|(?:so|because|since|which|when|if|but|not|without|even|otherwise|although|do not|don't|never|keep)\b|(?:repair|fix|sua|khac phuc) (?:what|whatever|that one|that|it|them|the one|cai do|no|cho hong)\b|(?:chay|kiem tra|test)(?: lai)?(?: (?:test|bo test|no|giup toi|giup anh))?$|(?:bao|noi|cho (?:toi|anh) biet|giai thich)\b|(?:vi|neu|khi|nhung|ma|khong|dung|de)\b)/;
const SYMPTOM = /\b(?:returns?|gives?|prints?|shows?|fails?|failed|crash\w*|stops?|throws?|hangs?|is|are|was|does|should|tra|sai|loi|hong|khong)\b/;
const PLACE = /^(?:in|for|at|on|when|if|after|before|trong|o|khi|neu|hi|hello|ok|please)\b/;
const MANY = /^(?:\S+\s+)?(?:two|three|four|five|six|\d{1,2}(?! (?:to|thanh)\b)|both|several|all|every|everything|hai|ba|bon|nam|cac|nhung|tat ca|moi)\s|^(?:implement|do|lam|hoan thanh|execute)\s+(?:the |ke hoach|plan)/;
// A change verb in the rest of the text is a second order, whatever word joins it ("when done add", "but add", "xong làm"), unless it is
// denied, a noun ("the change"), a repair of what the check shows, or part of a condition or a moment ("when adding a row").
const CHANGE_EN = '(?:add|creat|build|chang|updat|remov|delet|writ|refactor|replac|renam|mov|set|enabl|disabl|implement|convert|extract|split|merg|migrat|install|fix|repair|mak)(?:t?ing|e)?|do(?= (?:the|an?)\\b)';
const CHANGE_VI = 'them|tao|xoa|sua|doi|thay|viet|cap nhat|chinh|bo sung|chuyen|tach|gop|cai|bat|tat|dat|lam';
const VIETNAMESE = /\b(?:sua|trang|nut|khi|xong|loi|giup|trong|cho|thanh|khong|dung|roi|neu|nhung|cua|tao|xoa)\b/;
const DENIED = /\b(?:not|don't|never|without|no|khong|dung|chua)(?: \S+){0,2} $/;
const NO_VERB = /(?:^|\s)(?:the|an?|any|this|that|these|those|your|my|one|every|each|last|new|tieng|cach|viec|ban|loi|phan|nut|ham|lenh|trang|chuc nang|tinh nang|tab|form|script|api) $/;
const MOMENT = /(?:^|\s)(?:when|while|if|after|before|by|on|whenever|khi|neu|sau khi|truoc khi|luc)(?: (?:you|we|i|users?|one|the user|someone|nguoi dung|ban|bam|bam nut|dang))? $|\bso (?:that )?(?:\S+ ){1,3}(?:can|could) $/;
const FILE_NAME = /(?:^|\s)\S*\.[a-z]{1,4}\b/;
const SECOND_THING = [/\bor (?:the|an?|also)\b/, /\bhoac\b/, /\blan (?:trang|nut|file|cot|man|form|chuc|ca)\b/, /\b\w+ \/ \w+ (?:pages?|buttons?|screens?|files?|forms?|tabs?)\b/, /\.\w+ - \S*\.\w/, /(?:^|\s)\S+\.\w+ \S+\/\S+\.\w+(?:\s|$)/, /\bneeds? the same\b/,
  /\bmake sure\b.*\b(?:has|have|contains?|includes?|offers?) (?:(?:an?|its) )?(?:own |new )/];
function ordersMore(order) {
  if (SECOND_THING.some((re) => re.test(order))) return true;
  const vi = VIETNAMESE.test(order); const verb = new RegExp(`(?<![\\w./-])(?:${CHANGE_EN}${vi ? `|${CHANGE_VI}` : ''})(?= )`, 'g');
  let first = true;
  for (const m of order.matchAll(verb)) {
    if (first) { first = false; if (m.index === 0) continue; }
    const before = order.slice(0, m.index); const after = order.slice(m.index + m[0].length); const near = before.split(/[,;:]/).at(-1).replace(/^ /, '');
    if (DENIED.test(near) || NO_VERB.test(before) || /^ (?:what|whatever|it|them|that|this|sure|sense|no|cho hong|cai do|sao|cham)\b/.test(after)) continue;
    // "Update README.md after adding a button in src/nav.js": a moment that names its own file is a change of its own.
    if (MOMENT.test(before) && !(FILE_NAME.test(before) && FILE_NAME.test(after)) && !/^(?:(?:fix|repair)ing|do)$/.test(m[0])) continue;
    return true;
  }
  return false;
}
const ITS_TEST = /\b(?:with|kem|cung|voi) (?:(?:an?|its|one|unit|mot|mot bai|bai) )*tests?(?=\s*$| (?:for|in|of|cho|trong)\b)(?!.*\.[a-z]{1,4}\b)/;
// "and add a test for it", "và thêm test": the check of the same order.
const AND_ITS_TEST = /(?:\s*,)?\s+(?:(?:and|then|va|roi|and then) )?(?:add|write|them|viet) (?:(?:an?|its|one|unit|mot|bai) )*tests?(?: (?:for (?:it|this|that)|cho no))?(?=\s*$|\s*[.,])/;
const WITH_ANOTHER = /\b(?:while|along with|together with|trong khi|cung voi|kem|with an?)\b|\s(?:voi|cung)\s/;
// Where a defect shows is no second thing to build: "crash when the user saves with an empty title", "fails with an error",
// "lỗi khi lưu với tiêu đề rỗng". Only WITH_ANOTHER reads it; "Create a CLI with a web page" keeps its second deliverable.
const SYMPTOM_TAIL = /\s(?:when(?:ever)?|if|khi|neu|luc)\s.*$|\b(?:crash\w*|fail\w*|errors?|break\w*|stops?|exits?|throws?|hangs?|freez\w*|loi|treo)\s+(?:with|voi)\s.*$/;
const EXAMPLE_LEAD = /^(?:eg|ie|viz|for example|for instance|vd|vi du|chang han)\s+/;
function severalChanges(text) {
  const t = text.replace(/\b(?:don't|do not|dung) (?:forget to|forget|quen) /g, '').replace(/"[^"]*"|'[^'\n]*'(?!\w)|`[^`]*`/g, (q) => (/\s/.test(q) ? 'x' : q.slice(1, -1)))
    // Code named in the order is one thing, not a list: the arguments of `sum(a, b)` and the expression of "returns a + b".
    .replace(/\b([a-z_$][\w$.]*)\([^()\n]*\)/g, '$1()')
    // An abbreviation's dot ends no sentence here either (as ABBREVIATION_END for the requirement split): "e.g. for slow networks".
    .replace(/(^|[\s(,;:])(e\.g|i\.e|vs|cf|viz|approx|incl|excl|vd|v\.d)\.(?=\s)/g, (m, lead, word) => `${lead}${word.replace(/\./g, '')}`)
    .replace(/(\b(?:returns?|equals?(?: to)?|computes?|evaluates? to)\s+|=\s*)[\w$.()]+(?:\s*[-+*/%]\s*[\w$.()]+)+/g, '$1x');
  const cut = t.replace(AND_ITS_TEST, '').split(/(\s*,(?!\d)\s*(?:(?:and then|and|then|va|roi)\s+)?|:\s+|\s*[&+]\s+|\s+(?:and then|and|then|plus|va|roi)\s+|[.!?]\s+)/);
  let head = -1; for (let i = 0; i < cut.length; i += 2) if (ORDER_HEAD.test(cut[i])) { head = i; break; }
  if (head < 0) return cut.length > 1;
  const order = cut[head].replace(/^(?:(?:please|also|now|then|to|giup|hay|gio|nho|em|ban|can you|could you)\s+)*/, '');
  if (ordersMore(cut.slice(head).join('').replace(cut[head], () => order)) || MANY.test(order.replace(/^\S+\s+/, '')) || MANY.test(order) || WITH_ANOTHER.test(order.replace(ITS_TEST, '').replace(SYMPTOM_TAIL, ''))) return true;
  const told = /\b(?:that|which) \w+s\b/.test(order); // "a function that splits a line and skips empty fields" goes on describing the same thing
  for (let i = 0; i < cut.length; i += 2) {
    const piece = cut[i].trim(); if (i === head || !piece) continue;
    if (i > head && ((told && /^(?!(?:its|this)\b)\w+[^s\W]s (?!(?:and|or|for|in|on|of|to|at|with|from|by)\b)/.test(piece)) || piece.replace(ITS_TEST, '') === '')) continue;
    if (i < head ? (SYMPTOM.test(piece) || PLACE.test(piece)) : (COMPANION.test(piece) || (/^(?:it|no)\b/.test(piece) && SYMPTOM.test(piece)))) continue;
    if (i === head + 2 && cut[i - 1].startsWith(':') && i === cut.length - 1 && SYMPTOM.test(piece)) continue; // "Fix this: a.js returns 3"
    // "..., e.g. when the password is empty" / "ví dụ khi ..." illustrates the same order; a change verb in it was already read by ordersMore.
    if (i > head && EXAMPLE_LEAD.test(piece) && !ORDER_HEAD.test(piece.replace(EXAMPLE_LEAD, ''))) continue;
    return true;
  }
  return false;
}
const GIT_TAIL = '(?: (?:it|them|this|that|(?:(?:all|the|my) )*(?:(?:current|staged|pending) )?changes|thay doi(?: hien tai)?|code|please|luon|nhe|nha|di|giup(?: (?:toi|minh|anh|em))?))*';
// A destination ("to origin", "lên main") is not read: nothing compares it with what was pushed, so such an order stays open.
/** The order without the closing git steps a receipt has already proven; '' when nothing else was ordered. */
export function beyondProvenGit(text, verbs) {
  const known = (verbs ?? []).filter((v) => /^(?:commit|push|tag)$/.test(v));
  if (!known.length) return text;
  const git = `(?:git )?(?:${known.join('|')})${GIT_TAIL}`;
  const step = new RegExp(`(?:(?:\\s*,)?(?:\\s+(?:and then|and|then|roi|va)\\s+|\\s*[&+]+\\s*)|\\s*,\\s*)${git}$`);
  let rest = foldText(String(text ?? '')).trim().replace(/[.!\s]+$/, '');
  while (step.test(rest)) rest = rest.replace(step, '');
  return new RegExp(`^(?:(?:please|hay|giup|gio|now) )*${git}$`).test(rest) ? '' : rest;
}

const TEST_RUN = '(?:(?:run|rerun|chay(?: lai)?) (?:the |all )?(?:(?:npm |yarn |pnpm )?tests?(?: suite)?)|(?:npm|yarn|pnpm) test)';
/** An order that asks only for proven git steps and a test run, as in "commit and run the tests". */
export function isGitAndTestRun(text, verbs) {
  const known = (verbs ?? []).filter((v) => /^(?:commit|push|tag)$/.test(v));
  if (!known.length) return false;
  const git = `(?:git )?(?:${known.join('|')})${GIT_TAIL}`;
  const join = '(?:(?:\\s*,)?(?:\\s+(?:and then|and|then|roi|va)\\s+|\\s*[&+]+\\s*)|\\s*,\\s*)';
  const order = new RegExp(`^(?:(?:please|hay|giup|gio|now) )*(?:${git}(?:${join}${git})*${join}${TEST_RUN}|${TEST_RUN}(?:${join}${git})+)(?: (?:nhe|nha|di|giup(?: (?:toi|minh|anh|em))?|please))*$`);
  return order.test(foldText(String(text ?? '')).trim().replace(/[.!\s]+$/, ''));
}

/** Whether everything a mission still asks for is one short order with its explanations: then one passing check of it is enough. */
export function restsOnOneOrder(texts) {
  const list = (texts ?? []).map((t) => foldText(String(t ?? '')).trim().replace(/^[-*]\s+|[.!\s]+$/g, ''));
  if (!list.length || list.some((t) => !t || t.length > 300 || t.includes('\n'))) return false;
  const orders = list.filter((t) => !NOT_AN_ORDER.some((re) => re.test(t)));
  return orders.length <= 1 && !orders.some((t) => severalChanges(t) || /^\(?\d+[).]\s|;\s|\b(?:also|as well as|additionally|dong thoi|ngoai ra|them nua)\b/.test(t));
}

const FILE_WRAPPER_LINE = /^\s*<\/?file(?:\s+name=[^>]*)?>\s*$/i;
// V5-01 (305): a closed fenced block is inert only when it is an EXAMPLE — a code/shell language tag (```sh, ```js ...)
// or the nearest non-empty line before it is an example LABEL ("Example:", "E.g.:", "Ví dụ:" — starts with the cue, ends
// with ":") or a do-not-run instruction that POINTS AT the block ("do not run this:", "đừng chạy lệnh sau:"). Ordinary
// words ("theo mẫu sau:", "the sample app spec below:") and unrelated clauses ("but do not run migrations in prod:") are
// not cues. A cue line that is only a label/pointer is dropped with the inert block; a line carrying other text stays.
// A plain/text fence is a pasted payload (often the master itself): its lines stay requirements, only the markers go.
const PROSE_FENCE_TAGS = new Set(['', 'text', 'txt', 'plain', 'plaintext', 'md', 'markdown']);
const EXAMPLE_LABEL = /^\s*(?:[-*>#]+\s*)?(?:examples?|e\.g\.|for (?:example|instance)|ví dụ)(?![\p{L}])[^\n]*:\s*$/iu;
// A pronoun (this/these/it/them) points at the block only when nothing but punctuation follows it: "Do not run these
// tests in CI:" / "don't run it yet:" are ordinary constraints, not example pointers.
const RUN_POINTER = String.raw`(?:(?:do not|don'?t|not to) (?:run|execute)\s+(?:the following|the commands? below|below|(?:this|these|it|them)(?=[^\p{L}\d]*$))|(?:đừng|không được) chạy\s+(?:(?:đoạn lệnh|các lệnh|đoạn|lệnh)\s+)?(?:này|sau|dưới đây))(?![\p{L}])`;
const DO_NOT_RUN = new RegExp(RUN_POINTER, 'iu');
const DO_NOT_RUN_ONLY = new RegExp(String.raw`^\s*(?:[-*>#]+\s*)?(?:please\s+|vui lòng\s+)?${RUN_POINTER}[^\p{L}\d]*$`, 'iu');
const isExampleCue = (line) => EXAMPLE_LABEL.test(line) || DO_NOT_RUN.test(line);
// A pasted stack trace is evidence of the failure, not a list of orders: its frames ("at render (src/List.tsx:42:18)",
// `File "app.py", line 3`) could never be verified, and in an untagged fence (how errors are usually pasted) they would
// each stay open as a requirement. Two frame lines (a Python header counts as one) make the whole fence a trace.
const TRACE_LINE = /^\s*(?:at\s+\S.*(?::\d+(?::\d+)?\)?|\(native\)|\(<anonymous>\))|File "[^"]+", line \d+.*|Traceback \(most recent call last\):)\s*$/;
const isErrorTrace = (body) => body.reduce((n, line) => n + (TRACE_LINE.test(line) ? 1 : 0), 0) >= 2;
const isBareCue = (line) => EXAMPLE_LABEL.test(line) || DO_NOT_RUN_ONLY.test(line);
/** Line indexes that are not requirement content: fence markers, and the whole body of closed example fences. */
export function fenceSkipLines(lines) {
  const skip = new Set();
  const unclosed = {}; // per marker, the shortest length no later line closes: a longer one is not closed either
  for (let i = 0; i < lines.length; i += 1) {
    const open = /^\s*(```+|~~~+)\s*([^\s`~]*)/.exec(lines[i]);
    if (!open) continue;
    const closeRe = new RegExp(`^\\s*${open[1][0] === '`' ? '`' : '~'}{${open[1].length},}\\s*$`);
    let close = -1;
    const [mark, length] = [open[1][0], open[1].length];
    if (!(unclosed[mark] <= length)) {
      // from the next line on: a search from the top read every earlier line again for each fence
      for (let j = i + 1; j < lines.length && close < 0; j += 1) if (closeRe.test(lines[j])) close = j;
      if (close < 0) unclosed[mark] = length;
    }
    if (close < 0) { skip.add(i); continue; } // unclosed fence: drop the marker, never swallow the rest of the master
    let k = i - 1;
    while (k >= 0 && !lines[k].trim()) k -= 1;
    const tag = open[2].toLowerCase();
    const example = !PROSE_FENCE_TAGS.has(tag) || (k >= 0 && isExampleCue(lines[k])) || isErrorTrace(lines.slice(i + 1, close));
    if (example) {
      for (let j = i; j <= close; j += 1) skip.add(j);
      if (k >= 0 && isBareCue(lines[k])) skip.add(k); // "Example:" / "Do not run this:" is not a requirement either
    }
    else { skip.add(i); skip.add(close); }
    i = close;
  }
  return skip;
}
// V5-01 (082/085): markdown structure is not an obligation. A heading is a section title unless it itself carries an
// order (imperative verb, prohibition or must-style constraint); a table separator row and the header row above it are
// layout. Table data rows, nested list items and blockquote notes stay requirements (markers stripped, text verbatim).
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;
function headingIsOrder(title) {
  const f = foldIntent(title);
  const k = kindOf(title);
  return k === 'prohibition' || k === 'constraint' || IMPERATIVE_START.test(f.replace(/^[\d.)\s]+/, ''));
}
const ABBREVIATION_END = /(?:^|[\s(,;:])(?:e\.g|i\.e|vs|cf|viz|approx|incl|excl|vd|v\.d)\.$/i;
// "Thanks!", "That worked." and "Perfect, thank you" orient the owner's next order and ask for nothing: as requirements they
// could never be proven and would keep the mission open (the same reason a bare "go on" is no requirement). Whole segments only.
const ACKNOWLEDGEMENT_PART = /^(?:(?:thanks?|thank you|thx|ty|many thanks|great|good|nice|perfect|awesome|excellent|cool|lgtm|cam on|tuyet(?: voi)?|hay qua|tot lam|ok|okay|oke)(?: (?:you|so much|a lot|a million|very much|job|work|nhieu|ban|nhe|nha|qua))*|(?:that|it|this) (?:has |had )?(?:worked|works|fixed it|did it|is fixed)(?: (?:now|great|perfectly|fine|well|for me))*|(?:it )?(?:looks|sounds) (?:good|great|fine)(?: to me)?|works (?:now|great|fine)|(?:da )?(?:chay|hoat dong) duoc(?: roi)?|duoc roi|xong roi|ok roi)$/;
export function isAcknowledgement(segment) {
  // The lookbehind anchors each trailing run at its start, so a long punctuation run is trimmed in one pass.
  // Whitespace runs become one space first: splitting a long run with \s* / \s+ on both sides would retry it from every position.
  const parts = foldText(segment).replace(/\s+/g, ' ').trim().replace(/(?<![.! ])[.! ]+$/, '').split(/ ?, ?| (?:and|va) /);
  return parts.length > 0 && parts.every((p) => ACKNOWLEDGEMENT_PART.test(p.trim().replace(/(?<![.!])[.!]+$/, '')));
}
function splitSegments(text) {
  const out = [];
  const lines = String(text ?? '').split(/\r?\n/);
  const inert = fenceSkipLines(lines);
  for (const [li, line] of lines.entries()) {
    if (TABLE_SEP.test(line) && li > 0 && /\|/.test(lines[li - 1])) { inert.add(li); inert.add(li - 1); }
  }
  for (const [li, line] of lines.entries()) {
    if (inert.has(li)) continue;
    if (FILE_WRAPPER_LINE.test(line)) continue; // omp @file attachment wrapper, not a requirement
    const h = HEADING.exec(line);
    if (h && !headingIsOrder(h[1])) continue;
    const clean = (h ? h[1] : line).replace(/^\s*(?:>\s?)+/, '').replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '').trim();
    if (!clean) continue;
    // A command quoted in backticks is one unit: `tool . --flag` or `a; b` must not become two requirements.
    const spans = [...clean.matchAll(/`[^`]*`/g)].map((m) => [m.index, m.index + m[0].length]);
    // "Fix the login, e.g. when the password is empty" is one order: an abbreviation's full stop does not end the sentence.
    const cuts = [...clean.matchAll(/(?<=[.!?;])\s+/g)].filter((m) => !spans.some(([from, to]) => m.index > from && m.index < to) && !ABBREVIATION_END.test(clean.slice(0, m.index)));
    for (const s of [...cuts, { index: clean.length }].map((m, i) => clean.slice(i ? cuts[i - 1].index : 0, m.index))) {
      const t = s.trim().replace(/(?<![.;])[.;]+$/, '').trim();
      if (t.length >= 3 && !isAcknowledgement(t)) out.push(t);
    }
  }
  return out;
}

// V5-01 r3: an advisory clause INSIDE a requirement sentence ("Use the cache, ideally with a 5 min TTL") is recorded as
// a suggestion attached to that requirement; the main clause stays work. Backtick literals are masked so code never triggers.
const ADVISORY_CLAUSE = /(?:^|[\s,;:(—–-])(?:ideally|optionally|preferably|if possible|if you can|nice to have|nếu được|nếu có thể|tốt nhất là|tốt nhất|nên là|lý tưởng là|không bắt buộc|(?<=[,;:(—–-]\s{0,2})có thể|(?<=[,;:(—–-]\s{0,2})tuỳ chọn)(?![\p{L}])/iu;
const ADVISORY_AFTER_MUST = /(?:must|shall|required?|phải|bắt buộc)\s+$/iu;
export function advisoryClause(segment) {
  try {
    const raw = String(segment ?? '').normalize('NFC');
    const masked = raw.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
    const m = ADVISORY_CLAUSE.exec(masked);
    if (!m) return null;
    const cueAt = m.index + m[0].search(/[\p{L}]/u);
    if (cueAt <= 0) return null; // leading cue = whole-sentence suggestion kind
    if (ADVISORY_AFTER_MUST.test(masked.slice(0, cueAt))) return null; // "must optionally ..." is nonsense, not an advisory
    const head = masked.slice(0, cueAt).replace(/[\s,;:(—–-]+$/, '');
    if (head.length < 3) return null;
    return raw.slice(cueAt).replace(/[)\s]+$/, '').trim() || null;
  } catch { return null; }
}

// A prompt that is only "go on" or "ok" orders nothing new: as a requirement it could never be proven and would keep the
// mission open. The words still reach the journal and the STOP rules, which read the prompt itself.
const BARE_GO_ON = /^(?:(?:ok|oke|okay|yes|vang|da|roi|please|continue|go on|go ahead|carry on|keep going|proceed|resume|(?:chay |lam )?tiep(?: tuc)?)(?: (?:di|nhe|nha|luon|thoi|a|please|cho toi|cho anh|cho em))*[\s,.!]*)+$/;
export const isBareGoOn = (text) => { const t = String(text ?? '').trim(); return t.length <= 80 && BARE_GO_ON.test(foldText(t)); }; // the length cap bounds backtracking

// "…? Use `ls src` to answer." tells how to answer the question beside it; it is no work of its own to verify.
const HOW_TO_ANSWER = /\b(?:(?:de|roi|va) (?:tra loi|kiem tra roi tra loi)|(?:to|and|then) answer)\b/;
const HOW_TO_START = /^(?:(?:please|hay|chi|just|only)\s+)*(?:run(?=.* to answer(?: (?:me|this|that|it))?[.!]?$)|use|using|read|look|check|open|search|grep|list|du?ung|doc|xem|tim|kiem tra|chay)\b/; // "Profile the endpoint and answer", "Run the migration and answer" and "Dừng server rồi trả lời" (stop) are work
const answersQuestion = (seg) => { const f = foldIntent(seg); return HOW_TO_START.test(f) && !/dừng/iu.test(String(seg).normalize('NFC')) && HOW_TO_ANSWER.test(f) && !RE.imperative.test(f); };

export function extractRequirements(text) {
  try {
    const src = String(text ?? '');
    const requirements = (isBareGoOn(src) ? [] : splitSegments(src)).map((seg) => ({
      text: seg, kind: kindOf(seg),
      priority: RE.priority.test(foldText(seg)) ? 'high' : 'normal',
      files: cleanFiles(filesIn(seg)),
    })).map((r) => {
      const adv = r.kind === 'suggestion' || r.kind === 'question' || r.kind === 'prohibition' ? null : advisoryClause(r.text);
      return adv ? { ...r, suggestions: [adv] } : r;
    });
    if (requirements.some((r) => r.kind === 'question')) for (const r of requirements) if (r.kind !== 'question' && r.kind !== 'prohibition' && answersQuestion(r.text)) { r.kind = 'question'; delete r.suggestions; }
    return {
      requirements,
      constraints: requirements.filter((r) => r.kind === 'constraint').map((r) => r.text),
      prohibitions: requirements.filter((r) => r.kind === 'prohibition').map((r) => r.text),
      files: cleanFiles(filesIn(src)),
      features: tokens(src).slice(0, 12),
      priority: RE.priority.test(foldText(src)) ? 'high' : 'normal',
    };
  } catch {
    return { requirements: [], constraints: [], prohibitions: [], files: [], features: [], priority: 'normal' };
  }
}

// "Also change b.js to …" adds work: only an explicit replacement cue may retire the earlier request then.
const ADDITIVE = /^(?:(?:and|va)\s+)?(?:also|additionally|in addition|dong thoi|ngoai ra|them nua)\b/;
const REPLACES = /\b(?:instead of|no longer|rather than|replaced?|thay vi|khong con)\b/;
const SUPERSEDE_MIN = 0.4;
const AMBIGUOUS_MIN = 0.15;
const MAX_TIE_TARGETS = 5;
const EXTEND_MIN = 0.25;
const REFINE_MIN = 0.5;

function rank(text, reqs) {
  const asked = tokens(text); // once: a long prompt against thousands of requirements
  return reqs.map((r) => ({ id: r.id, score: overlapOf(asked, r.text), r }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
}

export function classifyPrompt({ text, requirements = [], origin = 'user', peerPrompts = [] } = {}) {
  try {
    if (origin === 'system') return { relation: null, extracted: null };
    const extracted = extractRequirements(text);
    const f = foldIntent(text);
    const live = (Array.isArray(requirements) ? requirements : []).filter((r) => r && (r.status === 'active' || r.status === 'conflict' || !r.status)
      && r.kind !== 'question');
    const ranked = rank(text, live);
    const best = ranked[0];
    const mk = (type, targets, score, method) => ({ relation: { type, targets, score: Math.round(score * 100) / 100, method }, extracted });
    const kinds = extracted.requirements.map((r) => r.kind);
    const allQuestions = kinds.length > 0 && kinds.every((k) => k === 'question');

    if (allQuestions || (!kinds.length && RE.question.test(f))) return mk('question', [], 1, 'question-no-imperative');

    const supersedes = RE.supersede.test(f) && (REPLACES.test(f) || !ADDITIVE.test(f.trim()));
    if (supersedes && best && best.score >= AMBIGUOUS_MIN) {
      const tied = ranked.filter((x) => best.score - x.score < 0.05);
      const own = tied.filter((x) => !peerPrompts.includes(x.r.promptId)); // this session's own request wins a tie with another session's
      const pick = tied.length === 1 ? best : own.length === 1 ? own[0] : null;
      if (best.score >= SUPERSEDE_MIN && pick) return mk('supersedes', [pick.id], pick.score, 'supersede-cue+overlap');
      const tie = tied.length > 1;
      // Bounded: a long master ties with many live reqs; an unbounded set fans out candidates x targets events.
      const targets = tie ? tied.slice(0, MAX_TIE_TARGETS).map((x) => x.id) : [best.id];
      return mk('ambiguous', targets, best.score, tie ? 'supersede-tie' : 'supersede-sub-threshold');
    }

    if (RE.defect.test(f)) {
      return best && best.score >= AMBIGUOUS_MIN
        ? mk('defect', [best.id], best.score, 'defect-cue+overlap')
        : mk('defect', [], 0, 'defect-cue');
    }

    if (RE.priority.test(f) && best && best.score >= EXTEND_MIN && !RE.imperative.test(f.replace(RE.priority, ''))) {
      return mk('priority', [best.id], best.score, 'priority-cue+overlap');
    }

    const cue = RE.extend.test(f);
    if (best && best.score >= REFINE_MIN && RE.edit.test(f)) return mk('refines', [best.id], best.score, 'overlap+edit-verb');
    if (best && best.score >= EXTEND_MIN && cue) return mk('extends', [best.id], best.score, 'extend-cue+overlap');
    if (best && best.score >= REFINE_MIN) return mk('extends', [best.id], best.score, 'high-overlap');
    if (cue) {
      const recent = [...live].reverse().find((r) => r.kind === 'feature' || r.kind === 'defect') || live[live.length - 1];
      if (recent) return mk('extends', [recent.id], 0.1, 'extend-cue-recent');
    }

    const primary = kinds.find((k) => k === 'ui' || k === 'test');
    if (primary) {
      const scope = live.filter((r) => r.kind === 'feature' || r.kind === 'defect').map((r) => r.id).slice(-12);
      return mk('independent', scope, 0, `scope-${primary}`);
    }
    return mk('independent', [], 0, 'no-match');
  } catch {
    return { relation: { type: 'independent', targets: [], score: 0, method: 'error-fallback' }, extracted: extractRequirements('') };
  }
}

const reclassifiers = new Set();
export function registerReclassifier(fn) {
  if (typeof fn !== 'function') return () => {};
  reclassifiers.add(fn);
  return () => reclassifiers.delete(fn);
}

export async function reclassifyPrompt(input = {}) {
  let result = classifyPrompt(input);
  for (const fn of reclassifiers) {
    try {
      const r = await fn({ text: input.text, base: result, requirements: input.requirements || [] });
      if (r && r.relation && typeof r.relation.type === 'string') result = { relation: r.relation, extracted: r.extracted || result.extracted };
    } catch { /* hook failures never affect the deterministic result */ }
  }
  return result;
}

const CONTINUES_EARLIER_WORK = /^(?:please |hay |ok(?:ay)? |vay )*(?:continue|resume|carry on|keep going|go on|pick up|finish the (?:rest|remaining)|tiep tuc|lam tiep|lam not|chay tiep)(?![a-z0-9])(?! (?:(?:button|btn|link|icon|label)(?![a-z0-9])|(?:text|page|screen|token|flag|statement|template|parser)(?: *$| (?:is|are|was|were|does|did|has|should|must|on|in|not|never|keeps?|bi|khong|dang)(?![a-z0-9]))))/; // not "continue button is broken"
export const continuesEarlierWork = (text) => CONTINUES_EARLIER_WORK.test(foldIntent(String(text || '')).trim());

// The owner may also ask for the earlier work in other words, or name the session that ended. Only a whole clause that orders it counts:
// whether another session is still alive cannot be proven on every host, so the owner's word is the only ground for a takeover.
const OTHER_SESSION = String.raw`(?:(?:the |that |my |its )?(?:previous|prior|old|last|earlier|dead|crashed|closed) (?:session|chat|conversation)(?: s)?|(?:phien|session)(?: lam viec| chat)? (?:truoc|cu|kia))`;
const OPEN_WORK = String.raw`(?:(?:cac |nhung |may |not |het |phan |cong )*(?:viec|cong viec|phan viec|dau viec|nhiem vu|task)(?: (?:do|dang|con|chua|do dang|lai|mo|xong|thieu|bo do))*|(?:all |all of )?(?:the |its |their |that |your )?(?:open |remaining |unfinished |outstanding |leftover |pending )*(?:tasks?|work|items?|todos?|jobs?)|(?:the |all )*(?:rest|remainder)|everything|it|no)`;
const LEAD = String.raw`(?:(?:please|now|ok|okay|oke|then|so|and|just|let s|lets|let us|hay|vay|em|gio|bay gio|roi|thi|nen|giup anh|giup toi|you|i want you to|anh muon em|nho em)\s+)*`;
const TAIL = String.raw`(?:\s+(?:di|nhe|nha|a|luon|ngay|giup|ho|anh|toi|minh|em|now|please|here|for me|from there|o day|nua))*`;
const FROM_IT = String.raw`(?:\s+(?:of|from|by|in|cua|tu|o|ma))?(?:\s+${OTHER_SESSION})(?:\s+(?:started|left(?: off| open| unfinished| behind)?|de lai|bo do|dang do|dang lam(?: do)?|lam do))?`;
const TAKES_OVER = new RegExp(`^${LEAD}(?:`
  + `(?:continue|resume|carry on|keep going|go on|tiep tuc|lam tiep|lam not|chay tiep)(?:\\s+(?:with|lam|on))?(?:\\s+${OPEN_WORK}(?: cua no)?)?(?:${FROM_IT})?`
  + `|(?:finish|complete|wrap up|hoan thanh|hoan tat|lam xong|xong|xu ly)(?:\\s+(?:up|not|het|tiep|off))*\\s+(?:what(?:ever)?${FROM_IT}|(?:cac |nhung |may |phan |not |cong )*(?:viec|task|nhiem vu)\\s+(?:con|dang|chua|do dang|bo do)(?:\\s+(?:lai|mo|do|dang|xong|thieu))*(?:${FROM_IT})?|(?:all |all of )?(?:the |its |your )?(?:open|remaining|unfinished|outstanding|leftover|pending) (?:tasks?|work|items?|todos?)(?:${FROM_IT})?|${OPEN_WORK}${FROM_IT})`
  + `|(?:take over|pick up|adopt|tiep quan|tiep nhan|nhan lai|lam thay)(?:\\s+(?:where|for))?(?:\\s+${OPEN_WORK})?${FROM_IT}`
  + `)${TAIL}$`);
const NAMES_OTHER = new RegExp(`(?:^|\\s)${OTHER_SESSION}(?=\\s|$)`);
const KEEP_AWAY = /(?:^|\s)(?:dung|cam|never|do not|don t|dont|leave|except|still|van|khong (?:duoc|dung|cham|lam|sua|can)|dang (?:chay|lam|song|mo)|running|busy|alive|active)(?=\s|$)/;
// "continue the previous session. it is still running", "another agent owns the old session, continue": the work is not free.
const STILL_LIVE = /(?:^|\s)(?:(?:is|are|s) (?:still )?(?:running|alive|active|busy|working|live)|still (?:running|alive|active|busy|working|live)|(?:owns?|owned by|belongs? to)|(?:van|con) (?:con )?(?:dang )?(?:chay|song|hoat dong)|dang (?:chay|hoat dong)(?! do))(?=\s|$)/;
// The dev server or CI that still runs is not the session.
const sessionIsLive = (text) => {
  const live = STILL_LIVE.exec(text); if (!live) return false;
  const who = text.slice(0, live.index).trim();
  return /(?:own|belong)/.test(live[0]) ? SESSION_WORD.test(text) || /^(?:it|that|this|no)$/.test(who) : !who || SESSION_WORD.test(who) || /^(?:(?:but|vi|because|since|nhung) )*(?:it|that|which|he|she|they|no|vi|nhung|but)(?: (?:is|van|con))?$/.test(who);
};
const SESSION_WORD = /(?:^|\s)(?:sessions?|agents?|phien|worker|conversation|chat|(?:old|other|first|previous|last|earlier|former|that) one|ben (?:kia|do|ay)|cai (?:kia|cu))(?=\s|$)/;
export function takesOverEarlierWork(text, { first = false } = {}) {
  const raw = String(text ?? '').normalize('NFC');
  if (raw.length > 400) return false; // a long brief describes its own work
  const clauses = raw.split(/(?<=[?])|[.!;,:\n]+|\s[-–—]+\s/).filter((c) => c.trim()).map((c) => ({ asks: c.includes('?'), text: foldIntent(c).replace(/[^a-z0-9]+/g, ' ').trim() }));
  const names = clauses.filter((c) => NAMES_OTHER.test(c.text));
  if (names.some((c) => !TAKES_OVER.test(c.text) && KEEP_AWAY.test(c.text))) return false;
  if (names.length && clauses.some((c) => !TAKES_OVER.test(c.text) && sessionIsLive(c.text))) return false;
  const orders = clauses.filter((c) => !c.asks && TAKES_OVER.test(c.text));
  if (names.length) return orders.length > 0;
  // "let's continue" without a named session: only as the first words of a session, and only when nothing else is asked.
  return first && orders.length > 0 && !/[(){}=`]/.test(raw) && clauses.every((c) => orders.includes(c) || isBareGoOn(c.text));
}

/**
 * Two sessions may share one project mission. Requirements another session's owner prompt asked for are that session's
 * work: they must not be pushed into this session's stop, nor credited by its evidence. A session with no prompt of its own, or whose owner asked it
 * to continue or take over the earlier work, still sees the whole mission.
 * @returns {{ foreign: Set<string>, ownPrompts: object[] }}
 */
export function otherSessionReqs({ prompts, reqs, sid }) {
  const keyOf = (p) => String(p.sessionKey ?? '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
  const ownPrompts = prompts.filter((p) => keyOf(p) === sid);
  if (!ownPrompts.length || ownPrompts.some((p) => continuesEarlierWork(p.text))) return { foreign: new Set(), ownPrompts };
  const takesOver = ownPrompts.some((p, n) => takesOverEarlierWork(p.text, { first: n === 0 }));
  const own = new Set(ownPrompts.map((p) => p.promptId));
  const askedBy = (r) => [r.promptId, ...(r.revisions || []).map((v) => v.promptId)].filter(Boolean);
  // A repeated request that was kept once, under the prompt that came first, is this session's work too; one that got a requirement of its own is not.
  const kept = new Set(Object.values(reqs).flatMap(askedBy));
  const asked = new Set(ownPrompts.filter((p) => !kept.has(p.promptId)).map((p) => String(p.text || '').trim()).filter(Boolean));
  // A takeover leaves the work of a session the owner stopped where it is: only "continue" or an order there lifts that STOP.
  const stoppedAfter = (p) => prompts.some((q, n) => q.ownerStop && keyOf(q) === keyOf(p) && n > prompts.indexOf(p));
  const others = new Set(prompts.filter((p) => p.sessionKey && p.sessionKey !== 'default' && !own.has(p.promptId) && !asked.has(String(p.text || '').trim()) && (!takesOver || stoppedAfter(p))).map((p) => p.promptId));
  return { foreign: new Set(Object.values(reqs).filter((r) => { const by = askedBy(r); return by.length > 0 && by.every((id) => others.has(id)); }).map((r) => r.id)), ownPrompts };
}

const CHECK_HEAD = /^(?:(?:then|also|please|roi|hay|nho|xong|xong thi)\s+)*(?:re-?)?(?:run|verify|test|check|confirm|chay|kiem tra)\b/;
const CHECK_RUNNER = /\b(?:node(?:js)?|npm|yarn|pnpm|npx|bun|vitest|jest|mocha|pytest|python[\d.]*|go test|cargo test|make test|bash|sh)\b(?:\s+(?!(?:and|then|va|roi|also|but|so|plus|nhung|de|phai|must|should)\b)[^\s,;]+)*(?=[,;]|\s|$)/g;
const CHECK_TEST_PATH = /\S*(?:\.test\.|\.spec\.|__tests__|\btests?\/)\S*/g;
/** A requirement that only asks for a check: a companion form with no change verb and no file target (a leading companion word alone is not enough). */
function pureCheck(t) {
  if (!COMPANION.test(t) && !CHECK_HEAD.test(t)) return false;
  const rest = t.replace(/\bmake sure\b/g, '');
  if (new RegExp(`(?<![\\w./-])(?:${CHANGE_EN}|${CHANGE_VI})(?=\\s)`).test(`${rest} `)) return false;
  // The runner argument and the test path of a check are the check's own target, not a change target.
  const target = rest.replace(CHECK_RUNNER, ' ').replace(CHECK_TEST_PATH, ' ');
  return !/[\w-]+[/.][\w-]+\.\w{1,5}\b|\b\w+\.\w{1,5}\b/.test(target);
}

/** Whether a mission's texts join several orders (several requirements, numbered, "also", several changes): one passing check cannot close those. */
export function joinsSeveralOrders(texts) {
  const orders = (texts ?? []).map((t) => foldText(String(t ?? '')).trim().replace(/^[-*]\s+|[.!\s]+$/g, ''))
    .filter((t) => t && !NOT_AN_ORDER.some((re) => re.test(t)))
    // "... and verify / and run the tests" asks for the check of the same order, not for a second one.
    .map((t) => t.replace(/(?:,|\s)\s*(?:and|then|and then|va|roi|xong)\s+(?:verify|check|confirm|test|run (?:the )?tests?|kiem tra(?: lai)?|chay (?:lai )?(?:test|kiem thu)s?)(?: (?:it|that|this|the fix|lai|nhe))?(?: (?:works?|(?:with|by running|using) (?:the |all )?tests?))?$/, ''))
    .filter((t) => t && !pureCheck(t));
  return orders.length > 1
    || orders.some((t) => severalChanges(t) || /^\(?\d+[).]\s|;\s|\b(?:also|as well as|additionally|dong thoi|ngoai ra|them nua)\b/.test(t));
}
