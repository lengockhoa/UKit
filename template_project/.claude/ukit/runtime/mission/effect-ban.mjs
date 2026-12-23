// V5 (:035) owner permission for external effects: a commit, push, tag or publish the owner told us not to do stays
// refused until a later owner message asks for it. Pure; built only from the owner's own prompts.
//   standingEffectBans([{promptId, origin, text, asked}]) -> { commit?: {promptId, text, ts}, push?: ..., tag?: ..., publish?: ... }
//   askedEffects(agentText)   the effects the agent's own question names; a bare "ok" lifts only those (`asked`)
//   commandEffects(command) -> ['commit', 'publish', ...]   the effects a shell command would really cause
// Enforced before the command runs by owner-stop-gate.mjs (Claude Code) and the omp bridge; Codex has no hook, so there
// `ukit mission guard` answers when it is asked. This is not an approval step: without an explicit owner prohibition
// nothing is refused. A sentence that only narrows the effect ("until the tests pass", "to main", "without asking",
// "không cần publish") is no prohibition. Mentioning an effect ("update the release notes", "review the last commit") is
// no order for it. Words are compared with their Vietnamese marks: "đừng", "dùng" and "đúng" fold to one word.
const EFFECT_WORDS = [
  ['publish', String.raw`(?:npm\s+)?publish(?:ing)?|phát\s+hành|xuất\s+bản|release|ship`],
  ['commit', String.raw`(?:git\s+)?commit(?:ting)?`],
  ['push', String.raw`(?:git\s+)?push(?:ing)?|đẩy(?:\s+code)?\s+lên`],
  ['tag', String.raw`(?:git\s+)?tag(?:ging)?`],
];
const ANY = EFFECT_WORDS.map(([, re]) => re).join('|');
const NEG = String.raw`(?:do\s+not|don'?t|must\s+not|mustn'?t|never|hold\s+off\s+on|i\s+(?:do\s+not|don'?t)\s+want\s+(?:you\s+)?to|không\s+được|không\s+muốn(?:\s+em)?|không|đừng(?:\s+(?:có|vội))?|cấm|khoan(?:\s+hãy)?|chưa\s+được)`;
const JOIN = String.raw`(?:\s*[,/]\s*(?:(?:and|or|và|hoặc|hay)\s+)?|\s+(?:and|or|nor|và|hoặc|hay)\s+)`;
const AGAIN = String.raw`(?:(?:${NEG})\s+)?`;
const TAIL = String.raw`(?:\s+(?:yet|now|right|just|today|for|anything|it|this|them|please|at\s+all|the\s+package|the\s+code|the\s+changes?|to\s+(?:npm|github|git|origin|remote)|lên\s+(?:npm|github|git)|npm|code|gì(?:\s+cả)?|cả|nhé|nha|nhe|nghe|em|hết|vội|đã|nữa|luôn|liền|bây\s+giờ|lúc\s+này|hôm\s+nay))*`;
// What may still follow: the owner's reason, or a wait for the owner's own word. "until the tests pass" is neither.
const WHY = String.raw`(?:\s+(?:(?:because|since|vì|để|i'll|i\s+will|let\s+me)|(?:until|till|before|unless)\s+(?:i|we)|without\s+my|(?:cho\s+(?:đến|tới)\s+khi|(?:đến|tới|trước|chừng\s+nào)\s+khi|khi)\s+(?:chưa\s+có\s+)?(?:anh|tôi|mình))(?![\p{L}]).*)?`;
const LEAD_NO = String.raw`(?:(?:please|and|but|ok|okay|also|just|you|for\s+now|remember|và|nhưng|mà|vui\s+lòng|nhớ(?:\s+là)?|tạm\s+thời|hiện\s+tại|em|anh|tôi)\s+)*`;
const BAN = new RegExp(String.raw`^${LEAD_NO}${NEG}\s+(?:run\s+|chạy\s+|ever\s+|tự\s+(?:ý\s+)?|(?:make|create|do|cut|tạo|làm)\s+(?:a\s+|any\s+|the\s+)?)?((?:${ANY})(?:${JOIN}${AGAIN}(?:${ANY}))*)${TAIL}${WHY}\s*$`, 'u');
const NEGATED = new RegExp(String.raw`(?<![\p{L}])(?:${NEG}|chưa|without|no|not)(?![\p{L}])`, 'u');
const word = (re) => new RegExp(String.raw`(?<![\p{L}\p{N}_-])(?:${re})(?![\p{L}\p{N}_-])`, 'u');
const EFFECT_RE = EFFECT_WORDS.map(([effect, re]) => [effect, word(re)]);
const EFFECTS = EFFECT_WORDS.map(([effect]) => effect);

