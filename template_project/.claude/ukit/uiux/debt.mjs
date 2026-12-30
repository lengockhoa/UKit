// debt.mjs — evidence-backed UI debt scan. Static evidence only; advisory (never deletes or edits anything).
import fs from 'node:fs';
import path from 'node:path';
import { buildInventory, findDuplicates } from './inventory.mjs';

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.nuxt', '.output', '.svelte-kit', 'coverage', 'vendor', '.ukit', '.claude', '.omp', '.codex', '.cache', '.turbo', 'target', 'Pods']);
export const MAX_DEBT_FILES = 400; const MAX_READ = 65536;
const UI_RE = /\.(vue|svelte|tsx|jsx|astro|css|scss|sass|less|html)$/;
const STYLE_RE = /\.(css|scss|sass|less)$/;
export const FILE_RULES = ['raw-color', 'arbitrary-tailwind', 'important', 'deep-selector', 'inline-static-style'];
const NOTE = 'static evidence — confirm before deleting; never delete CSS from one coverage run';
const INTERPRET = {
  'raw-color': `Exceptions: dynamic chart data, user-chosen colours, brand art in one-off illustrations, third-party library conventions. Prefer semantic tokens. ${NOTE}.`,
  'arbitrary-tailwind': `Exceptions: one-off art direction, calc-based layout, values with no token equivalent. ${NOTE}.`,
  'magic-number': `Exceptions: library conventions, hairlines, values derived from calc. Repeats suggest a missing spacing/size token. ${NOTE}.`,
  important: `Exceptions: utility classes, vendor overrides, print/reduced-motion rules. ${NOTE}.`,
  'deep-selector': `Exceptions: third-party markup you cannot change, generated content. Deep nesting couples CSS to DOM. ${NOTE}.`,
  'inline-static-style': `Exceptions: values from user data/props, computed positions, dynamic chart sizing, email templates. ${NOTE}.`,
  'type-scale-drift': `Exceptions: fluid clamp()/calc values, third-party widgets. Many distinct sizes suggest a missing type scale. ${NOTE}.`,
  'radius-drift': `Exceptions: pill (9999px/50%) intent, art direction. ${NOTE}.`,
  'shadow-drift': `Exceptions: focus rings, charts, library defaults. ${NOTE}.`,
  'z-index-drift': `Exceptions: third-party overlays that require specific layers. Prefer a named layer scale. ${NOTE}.`,
  'control-height-drift': `Exceptions: intentionally dense/compact variants. ${NOTE}.`,
  'duplicate-component': `Exceptions: intentionally forked variants (admin vs public). Compare behaviour before merging. ${NOTE}.`,
  'unused-class': `Exceptions: classes toggled by third-party libraries, classes built from data/CMS content, classes referenced only from other repos or server templates. Static name match only. ${NOTE}.`,
  'competing-css': `Exceptions: staged migration with a documented end date or scoped isolation. ${NOTE}.`,
};
const isTokenFile = (f, ctx) => (ctx?.tokenFiles ?? []).includes(f) || /(^|\/)(tailwind\.config\.[a-z]+|uno\.config\.[a-z]+|(design-)?tokens?\.[a-z]+|[^/]*\.tokens\.[a-z]+|theme\.[a-z]+|variables\.[a-z]+|_variables\.[a-z]+)$/i.test(f);
// Whole words of the file name (kebab/camel case), so Typography or Paragraph is not taken for a graph.
const isVizOrSvg = (f) => /\.svg$/i.test(f) || path.posix.basename(f).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^a-zA-Z0-9]+/).some((w) => /^(chart\w*|\w*charts?|(?!(?:para|typo|photo|mono|auto|bio|tele|litho|epi)graph)\w*graphs?|\w*plots?|plotly|graphviz|\w*viz)$/i.test(w));
const isVendorOrUtility = (f) => /(^|\/)(vendor|vendors|third[-_]?party|utilities|utility|utils?)(\/|\.)|(utilities|utility|overrides?|vendor)\.[a-z]+$/i.test(f);
const readBounded = (f) => { try { const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(MAX_READ); const n = fs.readSync(fd, b, 0, MAX_READ, 0); fs.closeSync(fd); return b.toString('utf8', 0, n); } catch { return null; } };
const lineOf = (src, idx) => { let n = 1; for (let i = 0; i < idx; i++) if (src.charCodeAt(i) === 10) n++; return n; };

