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

// Deterministic source -> English mapping (no LLM). Blocks are split on blank lines / headings / numbered items; a block
// keeps its label ("001", "## 01", "1)", "V5-01") when it has one. Labelled blocks pair by label, the rest pair by order
// within the gaps between labels. Each source block lists the exact literals (backticked code, paths, versions, ids,
// numbers) that its English block lost. -> {mapping:[{label,src:[l0,l1],en:[l0,l1]|null,missing:[]}], coverage}
const LABEL = /^\s*(?:(#{1,6})\s*)?((?:\d{1,4}|[A-Z]{1,4}-?\d{1,4}|[A-Z]\d{1,3})[.)]|[A-Z]{1,4}-\d{1,4}\b)/;
function blocks(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = []; let cur = null; let fence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const blank = !line.trim();
    const lm = !fence && !blank ? line.match(LABEL) : null;
    const heading = !fence && /^\s*#{1,6}\s/.test(line);
    if (blank && !fence) { cur = null; return; }
    if (!cur || lm || heading) { cur = { label: lm ? `${lm[1] || ''}${lm[2].replace(/[.)]$/, '')}` : null, l0: i + 1, l1: i + 1, text: [] }; out.push(cur); }
    cur.l1 = i + 1; cur.text.push(line);
  });
  return out.map((b) => ({ ...b, text: b.text.join('\n') }));
}
const LITERAL = /`[^`\n]+`|(?:\.{0,2}\/)?[\w.-]+\/[\w./-]+|\bv?\d+\.\d+(?:\.\d+)*\b|\b[A-Z][A-Z0-9]{0,5}-\d+\b|--?[a-z][\w-]+|\b\d{2,}\b/g;
export function literalsOf(text) { return [...new Set(String(text ?? '').match(LITERAL) || [])]; }
export function buildMapping(source, english) {
  const src = blocks(source); const en = blocks(english);
  const enByLabel = new Map(); for (const b of en) if (b.label && !enByLabel.has(b.label)) enByLabel.set(b.label, b);
  const used = new Set(); const mapping = [];
  // first pass: labels
  const pair = src.map((b) => { const m = b.label ? enByLabel.get(b.label) : null; if (m && !used.has(m)) { used.add(m); return m; } return null; });
  // second pass: unlabelled source blocks pair in order with unused English blocks between the neighbouring anchors
  let enIdx = 0;
  src.forEach((b, i) => {
    if (pair[i]) { enIdx = en.indexOf(pair[i]) + 1; return; }
    const nextAnchor = pair.slice(i + 1).find(Boolean); const limit = nextAnchor ? en.indexOf(nextAnchor) : en.length;
    while (enIdx < limit && (used.has(en[enIdx]) || (en[enIdx].label && enByLabel.get(en[enIdx].label) === en[enIdx] && src.some((s) => s.label === en[enIdx].label)))) enIdx += 1;
    if (enIdx < limit) { pair[i] = en[enIdx]; used.add(en[enIdx]); enIdx += 1; }
  });
  const enAll = String(english ?? '');
  src.forEach((b, i) => {
    const m = pair[i];
    const hay = m ? m.text : enAll;
    const missing = literalsOf(b.text).filter((l) => !hay.includes(l.replace(/^`|`$/g, '')) && !enAll.includes(l.replace(/^`|`$/g, '')));
    mapping.push({ label: b.label, src: [b.l0, b.l1], en: m ? [m.l0, m.l1] : null, missing });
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