// An order does the effect: the word opens the instruction after polite or permitting words, or closes it ("sửa xong
// commit luôn"), or is the thing allowed ("commit is fine"). The same word as a noun ("commit hook", "the push is slow") is no order.
const LIST = String.raw`(?:${ANY}|deploy)(?:(?:${JOIN}|\s+)(?:${ANY}|deploy))*`;
const POLITE = String.raw`(?:can|could|would|will)\s+you|please|pls|nhờ|giúp`;
const LEAD_YES = String.raw`(?:(?:${POLITE}|ok|okay|oke|yes|yep|sure|now|then|so|also|and|next|finally|just|go\s+ahead|you\s+(?:can|may|should)|you(?:'re|\s+are)\s+(?:allowed|free)\s+to|let'?s|let\s+us|i\s+(?:want|need)(?:\s+you)?\s+to|i(?:'d|\s+would)\s+like\s+you\s+to|i\s+(?:allow|approve|permit|authorize)(?:\s+you\s+to)?|feel\s+free\s+to|it(?:'s|\s+is)\s+(?:ok|okay|fine)\s+to|run|do|make|create|cut|start|a|the|hãy|giờ|bây\s+giờ|thì|xong|cứ|được|có\s+thể|cho\s+phép|cho|(?:anh|tôi|mình)\s+(?:muốn|cho\s+phép)|em|tiếp\s+tục|làm|chạy|anh|tôi|nhớ|vui\s+lòng|luôn|ừ|có|đúng|đồng\s+ý|full)\s+)*`;
const NOUN = String.raw`(?:hooks?|notes?|logs?|history|messages?|msgs?|scripts?|guards?|gates?|steps?|workflows?|flow|errors?|fail(?:s|ed|ure|ures)?|bugs?|issues?|tests?|dates?|names?|notifications?|components?|inputs?|lists?|filters?|colou?rs?|buttons?|pages?|sections?|tables?|fields?|labels?|events?|endpoints?|queues?|arrays?|branch(?:es)?|process|checks?|code\s+review|is|was|are|were|has|had|bị|của|trước|cũ|lỗi|thế\s+nào|ra\s+sao|kiểu|này(?=\s+(?!đi|luôn|nhé|nha|lên|giúp)\p{L})|(?:xong\s+)?rồi(?:\s+(?:mà|à|hả|nhé))?\s*$)`;
const ORDER = new RegExp(String.raw`^${LEAD_YES}(${LIST})(?![\p{L}\p{N}_-])(?!\s+${NOUN}(?![\p{L}]))`, 'u');
const POLITE_RE = new RegExp(String.raw`(?<![\p{L}])(?:${POLITE})(?![\p{L}])`, 'u');
const CLOSING = new RegExp(String.raw`(?<![\p{L}\p{N}_-])(?<!(?:lỗi|bug|hook|sửa|xem(?:\s+lại)?|kiểm\s+tra|review)\s+)(${LIST})(?:\s+(?:code|it|lên\s+(?:main|npm|git|github)|hết))?\s+(?:đi|luôn|giúp|dùm|nào|nhé|nha|nghe)(?:\s+(?:em|anh|tôi|nhé|nha|nghe|luôn|đi))*$`, 'u');
const GRANTED = new RegExp(String.raw`^(?:the\s+)?(${LIST})s?\s+(?:(?:is|are)\s+(?:now\s+)?(?:ok|okay|fine|allowed|approved)(?:\s+now)?|được\s+(?:rồi|luôn|nhé))(?:\s+(?:em|nhé|nha))*$`, 'u');
// "publish when I say so" still waits; a question about the effect ("commit chưa") asks for nothing.
const WAITS = /(?<![\p{L}])(?:when|once|after|until|unless|if)\s+(?:i|we)(?![\p{L}])|(?<![\p{L}])(?:khi|chờ|đợi|sau\s+khi)(?:\s+nào)?\s+(?:anh|tôi|mình)(?![\p{L}])/u;
const ASKS = /(?<![\p{L}])(?:chưa|không|hả|à|sao)$/u;
const ONLY_LIST = new RegExp(String.raw`^${LIST}$`, 'u');
// A short answer to our own question lifts only what that question named.
const YES = /^(?:ok|okay|oke|yes|yep|sure|go ahead|do it|có|ừ|được|đồng ý|làm đi|cứ làm)(?:\s+(?:ok|em|anh|nhé|nha|đi|please|luôn|làm|đồng ý|do it|go ahead))*$/u;

