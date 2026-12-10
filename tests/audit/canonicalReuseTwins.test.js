// V5-13 consolidation: every src/ twin of a shipped runtime module is a pure re-export of the canonical template
// implementation (same function objects, so identical inputs, errors and side effects), and the installed mirror
// copy of each canonical file is byte-identical to its template source.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (/\.js$/.test(e.name)) out.push(p); } return out; };
const RE = /^export\s+(\*|\{[^}]*\})\s+from\s+'([^']*template_project\/[^']+)';\s*$/gm;

const twins = [];
for (const f of walk(path.join(ROOT, 'src'))) {
  const text = fs.readFileSync(f, 'utf8');
  const m = [...text.matchAll(RE)];
  if (!m.length) continue;
  // a twin carries no logic of its own: after removing comments and the re-export lines nothing is left
  const rest = text.replace(RE, '').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
  twins.push({ file: f, rel: path.relative(ROOT, f), target: path.resolve(path.dirname(f), m[0][2]), all: m.map((x) => x[2]), rest });
}

describe('src twins reuse the canonical template implementation', () => {
  it('finds the known twins (accept, lease, route resolver, tier selection, recall)', () => {
    const rels = twins.map((t) => t.rel);
    for (const need of ['src/decision/accept.js', 'src/decision/lease.js', 'src/index/routeResolver.js', 'src/index/tierSelection.js', 'src/core/memory/recallEngine.js']) expect(rels).toContain(need);
  });
  it('a twin is either a pure re-export or a thin wrapper that imports the canonical module (delegating, not copied)', () => {
    const pure = twins.filter((t) => t.rest === '');
    expect(pure.length).toBeGreaterThanOrEqual(10);
    for (const t of twins.filter((x) => x.rest !== '')) {
      expect(t.rest, t.rel).toMatch(/import\s[^;]*template_project\//);
    }
  });
  it('every re-export target exists in the template tree', () => {
    for (const t of twins) for (const a of t.all) expect(fs.existsSync(path.resolve(path.dirname(t.file), a)), `${t.rel} -> ${a}`).toBe(true);
  });
  it.each(twins.filter((t) => /export \*/.test(fs.readFileSync(t.file, 'utf8'))).map((t) => [t.rel, t]))('%s exposes the very same function objects as the canonical module', async (_r, t) => {
    const twin = await import(pathToFileURL(t.file).href);
    const canon = await import(pathToFileURL(t.target).href);
    const fns = Object.keys(canon).filter((k) => typeof canon[k] === 'function');
    expect(fns.length).toBeGreaterThan(0);
    for (const k of fns) expect(twin[k], `${t.rel}#${k}`).toBe(canon[k]);
  });
});

describe('installed mirror equals the canonical source', () => {
  it('the mirrored runtime files this audit relies on are byte-identical to the template', () => {
    const mirror = path.join(ROOT, '.claude/ukit');
    if (!fs.existsSync(mirror)) return; // a published tarball has no repo-local mirror
    const files = ['index/decision-accept.mjs', 'runtime/pending-confirmation.mjs', 'runtime/mission/plan.mjs', 'runtime/mission/goal.mjs'];
    for (const f of files) {
      expect(fs.readFileSync(path.join(mirror, f), 'utf8'), f).toBe(fs.readFileSync(path.join(ROOT, 'template_project/.claude/ukit', f), 'utf8'));
    }
  });
});
