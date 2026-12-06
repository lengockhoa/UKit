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
    fs.writeFileSync(f, JSON.stringify(b), { flag: 'wx' });
    return b;
  } catch { return resolveLanguagePolicy(config); }
}

const normFile = (projectRoot, missionId, sha) => path.join(missionDir(projectRoot, missionId), 'normalized', `${sha}.json`);
const SHA = /^[a-f0-9]{64}$/;

export function getNormalized(projectRoot, missionId, sha) {
  try { return SHA.test(sha) ? JSON.parse(fs.readFileSync(normFile(projectRoot, missionId, sha), 'utf8')) : null; } catch { return null; }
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
      cur = { label: hm ? `${hm[1]}${hm[2]}` : (im ? im[1] : null), sec, l0: i + 1, l1: i + 1, text: [] };
      out.push(cur);
    }
    cur.l1 = i + 1; cur.text.push(line);
  });
  return out.map((b, idx) => ({ ...b, idx, text: b.text.join('\n') }));
}
// Every repetition is bounded so a long token without spaces stays linear.
const LITERAL = /`[^`\n]{1,200}`|(?:\.{0,2}\/)?[\w.-]{1,120}\/[\w./-]{1,200}|\bv?\d{1,6}(?:\.\d{1,6}){1,3}\b|\b[A-Z][A-Z0-9]{0,5}-\d{1,6}\b|--?[a-z][\w-]{0,60}|\b\d{2,12}\b/g;
export function literalsOf(text) { return [...new Set(String(text ?? '').match(LITERAL) || [])]; }
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasToken = (hay, lit) => new RegExp(String.raw`(?<![\w.])${esc(lit)}(?![\w]|\.\w)`).test(hay);
export function buildMapping(source, english) {
  const src = blocks(source); const en = blocks(english);
  const pair = new Array(src.length).fill(null); const used = new Set();
  const take = (i, b) => { pair[i] = b; used.add(b); };
  // 1) labels within their section
  const enScoped = new Map(); for (const b of en) if (b.label) { const k = `${b.sec}|${b.label}`; if (!enScoped.has(k)) enScoped.set(k, b); }
  src.forEach((b, i) => { if (!b.label) return; const m = enScoped.get(`${b.sec}|${b.label}`); if (m && !used.has(m)) take(i, m); });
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
    return { label: b.label, src: [b.l0, b.l1], en: m ? [m.l0, m.l1] : null, missing };
  });
  const mapped = mapping.filter((x) => x.en).length;
  return { mapping, coverage: { sourceBlocks: src.length, mapped, unmapped: src.length - mapped, missingLiterals: mapping.reduce((n, x) => n + x.missing.length, 0) } };
}

// Budget = 1 call per sha: a second store is refused (the first English representation is reused).
// mapping omitted + source given -> the deterministic buildMapping() result is stored with its coverage.
export function putNormalized({ projectRoot, missionId, sha, english, mapping, source, model = 'unknown' }) {
  try {
    if (!SHA.test(sha)) return { ok: false, reason: 'bad-sha' };
    if (typeof english !== 'string' || !english.trim()) return { ok: false, reason: 'empty' };
    const f = normFile(projectRoot, missionId, sha);
    if (fs.existsSync(f)) return { ok: false, reason: 'budget-exhausted', existing: getNormalized(projectRoot, missionId, sha) };
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const built = !Array.isArray(mapping) && typeof source === 'string' ? buildMapping(source, english) : null;
    const rec = { sourceSha256: sha, english, mapping: Array.isArray(mapping) ? mapping : (built?.mapping || []), ...(built ? { coverage: built.coverage, mappingMethod: 'deterministic-blocks-v1' } : {}), calls: 1, model: String(model), ts: Date.now() };
    fs.writeFileSync(f, JSON.stringify(rec), { flag: 'wx' });
    return { ok: true, record: rec };
  } catch (e) { return { ok: false, reason: e?.code === 'EEXIST' ? 'budget-exhausted' : 'error' }; }
}

const FINAL = 'Final report to owner: Vietnamese, sections Đã làm / Đã kiểm chứng / Còn dở.';

// Short English instruction injected through the capture additionalContext path.
export function languageInstruction({ lang, cached, promptId, delivery = 'vi' }) {
  const parts = [];
  if (lang === 'vi' && !cached) parts.push(`Owner prompt ${promptId} is Vietnamese: produce its English working representation once, store it with \`ukit mission normalize --prompt ${promptId} --file <english.md>\`, then operate in English.`);
  else if (lang === 'vi') parts.push(`Owner prompt ${promptId} is Vietnamese: use its cached English representation (ukit mission recall ${promptId} / normalized/) and operate in English.`);
  if (delivery === 'vi') parts.push(FINAL);
  return parts.join(' ');
}
