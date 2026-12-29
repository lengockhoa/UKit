// V5 (:035) owner permission for external effects: a commit, push, tag or publish the owner told us not to do stays
// refused until a later owner message asks for it. Pure; built only from the owner's own prompts.
//   standingEffectBans([{promptId, origin, text, asked}]) -> { commit?: {promptId, text, ts}, push?: ..., tag?: ..., publish?: ... }
//   askedEffects(agentText)   the effects the agent's own question offers to do; a bare "ok" lifts only those (`asked`)
//   commandEffects(command) -> ['commit', 'publish', ...]   the effects a shell command would really cause
// Enforced before the command runs by owner-stop-gate.mjs (Claude Code) and the omp bridge; Codex has no hook, so there
// `ukit mission guard` answers when it is asked. This is not an approval step: without an explicit owner prohibition
// nothing is refused. A prohibition, an order and an offer are each a whole clause of known words ("push the changes to
// origin when CI is green"); one unknown word ("push the item onto the stack") and it is about something else. A clause that
// is missed keeps what stood: the refusal quotes the owner, and a yes to a question about it is enough.
// A sentence that only narrows the effect ("until the tests pass", "to main", "without asking", "không cần publish") is no
// prohibition. Words are compared with their Vietnamese marks: "đừng", "dùng" and "đúng" fold to one word. Only words that fold to
// nothing else ("cam publish", "khong push", "commit di") are read without them.
import { codeRuns } from './code-runs.mjs';

const EFFECT_WORDS = [
  ['publish', String.raw`(?:npm\s+)?publish(?:ing|es)?|phát\s+hành|xuất\s+bản|phat\s+hanh|xuat\s+ban|releas(?:e|es|ing)|ship(?:ping)?`],
  ['commit', String.raw`(?:git\s+)?commit(?:s|ting)?`],
  ['push', String.raw`(?:git\s+)?push(?:es|ing)?|đẩy(?:\s+code)?\s+lên`],
  ['tag', String.raw`(?:git\s+)?tag(?:s|ging)?`],
];
const ANY = EFFECT_WORDS.map(([, re]) => re).join('|');
const word = (re) => new RegExp(String.raw`(?<![\p{L}\p{N}_-])(?:${re})(?![\p{L}\p{N}_-])`, 'u');
const EFFECT_RE = EFFECT_WORDS.map(([effect, re]) => [effect, word(re)]);
export const EFFECTS = EFFECT_WORDS.map(([effect]) => effect);
const JOIN = String.raw`(?:\s*[,/&+]\s*(?:(?:and|or|và|hoặc|hay)\s+)?|\s+(?:and|or|nor|và|hoặc|hay)\s+)`;

// What an effect is done to, and the small words around it. Shared by prohibition and order.
const THING = String.raw`(?:any\s+of\s+(?:it|this|that|them|these|those)(?:\s+(?:changes?|code|work|files?|commits?))?|it|this|that|them|these|those|all|everything|anything|npm|(?:(?:this|that|the|my|your|our|these|those|any|all|a|an|new|latest|current|next|npm|feature|github|git|whole)\s+)+(?:versions?|releases?|packages?|changes?|code|work|fix(?:es)?|files?|builds?|updates?|branch|commits?|tags?|repo(?:sitory)?)|v?\d+(?:\.\d+)+(?:-[\w.]+)?|(?:các\s+|những\s+)?(?:bản|phiên\s+bản|version|gói|code|file|thay\s+đổi)(?:\s+(?:này|mới|đó|hiện\s+tại|vá))*|(?:phien\s+)?ban\s+(?:nay|moi))`;
const TO = String.raw`(?:(?:to|on|lên|vào|len|vao)\s+(?:(?:the|any|a|npm|git|remote|public|package)\s+)*(?:remotes?|registry|npm(?:js)?|github|gitlab|git|origin|upstream)(?:\s+(?:or|and|hay|hoặc|và)\s+(?:the\s+)?(?:remote|registry|npm(?:js)?|github|gitlab|origin|upstream))*)`;
const SOFT = String.raw`(?:now|right|today|please|pls|again|for\s+me|nhé|nha|nhe|nghe|em|hết|luôn|liền|bây\s+giờ|hôm\s+nay|di|luon|lien|ngay)`;

