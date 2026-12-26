// V5-20 language policy. Deterministic detector + delivery binding + one-shot normalization cache. No LLM calls here:
// the agent produces the English representation and stores it through `ukit mission normalize` (budget = 1 per sha).
import fs from 'node:fs';
import path from 'node:path';
import { missionDir } from './store.mjs';

const VI_DIACRITICS = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/gi;
const VI_WORDS = new Set(['và', 'là', 'của', 'không', 'có', 'cho', 'những', 'một', 'được', 'trong', 'này', 'các', 'với', 'để', 'khi', 'thì', 'cần', 'phải', 'tôi', 'bạn', 'hãy', 'làm', 'như', 'mà', 'đã', 'sẽ', 'từ', 'về', 'theo', 'nếu', 'rồi', 'vẫn', 'cũng']);

// Unaccented Vietnamese: function words that are not (or rarely) English, ratio-gated so English prose stays English.
const VI_ASCII_STRONG = new Set(['khong', 'duoc', 'nhung', 'cua', 'voi', 'tiep', 'nhe', 'roi', 'phai', 'nhieu', 'cac', 'neu', 'sua', 'loi', 'xoa', 'chay', 'trong', 'khi', 'theo']);
// Also English words / identifiers: only count together with a strong word.
const VI_ASCII_WEAK = new Set(['can', 'cho', 'la', 'va', 'de', 'di', 'se', 'da', 'ban', 'hay', 'lam', 'them', 'nay', 'mot', 've', 'toi', 'nhu', 'thi']);

// -> {lang:'vi'|'en', score}. vi when diacritic density >= 4% of letters, or >= 2 common VI words in a short text.
export function detectLanguage(text) {
  const t = String(text ?? '').normalize('NFC');
  const letters = (t.match(/\p{L}/gu) || []).length;
  if (!letters) return { lang: 'en', score: 0 };
  const dia = (t.match(VI_DIACRITICS) || []).length;
  const words = t.toLowerCase().match(/\p{L}+/gu) || [];
  const common = words.filter((w) => VI_WORDS.has(w)).length;
  const score = Number((dia / letters + common / Math.max(words.length, 1)).toFixed(3));
  const strong = words.filter((w) => VI_ASCII_STRONG.has(w)).length;
  const weak = words.filter((w) => VI_ASCII_WEAK.has(w)).length;
  const ascii = dia === 0 && words.length >= 3 && strong >= 2 && (strong + weak) / words.length >= 0.25;
  return { lang: ascii || dia / letters >= 0.04 || (common >= 2 && common / words.length >= 0.15 && dia > 0) ? 'vi' : 'en', score };
}

export function resolveLanguagePolicy(config) {
  const pick = (v, d) => (typeof v === 'string' && /^[a-z]{2}$/i.test(v.trim()) ? v.trim().toLowerCase() : d);
  return { operating: pick(config?.language?.operating, 'en'), delivery: pick(config?.language?.delivery, 'vi') };
}

const bindFile = (projectRoot, missionId) => path.join(missionDir(projectRoot, missionId), 'language.json');

// Bound once per mission; later calls return the stored binding (config changes apply to new missions).
export function bindDelivery({ projectRoot, missionId, config }) {
  try {
    const f = bindFile(projectRoot, missionId);
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* not bound yet */ }
    const b = { ...resolveLanguagePolicy(config), ts: Date.now() };
    fs.mkdirSync(path.dirname(f), { recursive: true });
    // A session that binds at the same moment keeps the first binding instead of returning its own policy; the first
    // writer may still be writing, so the read is retried briefly.
    try { fs.writeFileSync(f, JSON.stringify(b), { flag: 'wx' }); return b; } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      for (let i = 0; i < 20; i += 1) {
        try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); }
      }
    }
    return resolveLanguagePolicy(config); // a stored binding nobody can read: left untouched, and this call is not bound
  } catch { return resolveLanguagePolicy(config); }
}

const normFile = (projectRoot, missionId, sha) => path.join(missionDir(projectRoot, missionId), 'normalized', `${sha}.json`);
const SHA = /^[a-f0-9]{64}$/;

export function getNormalized(projectRoot, missionId, sha) {
  try {
    if (!SHA.test(sha)) return null;
    const rec = JSON.parse(fs.readFileSync(normFile(projectRoot, missionId, sha), 'utf8'));
    // Identity guard: a record carrying another mission's id or a different digest is never served (isolation).
    if (rec.missionId != null && rec.missionId !== missionId) return null;
    return rec.sourceSha256 === sha ? rec : null;
  } catch { return null; }
}