const plain = (text) => String(text ?? '').normalize('NFC').toLowerCase().replace(/’/g, "'")
  .replace(/```[^]*?```|~~~[^]*?~~~/g, ' ').replace(/^[ \t]*>.*$/gm, '').replace(/"[^"\n]*"|“[^”\n]*”/g, ' ').replace(/[`*_]/g, '');
const tidy = (c) => c.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '').trim().replace(/[,.]+$/, '').trim();
// -> [{text, asks}] ; `asks`: the sentence ended with a question mark
const clausesOf = (text) => (plain(text).match(/[^\n;!?.:]+(?:[.:](?!\s|$)[^\n;!?.:]*)*[\n;!?.:]*/g) || [])
  .flatMap((s) => { const asks = /\?/.test(s); return s.replace(/[\n;!?.:]+$/, '').split(/\s+(?:then|but|however|nhưng|sau đó)\s+|\s+rồi\s+(?!mà|à|hả|nhé|nha|thì|nên|sao|vẫn)/u).flatMap(splitCommas).map((t) => ({ text: tidy(t), asks })); })
  .filter((c) => c.text);
// "do not commit, push or tag" is one prohibition; "fix it, do not commit" is an order and a prohibition.
function splitCommas(clause) {
  const at = clause.search(new RegExp(String.raw`(?:,\s*|\s+(?:and|và)\s+)(?=${NEG}(?![\p{L}]))`, 'u'));
  return at > 0 ? [clause.slice(0, at), ...splitCommas(clause.slice(at).replace(/^(?:,\s*|\s+(?:and|và)\s+)/u, ''))] : [clause];
}
// The prohibition a clause opens with, and what follows its comma: "do not push yet, I want to review first".
const NARROWS = /^(?:until|till|unless|before|except|without|if|to|trừ|nếu|cho (?:đến|tới) khi)(?![\p{L}])/u;
function banOf(clause) {
  const whole = BAN.exec(clause);
  if (whole) return { said: whole[1], rest: '' };
  for (let at = clause.lastIndexOf(','); at > 0; at = clause.lastIndexOf(',', at - 1)) {
    const m = BAN.exec(clause.slice(0, at).trim());
    const rest = clause.slice(at + 1).trim();
    if (m) return NARROWS.test(rest) && !new RegExp(`^${WHY.slice(6, -2)}$`, 'u').test(rest) ? null : { said: m[1], rest };
  }
  return null;
}
const effectsIn = (text) => EFFECT_RE.filter(([, re]) => re.test(text)).map(([effect]) => effect);
// A release needs its commit, tag and push, so an order to release or publish allows them all.
const ordered = (text) => (word('release|ship|deploy|publish|phát\\s+hành|xuất\\s+bản').test(text) ? EFFECTS : effectsIn(text));
function orderedEffects(clause, asks) {
  const out = [];
  let negated = false;
  for (const part of clause.split(/\s*,\s*|\s+(?:and|và|xong)\s+/u).map(tidy).filter(Boolean)) {
    if (NEGATED.test(part)) { negated = true; continue; }
    if ((negated && ONLY_LIST.test(part)) || WAITS.test(part) || ASKS.test(part)) continue;
    const m = GRANTED.exec(part) || ORDER.exec(part) || CLOSING.exec(part);
    if (m && (!asks || POLITE_RE.test(part))) out.push(...ordered(m[1]));
  }
  return out;
}