// A prohibition: "do not", the effects, their object, and perhaps a reason or a wait for the owner's own word.
const NEG = String.raw`(?:under\s+no\s+circumstances(?:\s+(?:should|may|must)\s+(?:you|we))?|do\s+not|don'?t|must\s+not|mustn'?t|should\s+not|shouldn'?t|you\s+(?:(?:may|can)\s+not|cannot|can'?t)|(?:we|you)(?:\s+are|'re)\s+not(?:\s+(?:going|allowed)\s+to)?|never|avoid|stop|skip|postpone|hold(?:\s+off(?:\s+on)?)?|wait\s+with|i\s+(?:do\s+not|don'?t)\s+want\s+(?:you\s+)?to|i(?:'d|\s+would)\s+rather\s+(?:you\s+)?(?:not|didn'?t)|không\s+(?:được|nên)|không\s+muốn(?:\s+em)?|không|đừng(?:\s+(?:có|vội))?|cấm|khoan(?:\s+hãy)?|chưa(?:\s+(?:được|muốn|nên|vội))?)`;
const BEFORE = String.raw`(?:(?:please|and|but|ok|okay|also|just|you|we|absolutely|definitely|strictly|really|tuyệt\s+đối|for\s+now|remember|và|nhưng|mà|vui\s+lòng|nhớ(?:\s+là)?|tạm\s+thời|hiện\s+tại|em|anh|tôi|tuyet\s+doi|vui\s+long|nho(?:\s+la)?|tam\s+thoi|(?:(?:các|cac)\s+)?(?:bạn|ban)(?=\s+(?:tuyệt\s+đối\s+|tuyet\s+doi\s+)?(?:đừng|cấm|khoan|chớ|tạm|không\s+(?:được|nên|cho)|cam|khong\s+(?:duoc|nen))))\s+)*`;
const TAIL = String.raw`(?:\s+(?:${THING}|${TO}|${SOFT}|yet|just|anywhere|for(?:\s+(?:now|today|the\s+moment|this\s+(?:one|task)))?|at\s+all|gì(?:\s+cả)?|cả|vội|đã|nữa|lúc\s+này|gi(?:\s+ca)?|voi|da|nua|luc\s+nay|lên\s+đâu(?:\s+(?:cả|hết))?|github|gitlab|git|(?:in|from|on|trong|ở)\s+(?:(?:this|the|my|our)\s+)?(?:repo(?:sitory)?|project|branch|checkout|machine|dự\s+án)(?:\s+này)?)){0,8}`;
// What may still follow: the owner's reason, or a wait for the owner's own word. "until the tests pass" is neither.
const WHY = String.raw`(?:\s+(?:(?:because|since|vì|để|i'll|i\s+will|let\s+me)|(?:until|till|before|unless)\s+(?:i|we|you\s+(?:ask|check|confirm|hear|have\s+(?:asked|checked|my)))|without\s+(?:my|asking|permission|approval|confirmation|checking|telling)|(?:cho\s+(?:đến|tới)\s+khi|(?:đến|tới|trước|chừng\s+nào)\s+khi|khi)\s+(?:chưa\s+có\s+)?(?:anh|tôi|mình))(?![\p{L}]).*)?`;
const DOING = String.raw`(?:run\s+|chạy\s+|chay\s+|ever\s+|tự\s+(?:(?:ý|động)\s+)?|the\s+|(?:make|create|do|cut|tạo|làm)\s+(?:(?:a|any|the|new|github|npm|git)\s+)*)?`;
const BAN = new RegExp(String.raw`^${BEFORE}(${NEG}|no)\s+${DOING}((?:${ANY})(?:${JOIN}(?:(?:${NEG})\s+)?(?:${ANY}))*)(${TAIL}${WHY})\s*$`, 'u');
// More ways to forbid: read only here, never as the negation of some other part ("tạm dừng server, push"). "cam on" is thanks.
const NEG_MORE = String.raw`(?:nghiêm\s+cấm|(?:nghiem\s+)?cam(?!\s+on)|khoan\s+hay|khong(?:\s+(?:duoc(?:\s+phep)?|nen))?|không\s+được\s+phép|không\s+cho(?:\s+phép)?(?:\s+(?:em|bạn|ai))?|(?:tạm\s+)?(?:dừng|ngưng|hoãn)|chớ(?:\s+(?:có|vội))?)`;
const BAN_MORE = new RegExp(String.raw`^${BEFORE}(${NEG_MORE})\s+${DOING}((?:${ANY})(?:${JOIN}(?:(?:${NEG}|${NEG_MORE})\s+)?(?:${ANY}))*)(${TAIL}${WHY})\s*$`, 'u');
// The effect comes first: "publish là cấm", "npm publish is still banned", "push to origin is not allowed".
const BANNED = String.raw`(?:(?:is|are|remains?)\s+(?:(?:still|currently|strictly|now|absolutely)\s+)*(?:banned|forbidden|prohibited|disallowed|not\s+(?:allowed|permitted)|off[-\s]limits)|(?:isn't|aren't)\s+(?:allowed|permitted)|(?:(?:hiện|vẫn|đang|tuyệt\s+đối|hien|van|dang|tuyet\s+doi)\s+)*(?:là|bị|thì|la|bi|thi)\s+(?:cấm|cam(?!\s+on(?![\p{L}]))))`;
const SUBJECT = String.raw`(?:(?:việc|viec|the|any|all)\s+)?((?:${ANY})(?:${JOIN}(?:${ANY})){0,5})(?:\s+(?:${THING}|${TO}))?\s+${BANNED}`;
const BAN_AFTER = new RegExp(String.raw`^${BEFORE}${SUBJECT}${TAIL}\s*$`, 'u');
// The same words also report what a tool answered ("npm says 403, publish is forbidden") or hold only in some case.
const REPORTED = /(?<![\p{L}\d])(?:(?:npm|registry|github|gitlab|server|ci|it|nó|no|hệ\s+thống|he\s+thong|api)\s+(?:says?|said|returns?|returned|reports?|reported|replied|rejects?|rejected|báo|bao|trả|tra|từ\s+chối|tu\s+choi|bị|bi)|(?:báo|bị|gặp|bao|bi|gap)\s+(?:lỗi|loi)|errors?\s+(?:says?|is|message)|(?:publish|push|release|commit|tag)\s+(?:has\s+)?(?:fails?|failed|lỗi|loi)|got\s+(?:an?\s+)?(?:error|e?\d)|e?[45]\d\d)(?![\p{L}\d])/u;
const IN_SOME_CASE = /^(?:if|when|whenever|while|unless|once|nếu|neu|khi|lúc|luc|why|tại\s+sao|tai\s+sao|vì\s+sao|vi\s+sao|sao)(?![\p{L}])/u;
/** `said`: the clause in its sentence. These forms are read more strictly than "do not …": never from a question or a quote. */
function moreBanIn(clause, { asks, quoted, around = '' } = {}) {
  if (asks || quoted || IN_SOME_CASE.test(around)) return null;
  const m = BAN_MORE.exec(clause);
  const after = m ? null : BAN_AFTER.exec(clause);
  if (!m && !after) return null;
  if ((after || /^(?:không\s+(?:cho|được\s+phép)|khong\s+duoc)/u.test(m[1])) && REPORTED.test(around.replace(clause, ' '))) return null;
  if (m && /phép|phep/u.test(m[1]) && /^(?:anh|tôi)\s/u.test(clause)) return null; // "tôi không được phép publish": the owner has no right to
  return after ? after[1] : m[2].split(/\s*,\s*hay\s+/u)[0]; // "khong commit, hay push": without marks that may be "hãy push"
}
// "do not edit, commit or publish": other things the owner forbids in the same breath, joined by "or" (after a comma alone or
// with "and" a new order may begin: "do not touch b.js, commit a.js").
const OTHERS = String.raw`(?:(?!(?:${ANY})(?![\p{L}]))[\p{L}'./-]+\s+){0,3}(?!(?:${ANY})(?![\p{L}]))[\p{L}'./-]+`;
const EITHER = new RegExp(String.raw`^${BEFORE}(?:${NEG})\s+(?!(?:biết|rõ|chắc|hiểu|sao|cần)\s)${OTHERS}(?:\s*,\s*${OTHERS}){0,5}(?:\s*,\s*(?=.*\s(?:or|nor|hoặc|hay)\s)|\s*,?\s+(?:or|nor|hoặc|hay)\s+)((?:${ANY})(?:${JOIN}(?:${ANY}))*)(?:\s*,?\s+(?:or|nor|hoặc|hay)\s+${OTHERS})?(${TAIL}${WHY})\s*$`, 'u');
const NEGATED = new RegExp(String.raw`(?<![\p{L}])(?:${NEG}|without|no|not)(?![\p{L}])`, 'u');
const NOTHING = /^(?:please\s+|and\s+|but\s+)*nothing\s+(?:gets?|is|should\s+be|must\s+be|may\s+be|will\s+be|is\s+to\s+be)\s+((?:commit|push|tag|publish|release)[a-z]*(?:(?:\s*,\s*(?:or\s+)?|\s+or\s+)(?:commit|push|tag|publish|release)[a-z]*)*)(?:\s+(?:yet|now|today|for\s+now|anywhere))*$/u;
function banIn(clause, said) {
  const nothing = NOTHING.exec(clause); // "nothing gets pushed or published yet"
  if (nothing) return nothing[1].replace(/(?:mitt|gg|sh|s)ed\b/g, (s) => ({ mitted: 'mit', gged: 'g', shed: 'sh', sed: 'se' })[s]);
  const either = EITHER.exec(clause);
  if (either) return either[1];
  const m = BAN.exec(clause);
  // "chưa commit" and "no commits yet" say how things are; "chưa commit vội" and "no commits please" ask for it.
  if (!m || (m[1] === 'chưa' && !/(?:vội|nhé|nha)$/u.test(clause)) || (m[1] === 'no' && /^\s+yet$/.test(m[3]))) return m ? null : moreBanIn(clause, said);
  return m[2];
}