// Deterministic source -> English mapping (no LLM). Blocks are split on blank lines / headings / numbered items (fenced
// code stays whole); a block keeps its label ("001.", "1)", "## 01", "## V5-01") when it has one. Labels pair within
// their section (the n-th heading), so lists restarting "1. 2. 3." under each heading stay in place; labels unique in
// both texts then pair globally; the rest pair by order between anchors. Each source block lists the literals
// (backticked code, paths, versions, ids, flags, numbers) its paired English block lost (token-boundary match).
// -> {mapping:[{label,src:[l0,l1],en:[l0,l1]|null,missing:[]}], coverage}
const ID = String.raw`(?:\d{1,4}|[A-Z]{1,4}-?\d{1,4}|[A-Z]\d{1,3})`;
const ITEM_LABEL = new RegExp(String.raw`^\s*(${ID})[.):](?=\s|$)`);
const HEAD_LABEL = new RegExp(String.raw`^\s*(#{1,6})\s*(${ID})[.):]?(?=\s|$)`);
function blocks(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = []; let cur = null; let fence = false; let sec = 0;
  lines.forEach((line, i) => {
    const fenceLine = /^\s*(```|~~~)/.test(line);
    const inFence = fence; if (fenceLine) fence = !fence;
    if (!line.trim() && !inFence) { cur = null; return; }
    const heading = !inFence && /^\s*#{1,6}\s/.test(line);
    const hm = heading ? line.match(HEAD_LABEL) : null;
    const im = !inFence && !heading ? line.match(ITEM_LABEL) : null;
    if (heading) sec += 1;
    if (!cur || heading || im) {
      cur = { label: hm ? `${hm[1]}${hm[2]}` : (im ? im[1] : null), sec, head: heading ? `${line.match(/^\s*(#{1,6})/)[1]}${hm ? hm[2] : ''}` : null, l0: i + 1, l1: i + 1, text: [] };
      out.push(cur);
    }
    cur.l1 = i + 1; cur.text.push(line);
  });
  return out.map((b, idx) => ({ ...b, idx, text: b.text.join('\n') }));
}
// Every repetition is bounded so a long token without spaces stays linear.
// URLs keep their scheme; double-quoted strings (ASCII or curly quotes) are exact product text (a UI label stays in its
// locale); bare file names with a known extension are casing-sensitive (README.md is not readme.md).
const LITERAL = /`[^`\n]{1,200}`|\bhttps?:\/\/[^\s`"'<>)]{1,200}|"[^"\n]{1,120}"|“[^”\n]{1,120}”|(?:\.{0,2}\/)?[\w.-]{1,120}\/[\w./-]{1,200}|\b[\w-]{1,80}\.(?:md|mdx|js|mjs|cjs|ts|tsx|jsx|json|jsonl|ya?ml|vue|py|sh|txt|toml|lock|css|html)\b|\bv?\d{1,6}(?:\.\d{1,6}){1,3}\b|\b[A-Z][A-Z0-9]{0,5}-\d{1,6}\b|--?[a-z][\w-]{0,60}|\b\d{2,12}\b/g;
// A match cut by a length cap (the next char would continue the token) is dropped: it is not an exact literal.
export function literalsOf(text) {
  const t = String(text ?? ''); const out = new Set();
  for (const m of t.matchAll(LITERAL)) {
    const rest = t.slice(m.index + m[0].length, m.index + m[0].length + 2); // a sentence-ending '.' does not continue a token
    if (m[0].startsWith('`')) { out.add(m[0]); continue; }
    if (/^["“]/.test(m[0])) { out.add(m[0].slice(1, -1)); continue; } // the quoted text itself must survive verbatim
    const lit = m[0].replace(/\.+$/, ''); // a sentence-final '.' is punctuation, not part of the path/version
    if (lit && (lit !== m[0] || !/^(?:[\w/-]|\.[\w/])/.test(rest))) out.add(lit);
  }
  return [...out];
}
// Heading alignment: weighted LCS over headings. Headings may pair only with the same level + label; a pair whose
// sections carry the same item-label sequence weighs 2, otherwise 1. So an added/dropped English heading (a title,
// a translator note) does not shift later sections. -> {map: Map(srcSec -> enSec), heads: Map(srcHead -> enHead)}
function alignSections(src, en) {
  const items = (arr) => { const by = new Map(); for (const b of arr) if (b.label && !b.head) by.set(b.sec, `${by.get(b.sec) || ''},${b.label}`); return by; };
  const is = items(src); const ie = items(en);
  const hs = src.filter((b) => b.head); const he = en.filter((b) => b.head);
  const n = hs.length; const m = he.length; const map = new Map(); const heads = new Map();
  if (!n || !m) { map.set(0, 0); return { map, heads }; }
  if (n * m > 4e6) { // huge masters: linear greedy forward match by signature (look-ahead 50) instead of the DP
    map.set(0, 0);
    for (let i = 0, j = 0; i < n && j < m; i += 1) {
      let k = j; while (k < m && k - j < 50 && he[k].head !== hs[i].head) k += 1;
      if (k < m && he[k].head === hs[i].head) { map.set(hs[i].sec, he[k].sec); heads.set(hs[i], he[k]); j = k + 1; }
    }
    return { map, heads };
  }
  // literal overlap breaks ties between sections that look alike by level + item labels
  const lits = (arr) => { const by = new Map(); for (const b of arr) { if (!by.has(b.sec)) by.set(b.sec, new Set()); for (const l of literalsOf(b.text)) by.get(b.sec).add(l.replace(/^`|`$/g, '')); } return by; };
  const ls = lits(src); const le = lits(en);
  const overlap = (a, b) => { if (!a || !b) return false; for (const x of a) if (b.has(x)) return true; return false; };
  const w = (i, j) => (hs[i].head !== he[j].head ? 0
    : 1 + ((is.get(hs[i].sec) || '') === (ie.get(he[j].sec) || '') ? 1 : 0) + (overlap(ls.get(hs[i].sec), le.get(he[j].sec)) ? 1 : 0));
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) {
    const k = w(i, j); L[i][j] = Math.max(L[i + 1][j], L[i][j + 1], k ? L[i + 1][j + 1] + k : 0);
  }
  for (let i = 0, j = 0; i < n && j < m;) {
    const k = w(i, j);
    if (k && L[i][j] === L[i + 1][j + 1] + k) { map.set(hs[i].sec, he[j].sec); heads.set(hs[i], he[j]); i += 1; j += 1; } else if (L[i + 1][j] >= L[i][j + 1]) i += 1; else j += 1;
  }
  // the preamble (before any heading) pairs only when its item sequence matches or both texts start with a heading
  if (is.has(0)) map.set(0, 0); // a source preamble with items pairs with the English preamble
  // a section whose heading found no partner (dropped/renamed in English) pairs with an unclaimed English section in
  // the same gap between aligned anchors, but only when both carry the same non-empty item-label sequence
  const srcSecs = [0, ...hs.map((b) => b.sec)]; const enSecs = [0, ...he.map((b) => b.sec)];
  const claimed = new Set(map.values()); let lo = 0;
  for (const ss of srcSecs) {
    if (map.has(ss)) { lo = Math.max(lo, map.get(ss)); continue; }
    const seq = is.get(ss); if (!seq) continue;
    const nextMapped = srcSecs.find((x) => x > ss && map.has(x)); const hi = nextMapped == null ? Infinity : map.get(nextMapped);
    const hit = enSecs.find((es) => es >= lo && es < hi && !claimed.has(es) && ie.get(es) === seq);
    if (hit != null) { map.set(ss, hit); claimed.add(hit); lo = hit; }
  }
  return { map, heads };
}
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Force markers (V5-20 semantic fidelity): a source block that carries a negation, a mandatory marker, a condition or an
// optional/example marker must keep the same force in its English block. Deterministic word lists (VI + EN); a force
// present in the source but absent from the paired English is reported in `forceLost` (the English may add force).
const FORCE = {
  negation: [/(?<!\p{L})(?:không|đừng|chớ|cấm|chưa|never|not|no|don'?t|without|nothing|none)(?!\p{L})/iu],
  mandatory: [/(?<!\p{L})(?:phải|bắt buộc|cần|luôn|must|always|required?|shall|mandatory|need to|needs to)(?!\p{L})/iu],
  condition: [/(?<!\p{L})(?:nếu|trừ khi|chỉ khi|khi|if|unless|when|whenever|only when|only if|in case)(?!\p{L})/iu],
  optional: [/(?<!\p{L})(?:có thể|nên|tùy chọn|tuỳ chọn|ví dụ|chẳng hạn|may|optional(?:ly)?|should|could|ideally|e\.g\.|for example|for instance|such as)(?!\p{L})/iu],
};
export function forceOf(text) {
  const t = String(text ?? '').replace(/`[^`\n]*`/g, ' '); // a literal code span never carries prose force
  return Object.keys(FORCE).filter((k) => FORCE[k].some((re) => re.test(t)));
}
const hasToken = (hay, lit) => new RegExp(String.raw`(?<![\w.])${esc(lit)}(?![\w]|\.\w)`).test(hay);
export function buildMapping(source, english) {
  const src = blocks(source); const en = blocks(english);
  // char offsets (into the original source string) of each block: from its first line start to its last line end
  const starts = [0]; const ends = [];
  for (const m of String(source ?? '').matchAll(/\r\n?|\n/g)) { ends.push(m.index); starts.push(m.index + m[0].length); }
  ends.push(String(source ?? '').length);
  const spanOf = (b) => ({ start: starts[b.l0 - 1], end: ends[b.l1 - 1] });
  const pair = new Array(src.length).fill(null); const used = new Set();
  const take = (i, b) => { pair[i] = b; used.add(b); };
  // 1) aligned headings, then labels within their aligned section
  const { map: secMap, heads } = alignSections(src, en);
  src.forEach((b, i) => { const h = heads.get(b); if (h) take(i, h); });
  const enScoped = new Map(); for (const b of en) if (b.label && !b.head) { const k = `${b.sec}|${b.label}`; if (!enScoped.has(k)) enScoped.set(k, b); }
  src.forEach((b, i) => {
    if (pair[i] || !b.label || b.head || !secMap.has(b.sec)) return;
    const m = enScoped.get(`${secMap.get(b.sec)}|${b.label}`); if (m && !used.has(m)) take(i, m);
  });
  // 2) labels unique in both texts pair across sections (English added/removed a heading)
  const count = (arr) => { const c = new Map(); for (const b of arr) if (b.label) c.set(b.label, (c.get(b.label) || 0) + 1); return c; };
  const cs = count(src); const ce = count(en); const enFirst = new Map(); for (const b of en) if (b.label && !enFirst.has(b.label)) enFirst.set(b.label, b);
  src.forEach((b, i) => { if (pair[i] || !b.label || cs.get(b.label) !== 1 || ce.get(b.label) !== 1) return; const m = enFirst.get(b.label); if (!used.has(m)) take(i, m); });
  // 3) the rest pair by order between anchors; English blocks whose label the source also uses stay reserved
  const srcLabels = new Set(src.map((b) => b.label).filter(Boolean));
  const nextLimit = new Array(src.length); let lim = en.length;
  for (let i = src.length - 1; i >= 0; i -= 1) { nextLimit[i] = lim; if (pair[i]) lim = pair[i].idx; }
  let enIdx = 0;
  src.forEach((b, i) => {
    if (pair[i]) { enIdx = Math.max(enIdx, pair[i].idx + 1); return; }
    const limit = nextLimit[i];
    while (enIdx < limit && (used.has(en[enIdx]) || (en[enIdx].label && srcLabels.has(en[enIdx].label)))) enIdx += 1;
    if (enIdx < limit) { take(i, en[enIdx]); enIdx += 1; }
  });
  const enAll = String(english ?? '');
  const mapping = src.map((b, i) => {
    const m = pair[i]; const hay = m ? m.text : enAll;
    const missing = literalsOf(b.text).filter((l) => !hasToken(hay, l.replace(/^`|`$/g, '')));
    const enForce = m ? new Set(forceOf(m.text)) : null;
    const forceLost = enForce ? forceOf(b.text).filter((k) => !enForce.has(k)) : [];
    return { label: b.label, src: [b.l0, b.l1], srcSpan: spanOf(b), en: m ? [m.l0, m.l1] : null, missing, forceLost };
  });
  const mapped = mapping.filter((x) => x.en).length;
  return { mapping, coverage: { sourceBlocks: src.length, mapped, unmapped: src.length - mapped, missingLiterals: mapping.reduce((n, x) => n + x.missing.length, 0), forceLost: mapping.reduce((n, x) => n + x.forceLost.length, 0) } };
}

// Budget = 1 call per sha: a second store is refused (the first English representation is reused).
// mapping omitted + source given -> the deterministic buildMapping() result is stored with its coverage.
export function putNormalized({ projectRoot, missionId, sha, english, mapping, source, model = 'unknown', producer = null, binding = null }) {
  try {
    if (!SHA.test(sha)) return { ok: false, reason: 'bad-sha' };
    if (typeof english !== 'string' || !english.trim()) return { ok: false, reason: 'empty' };
    const f = normFile(projectRoot, missionId, sha);
    // A stored result is always complete (temp + link below), so an unreadable slot is corrupt or foreign, never in-flight.
    if (fs.existsSync(f) && !getNormalized(projectRoot, missionId, sha)) fs.rmSync(f, { force: true });
    if (fs.existsSync(f)) return { ok: false, reason: 'budget-exhausted', existing: getNormalized(projectRoot, missionId, sha) };
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const built = !Array.isArray(mapping) && typeof source === 'string' ? buildMapping(source, english) : null;
    const rec = { sourceSha256: sha, english, mapping: Array.isArray(mapping) ? mapping : (built?.mapping || []), ...(built ? { coverage: built.coverage, mappingMethod: 'deterministic-blocks-v1' } : {}), calls: 1, model: String(model), ...(producer ? { producer: String(producer).slice(0, 120) } : {}), ...(binding?.promptId ? { promptId: String(binding.promptId).slice(0, 40), ownerSession: binding.sessionKey ? String(binding.sessionKey).slice(0, 120) : null, ...(Number.isInteger(binding.controllerGeneration) ? { controllerGeneration: binding.controllerGeneration } : {}) } : {}), missionId, ts: Date.now() };
    const tmp = `${f}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(rec));
    try { linkOrCopyExclusive(tmp, f); } finally { try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ } } // atomic + no-clobber
    return { ok: true, record: rec };
  } catch (e) { return { ok: false, reason: e?.code === 'EEXIST' ? 'budget-exhausted' : 'error', ...(e?.code === 'EEXIST' ? { existing: getNormalized(projectRoot, missionId, sha) } : {}) }; }
}

// Reserve-before-invoke: concurrent requesters for the same mission+sha elect ONE producer through a wx intent record
// (owner + ts) written BEFORE `produce()` (the provider/agent-side translation) runs. Others reuse the accepted result or
// wait (bounded poll). A result already on disk (e.g. caller crashed before recording its ack) is reused, never re-invoked.
// An intent without a result stays `pending` until older than staleMs; only then is it taken over (rename election).
// -> {status:'accepted'|'pending'|'refused', record?, reused?, produced?, reason?}
const intentFile = (projectRoot, missionId, sha) => path.join(missionDir(projectRoot, missionId), 'normalized', `${sha}.intent.json`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// link = atomic publish that never overwrites. Volumes without hard links (exFAT/FAT, some network shares) fall back to an
// exclusive create of the same bytes: still no-clobber (EEXIST propagates), only the atomic-visibility guarantee is weaker.
const NO_LINK = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS', 'EINVAL']);
function linkOrCopyExclusive(src, dest) {
  try { fs.linkSync(src, dest); } catch (e) {
    if (!NO_LINK.has(e?.code)) throw e;
    fs.writeFileSync(dest, fs.readFileSync(src), { flag: 'wx' });
  }
}
function readIntent(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }
// A reservation's age comes from its ts; a file just created by a wx writer can be read before its content lands, so an
// unreadable reservation is aged by its mtime (fresh = still pending), never assumed stale.
function intentState(f) {
  const it = readIntent(f);
  if (it && Number.isFinite(Number(it.ts))) return { it, ts: Number(it.ts), key: `t${Number(it.ts)}` };
  try { const m = fs.statSync(f).mtimeMs; return { it, ts: m, key: `m${Math.floor(m)}` }; } catch { return null; }
}
// Stale takeover: exactly one requester per stale generation wins an exclusive takeover lock (wx), then removes the
// reservation only if it is still that generation (moved aside and checked; a newer one is put back with link = no-clobber).
function takeOverStale(f, judged) {
  const lock = `${f}.takeover-${judged.key}`;
  try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); } catch {
    // another requester owns this takeover; a lock left by a requester that died mid-takeover is cleared after 5 s
    try { if (Date.now() - fs.statSync(lock).mtimeMs > 5000) fs.rmSync(lock, { force: true }); } catch { /* gone */ }
    return;
  }
  const aside = `${f}.stale-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  try { fs.renameSync(f, aside); } catch { return; }
  const moved = intentState(aside);
  if (moved && moved.key !== judged.key) { try { linkOrCopyExclusive(aside, f); } catch { /* a newer reservation exists */ } }
  try { fs.rmSync(aside, { force: true }); } catch { /* best effort */ }
}
function clearIntent(f) {
  try { fs.rmSync(f, { force: true }); } catch { /* best effort */ }
  try {
    const dir = path.dirname(f); const base = `${path.basename(f)}.takeover-`;
    for (const n of fs.readdirSync(dir)) if (n.startsWith(base)) fs.rmSync(path.join(dir, n), { force: true });
  } catch { /* best effort */ }
}
// CLI split of requestNormalized for agent-side translation (Claude Code, Codex, omp): `ukit mission normalize --reserve`
// runs the election step only; the agent translates only on `reserved`, then `--file` stores the result and clears it.
// -> {status:'accepted', record} | {status:'reserved'} | {status:'pending', owner, ts} | {status:'refused', reason}
// `binding` ({promptId, sessionKey, controllerGeneration}) is stored on the reservation: the in-flight work stays attributable to
// the operation (prompt) and controller (session lease generation) that started it, also after a controller change.
export function reserveNormalized({ projectRoot, missionId, sha, owner = `pid-${process.pid}`, staleMs = 120000, binding = null }) {
  if (!SHA.test(sha)) return { status: 'refused', reason: 'bad-sha' };
  const f = intentFile(projectRoot, missionId, sha);
  for (let i = 0; i < 3; i += 1) {
    const hit = getNormalized(projectRoot, missionId, sha);
    if (hit) { clearIntent(f); return { status: 'accepted', record: hit }; }
    try {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, JSON.stringify({ owner, ts: Date.now(), missionId, sha, ...(binding ? { binding } : {}) }), { flag: 'wx' });
      return { status: 'reserved' };
    } catch (e) {
      if (e?.code !== 'EEXIST') return { status: 'refused', reason: 'error' };
      const st = intentState(f);
      if (!st) continue; // released meanwhile: re-enter the election
      if (Date.now() - st.ts <= staleMs) return { status: 'pending', owner: st.it?.owner, ts: st.ts, binding: st.it?.binding ?? null };
      takeOverStale(f, st);
    }
  }
  return { status: 'pending' };
}

// The live reservation record (owner, ts, binding) or null: how a producer reads back who and which operation it was elected for.
export const reservationOf = (projectRoot, missionId, sha) => (SHA.test(sha) ? readIntent(intentFile(projectRoot, missionId, sha)) : null);

// ownerPrefix given: only a reservation whose owner starts with it is released (a worker never drops another's election).
// -> {released, owner?}
export function releaseNormalizedIntent({ projectRoot, missionId, sha, ownerPrefix = null }) {
  if (!SHA.test(sha)) return { released: false };
  const f = intentFile(projectRoot, missionId, sha);
  const it = readIntent(f);
  if (ownerPrefix != null && (!it || !String(it.owner ?? '').startsWith(ownerPrefix))) return { released: false, owner: it?.owner ?? null };
  clearIntent(f);
  return { released: Boolean(it), owner: it?.owner ?? null };
}

export async function requestNormalized({ projectRoot, missionId, sha, produce, source, owner = `pid-${process.pid}`, staleMs = 120000, waitMs = 0, pollMs = 25, model }) {
  if (!SHA.test(sha)) return { status: 'refused', reason: 'bad-sha' };
  const deadline = Date.now() + Math.max(0, waitMs);
  const f = intentFile(projectRoot, missionId, sha);
  for (;;) {
    const hit = getNormalized(projectRoot, missionId, sha);
    if (hit) { clearIntent(f); return { status: 'accepted', record: hit, reused: true }; }
    try {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, JSON.stringify({ owner, ts: Date.now(), missionId, sha }), { flag: 'wx' });
    } catch (e) {
      if (e?.code !== 'EEXIST') return { status: 'refused', reason: 'error' };
      const st = intentState(f);
      if (!st) continue; // released meanwhile: re-enter the election
      if (Date.now() - st.ts <= staleMs) { // live reservation: wait, never a blind second call
        if (Date.now() >= deadline) return { status: 'pending', owner: st.it?.owner, ts: st.ts };
        await sleep(pollMs); continue;
      }
      // stale reservation: one winner per stale generation removes it, then everyone re-enters the election
      takeOverStale(f, st);
      continue;
    }
    // reservation held: re-check a result that landed between our read and our reservation
    const late = getNormalized(projectRoot, missionId, sha);
    if (late) { clearIntent(f); return { status: 'accepted', record: late, reused: true }; }
    try {
      const english = await produce();
      const res = putNormalized({ projectRoot, missionId, sha, english, source, model, producer: owner });
      const record = res.ok ? res.record : res.existing;
      if (!record) return { status: 'refused', reason: res.reason };
      return { status: 'accepted', record, produced: res.ok };
    } finally { clearIntent(f); }
  }
}

// V5-20 reconnect/restore: the language path of a mission derived from disk only (binding file, journal records, normalized/
// records, reservation files). No detection is re-run against the current config, so a reconnect or a new session after
// compaction sees the same selection. `prompts` = journal records (listPrompts); system/tool prompts are evidence, never
// normalized. -> {binding:{operating,delivery,bound}, prompts:[{promptId,lang,sha,path:'direct'|'normalized'|'pending'|'required'|'short',
//    calls, ref?}], calls, pending:[promptId]}
export function languageState({ projectRoot, missionId, prompts = [], config } = {}) {
  let bound = null;
  try { bound = JSON.parse(fs.readFileSync(bindFile(projectRoot, missionId), 'utf8')); } catch { /* not bound yet */ }
  const binding = bound ? { operating: bound.operating, delivery: bound.delivery, bound: true } : { ...resolveLanguagePolicy(config), bound: false };
  const out = []; let calls = 0; const counted = new Set(); // a digest is produced once: a replayed prompt reuses its record
  for (const p of prompts) {
    if (!p || (p.origin && p.origin !== 'user')) continue;
    const row = { promptId: p.promptId, lang: p.lang === 'vi' ? 'vi' : 'en', sha: p.textSha256 };
    if (row.lang === 'en') { out.push({ ...row, path: 'direct', calls: 0 }); continue; }
    const rec = getNormalized(projectRoot, missionId, p.textSha256);
    if (rec) {
      const n = Number.isInteger(rec.calls) && rec.calls > 0 ? rec.calls : 1;
      const again = counted.has(p.textSha256); counted.add(p.textSha256);
      if (!again) calls += n;
      out.push({ ...row, path: 'normalized', calls: again ? 0 : n, ref: path.join('normalized', `${p.textSha256}.json`), model: rec.model });
      continue;
    }
    const reserved = SHA.test(String(p.textSha256)) && fs.existsSync(intentFile(projectRoot, missionId, p.textSha256));
    out.push({ ...row, path: reserved ? 'pending' : (p.text != null && !p.truncated && isShortPrompt(p.text) ? 'short' : 'required'), calls: 0 });
  }
  return { binding, prompts: out, calls, pending: out.filter((r) => r.path === 'pending' || r.path === 'required').map((r) => r.promptId) };
}

// One restore line (English, operational). Empty when the mission has no user prompt yet.
export function renderLanguageLine(st, max = 400) {
  if (!st?.prompts?.length) return '';
  const rows = st.prompts.slice(-6).map((r) => `${r.promptId} ${r.lang} ${r.path}${r.path === 'normalized' ? ` (${r.calls} call${r.calls === 1 ? '' : 's'}, ${r.ref})` : ''}`);
  const more = st.prompts.length > 6 ? `; +${st.prompts.length - 6} earlier` : '';
  const t = `LANGUAGE: operating ${st.binding.operating} / delivery ${st.binding.delivery}${st.binding.bound ? ' (bound)' : ''}; normalization calls ${st.calls}; ${rows.join('; ')}${more}${st.pending.length ? `; optional English note not stored for ${st.pending.at(-1)}; read the original` : ''}`;
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

// V5-20 final owner report check (deterministic, advisory; the CLI exits 1 on findings). The report is rendered from current
// proof: it must be in the bound delivery language, carry the three sections, keep exact literals the caller requires
// (commands, paths, package ids), never claim an npm release that no verified release record backs, and never report a
// requirement count that differs from the closure ledger.
//   checkOwnerReport({reply, delivery='vi', requiredLiterals=[], closure?, releases?}) -> {ok, findings:[{code, detail}]}
const SECTIONS_VI = ['Đã làm', 'Đã kiểm chứng', 'Cần làm thêm'];
const RELEASE_CLAIM = /(?:đã|vừa)\s+(?:publish|phát hành|xuất bản|đẩy)[^\n]{0,40}\bnpm\b|\bnpm\b[^\n]{0,40}(?:đã|vừa)\s+(?:publish|phát hành|lên)|\bpublished\b[^\n]{0,30}\bnpm\b|@ngockhoale\/ukit@\d+\.\d+\.\d+/iu;
// A routine command (test, build, install, lint, ukit, reading git) is the agent's own step. Reported as `routine-handed-back`
// when the owner is asked to run one; a login, an approval, a restart, a report of what ran and optional usage are not.
const ROUTINE = String.raw`(?:cd \S+ *&& *)?(?:\w+=\S+ +)*(?:(?:npx|yarn|pnpm|bunx|npm exec) +)?(?:(?:npm|yarn|pnpm|bun)(?: run)? +(?:tests?|build|install|i|ci|lint|check|typecheck|format|verify)(?![\w-])|node +--test(?![\w-])|(?:pytest|vitest|jest|tsc|eslint)(?![\w-])|(?:cargo|go|make) +(?:tests?|build|check|lint|vet|install)(?![\w-])|ukit +(?:install|update|doctor|status|diff|memory|mission)(?![\w-])|git +(?:status|diff|log|show|fetch|branch)(?![\w-]))`;
const HAND_BACK = [
  String.raw`(?:please|kindly)\s+(?:re-?)?run|(?:could|can|would|will) you\s+(?:please\s+)?(?:re-?)?run|you(?:'ll)?\s+(?:(?:still|just|also|now)\s+)?(?:need to|have to|should|must)\s+(?:re-?)?run`,
  String.raw`(?:vui lòng|hãy|nhờ|phiền|(?:bạn|anh|chị|em)\s+(?:(?:chỉ|vẫn|còn)\s+)?(?:cần|phải|hãy|giúp|thử))(?:\s+(?:bạn|anh|chị|giúp|cần|phải|thử|mở terminal(?: và| rồi)?))*\s+(?:chạy|gõ)|(?:chạy|gõ)\s+(?:giúp|hộ|giùm)`,
  String.raw`(?:WAITING ON YOU:?|cần làm thêm:?|remaining:?)[\s*#:-]*(?:(?:re-?)?run|chạy|gõ)`,
].map((ask) => new RegExp(String.raw`(?<![\p{L}])(?:${ask})(?![\p{L}])(?<gap>[^.!?;\n\x60]{0,40}?:?\s*(?:\x60{3}\w*\n\s*|\x60)?)(?<cmd>${ROUTINE})(?<after>[^.!?;\n]{0,80})`, 'giu'));
const RUN_THEN_SEND = new RegExp(String.raw`(?<![\p{L}])(?:run|chạy)\s+\x60?(?<cmd>${ROUTINE})(?<after>[^.!?;\n]{0,40}(?:and|then|rồi|và)\s+(?:send|paste|share|tell|gửi|dán|báo)[^.!?;\n]{0,40})`, 'giu');
const NOT_ASKED = /(?<![\p{L}])(?:đã|vừa|không cần|đừng|không phải|no need|not|never|don['’]t|nếu (?:bạn |anh |chị )?(?:muốn|cần|thích)|khi (?:nào )?(?:bạn |anh |chị )?(?:muốn|cần)|if you (?:want|like|wish|prefer|ever)|whenever|optional(?:ly)?|tuỳ chọn|cách dùng|usage|I|we)(?![\p{L}])[^.!?;,\n]*$/iu;
const ELSEWHERE = /(?<![\p{L}])(?:if you (?:want|like|wish|prefer)|nếu (?:bạn |anh |chị )?(?:muốn|cần)|on (?:your|the) (?:other|production|server|phone|laptop|windows)|in production|máy khác|máy chủ|server)(?![\p{L}])/iu;
// Words quoted from a document are not the agent's own ask, and `ukit update` is how the owner's other projects get a new version.
const QUOTED = /^(?:[^"“”]*(?:"[^"]*"|“[^”]*”))*[^"“”]*["“][^"“”]*$/u;
const NEW_VERSION = /^\W*(?:để|to)\s+(?:(?:có|nhận|lấy|lên|cập nhật|get|receive|move to|upgrade to)\s+)(?:\S+\s+){0,3}(?:bản|phiên bản|version|v?\d+\.\d+)/iu;
function routineHandedBack(text) {
  const found = new Set();
  for (const re of [...HAND_BACK, RUN_THEN_SEND]) for (const m of text.matchAll(re)) {
    const line = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index);
    if (NOT_ASKED.test(line) || /(?:if you want|nếu (?:bạn |anh |chị )?(?:muốn|cần)|if you'd like)[^.!?;\n]*$/iu.test(line) || QUOTED.test(line) || (/^ukit +update$/i.test(m.groups.cmd.trim()) && NEW_VERSION.test(m.groups.after)) || ELSEWHERE.test(`${m.groups.gap ?? ''} ${m.groups.after}`)) continue;
    found.add(m.groups.cmd.replace(/\s+/g, ' ').trim());
  }
  return [...found];
}
const NEG_CLAIM = /(?:chưa|không|not|never)\s+(?:được\s+)?(?:publish|phát hành|xuất bản|đẩy|published)/iu;
export function checkOwnerReport({ reply, delivery = 'vi', requiredLiterals = [], closure = null, releases = null } = {}) {
  const text = String(reply ?? '').normalize('NFC');
  const findings = [];
  const prose = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  if (!prose.trim()) return { ok: false, findings: [{ code: 'empty-report', detail: 'no report text' }] };
  const lang = detectLanguage(prose).lang;
  if (delivery === 'vi' && lang !== 'vi') findings.push({ code: 'wrong-language', detail: `report is ${lang}, delivery is vi` });
  if (delivery === 'vi') {
    const low = text.toLowerCase();
    const absent = SECTIONS_VI.filter((h) => !low.includes(h.toLowerCase()));
    if (absent.length) findings.push({ code: 'missing-section', detail: absent.join(', ') });
    if (/còn dở/i.test(text)) findings.push({ code: 'forbidden-label', detail: 'Còn dở' });
  }
  for (const lit of requiredLiterals.map(String).filter(Boolean)) if (!text.includes(lit)) findings.push({ code: 'literal-altered', detail: lit });
  for (const cmd of routineHandedBack(text)) findings.push({ code: 'routine-handed-back', detail: `run it yourself and report the result: ${cmd}` });
  if (RELEASE_CLAIM.test(text) && !NEG_CLAIM.test(text) && Array.isArray(releases) && !releases.some((r) => r?.verifiedRef)) {
    findings.push({ code: 'unobserved-release-claim', detail: 'report claims an npm release but no post-publish verified release is recorded' });
  }
  if (closure?.requirements) {
    const { satisfied, total } = closure.requirements;
    for (const m of text.matchAll(/\b(\d{1,5})\s*\/\s*(\d{1,5})\s+(?:yêu cầu|requirement)/giu)) {
      if (Number(m[1]) !== satisfied || Number(m[2]) !== total) findings.push({ code: 'count-mismatch', detail: `report ${m[1]}/${m[2]}, ledger ${satisfied}/${total}` });
    }
    if (closure.verdict !== 'closable') {
      // the remaining-items heading follows the bound delivery language (an English report says "Remaining").
      // everything after the first heading: a sentence repeating the heading ("không có việc gì cần làm thêm") stays in.
      const head = text.match(delivery === 'vi' ? /cần làm thêm/i : /cần làm thêm|\bremaining\b/i);
      const rest = head ? text.slice(head.index + head[0].length) : '';
      // V5-09/V5-10: a sentence claiming nothing remains hides open items just like an empty section.
      const nothingLeft = /không (?:có|còn) (?:việc|gì|mục|yêu cầu)[^\n]{0,40}(?:làm thêm|cần làm|còn lại|mở)|mọi yêu cầu đã (?:đạt|xong|hoàn thành)|tất cả (?:yêu cầu )?đã (?:đạt|xong|hoàn thành)|nothing (?:left|remains|outstanding)/iu;
      if (!rest.replace(/[\s:\-–—*#.]/g, '').length || /^\W*(?:không|không có|none|n\/a)\W*$/iu.test(rest.trim()) || nothingLeft.test(rest)) {
        findings.push({ code: 'open-items-hidden', detail: `ledger is ${closure.status}; ${closure.items?.length || 0} item(s) must stay under ${delivery === 'vi' ? 'Cần làm thêm' : 'Remaining'}` });
      }
    }
  }
  return { ok: findings.length === 0, findings };
}

const FINAL = 'Final report to owner: Vietnamese, sections Đã làm / Đã kiểm chứng / Cần làm thêm (never use the label "Còn dở"); Cần làm thêm holds only owner-only inputs, product decisions or irreversible steps — anything you could do safely yourself, do before replying. An ask only to run, check, explain or report something changes no file: put what you find in the report. Never hand back a step you can run, read or check yourself (asking the owner to run a command or send you its output), and never stop after one sub-step while the ask still has safe steps left. If what was asked already works, run it, show how to use it and change no code. A decision only the owner can make: ask one plain question - what each choice leads to, your recommendation and why - with no word to type back and no internal id (R-1, AC-2). A detail the prompt leaves out but the code, docs or conventions imply: pick the sensible default, state it in one line and finish the task.';

// G22 short-prompt lane: a short one-task Vietnamese prompt (the laptop flow: many short consecutive prompts) is read
// directly — the normalize round-trip only pays off for long masters whose tail requirements must survive compaction.
export const SHORT_PROMPT_MAX_CHARS = 500;
export function isShortPrompt(text) {
  const t = String(text ?? '').trim();
  return t.length > 0 && t.length <= SHORT_PROMPT_MAX_CHARS && t.split(/\r?\n/).filter((l) => l.trim()).length <= 3;
}

// Short English instruction injected through the capture additionalContext path.
export function languageInstruction({ lang, cached, promptId, delivery = 'vi', short = false }) {
  // Owner direction (2026-12-11): Vietnamese in, Vietnamese out, English inside — but NEVER translate the
  // ask first. A translated working copy loses project terms and the prompt's context, so the original
  // is always read directly as the source of truth; `cached`/`short` are kept for callers, not used.
  void short;
  const parts = [];
  if (lang === 'vi') {
    parts.push(`Owner prompt ${promptId} is Vietnamese: read the original directly — it is the source of truth for every requirement, term and name (do not translate or rewrite the ask first); think, plan, code and brief workers in English; code comments and test names are English too, unless the owner asks for another language or the file already uses one; complete it this turn.`);
    if (cached) parts.push(`An earlier English note for ${promptId} exists (ukit mission recall ${promptId}); use it only next to the original, never instead of it.`);
  }
  if (delivery === 'vi') parts.push(FINAL);
  return parts.join(' ');
}
