// memory.mjs — project design memory (DESIGN.md or an existing equivalent). Never overwrites, never duplicates.
import fs from 'node:fs';
import path from 'node:path';

const EXISTING = ['DESIGN.md', 'docs/DESIGN.md', '.ukit/design/DESIGN.md', '.interface-design/system.md', 'design-system.md', 'docs/design-system.md', 'DESIGN_SYSTEM.md'];
export const SECTIONS = ['Design brief', 'Product & users', 'Architecture layers', 'Design direction', 'Hierarchy', 'Typography roles', 'Color semantics & themes', 'Spacing & layout', 'Surfaces, borders, elevation, radii', 'Responsive & density', 'Component inventory', 'UX patterns', 'Interaction & motion', 'Accessibility', 'UX writing', 'Data visualization', 'Scoped overrides', 'Decisions log', 'Research log'];
const INF = '(inferred — confirm)';

/** Path (relative, posix) of the memory file: an existing one, else the canonical DESIGN.md. */
export function memoryPath(root) {
  const found = EXISTING.find((p) => fs.existsSync(path.join(root, p)));
  return { rel: found ?? 'DESIGN.md', exists: Boolean(found) };
}

export function skeleton(ctx = {}) {
  const tokens = ctx.tokenFiles ?? []; const dirs = ctx.componentDirs ?? [];
  const src = tokens.length ? tokens.slice(0, 6).map((t) => `\`${t}\``).join(', ') : 'none found — create token files before hard-coding values';
  if (ctx._root) ctx = { ...ctx, layoutDirs: ['layouts', 'src/layouts', 'app/layouts', 'src/components/layout', 'src/components/layouts'].filter((d) => { try { return fs.statSync(path.join(ctx._root, d)).isDirectory(); } catch { return false; } }) };
  const names = []; // component names only; listing is cheap and bounded
  for (const d of dirs.slice(0, 4)) {
    // A sub-folder that is itself a component folder (components/ui) is not a component.
    try { for (const f of fs.readdirSync(path.join(ctx._root ?? '.', d.path)).slice(0, 60)) { const n = f.replace(/\.[^.]+$/, ''); if (!dirs.some((x) => x.path === `${d.path}/${f}`) && /^[A-Za-z]/.test(n) && !/\.(stories|test|spec)$/.test(n) && !names.includes(n)) names.push(n); } } catch { /* ignore */ }
  }
  const patternNames = names.filter((n) => /(AppShell|Layout|Sidebar|PageHeader|Breadcrumb|ResourceList|DataTable|FilterBar|Toolbar|MasterDetail|Wizard|Timeline|EmptyState|ConfirmDialog|SettingsSection|FormPage|SearchBar|ChatWorkspace|DocumentWorkspace)/.test(n));
  const globalCss = (ctx.tokenFiles ?? []).filter((t) => /\.(css|scss)$/.test(t));
  const headless = (ctx.componentLibraries ?? []).filter((l) => ['radix', 'headlessui', 'reka-ui', 'react-aria', 'ark-ui'].includes(l));
  const layoutDirs = (ctx.layoutDirs ?? []);
  const compPaths = dirs.slice(0, 4).map((d) => `\`${d.path}\``).join(', ');
  const L = (v, todo) => (v ? `${v} ${INF}` : `TODO: ${todo}`);
  const layers = [
    ['Design tokens', tokens.length ? tokens.slice(0, 6).map((t) => `\`${t}\``).join(', ') : ''],
    ['CSS foundations & themes', globalCss.length ? globalCss.slice(0, 4).map((t) => `\`${t}\``).join(', ') : ''],
    ['Layout primitives', layoutDirs.map((d) => `\`${d}\``).join(', ')],
    ['Accessible UI primitives', headless.join(', ')],
    ['Styled shared components', compPaths],
    ['Composite components', ''],
    ['Screen patterns', patternNames.slice(0, 8).join(', ')],
    ['Feature implementations', ''],
  ].map(([n, v], i) => `${i + 1}. ${n} — ${L(v, 'map to paths')}`).join('\n');
  const lib = (ctx.componentLibraries ?? []).join(', ');
  const UNK = '_unknown — confirm from evidence_';
  const dv = (v) => (v ? `${v} ${INF}` : UNK);
  const established = ctx.maturity === 'established';
  const brief = [
    ['Product purpose', ''], ['Target users', ''], ['Key workflows', ''], ['Brand/identity', ''],
    ['Palette source', globalCss.length || tokens.length ? (globalCss.length ? globalCss : tokens).slice(0, 4).map((t) => `\`${t}\``).join(', ') : ''],
    ['Typography', ctx.styling && ctx.styling !== 'unknown' ? `styling via ${ctx.styling}; roles in token files` : ''],
    ['Density', ''],
    ['Themes', ctx.themeMechanism && ctx.themeMechanism !== 'unknown' && ctx.themeMechanism !== 'none' ? String(ctx.themeMechanism) : ''],
    ['Preserve', established ? 'existing tokens, component library and brand colours (established design system)' : ''],
    ['Refine', ''], ['Constraints', ''],
  ].map(([k, v]) => `- ${k}: ${dv(v)}`).join('\n');
  return `# DESIGN.md — project design memory

> Read before UI work; update through \`uiux memory decide\`. Reference tokens by path — never copy values here.
> Detected: framework ${ctx.framework ?? 'unknown'} ${INF}; styling ${ctx.styling ?? 'unknown'} ${INF}${lib ? `; libraries ${lib} ${INF}` : ''}.

## Design brief
${brief}

## Product & users
- TODO: who uses this, main jobs-to-be-done, primary workflows.

## Architecture layers
${layers}

## Design direction
- TODO: one-sentence direction (tone, density, personality).

## Hierarchy
- TODO: what must stand out on key screens; primary vs secondary actions.

## Typography roles
Source of truth: ${src}
- TODO: roles (display, heading, body, label, code) → token names.

## Color semantics & themes
Source of truth: ${src}
- TODO: semantic roles (surface, text, accent, success, warning, danger); light/dark behaviour.

## Spacing & layout
Source of truth: ${src}
- TODO: spacing scale, grid, max widths.

## Surfaces, borders, elevation, radii
- TODO: card/panel/dialog treatment.

## Responsive & density
- TODO: breakpoints, mobile behaviour, density modes.

## Component inventory
${names.length ? names.map((n) => `- ${n}`).join('\n') : '- (none detected)'}
${names.length ? `\n${INF}: names only, from ${dirs.slice(0, 4).map((d) => d.path).join(', ')}` : ''}

## UX patterns
- TODO: forms, tables, empty/loading/error states, confirmation of destructive actions.

## Interaction & motion
- TODO: durations/easing tokens; honour prefers-reduced-motion.

## Accessibility
- Target: WCAG 2.2 AA ${INF}.

## UX writing
- TODO: voice, terminology, capitalization, error-message style.

## Data visualization
- TODO: chart types, palette, labelling, empty data.

## Scoped overrides
<!-- Format: "### Scope: <glob or route>" followed by rules that apply only there. -->

## Decisions log
<!-- Format: - [YYYY-MM-DD] <decision> — why: <rationale> — status: approved|proposed — evidence: <path> -->

## Research log
<!-- Format: - [YYYY-MM-DD] <topic> — sources: <urls> — verdict: adopted|rejected|candidate — scope: <s> — summary: <text>. Never a decision until promoted via \`memory decide\`. -->
`;
}