// An order or an offer: polite words, the effects, their object, and perhaps the condition it waits for ("when CI is green").
const LIST = String.raw`(?:${ANY}|deploy)(?:(?:${JOIN}|\s+)(?:${ANY}|deploy))*`;
const POLITE = String.raw`(?:can|could|would|will)\s+you|please|pls|nhờ|giúp`;
const LEAD = String.raw`(?:(?:${POLITE}|ok|okay|oke|yes|yep|sure|now|then|so|also|and|next|finally|just|go\s+ahead|you\s+(?:can|may|should)|you(?:'re|\s+are)\s+(?:allowed|free)\s+to|let'?s|let\s+us|i\s+(?:want|need)(?:\s+you)?\s+to|i(?:'d|\s+would)\s+like\s+you\s+to|i\s+(?:allow|approve|permit|authorize)(?:\s+you\s+to)?|feel\s+free\s+to|it(?:'s|\s+is)\s+(?:ok|okay|fine)\s+to|run|do|make|create|cut|start|a|the|hãy|giờ|bây\s+giờ|thì|xong|cứ|được|có\s+thể|cho\s+phép|cho|(?:anh|tôi|mình)\s+(?:muốn|cho\s+phép)|em|tiếp\s+tục|làm|chạy|nhớ|vui\s+lòng|luôn|ừ|có|đúng|đồng\s+ý|full|hay|gio|bay\s+gio|thi|cu|duoc|co\s+the|cho\s+phep|tiep\s+tuc|lam|chay|nho|vui\s+long)\s+){0,12}`;
const FILE = String.raw`(?:(?:in\s+|for\s+)?[\w@./-]*\w\.[a-z]\w{0,4})`;
const BRANCH = String.raw`(?:(?:to|lên|vào)\s+(?:(?:the\s+)?(?:remote|origin|upstream)\s+)?(?:main|master|develop|dev|production|prod|staging|[\w.-]+\/[\w./-]+)(?:\s+branch)?|(?:origin|upstream)\s+[\w./-]+)`;
const MESSAGE = String.raw`(?:with\s+(?:a\s+|the\s+|this\s+)?(?:commit\s+)?message(?![\p{L}]).*)`;
const READY = String.raw`(?:(?:when|once|after|if|khi|sau\s+khi|nếu)\s+(?:(?:the|all|your)\s+)*(?:tests?|ci|builds?|checks?|suite|review|everything|it|you|that)(?:\s+(?:is|are|has|have|been|pass(?:es|ed)?|green|done|ok|finish(?:es|ed)?|succeeds?|works?|xong|đều|chạy|qua|run))+)`;
const OBJECT = String.raw`(?:\s+(?:${BRANCH}|${THING}|${TO}|${SOFT}|${FILE}|${MESSAGE}|${READY}|đi|giúp|dùm|nào|lên|giup|dum|nao|len|anh|tôi|as\s+well|too|directly|first)){0,8}`;
const ORDER = new RegExp(String.raw`^(${LEAD})(${LIST})(${OBJECT})\s*$`, 'u');
// "sửa xong thì commit luôn": Vietnamese puts the effect last, after what comes before it.
const CLOSING = new RegExp(String.raw`(?<![\p{L}])(?:xong|rồi|thì|pass|xanh)\s+(${LIST})${OBJECT}\s*$`, 'u');
const GRANTED = new RegExp(String.raw`^(${LIST})\s+(?:(?:is|are)\s+(?:now\s+)?(?:ok|okay|fine|allowed|approved)(?:\s+now)?|được\s+(?:rồi|luôn|nhé)|duoc\s+(?:roi|luon|nhe))(?:\s+(?:em|nhé|nha))*$`, 'u');
const ONLY_THE = new RegExp(String.raw`^(?:(?:ok|okay|yes|so|and|also|then|now|just)\s+)*(?:a|an|the)\s+(?:${ANY}|deploy)$`, 'u');
const REPORTS = /^lỗi(?![\p{L}])|(?<![\p{L}])(?:bị|treo|mỗi\s+khi|fails|failed|hangs)(?![\p{L}])/u; // "nó bị treo mỗi khi chạy xong commit"
const QUOTES_NEXT = /(?<![\p{L}])(?:commands?|logs?|output|errors?|says?|said|message|prints?|lệnh|lỗi|báo)(?![\p{L}])/u; // "the log says: git push"
const ONLY_LIST = new RegExp(String.raw`^${LIST}$`, 'u');
const POLITE_RE = new RegExp(String.raw`(?<![\p{L}])(?:${POLITE})(?![\p{L}])`, 'u');
// "publish when I say so" still waits; a question about the effect ("commit chưa") asks for nothing.
const WAITS = /(?<![\p{L}])(?:when|once|after|until|unless|if)\s+(?:i|we)(?![\p{L}])|(?<![\p{L}])(?:khi|chờ|đợi|sau\s+khi)(?:\s+nào)?\s+(?:anh|chị|tôi|mình)(?![\p{L}])|(?<![\p{L}])(?:khi\s+nao\s+(?:anh|chi|toi|minh)|(?:de|doi|mai)\s+(?:anh|chi|toi|minh)\s+(?:(?:se|can|phai|muon|da|tu|lai)\s+)*(?:xem|coi|test|kiem\s+tra|review|check|doc|duyet|ok|bao|dong\s+y|xac\s+nhan))(?![\p{L}])/u;
// The owner looks first: "I will review it, then push", "wait for my ok then push", "để anh xem rồi push". Nothing said after
// that in the same breath is an order yet. Waiting for the tests or the build is no such wait.
const HOLDS = new RegExp([
  WAITS.source,
  String.raw`(?<![\p{L}])(?:wait|hold(?:\s+(?:on|off))?)(?![\p{L}])(?!\s+(?:for|until|till)\s+(?:(?:the|all|your|a|an)\s+)*(?:[\w-]+\s+)?(?:tests?|ci|builds?|checks?|suite|jobs?|pipeline|run|it|them|that|everything)(?![\p{L}]))`,
  String.raw`(?<![\p{L}])(?:chờ|đợi)(?![\p{L}])(?!\s+(?:cho\s+)?(?:(?:các|bộ|cái|chạy)\s+)*(?:tests?|ci|builds?|checks?|suite|nó|job|xong|xanh|pass))`,
  String.raw`(?<![\p{L}])(?:i(?:'ll|'m|'d|'ve)?|we(?:'ll)?|let\s+me|me)\s+(?!(?:approve|confirm)(?![\p{L}]))(?:(?!you(?![\p{L}]))[\p{L}']+\s+){0,4}?(?:review|check|test|look|see|read|verify|approve|confirm|try|think|decide|inspect|examine|go\s+(?:over|through))(?:ing)?(?![\p{L}])`,
  String.raw`(?<![\p{L}])(?:my|owner(?:'s)?)\s+(?:[\p{L}]+\s+)?(?:review|approval|ok|okay|confirmation|check|go-ahead|sign-?off|word)(?![\p{L}])`,
  String.raw`(?<![\p{L}])(?:anh|chị|tôi|mình)\s+(?:(?:(?:sẽ|cần|phải|muốn|còn|đang|tự|chưa|lại)\s+){0,3}(?:xem|coi|test|kiểm\s+tra|review|check|đọc|thử|suy\s+nghĩ)|(?:(?:sẽ|cần|phải|muốn|còn|đang|tự|chưa)\s+){1,3}(?:duyệt|xác\s+nhận|đồng\s+ý|quyết\s+định))(?![\p{L}])(?!(?:\s+xong)?\s+rồi(?![\p{L}]))`,
].join('|'), 'u');
// Already given or finished, unless it is still a condition: "you have my approval, push it", "I see, push it".
const GIVEN = /(?<![\p{L}])you\s+(?:now\s+)?have\s+my\s+\p{L}+(?:\s+to(?=\s))?|(?<![\p{L}])my\s+\p{L}+\s+(?:is|was)\s+(?:now\s+)?(?:done|finished|complete|over)(?![\p{L}])|^(?:ok(?:ay)?\s+)?i\s+see(?=\s*(?:,|$))|(?<![\p{L}])i\s+think\s+(?:it|that|this)(?:'s|\s+is|\s+looks)\s+(?:fine|ok|okay|good|ready)(?![\p{L}])/gu;
const STILL_IF = /(?<![\p{L}])(?:when|once|after|until|till|unless|if|as\s+soon\s+as|before|wait|khi|chờ|đợi)(?![\p{L}])/u;
const given = (clause) => (STILL_IF.test(clause) ? clause : clause.replace(GIVEN, ' ')); // the whole clause: "once CI is green and you have my ok, push"
const holds = (clause) => HOLDS.test(given(clause));
const GOES_ON = /^(?:(?:and|và)\s+)?(?:then|after\s+that|afterwards?|rồi|sau\s+đó|xong)(?![\p{L}])/u; // "I will review it first. Then push."
const ASKS = /(?<![\p{L}])(?:chưa|không|hả|à|sao)$/u;
// Our own offer: "shall I …", "do you want me to …", "reply ok and I will …", "anh có muốn em …", "… được không".
const OFFER = /^(?:(?:so|and|also|then|now|if\s+(?:so|yes)|or)\s+)*(?:(?:shall|should|may|can|could)\s+(?:i|we)(?:\s+(?:now|also|then|go\s+ahead\s+and|proceed\s+to|proceed\s+and))*|(?:do\s+you\s+want|would\s+you\s+like|want)\s+(?:me|us)\s+to|(?:is\s+it\s+)?(?:ok|okay|ready)(?:\s+for\s+me)?\s+to|(?:i|we)(?:'ll|\s+will|\s+can)(?:\s+(?:now|then))?|let\s+me|(?:anh|bạn)\s+(?:có\s+)?(?:muốn|cho\s+phép|đồng\s+ý)(?:\s+(?:cho\s+)?em)?|(?:có\s+)?cho(?:\s+phép)?\s+em|em\s+sẽ|em|có(?:\s+nên)?)\s+/u;
const ASK_END = /\s+(?:(?:hay|or)\s+(?:không|chưa|not)|(?:được|có|luôn)\s+(?:không|chưa)|không|chưa|được\s+không\s+anh|hả|à|ạ)$/u;
// A short answer to our own question lifts only what that question offered.
const YES = /^(?:ok|okay|oke|yes|yep|sure|go ahead|do it|có|ừ|được|đồng ý|làm đi|cứ làm|co|duoc|dong y|lam di|cu lam)(?:\s+(?:ok|em|anh|nhé|nha|đi|nhe|di|luon|please|luôn|làm|đồng ý|do it|go ahead))*$/u;

// `run "git push"` names the command itself; any other quoted text is somebody's words.
const RUNS = new RegExp(String.raw`(?<![\p{L}])(run|chạy)\s+["“'\x60](${ANY})(?![\p{L}])[^"”'\x60\n]*["”'\x60]`, 'gu');
const plain = (text) => String(text ?? '').normalize('NFC').toLowerCase().replace(/’/g, "'").replace(RUNS, '$1 $2').replace(/\((?:recommended|đề xuất|khuyên dùng)\)/gu, ' ')
  .replace(/```[^]*?```|~~~[^]*?~~~/g, ' ').replace(/^[ \t]*>.*$/gm, '').replace(/"[^"\n]*"|“[^”\n]*”/g, ' ').replace(/[`*_]/g, '');
const tidy = (c) => c.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '').trim().replace(/[,.]+$/, '').trim().replace(/\s+/g, ' ');
// -> [{text, asks, title}] ; `asks`: the sentence ended with a question mark; `title`: a colon follows ("Release: the page …")
const clausesOf = (text) => (plain(text).match(/[^\n;!?.:]+(?:[.:](?!\s|$)[^\n;!?.:]*)*[\n;!?.:]*/g) || [])
  .flatMap((s) => { const goesOn = GOES_ON.test(tidy(s)); const but = /(?<![\p{L}])(?:but|however|nhưng)(?![\p{L}])/u.test(s); const asks = /\?/.test(s); const title = /:\s*$/.test(s); const around = tidy(s).replace(/[;!?:]+$/, ''); return s.replace(/[\n;!?.:]+$/, '').split(/,?\s+(?:then|but|however|nhưng|sau đó)\s+|\s+rồi\s+(?!mà|à|hả|nhé|nha|thì|nên|sao|vẫn|em)/u).flatMap(splitCommas).map((t, i) => ({ text: tidy(t), around, asks, title, first: i === 0, goesOn, but })); })
  .filter((c) => c.text).map((c, i, all) => ({ ...c, quoted: Boolean(all[i - 1]?.title && QUOTES_NEXT.test(all[i - 1].text)) })).map((c) => ({ ...c, title: c.title || c.quoted }));
// "do not commit, push or tag" is one prohibition; "fix it, do not commit" is an order and a prohibition.
const BAN_NEXT = String.raw`(?=${BEFORE}(?:(?:${NEG}|${NEG_MORE})\s+${DOING}(?:${ANY})|${SUBJECT})(?![\p{L}]))`;
const SPLIT = new RegExp(String.raw`(?:,\s*|(?<!\s)\s+(?:and|và)\s+)(?=(?:${NEG}|no\s+(?:${ANY}))(?![\p{L}]))|(?:,\s*|(?<!\s)\s+(?:and|và|va|nhung|roi)\s+)${BAN_NEXT}`, 'u');
function splitCommas(clause) {
  const at = clause.search(SPLIT);
  return at > 0 ? [clause.slice(0, at), ...splitCommas(clause.slice(at).replace(/^(?:,\s*|\s+(?:and|và|va|nhung|roi)\s+)/u, ''))] : [clause];
}
// The prohibition a clause opens with, and what follows its comma: "do not push yet, I want to review first".
const NARROWS = /^(?:until|till|unless|before|except|without|if|to|trừ|nếu|cho (?:đến|tới) khi)(?![\p{L}])/u;
function banOf(clause, c) {
  const whole = banIn(clause, c) ?? banIn(clause.split(/\s+[-–—]+\s+|\s*[()—]\s*/)[0], c); // "do not push - I will do it", "do not push (yet)"
  if (whole) return whole;
  for (let at = clause.lastIndexOf(','); at > 0; at = clause.lastIndexOf(',', at - 1)) {
    const said = banIn(clause.slice(0, at).trim(), c);
    const rest = clause.slice(at + 1).trim();
    if (said) return NARROWS.test(rest) && !new RegExp(`^${WHY.slice(6, -2)}$`, 'u').test(rest) ? null : said;
  }
  return null;
}
const effectsIn = (text) => EFFECT_RE.filter(([, re]) => re.test(text)).map(([effect]) => effect);
// A release needs its commit, tag and push, so an order to release or publish allows them all.
const ordered = (text) => (word('releas(?:e|ing)|ship(?:ping)?|deploy|publish(?:ing)?|phát\\s+hành|xuất\\s+bản|phat\\s+hanh|xuat\\s+ban').test(text) ? EFFECTS : effectsIn(text));
function orderedEffects(clause, asks) {
  const out = [];
  let other = false; // an earlier part of the clause named an effect without asking for it, or waits: a bare "push" after it goes on with that
  for (const part of given(clause).split(/\s*,\s*|\s+(?:and|và|xong)\s+/u).map(tidy).filter(Boolean)) {
    if (WAITS.test(part)) return out;
    const m = !NEGATED.test(part) && !ASKS.test(part) && !ONLY_THE.test(part) && !(other && ONLY_LIST.test(part)) && (GRANTED.exec(part)?.[1] || ORDER.exec(part)?.[2] || (!REPORTS.test(part) && CLOSING.exec(part)?.[1]));
    if (!m && HOLDS.test(part)) return out;
    if (!m) { other ||= NEGATED.test(part) || REPORTS.test(part) || word(ANY).test(part); continue; }
    if (!asks || POLITE_RE.test(part)) out.push(...ordered(m));
  }
  return out;
}

/** The effects the agent's own question offers to do ("Shall I publish it now?"): what a bare "ok" to it allows. */
export function askedEffects(agentText) {
  const all = clausesOf(agentText);
  if (all.some((c) => c.asks && /(?<![\p{L}])(?:wait|hold|chờ|đợi)(?![\p{L}])/u.test(c.text))) return []; // "I can push, but should I wait?"
  const asked = all.some((c) => c.asks) ? all.filter((c) => c.asks) : all.slice(-1);
  return [...new Set(asked.flatMap(({ text }) => orderedEffects(text.replace(ASK_END, '').split(/\s*,\s*|\s+(?:and|và)\s+/u).map((part) => part.replace(OFFER, '')).filter(Boolean).join(', '), false)))];
}
export const isBareYes = (text) => YES.test(plain(text).replace(/[\s.!,]+/g, ' ').trim());

export function standingEffectBans(prompts = []) {
  const bans = {};
  const lift = (effects) => { for (const effect of effects || []) delete bans[effect]; };
  for (const p of prompts || []) {
    if (!p || (p.origin !== 'user' && p.origin != null)) continue;
    if (isBareYes(p.text)) { lift(p.asked); continue; }
    const clauses = clausesOf(p.text);
    let held = false; // an earlier part of the sentence waits for the owner
    for (const [at, { text: clause, asks, title, first, goesOn, but, quoted, around }] of clauses.entries()) {
      if (first && !goesOn) held = false;
      const said = banOf(clause, { asks, quoted, around });
      if (said) for (const effect of effectsIn(said)) bans[effect] = { promptId: p.promptId, text: clause.slice(0, 160), ts: p.ts ?? null };
      else {
        const asked = title || held ? [] : orderedEffects(clause, asks);
        let end = at + 1; while (but && end < clauses.length && !clauses[end].first) end += 1;
        // "push it, but wait until I approve" is no order yet
        if (!clauses.slice(at + 1, but ? end : at + 1).some((c) => holds(c.text) && !word(ANY).test(c.text))) lift(asked);
        if (!asked.length && holds(clause)) held = true;
      }
    }
  }
  return bans;
}

// Answers the owner gave with the host's question buttons (Claude Code AskUserQuestion, omp ask): they never pass the
// prompt hook, so a refusal looks for them in the host transcript first. Returned in the prompts' own shape.
export function buttonAnswers(jsonl, since = 0) {
  const out = [];
  for (const line of String(jsonl ?? '').split('\n')) {
    if (!/"answers"|"ask"/.test(line)) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const ts = +new Date(e?.timestamp ?? 0);
    if (!e || e.isSidechain || !(ts > since)) continue;
    const r = e.toolUseResult;
    const omp = e.type === 'message' && e.message?.role === 'toolResult' && e.message.toolName === 'ask' && !e.message.isError ? e.message.details : null;
    const pairs = r?.questions && r.answers && typeof r.answers === 'object' ? Object.entries(r.answers)
      : omp && !omp.timedOut ? (omp.answers ?? omp.results ?? [omp]).filter((x) => x && !x.timedOut).map((x) => [x.question, x.answer ?? (x.customInput || (x.selectedOptions ?? []).join(', '))]) : [];
    for (const [question, answer] of pairs) if (answer) out.push({ origin: 'user', text: String(answer), asked: askedEffects(question), ts });
  }
  return out;
}

// The simple commands of a shell text, as lists of words. A quoted text is one word; a comment, a here-document and what they
// say is no command, except the here-document a shell reads as its script. `$(…)` holds commands of its own.
// Each level of nesting reads its text again, so a text nested past this limit is not read at all.
const NESTING_LIMIT = 32;
class TooNested extends Error {}
function shellCommands(text, depth = 0) {
  if (depth > NESTING_LIMIT) throw new TooNested();
  const all = []; let words = []; let cur = null; const docs = []; let line0 = 0; // where the commands of this line begin in `all`
  const inner_ = (part) => { for (const c of shellCommands(part, depth + 1)) all.push(c); }; // a spread of this list can overflow the stack
  // Where the here-document lines are, read once: [start, end] of the first line after `after` that says `mark`.
  let byText = null;
  const closingLine = (mark, after) => {
    if (!byText) {
      byText = new Map();
      let start = 0;
      for (const line of text.split('\n')) {
        const key = line.trim();
        if (!byText.has(key)) byText.set(key, []);
        byText.get(key).push([start, start + line.length]);
        start += line.length + 1;
      }
    }
    const at = byText.get(mark) ?? [];
    let lo = 0; let hi = at.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (at[mid][0] > after) hi = mid; else lo = mid + 1; }
    return at[lo] && at[lo][0] < text.length ? at[lo] : null;
  };
  let seen = 0; let seenNl = -2; // the last newline search, so one long line is searched once
  const newline = (from) => { if (seenNl === -2 || from < seen || (seenNl >= 0 && from > seenNl)) { seen = from; seenNl = text.indexOf('\n', from); } return seenNl; };
  const word_ = () => { if (cur !== null) { words.push(cur); cur = null; } };
  const end = () => { word_(); if (words.length) all.push(words); words = []; };
  const closing = (from, level = depth) => { // index after the `)` that closes a `$(` opened before `from`
    if (level > NESTING_LIMIT) throw new TooNested();
    let open = 1;
    for (let i = from; i < text.length; i += 1) {
      const doc = text[i] === '<' && text[i - 1] !== '<' ? HEREDOC.exec(text.slice(i, i + 200)) : null;
      const nl = doc ? newline(i) : -1;
      const last = nl < 0 ? null : closingLine(doc[1] ?? doc[2] ?? doc[3], nl);
      if (last) { i = last[1] - 1; continue; } // quotes and parentheses in a here-document are text
      if (text[i] === '\\') i += 1;
      else if (text[i] === '"') { for (i += 1; i < text.length && text[i] !== '"'; i += 1) { if (text[i] === '\\') i += 1; else if (text[i] === '$' && text[i + 1] === '(') i = closing(i + 2, level + 1); } }
      else if (text[i] === "'") { const q = text.indexOf("'", i + 1); if (q < 0) return text.length; i = q; }
      else if (text[i] === '(') open += 1;
      else if (text[i] === ')' && (open -= 1) === 0) return i;
    }
    return text.length;
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\') { i += 1; if (text[i] !== '\n') cur = (cur ?? '') + (text[i] ?? ''); }
    else if (ch === "'") { const q = text.indexOf("'", i + 1); const to = q < 0 ? text.length : q; cur = (cur ?? '') + text.slice(i + 1, to); i = to; }
    else if (ch === '"') {
      cur ??= '';
      for (i += 1; i < text.length && text[i] !== '"'; i += 1) {
        // Bash keeps a backslash that escapes nothing: "C:\Git\cmd\git.exe" is still a path.
        if (text[i] === '\\') { i += 1; cur += /[$`"\\\n]/.test(text[i] ?? '') ? text[i] : `\\${text[i] ?? ''}`; }
        else if (text[i] === '$' && text[i + 1] === '(') { const to = closing(i + 2); inner_(text.slice(i + 2, to)); i = to; }
        else if (text[i] === '`') { const q = text.indexOf('`', i + 1); const to = q < 0 ? text.length : q; inner_(text.slice(i + 1, to)); i = to; }
        else cur += text[i];
      }
    } else if (ch === '#' && cur === null) { while (i + 1 < text.length && text[i + 1] !== '\n') i += 1; }
    else if (ch === '$' && text[i + 1] === '(') { // `$(which git) push` runs git
      const to = closing(i + 2); const inner = text.slice(i + 2, to); inner_(inner);
      cur = (cur ?? '') + (/^\s*(?:which|command\s+-v|type\s+-P)\s+([\w./-]+)\s*$/.exec(inner)?.[1] ?? '$()'); i = to;
    } else if (text.startsWith('<<<', i)) { word_(); words.push('<<<'); i += 2; }
    else if (ch === '<' && HEREDOC.test(text.slice(i, i + 200))) {
      const m = HEREDOC.exec(text.slice(i));
      word_();
      if (m) { docs.push({ mark: m[1] ?? m[2] ?? m[3], words }); i += m[0].length - 1; }
    } else if (ch === '\n') {
      end();
      while (docs.length) { // the bodies start on the next line, in order
        const doc = docs.shift();
        const last = closingLine(doc.mark, i);
        if (!last) continue; // no closing line: `1<<4`, not a here-document; what follows are commands
        const body = last[0] > i + 1 ? text.slice(i + 1, last[0] - 1) : '';
        i = last[1];
        if (all.slice(line0).some(readsScript)) inner_(body);
        const fed = all.slice(line0).map(interpreter).find((found) => found?.stdin);
        if (fed) all.push([CODE, fed.python ? 'py' : 'js', body]);
      }
      line0 = all.length;
    } else if (/[;|&()`]/.test(ch)) end();
    else if (/\s/.test(ch)) word_();
    else cur = (cur ?? '') + ch;
  }
  end();
  return all;
}
const HEREDOC = /^<<-?\s*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([\w.-]+))/;
const CODE = '\0code'; // [CODE, language, text]: a here-document an interpreter reads as its program
const INTERPRETER = /(?:^|[\\/])(?:(python[\d.]*|py)|node(?:js)?|bun)(?:\.exe)?$/i;
/** `node -e code`, `python3 -c code`, or an interpreter that reads its program from what comes in (`python3 - <<EOF`). */
function interpreter(words) {
  const at = words.findIndex((w) => INTERPRETER.test(w));
  if (at < 0 || SAYS.test(words[0])) return null;
  const python = Boolean(INTERPRETER.exec(words[at])[1]);
  const flag = python ? /^-[bBdEIOqsSuvx]*c$/ : /^(?:-e|-p|-pe|--eval|--print)$/;
  for (let i = at + 1; i < words.length; i += 1) {
    const [, name, joined] = /^(--[\w-]+)=([\s\S]*)$/.exec(words[i]) ?? [null, words[i]];
    if (flag.test(name)) return { python, code: joined ?? words[i + 1] ?? '' };
    if (name === '-m') return null;
    if (name === '-') break;
    if (/^\d*[<>]/.test(name)) continue;
    if (!name.startsWith('-')) return null; // a script file: what follows is its own
    if (/^(?:-r|--require|--import|-W|-X)$/.test(name)) i += 1;
  }
  return { python, stdin: true };
}
// Windows names the same programs `bash.exe`, `git.exe`, `npm.cmd`.
const SHELL = /(?:^|[\\/])(?:ba|z|da|k)?sh(?:\.exe)?$/i;
const SAYS = /^(?:echo|printf|cat|grep|rg|ag|sed|awk|less|head|tail|man|which|type|ls)$/;
// A shell that reads its script from what comes in: `sh`, `sudo bash -e -x`, `bash -s arg`; not `sh build.sh`.
const readsScript = (words) => { const at = words.findIndex((w) => SHELL.test(w)); return at >= 0 && at < 3 && !SAYS.test(words[0]) && (words.slice(at + 1).every((w) => /^[-<>]/.test(w)) || words.includes('-s')); };
// `ukit mission guard npm publish` (also through npx, yarn or node) asks whether it may; the same words in a message do not.
function asksFirst(words) {
  const at = words.findIndex((w) => /(?:^|\/)ukit(?:@[\w.-]+)?$/.test(w));
  return at >= 0 && words.slice(0, at).every((w) => /^(?:\w+=.*|npx|yarn|pnpm|npm|node|exec|dlx|run|-.*)$|\/node$/.test(w)) && /^mission (?:guard|plan intent) /.test(words.slice(at + 1).join(' '));
}
const TOOL = /(?:^|[\\/])(?:git|(?:npm|yarn|pnpm)(?:@[\w.-]+)?|gh)(?:\.(?:exe|cmd|bat))?$|^\$\{?(?:git|npm)(?:_\w+)?\}?$/i;
/** The words after a tool's own options, e.g. `-C dir push origin` -> [push, origin]. `valued`: options that take the next word. */
function afterOptions(words, valued) {
  let i = 0;
  while (i < words.length && words[i].startsWith('-')) i += valued.test(words[i]) ? 2 : 1;
  return words.slice(i);
}
const GIT_VALUED = /^(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--super-prefix|--config-env)$/;
const NPM_VALUED = /^(?:-C|-w|--workspace|--prefix|--dir|--cwd|--registry|--tag|--otp|--filter|-F|--access|--loglevel|--userconfig|--cache)$/;
const GH_VALUED = /^(?:-R|--repo)$/;
const LAUNCH_VALUED = new RegExp(`${NPM_VALUED.source}|^(?:-p|--package)$`);
const NPX = /(?:^|[\\/])(?:npx|bunx)(?:\.(?:exe|cmd|bat))?$/i;
/** A launcher's own words: the command string given with `-c`/`--call`, else what follows its options (`-p lerna` takes one). */
function launches(words) {
  let call = null;
  let i = 0;
  let packaged = false;
  for (; i < words.length && words[i].startsWith('-'); i += LAUNCH_VALUED.test(words[i]) ? 2 : 1) {
    const [, flag, joined] = /^([^=]*)(?:=([\s\S]*))?$/.exec(words[i]);
    const value = joined ?? words[i + 1] ?? '';
    if (/^(?:-c|--call)$/.test(flag) && /\s/.test(value)) call = value;
    packaged ||= /^(?:-p|--package)$/.test(words[i]);
  }
  return { call, run: words.slice(i), packaged };
}
// Other tools with a `publish` of their own, looked for only where a command starts (after sudo, env, npx, ...): their names
// are everyday words too, and `docker exec bun git push` is still read as git.
const PUBLISHER = /(?:^|[\\/])(?:bun|cargo|gem|lerna(?:@[\w.^~-]+)?|poetry|twine|uv)(?:\.(?:exe|cmd|bat))?$/i;
const PUBLISHER_VALUED = /^(?:--cwd|--filter|-F|--config|-c|--manifest-path|--color|-Z|-C|-P|--project|--directory)$/;
const LEADS = /^(?:\w+=.*|-.*|[\d.]+[smh]?|sudo|env|time|timeout|nohup|nice|command|exec|xargs|npx|bunx|if|then|else|elif|while|until|do|!|\{)$/;
/** `python -m twine …`, `bundle exec gem …`, `uv run twine …`: how many words come before the tool that really runs. */
function ranBy(words, at) {
  const said = words.slice(at, at + 2).join(' ');
  if (/^(?:\S*[\\/])?(?:python[\d.]*|py)(?:\.exe)? -m$/i.test(said) || /^(?:bundle exec|(?:uv|poetry|pipx) run|bun x)$/.test(said)) return 2;
  return words[at] === 'uvx' ? 1 : 0;
}
function publisherEffects(words) {
  let at = 0; // a loop: launchers can be stacked thousands deep
  for (let skip = 1; skip; at += skip) {
    while (at < words.length && LEADS.test(words[at])) at += 1;
    skip = ranBy(words, at);
  }
  if (!PUBLISHER.test(words[at] ?? '')) return [];
  const [sub, ...rest] = afterOptions(words.slice(at + 1).filter((w, i) => i > 0 || !w.startsWith('+')), PUBLISHER_VALUED); // cargo +stable
  const name = words[at].replace(/^.*[\\/]/, '').replace(/@.*$/, '').replace(/\.\w+$/, '').toLowerCase();
  if (name === 'gem' || name === 'twine') return sub === (name === 'gem' ? 'push' : 'upload') && rest[0] !== '-h' ? ['publish'] : [];
  if (name === 'lerna' && sub === 'version') return rest[0] === '-h' || rest.includes('--no-git-tag-version') ? [] : ['commit', 'tag', ...(rest.includes('--no-push') ? [] : ['push'])];
  // `-h` right after the verb is the help page; cargo also takes it, `-n` and `--list` (only names the files) further on.
  const cargo = /(?:^|[\\/])cargo(?:\.\w+)?$/i.test(words[at]);
  if (sub === 'publish') return rest[0] === '-h' || (cargo && rest.some((w) => /^(?:-n|-h|--list)$/.test(w))) ? [] : ['publish'];
  const bumps = sub === 'pm' && rest[0] === 'version' && rest.slice(1).some((w) => !w.startsWith('-')) && !rest.includes('--no-git-tag-version');
  return bumps ? ['commit', 'tag'] : [];
}
/** `npm publish --dry-run=true`: a rehearsal, unless another word takes it back or it is a value or a plain argument. */
function rehearses(args) {
  const at = args.indexOf('--dry-run=true');
  return at >= 0 && !args.includes('--') && !NPM_VALUED.test(args[at - 1] ?? '') && args.filter((w) => w.includes('dry-run')).length === 1;
}
const FOREACH_VALUED = /^(?:--include|--exclude|--from|-j|--jobs)$/;
const TAG_LISTS = /^(?:-l|-il|-li|--list|-n\d*|(?:--contains|--no-contains|--merged|--no-merged|--points-at)(?:=.*)?|--sort.*|-v|--verify)$/;
const TAG_VALUED = /^(?:-\w*[mFu]|--message|--file|--local-user|--cleanup|--trailer|--format)$/;
/** `git tag` writes a tag unless it is told to list, or is given no name at all (`git tag --column 2>/dev/null`). */
function writesTag(words) {
  const own = words.filter((w, i) => !TAG_VALUED.test(words[i - 1] ?? ''));
  if (own.some((w) => TAG_LISTS.test(w))) return false;
  return !own.every((w, i) => /^(?:-i|--ignore-case|--format(?:=.*)?|--(?:no-)?column(?:=.*)?|--color(?:=.*)?|--omit-empty)$/.test(w) || /^\d*>>?./.test(w) || /^\d*>>?$/.test(w) || /^\d*>>?$/.test(own[i - 1] ?? ''));
}

/** `git merge`, `cherry-pick`, `revert` and `am` commit by themselves unless told to stop before that; the last of two opposite options holds. */
const MERGE_VALUED = /^(?:-[msXFS]|--(?:message|file|strategy|strategy-option|into-name|mainline|cleanup))$/;
function commitsByItself(sub, words) {
  if (!/^(?:merge|cherry-pick|revert|am)$/.test(sub)) return false;
  const own = words.filter((w, i) => !MERGE_VALUED.test(words[i - 1] ?? ''));
  if (own.some((w) => /^--(?:abort|quit|skip|show-current-patch.*)$/.test(w))) return false;
  if (sub === 'am') return true;
  if (sub !== 'merge') return (own.filter((w) => /^--(?:no-)?commit$/.test(w) || (/^-[a-zA-Z]+$/.test(w) && w.includes('n'))).pop() ?? '--commit') === '--commit';
  const last = (re) => own.filter((w) => re.test(w)).pop() ?? '';
  return last(/^--(?:no-)?commit$/) !== '--no-commit' && last(/^--(?:no-)?squash$/) !== '--squash' && last(/^--(?:ff|no-ff|ff-only)$/) !== '--ff-only';
}
const EDIT_VALUED = /^(?:-[nFtR]|--(?:notes|notes-file|title|tag|target|repo|discussion-category))$/;
/** `gh release edit v1 --draft=false` makes a draft public. */
const undrafts = (words) => words.some((w, i) => /^--draft=(?:false|f|0)$/i.test(w) && !EDIT_VALUED.test(words[i - 1] ?? ''));

// A listing or a dry run changes nothing; `sh -c "…"` and `eval` run their argument.
export function commandEffects(command, depth = 0) {
  try { return readEffects(command, depth); } catch { return [...EFFECTS]; } // unread, so it may do any of them: a standing ban still refuses it
}
const LAUNCH_LIMIT = 100;
function readEffects(command, depth) {
  const out = new Set();
  const commands = shellCommands(String(command ?? ''));
  let launched = 0;
  for (const words of commands) {
    const first = words.find((w) => !/^\w+=/.test(w)) ?? '';
    if (SAYS.test(first) || asksFirst(words)) continue;
    const given = words.indexOf('<<<');
    const found = words[0] === CODE ? { python: words[1] === 'py', code: words[2] }
      : given > 0 && interpreter(words.slice(0, given))?.stdin ? { ...interpreter(words.slice(0, given)), code: words[given + 1] } : interpreter(words);
    if (depth < 3 && found?.code) for (const run of codeRuns(found.code, found.python)) for (const e of commandEffects(run, depth + 1)) out.add(e);
    if (words[0] === CODE) continue;
    if (depth < 3 && given > 0 && readsScript(words.slice(0, given))) { for (const e of commandEffects(words[given + 1], depth + 1)) out.add(e); continue; }
    const script = words.findIndex((w) => SHELL.test(w)) >= 0 ? words[words.findIndex((w, i) => i > 0 && /^-\w*c$/.test(w)) + 1] : null;
    if (depth < 3 && script && SHELL.test(words.slice(0, words.indexOf(script)).find((w) => SHELL.test(w)) ?? '')) { for (const e of commandEffects(script, depth + 1)) out.add(e); continue; }
    if (depth < 3 && first === 'eval') { for (const e of commandEffects(words.slice(words.indexOf('eval') + 1).join(' '), depth + 1)) out.add(e); continue; }
    let at = words.findIndex((w) => TOOL.test(w));
    if (at > 0 && /^-/.test(words[at - 1]) && TOOL.test(words[at + 1] ?? '')) at += 1; // `sudo -u git git push`
    if (words.some((w) => /^--(?:dry-run|help)$/.test(w))) continue;
    // `npx -c "npm publish"`, `npx -p lerna lerna publish`: read as well as the words themselves
    const npx = words.findIndex((w) => NPX.test(w));
    if (npx >= 0 && words.slice(0, npx).every((w) => LEADS.test(w))) {
      const { call, run, packaged } = launches(words.slice(npx + 1));
      if (call !== null) { if (depth < 3) for (const e of commandEffects(call, depth + 1)) out.add(e); }
      else if (packaged && run.length) {
        if ((launched += 1) > LAUNCH_LIMIT) throw new TooNested();
        commands.push(run);
      }
    }
    if (at < 0) { for (const e of publisherEffects(words)) out.add(e); continue; }
    const tool = words[at].replace(/^.*[\\/]/, '').replace(/@.*$/, '').replace(/\.(?:exe|cmd|bat)$/i, '').replace(/^\$\{?([a-z]+).*$/i, '$1').toLowerCase();
    if (tool === 'git') {
      const [sub, ...rest] = afterOptions(words.slice(at + 1), GIT_VALUED);
      if (rest[0] === '-h') continue; // the help page
      if (sub === 'commit' || (sub === 'push' && !rest.includes('-n'))) out.add(sub);
      if (sub === 'send-pack') out.add('push');
      if (commitsByItself(sub, rest)) out.add('commit');
      if (sub === 'tag' && writesTag(rest)) out.add('tag');
    } else if (tool === 'gh') {
      const rest = afterOptions(words.slice(at + 1), GH_VALUED);
      const [verb, ...own] = rest[0] === 'release' ? afterOptions(rest.slice(1), GH_VALUED) : [];
      if (verb === 'create') { out.add('tag'); out.add('publish'); }
      if ((verb === 'upload' && own[0] !== '-h') || (verb === 'edit' && undrafts(own))) out.add('publish');
    } else {
      let rest = afterOptions(words.slice(at + 1), NPM_VALUED);
      if (rest[0] === 'workspace') rest = afterOptions(rest.slice(2), NPM_VALUED);
      if (tool === 'yarn' && rest[0] === 'workspaces' && rest[1] === 'foreach') {
        const run = afterOptions(rest.slice(2), FOREACH_VALUED);
        if (rest.slice(2, rest.length - run.length).some((w) => /^-[A-Za-z]*n/.test(w))) continue; // -n: only says what it would run
        rest = run;
      }
      // `yarn exec npm publish`, `npm exec -c "npm publish"`: what it launches is a command of its own, read later in this loop
      if (/^(?:exec|dlx|x)$/.test(rest[0] ?? '')) {
        if ((launched += 1) > LAUNCH_LIMIT) throw new TooNested();
        const { call, run } = launches(rest.slice(1));
        const string = call ?? (/\s/.test(run[0] ?? '') ? run[0] : null);
        if (string !== null) { if (depth < 3) for (const e of commandEffects(string, depth + 1)) out.add(e); } else if (run.length) commands.push(run);
        continue;
      }
      // `yarn lerna publish`, `yarn run lerna publish`: the package's own lerna
      const bin = rest[0] === 'run' ? afterOptions(rest.slice(1), NPM_VALUED) : rest;
      if (/^lerna(?:@.*)?$/.test(bin[0] ?? '')) { for (const e of publisherEffects(['lerna', ...bin.slice(1)])) out.add(e); continue; }
      if (rest[0] === 'npm') rest = afterOptions(rest.slice(1), NPM_VALUED);
      if (rest[0] === 'publish' && rest[1] !== '-h' && !(/^p?npm$/.test(tool) && rehearses(rest))) out.add('publish');
      const bump = rest.slice(1).some((w) => !w.startsWith('-') || (tool === 'yarn' && /^--(?:major|minor|patch|premajor|preminor|prepatch|prerelease|new-version)/.test(w)));
      if (rest[0] === 'version' && bump && !rest.includes('--no-git-tag-version')) { out.add('commit'); out.add('tag'); }
    }
  }
  return [...out];
}

/** The first effect in `effects` the owner's prohibition still covers, or null. */
export function bannedEffect(bans, effects) {
  const effect = (effects || []).find((e) => bans?.[e]);
  return effect ? { effect, ...bans[effect] } : null;
}