/** The effects the agent's own question names ("Shall I publish it now?"): what a bare "ok" to it allows. */
export function askedEffects(agentText) {
  const all = clausesOf(agentText);
  const asked = all.some((c) => c.asks) ? all.filter((c) => c.asks) : all.slice(-1);
  return [...new Set(asked.filter((c) => !NEGATED.test(c.text.replace(/\s+(?:hay\s+)?(?:không|chưa)$/u, ''))).flatMap((c) => ordered(c.text)))];
}
export const isBareYes = (text) => YES.test(plain(text).replace(/\((?:recommended|đề xuất|khuyên dùng)\)/gu, ' ').replace(/[\s.!,]+/g, ' ').trim());

export function standingEffectBans(prompts = []) {
  const bans = {};
  const lift = (effects) => { for (const effect of effects || []) delete bans[effect]; };
  for (const p of prompts || []) {
    if (!p || (p.origin !== 'user' && p.origin != null)) continue;
    if (isBareYes(p.text)) { lift(p.asked); continue; }
    for (const { text: clause, asks } of clausesOf(p.text)) {
      const ban = banOf(clause);
      if (ban) for (const effect of effectsIn(ban.said)) bans[effect] = { promptId: p.promptId, text: clause.slice(0, 160), ts: p.ts ?? null };
      else lift(orderedEffects(clause, asks));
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

// Quoted text is an argument, not a command; a listing or a dry run changes nothing. `sh -c "…"` runs its argument.
export function commandEffects(command) {
  const raw = String(command ?? '');
  const text = /\b(?:ba|z|da)?sh\s+(?:-\w+\s+)*-\w*c\b|\beval\b/.test(raw) ? raw.replace(/['"]/g, ' ') : raw.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, ' Q ');
  const out = new Set();
  for (const part of text.split(/&&|\|\||[;|\n&()]/)) {
    if (/(?:^|\s)--(?:dry-run|help)\b/.test(part)) continue;
    const git = /\bgit(?:\s+(?:-[Cc]\s+\S+|-\S+))*\s+(commit|push|tag)\b(.*)$/.exec(part);
    if (git && !(git[1] === 'tag' && (/^\s*$/.test(git[2]) || /(?:^|\s)(?:-l|--list|-n\d*|--contains|--points-at|--sort\S*|-v|--verify)(?:\s|=|$)/.test(git[2])))) out.add(git[1]);
    if (/\b(?:npm|yarn|pnpm)\s+(?:-\S+\s+(?:[^-\s]\S*\s+)?)*publish\b/.test(part)) out.add('publish');
    if (/\bgh\s+release\s+create\b/.test(part)) { out.add('tag'); out.add('publish'); }
    if (/\b(?:npm|yarn|pnpm)\s+version\s+(?:-\S+\s+)*[\w$]/.test(part) && !/--no-git-tag-version\b/.test(part)) { out.add('commit'); out.add('tag'); }
  }
  return [...out];
}

/** The first effect in `effects` the owner's prohibition still covers, or null. */
export function bannedEffect(bans, effects) {
  const effect = (effects || []).find((e) => bans?.[e]);
  return effect ? { effect, ...bans[effect] } : null;
}
