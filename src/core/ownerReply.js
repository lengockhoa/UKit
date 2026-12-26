// What the language check calls a routine command handed back, minus two things nobody was asked to do: words quoted from a document,
// and `ukit update` as the way the owner's other projects get a new version.
const NEW_VERSION = /`?ukit +update`?(?=\W*(?:để|to)\s+(?:(?:có|nhận|lấy|lên|cập nhật|get|receive|move to|upgrade to)\s+)(?:\S+\s+){0,3}(?:bản|phiên bản|version|v?\d+\.\d+))/giu;
const CODE = 'routine-handed-back';

/** The findings of `check` (language.mjs checkOwnerReport) on `args.reply`, without those two. */
export function checkOwnerReply(check, args) {
  const first = check(args);
  if (!first.findings.some((f) => f.code === CODE)) return first;
  const asks = (reply) => check({ ...args, reply }).findings.filter((f) => f.code === CODE);
  const own = args.reply.replace(/"[^"\n]*"|“[^”\n]*”/g, (q) => (asks(q.slice(1, -1)).length ? '…' : q)).replace(NEW_VERSION, '…');
  const still = new Set(asks(own).map((f) => f.detail));
  const findings = first.findings.filter((f) => f.code !== CODE || still.has(f.detail));
  return { ...first, ok: findings.length === 0, findings };
}