/** Blank out `:root{}`/theme/dark blocks so declarations there are not counted as raw usage (keeps offsets). */
function maskTokenBlocks(src) {
  return src.replace(/(?::root(?![\w-])|\.dark(?![\w-])|\[data-(?:bs-)?theme[^\]]*\]|@theme[^{]*|html\.dark(?![\w-]))[^{}]*\{[^{}]*\}/g, (m) => m.replace(/[^\n]/g, ' '));
}
const maskComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));

/** Only the text inside <style> blocks, everything else reduced to its line breaks: line numbers stay true, offsets do not. */
function styleOnly(src) {
  let out = ''; let last = 0;
  const blank = (s) => s.replace(/[^\n]+/g, '');
  for (const m of src.matchAll(/(<style[^>]*>)([\s\S]*?)<\/style>/g)) { const at = m.index + m[1].length; out += blank(src.slice(last, at)) + m[2]; last = at + m[2].length; }
  return out + blank(src.slice(last));
}

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(\s*[\d.]/g;

export function scanFile(rel, src, ctx = {}, rules = null) {
  const on = (r) => !rules || rules.includes(r); const f = [];
  const style = STYLE_RE.test(rel); const tokenFile = isTokenFile(rel, ctx);
  const body = maskTokenBlocks(maskComments(src));
  if (on('raw-color') && !tokenFile && !isVizOrSvg(rel)) {
    // skip colours in comments-masked/ token blocks; in markup/script also skip &#123; entities & url anchors
    for (const m of body.matchAll(COLOR_RE)) {
      if (/^#/.test(m[0]) && !style && /[&\w]#$/.test(body.slice(Math.max(0, m.index - 1), m.index + 1))) continue;
      if (/^#/.test(m[0]) && !style && /href=["']?$/.test(body.slice(Math.max(0, m.index - 8), m.index))) continue;
      f.push({ rule: 'raw-color', file: rel, line: lineOf(src, m.index), detail: m[0] });
    }
  }
  if (on('arbitrary-tailwind') && !style) for (const m of src.matchAll(/(?<![\w-])(?:[a-z0-9:-]+:)?-?[a-z]+(?:-[a-z]+)*-\[(?:[\d.]+(?:px|rem|em|vh|vw)|#[0-9a-fA-F]{3,8}|[^\]]*(?:px|#[0-9a-fA-F]{3,8})[^\]]*)\]/g)) f.push({ rule: 'arbitrary-tailwind', file: rel, line: lineOf(src, m.index), detail: m[0] });
  if (on('important') && !isVendorOrUtility(rel)) for (const m of body.matchAll(/!important/g)) { if (!style && !/<style|style=/.test(src)) continue; f.push({ rule: 'important', file: rel, line: lineOf(src, m.index), detail: '!important' }); }
  if (on('deep-selector')) {
    const css = style ? body : styleOnly(body);
    for (const m of css.matchAll(/(^|[}{;])\s*([^\s{}@;/][^{};]*)\{/g)) {
      let at = m.index + m[0].length - m[2].length - 1;
      for (const sel of m[2].split(',')) {
        const start = at + sel.search(/\S|$/); at += sel.length + 1;
        const compounds = sel.trim().replace(/\s*[>+~]\s*/g, ' ').split(/\s+/).filter((x) => x && !/^(&|:{1,2}(where|is|not|has)\()/.test(x));
        if (compounds.length > 3 && /[.#\w[]/.test(sel)) f.push({ rule: 'deep-selector', file: rel, line: lineOf(css, start), detail: sel.trim().slice(0, 80) });
      }
    }
  }
  if (on('inline-static-style') && !style) {
    for (const m of src.matchAll(/\sstyle="([^"{}]*)"/g)) if (m[1].trim() && !/\{\{|\$\{|<%/.test(m[1]) && /:\s*[^;]+/.test(m[1])) f.push({ rule: 'inline-static-style', file: rel, line: lineOf(src, m.index), detail: m[1].trim().slice(0, 60) });
    for (const m of src.matchAll(/style=\{\{([^{}]*)\}\}/g)) {
      const vals = m[1].split(',').map((x) => x.split(':').slice(1).join(':').trim()).filter(Boolean);
      if (vals.length && vals.every((v) => /^(['"`][^$'"`]*['"`]|-?[\d.]+)$/.test(v))) f.push({ rule: 'inline-static-style', file: rel, line: lineOf(src, m.index), detail: m[1].trim().slice(0, 60) });
    }
  }
  return f;
}

const USAGE_RE = /\.(html|vue|svelte|astro|jsx|tsx|js|ts|mjs|cjs)$/;
const MAX_UNUSED = 30; const USAGE_FILE_LIMIT = MAX_DEBT_FILES;
const stripStyles = (src) => src.replace(/<style[\s\S]*?<\/style>/g, (m) => m.replace(/[^\n]/g, ' '));
/** Class selectors defined in a stylesheet (or <style> blocks): [{name, line}]. Pseudo parts, attributes, strings ignored. */
function definedClasses(rel, src) {
  const style = STYLE_RE.test(rel); const out = [];
  const blocks = style ? [{ css: src, off: 0 }] : [...src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => ({ css: m[1], off: m.index + m[0].indexOf(m[1]) }));
  for (const { css: raw, off } of blocks) {
    const css = maskComments(raw);
    for (const m of css.matchAll(/(^|[}{;])\s*([^{}@;][^{};]*)\{/g)) {
      const start = m.index + m[0].length - m[2].length - 1;
      const sel = m[2].replace(/\[[^\]]*\]|"[^"]*"|'[^']*'/g, (x) => ' '.repeat(x.length)).replace(/:{1,2}[\w-]+\([^)]*\)/g, (x) => x.replace(/\.[\w-]+/g, (y) => ' '.repeat(y.length)));
      for (const c of sel.matchAll(/\.(-?[_a-zA-Z][\w-]*)(?![\w\\-])/g)) { if (/\\/.test(sel[c.index - 1] ?? '')) continue; out.push({ name: c[1], line: lineOf(src, off + start + c.index) }); }
    }
  }
  return out;
}
/** Names used anywhere in the project: exact tokens in markup/script, @extend/composes targets, dynamic prefixes. */
function collectUsage(root) {
  const r = listUi(root, USAGE_FILE_LIMIT, USAGE_RE); const tokens = new Set(); const prefixes = new Set(); let partial = 0;
  const addPrefix = (x) => { if (x && x.length >= 2) prefixes.add(x); };
  for (const rel of r.files) {
    const src = readBounded(path.join(root, rel)); if (src == null) continue;
    try { if (fs.statSync(path.join(root, rel)).size > MAX_READ) partial++; } catch { /* ignore */ }
    for (const t of stripStyles(src).match(/[\w-]+/g) ?? []) tokens.add(t);
    for (const m of src.matchAll(/([\w-]+)(?:\$\{|\{\{|<%)/g)) addPrefix(m[1]);
    for (const m of src.matchAll(/['"`]([\w-]*)['"`]\s*\+/g)) addPrefix(m[1]);
  }
  const sheets = listUi(root, USAGE_FILE_LIMIT, /\.(css|scss|sass|less|vue|svelte|astro|html)$/);
  for (const rel of sheets.files) {
    const src = readBounded(path.join(root, rel)); if (src == null || !/@extend|composes/.test(src)) continue;
    for (const m of maskComments(src).matchAll(/(?:@extend\s+([^;}\n]+)|composes\s*:\s*([^;}\n]+))/g)) for (const t of (m[1] ?? m[2]).match(/[\w-]+/g) ?? []) tokens.add(t);
  }
  return { tokens, prefixes, truncated: r.truncated || sheets.truncated, partial, files: r.files.length };
}
function unusedClassFindings(root, defs, ctx) {
  const wanted = defs.filter((d) => !isTokenFile(d.file, ctx) && !isVendorOrUtility(d.file));
  if (!wanted.length) return { findings: [], skipped: false };
  const u = collectUsage(root);
  if (u.truncated) return { findings: [], skipped: true }; // incomplete usage view would give false positives
  const seen = new Set(); const hits = [];
  for (const d of wanted) {
    const key = `${d.file}\0${d.name}`; if (seen.has(key)) continue; seen.add(key);
    if (u.tokens.has(d.name) || [...u.prefixes].some((p) => d.name.startsWith(p) && d.name.length > p.length)) continue;
    hits.push({ rule: 'unused-class', file: d.file, line: d.line, detail: `.${d.name}: no reference found in scanned files (${u.files} files, limits: ${MAX_DEBT_FILES} files / 64 KiB each)${u.partial ? `; INCOMPLETE: ${u.partial} scanned file(s) exceed 64 KiB and were read only partially — a reference may exist past the limit` : ''}`, ...(u.partial ? { limited: true } : {}) });
  }
  const findings = hits.slice(0, MAX_UNUSED);
  if (hits.length > MAX_UNUSED) findings.push({ rule: 'unused-class', file: hits[MAX_UNUSED].file, line: hits[MAX_UNUSED].line, detail: `+${hits.length - MAX_UNUSED} more unused classes not listed (${hits.length} total)` });
  return { findings, skipped: false };
}

const distinct = (src, prop, valRe = /([^;}{]+)/) => [...src.matchAll(new RegExp(`(?:^|[;{\\s])${prop}\\s*:\\s*${valRe.source}`, 'gi'))].map((m) => ({ v: m[1].trim().toLowerCase().replace(/\s*!important/, ''), i: m.index }));

function listUi(root, limit, re = UI_RE) {
  const out = []; let truncated = false;
  const rec = (d) => {
    if (truncated) return; let ents; try { ents = fs.readdirSync(path.join(root, d), { withFileTypes: true }); } catch { return; }
    for (const e of ents.sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.isDirectory()) { if (!SKIP.has(e.name)) rec(d ? `${d}/${e.name}` : e.name); continue; }
      if (!re.test(e.name)) continue;
      if (out.length >= limit) { truncated = true; return; }
      out.push(d ? `${d}/${e.name}` : e.name);
    }
  };
  rec(''); return { files: out, truncated };
}

function dirBytes(root, rel, re) {
  let total = 0; const rec = (d, depth) => { let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of ents) { const p = path.join(d, e.name); if (e.isDirectory()) { if (depth < 6) rec(p, depth + 1); } else if (re.test(e.name)) { try { total += fs.statSync(p).size; } catch { /* ignore */ } } } };
  rec(path.join(root, rel), 0); return total;
}

export const debtBaselinePath = (root, name) => path.join(root, '.ukit', 'storage', 'uiux', `debt-${String(name).replace(/[^\w.-]/g, '_')}.json`);

export function scanDebt(root, ctx = {}, { files = null, baseline = null } = {}) {
  let list; let truncated = false; const notChecked = [];
  if (files?.length) {
    list = files.map((f) => path.relative(root, path.resolve(root, f)).split(path.sep).join('/')).filter((rel) => {
      if (UI_RE.test(rel) && readBounded(path.join(root, rel)) != null) return true;
      notChecked.push(rel); return false;
    });
  }
  else { const r = listUi(root, MAX_DEBT_FILES); list = r.files; truncated = r.truncated; }
  const findings = []; let cssBytes = 0; let scanned = 0;
  const defs = []; const radius = []; const shadow = []; const zi = []; const fs_ = []; const heights = []; const px = new Map();
  for (const rel of list) {
    const src = readBounded(path.join(root, rel)); if (src == null) continue;
    scanned++;
    findings.push(...scanFile(rel, src, ctx));
    const style = STYLE_RE.test(rel);
    if (style || /<style/.test(src)) for (const d of definedClasses(rel, src)) defs.push({ ...d, file: rel });
    if (style) { try { cssBytes += fs.statSync(path.join(root, rel)).size; } catch { /* ignore */ } }
    if (style || /<style/.test(src)) {
      const css = maskComments(style ? src : styleOnly(src));
      const decl = maskTokenBlocks(css); const tok = isTokenFile(rel, ctx);
      const tag = (arr, prop, re) => { for (const d of distinct(decl, prop, re)) arr.push({ ...d, file: rel, line: lineOf(css, d.i) }); };
      if (!tok) {
        tag(radius, 'border-radius'); tag(shadow, 'box-shadow', /([^;}{]+)/); tag(zi, 'z-index'); tag(fs_, 'font-size');
        for (const m of decl.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/button|input|\.btn|select|control/i.test(m[1])) for (const h of m[2].matchAll(/(?:^|;)\s*(?:min-)?height\s*:\s*(\d+(?:\.\d+)?px)/g)) heights.push({ v: h[1], file: rel, line: lineOf(css, m.index) });
        for (const m of decl.matchAll(/:\s*[^;{}]*?\b(\d+(?:\.\d+)?)px\b/g)) { const v = `${Number(m[1])}px`; if (Number(m[1]) <= 1) continue; const e = px.get(v) ?? px.set(v, []).get(v); e.push({ file: rel, line: lineOf(css, m.index) }); }
      }
    }
  }
  const drift = (arr, rule, max, label, f = (v) => v) => { const vs = new Map(); for (const x of arr) { const k = f(x.v); if (!vs.has(k)) vs.set(k, x); } if (vs.size > max) { const first = [...vs.values()][0]; findings.push({ rule, file: first.file, line: first.line, detail: `${vs.size} distinct ${label}: ${[...vs.keys()].slice(0, 8).join(' | ')}` }); } };
  drift(fs_, 'type-scale-drift', 8, 'font-size values', (v) => v.replace(/\s+/g, ' '));
  drift(radius, 'radius-drift', 4, 'border-radius values');
  drift(shadow, 'shadow-drift', 4, 'box-shadow values');
  drift(zi, 'z-index-drift', 5, 'z-index values');
  drift(heights, 'control-height-drift', 4, 'control heights');
  for (const [v, hits] of px) if (hits.length >= 3) findings.push({ rule: 'magic-number', file: hits[0].file, line: hits[0].line, detail: `${v} repeated ${hits.length}x (e.g. ${hits.slice(0, 3).map((h) => `${h.file}:${h.line}`).join(', ')})` });
  if (ctx.competingCss) findings.push({ rule: 'competing-css', file: 'package.json', line: 1, detail: `multiple CSS frameworks: ${(ctx.componentLibraries ?? []).filter((l) => ['tailwind', 'bootstrap', 'unocss', 'bulma', 'foundation'].includes(l)).join(', ')}` });
  if (!files?.length && ctx.componentDirs?.length) {
    try { const inv = buildInventory(root, ctx, {}); for (const d of findDuplicates(inv.components)) findings.push({ rule: 'duplicate-component', file: d.paths[0], line: 1, detail: `${d.names.join(' ~ ')} (${d.reason}): ${d.paths.join(', ')}` }); } catch { /* inventory is optional */ }
  }
  const unused = unusedClassFindings(root, defs, ctx); findings.push(...unused.findings);
  for (const x of findings) x.interpret = INTERPRET[x.rule];
  const summary = {}; for (const x of findings) summary[x.rule] = (summary[x.rule] ?? 0) + 1;
  let bundle = null;
  for (const d of ['dist', 'build', '.output/public', '.next/static']) if (fs.existsSync(path.join(root, d))) { bundle ??= { css: 0, js: 0, dirs: [] }; bundle.css += dirBytes(root, d, /\.css$/); bundle.js += dirBytes(root, d, /\.m?js$/); bundle.dirs.push(d); }
  const res = { scanned, truncated, ...(notChecked.length ? { notChecked } : {}), ...(unused.skipped ? { unusedClassSkipped: 'usage scan exceeded file limit; unused-class not evaluated' } : {}), summary, total: findings.length, cssBytes, bundle, findings };
  if (baseline) {
    const bp = debtBaselinePath(root, baseline); let prev = null; try { prev = JSON.parse(fs.readFileSync(bp, 'utf8')); } catch { /* none */ }
    const cur = { summary, cssBytes, bundle: bundle ? { css: bundle.css, js: bundle.js } : null };
    if (prev) { const keys = new Set([...Object.keys(prev.summary ?? {}), ...Object.keys(summary)]); res.delta = { rules: Object.fromEntries([...keys].map((k) => [k, (summary[k] ?? 0) - (prev.summary?.[k] ?? 0)])), cssBytes: cssBytes - (prev.cssBytes ?? 0), bundle: bundle && prev.bundle ? { css: bundle.css - prev.bundle.css, js: bundle.js - prev.bundle.js } : null }; }
    res.baseline = { name: baseline, compared: Boolean(prev) };
    try { fs.mkdirSync(path.dirname(bp), { recursive: true }); fs.writeFileSync(bp, `${JSON.stringify({ at: new Date().toISOString(), ...cur }, null, 1)}\n`); } catch { /* best-effort */ }
  }
  return res;
}
