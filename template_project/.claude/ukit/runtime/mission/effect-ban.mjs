// V5 (:035) owner permission for external effects: a commit, push, tag or publish the owner told us not to do stays
// refused until a later owner message asks for it. Pure; built only from the owner's own prompts.
//   standingEffectBans([{promptId, origin, text}]) -> { commit?: {promptId, text}, push?: ..., tag?: ..., publish?: ... }
//   commandEffects(command) -> ['commit', 'publish', ...]   the effects a shell command would really cause
// This is not an approval step: without an explicit owner prohibition nothing is refused. A sentence that only narrows the
// effect ("until the tests pass", "to main", "without asking", "không cần publish") is no prohibition, and when in doubt
// the effect stays allowed. Words are compared with their Vietnamese marks: "đừng", "dùng" and "đúng" fold to one word.
import { classifyKind } from './classify.mjs';

const EFFECT_WORDS = [
  ['publish', String.raw`(?:npm\s+)?publish(?:ing)?|phát\s+hành|xuất\s+bản`],
  ['commit', String.raw`(?:git\s+)?commit(?:ting)?`],
  ['push', String.raw`(?:git\s+)?push(?:ing)?`],
  ['tag', String.raw`(?:git\s+)?tag(?:ging)?`],
];
const ANY = EFFECT_WORDS.map(([, re]) => re).join('|');
const NEG = String.raw`(?:do\s+not|don'?t|must\s+not|mustn'?t|never|không\s+được|không|đừng(?:\s+có)?|cấm|khoan|chưa\s+được)`;
const JOIN = String.raw`(?:\s*[,/]\s*(?:(?:and|or|và|hoặc|hay)\s+)?|\s+(?:and|or|nor|và|hoặc|hay)\s+)`;
const AGAIN = String.raw`(?:(?:${NEG})\s+)?`;
const TAIL = String.raw`(?:\s+(?:yet|now|anything|it|this|them|please|at\s+all|the\s+package|the\s+changes?|to\s+npm|lên\s+npm|npm|code|gì(?:\s+cả)?|cả|nhé|nha|nhe|hết|vội|đã))*`;
const BAN = new RegExp(String.raw`^(?:please\s+|and\s+|but\s+|và\s+|nhưng\s+|vui\s+lòng\s+|nhớ\s+(?:là\s+)?)*${NEG}\s+(?:run\s+|chạy\s+|ever\s+|tự\s+(?:ý\s+)?)?((?:${ANY})(?:${JOIN}${AGAIN}(?:${ANY}))*)${TAIL}\s*$`, 'u');
const NEGATED = new RegExp(String.raw`(?<![\p{L}])(?:${NEG}|chưa|without|no|not)(?![\p{L}])`, 'u');
const word = (re) => new RegExp(String.raw`(?<![\p{L}\p{N}_-])(?:${re})(?![\p{L}\p{N}_-])`, 'u');
const EFFECT_RE = EFFECT_WORDS.map(([effect, re]) => [effect, word(re)]);
const RELEASE_ORDER = word(String.raw`release|ship|deploy|publish|phát\s+hành|xuất\s+bản`);
// A short answer to our own question ("may I commit?") must not leave the effect refused.
const YES = /^(?:ok|okay|oke|yes|yep|sure|go ahead|do it|có|ừ|được|đồng ý|làm đi|cứ làm)(?:\s+(?:ok|em|anh|nhé|nha|đi|please|luôn|làm|đồng ý))*$/u;

const plain = (text) => String(text ?? '').normalize('NFC').toLowerCase().replace(/’/g, "'")
  .replace(/```[^]*?```|~~~[^]*?~~~/g, ' ').replace(/^[ \t]*>.*$/gm, '').replace(/"[^"\n]*"|“[^”\n]*”/g, ' ').replace(/[`*_]/g, '');
const clausesOf = (text) => plain(text).split(/\n+|[;!?]|[.:](?=\s|$)|\s+(?:then|but|however|nhưng|rồi|sau đó)\s+/u)
  .flatMap(splitCommas).map((c) => c.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '').trim().replace(/[,.]+$/, '')).filter(Boolean);
// "do not commit, push or tag" is one prohibition; "fix it, do not commit" is an order and a prohibition.
function splitCommas(clause) {
  const at = clause.search(new RegExp(String.raw`(?:,\s*|\s+(?:and|và)\s+)(?=${NEG}(?![\p{L}]))`, 'u'));
  return at > 0 ? [clause.slice(0, at), ...splitCommas(clause.slice(at).replace(/^(?:,\s*|\s+(?:and|và)\s+)/u, ''))] : [clause];
}

export function standingEffectBans(prompts = []) {
  const bans = {};
  for (const p of prompts || []) {
    if (!p || (p.origin !== 'user' && p.origin != null)) continue;
    const text = plain(p.text);
    if (YES.test(text.replace(/[\s.!,]+/g, ' ').trim())) { for (const k of Object.keys(bans)) delete bans[k]; continue; }
    const question = classifyKind(p.text) === 'question';
    for (const clause of clausesOf(p.text)) {
      const ban = BAN.exec(clause);
      if (ban) {
        for (const [effect, re] of EFFECT_RE) if (re.test(ban[1])) bans[effect] = { promptId: p.promptId, text: clause.slice(0, 160) };
      } else if (!question && !NEGATED.test(clause)) {
        if (RELEASE_ORDER.test(clause)) for (const k of Object.keys(bans)) delete bans[k];
        for (const [effect, re] of EFFECT_RE) if (re.test(clause)) delete bans[effect];
      }
    }
  }
  return bans;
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
  }
  return [...out];
}

/** The first effect in `effects` the owner's prohibition still covers, or null. */
export function bannedEffect(bans, effects) {
  const effect = (effects || []).find((e) => bans?.[e]);
  return effect ? { effect, ...bans[effect] } : null;
}