export function initDesignMemory(root, ctx = {}, { force = false } = {}) {
  const m = memoryPath(root);
  if (m.exists) return { created: false, reason: 'exists', path: m.rel, force: Boolean(force) }; // force never overwrites either
  const abs = path.join(root, m.rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, skeleton({ ...ctx, _root: root }), { flag: 'wx' });
  return { created: true, path: m.rel };
}

function splitSections(text) {
  const lines = text.split(/\r?\n/); const out = []; let cur = { title: null, level: 0, lines: [] };
  for (const l of lines) {
    const h = /^(#{2,3})\s+(.*)$/.exec(l);
    if (h) { out.push(cur); cur = { title: h[2].trim(), level: h[1].length, lines: [l] }; } else cur.lines.push(l);
  }
  out.push(cur);
  return out;
}

/** Simple glob: `**` any depth, `*` within a segment, a trailing path acts as a prefix. */
export function scopeMatches(scope, target) {
  const s = String(scope ?? '').trim().replace(/^\.\//, '').replace(/\\/g, '/'); const t = String(target ?? '').replace(/^\.\//, '').replace(/\\/g, '/');
  if (!s || !t) return false;
  if (!/[*?]/.test(s)) return t === s || t.startsWith(s.replace(/\/?$/, '/'));
  const re = new RegExp(`^${s.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*$/, '\u0001').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '(?:.*/)?').replace(/\u0001/g, '.*')}${/\*$/.test(s) ? '' : '(?:/.*)?'}$`);
  return re.test(t);
}

/** Merged view: global sections + only the overrides whose scope matches `scope`. */
export function readDesignMemory(root, { scope = null } = {}) {
  const m = memoryPath(root);
  if (!m.exists) return { exists: false, path: m.rel, text: '', sections: [], appliedScopes: [], skippedScopes: [] };
  const raw = fs.readFileSync(path.join(root, m.rel), 'utf8');
  const parts = splitSections(raw); const keep = []; const applied = []; const skipped = [];
  for (const p of parts) {
    const sm = p.title && /^Scope:\s*(.+)$/i.exec(p.title);
    if (sm && p.level === 3) { if (scope && scopeMatches(sm[1].trim(), scope)) { applied.push(sm[1].trim()); keep.push(p); } else skipped.push(sm[1].trim()); } else keep.push(p);
  }
  const text = keep.map((p) => p.lines.join('\n')).join('\n').replace(/\n{3,}/g, '\n\n');
  return { exists: true, path: m.rel, text, sections: parts.filter((p) => p.title && p.level === 2).map((p) => p.title), appliedScopes: applied, skippedScopes: skipped };
}

const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const ENTRY = /^- \[(\d{4}-\d{2}-\d{2})\] (.*?) — why: (.*?) — status: (approved|proposed)(?: — evidence: (.*))?$/;

export function parseDecisions(text) {
  let scope = null;
  return text.split(/\r?\n/).map((l, i) => { if (/^#{2,3}\s/.test(l)) scope = /^###\s+Scope:\s*(.+)$/i.exec(l)?.[1].trim() ?? null; return { m: ENTRY.exec(l), i, scope }; }).filter((x) => x.m)
    .map(({ m, i, scope: s }) => ({ line: i, scope: s, date: m[1], text: m[2], why: m[3], status: m[4], evidence: m[5] ?? null, verified: m[4] === 'approved' && Boolean(m[5]) }));
}

export function recordDecision(root, { text, why, status = 'proposed', evidence = null, scope = null, date = new Date().toISOString().slice(0, 10) } = {}) {
  if (!text || !why) return { ok: false, reason: 'text and why are required' };
  if (!['approved', 'proposed'].includes(status)) return { ok: false, reason: 'status must be approved|proposed' };
  const m = memoryPath(root);
  if (!m.exists) return { ok: false, reason: 'no design memory — run `memory init` first' };
  const abs = path.join(root, m.rel); const raw = fs.readFileSync(abs, 'utf8'); const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const clean = (s) => String(s).replace(/\s*[\r\n]+\s*/g, ' ').replace(/ — /g, ' - ').trim();
  const existing = parseDecisions(raw).find((d) => norm(d.text) === norm(clean(text)) && (d.scope ?? '') === (scope ? clean(scope) : ''));
  if (existing && existing.status === 'approved') {
    if (status === 'approved' && norm(existing.why) === norm(clean(why))) return { ok: true, unchanged: true, entry: existing };
    return { ok: false, conflict: true, reason: 'an approved decision with the same text exists; it is never silently changed', existing };
  }
  const entry = `- [${date}] ${clean(text)} — why: ${clean(why)} — status: ${status}${evidence ? ` — evidence: ${clean(evidence)}` : ''}`;
  const lines = raw.split(/\r?\n/);
  if (existing) { lines[existing.line] = entry; fs.writeFileSync(abs, lines.join(eol)); return { ok: true, updated: true, entry, verified: status === 'approved' && Boolean(evidence) }; }
  let at = lines.length;
  if (scope) {
    const hdr = `### Scope: ${clean(scope)}`; let i = lines.findIndex((l) => l.trim() === hdr);
    if (i < 0) {
      const so = lines.findIndex((l) => /^##\s+Scoped overrides\b/.test(l));
      if (so < 0) { lines.push('', '## Scoped overrides'); i = lines.length; lines.push('', hdr); } else {
        let j = so + 1; while (j < lines.length && !/^##\s/.test(lines[j])) j++;
        while (j > so + 1 && lines[j - 1].trim() === '') j--;
        lines.splice(j, 0, '', hdr); i = j + 2;
      }
    } else i += 1;
    let j = i; while (j < lines.length && !/^#{2,3}\s/.test(lines[j])) j++;
    while (j > i && lines[j - 1].trim() === '') j--;
    at = j;
  } else {
    const dl = lines.findIndex((l) => /^##\s+Decisions log\b/.test(l));
    if (dl < 0) { lines.push('', '## Decisions log'); at = lines.length; } else { let j = dl + 1; while (j < lines.length && !/^##\s/.test(lines[j])) j++; while (j > dl + 1 && lines[j - 1].trim() === '') j--; at = j; }
  }
  lines.splice(at, 0, entry);
  fs.writeFileSync(abs, lines.join(eol).replace(/\s*$/, eol));
  return { ok: true, entry, path: m.rel, verified: status === 'approved' && Boolean(evidence) };
}

// ---- research log (compact, never promoted into decisions automatically) ----
export const RESEARCH_VERDICTS = ['adopted', 'rejected', 'candidate'];
export const RESEARCH_STALE_DAYS = 180;
const RENTRY = /^- \[(\d{4}-\d{2}-\d{2})\] (.*?) — sources: (.*?) — verdict: (adopted|rejected|candidate)(?: — scope: (.*?))? — summary: (.*)$/;
const DAY = 86400000;
const validDate = (d) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false; const t = new Date(`${d}T00:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d; };

export function parseResearch(text, now = Date.now()) {
  return text.split(/\r?\n/).map((l) => RENTRY.exec(l)).filter(Boolean).map((m) => {
    const ageDays = Math.floor((now - Date.parse(`${m[1]}T00:00:00Z`)) / DAY);
    return { date: m[1], topic: m[2], sources: m[3] === '-' ? [] : m[3].split(/,\s*/), verdict: m[4], scope: m[5] ?? null, summary: m[6], ageDays, stale: ageDays > RESEARCH_STALE_DAYS };
  });
}

export function addResearch(root, ctx = {}, { topic, sources = [], date, summary, verdict = 'candidate', scope = null } = {}) {
  const clean = (s) => String(s ?? '').replace(/\s*[\r\n]+\s*/g, ' ').replace(/ — /g, ' - ').trim();
  if (!topic || !summary || topic === true || summary === true) return { ok: false, reason: 'research add needs --topic and --summary' };
  if (!date || !validDate(String(date))) return { ok: false, reason: 'research add needs --date YYYY-MM-DD (a real calendar date)' };
  if (!RESEARCH_VERDICTS.includes(verdict)) return { ok: false, reason: `verdict must be ${RESEARCH_VERDICTS.join('|')}` };
  const m0 = memoryPath(root);
  if (!m0.exists) initDesignMemory(root, ctx);
  const m = memoryPath(root); const abs = path.join(root, m.rel);
  const raw = fs.readFileSync(abs, 'utf8'); const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  const entry = `- [${date}] ${clean(topic)} — sources: ${sources.map(clean).filter(Boolean).join(', ') || '-'} — verdict: ${verdict} — ${scope ? `scope: ${clean(scope)} — ` : ''}summary: ${clean(summary).slice(0, 400)}`;
  const rl = lines.findIndex((l) => /^##\s+Research log\b/.test(l));
  let at;
  if (rl < 0) { while (lines.length && lines[lines.length - 1].trim() === '') lines.pop(); lines.push('', '## Research log'); at = lines.length; }
  else { let j = rl + 1; while (j < lines.length && !/^##\s/.test(lines[j])) j++; while (j > rl + 1 && lines[j - 1].trim() === '') j--; at = j; }
  lines.splice(at, 0, entry);
  fs.writeFileSync(abs, lines.join(eol).replace(/\s*$/, eol));
  return { ok: true, entry, path: m.rel };
}

const hintList = (h) => (Array.isArray(h) ? h : h ? [h] : []).map((x) => String(x).toLowerCase().trim()).filter(Boolean);
/** Entries (with age/stale) + the first fresh (<=180d, not rejected) entry whose topic/scope matches a hint. */
export function researchStatus(root, topicHint = null, now = Date.now()) {
  const m = memoryPath(root);
  let entries = [];
  if (m.exists) { try { entries = parseResearch(fs.readFileSync(path.join(root, m.rel), 'utf8'), now); } catch { entries = []; } }
  const hints = hintList(topicHint);
  const freshMatch = hints.length ? entries.find((e) => !e.stale && e.verdict !== 'rejected' && hints.some((h) => `${e.topic} ${e.scope ?? ''}`.toLowerCase().includes(h))) ?? null : null;
  return { entries, freshMatch };
}
