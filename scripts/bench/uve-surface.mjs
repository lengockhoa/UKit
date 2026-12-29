#!/usr/bin/env node
// What a user, a host or another program can rely on in a checkout of UKit: commands, options, workflows, installed files, hooks,
// permissions, settings, environment names. Read from the files, so two commits can be compared.
// Usage: node scripts/bench/uve-surface.mjs [checkout]             prints the surface
//        node scripts/bench/uve-surface.mjs compare <old> <new>    prints { moved, gone, changed } per kind
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';

const flat = (v, at = '') => (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? Object.entries(v).flatMap(([k, x]) => flat(x, at ? `${at}.${k}` : k)) : [[at, JSON.stringify(v)]]);
const names = (list) => Object.fromEntries([...new Set(list)].sort().map((n) => [n, true]));

export async function surface(root) {
  // Comment lines are left out: they name things that are not there.
  const at = (p) => path.join(root, p); const text = (p) => fs.readFileSync(at(p), 'utf8').replace(/^\s*(?:\/\/|#(?!!)|\*).*$/gm, ''); const json = (p) => JSON.parse(fs.readFileSync(at(p), 'utf8'));
  const walk = (dir) => (fs.existsSync(at(dir)) ? fs.readdirSync(at(dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`])) : []);
  const found = (files, re) => files.flatMap((f) => [...text(f).matchAll(re)].map((m) => m[1]));
  const project = walk('template_project'); const user = walk('template_user'); const code = [...walk('src'), ...walk('bin'), ...project].filter((f) => /\.([cm]?js|sh)$|^bin\//.test(f));
  const pkg = json('package.json'); const { hooks, permissions, ...settings } = json('template_project/.claude/settings.json');
  const manifests = walk('manifests').filter((f) => /\.ya?ml$/.test(f)).map((f) => [path.basename(f), parse(text(f))]);
  return {
    command: names(found(['src/cli/index.js'], /command === '([\w-]+)'/g)),
    'command option': names(walk('src/cli').flatMap((f) => found([f], /['"`\s[(|](--[a-z][\w-]+)/g).map((o) => `${path.basename(f)} ${o}`))),
    'package script': names(Object.keys(pkg.scripts)), program: Object.fromEntries(flat({ bin: pkg.bin, engines: pkg.engines })),
    'installed file': names(manifests.flatMap(([, m]) => (m.items ?? []).map((i) => i.targetPath))), 'shipped file': names([...project, ...user]),
    pack: names(manifests.flatMap(([, m]) => (m.items ?? []).flatMap((i) => i.packs ?? []))),
    'engine option': names(code.filter((f) => f.includes('/.claude/')).flatMap((f) => found([f], /['"`](--[a-z][\w-]+)/g).map((o) => `${path.basename(f)} ${o}`))),
    environment: names(found(code, /\b(UKIT_[A-Z][A-Z0-9_]+)\b/g)),
    hook: names(Object.entries(hooks).flatMap(([event, l]) => l.flatMap((g) => g.hooks.flatMap((h) => [...h.command.matchAll(/hooks\/([\w.-]+)/g)].flatMap((m) => (g.matcher ?? '*').split('|').map((t) => `${event} ${t} ${m[1]}`)))))),
    'omp event': names(found(project.filter((f) => f.includes('/.omp/') && /\.[jt]s$/.test(f)), /\.on\(\s*['"]([\w.:-]+)['"]/g)),
    permission: names(Object.entries(permissions).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => `${k} ${x}`) : [`${k} ${JSON.stringify(v)}`]))),
    'host setting': Object.fromEntries(flat(settings)), 'project setting': Object.fromEntries(flat(json('template_project/ukit/storage/config.json'))), 'user setting': Object.fromEntries(flat(json('template_user/storage/config.json'))),
  };
}

/** Names that are gone, names that are in another place now, and values that differ, per kind. What is new is not listed: it takes nothing away.
 * A file moved when the folder it is in is installed as a whole now, or the same file name is in another folder. A hook moved when the same event
 * and matcher now call the script of the same name written for node (.mjs for .sh). An option moved when a script the old one leads to (by name, over any number of steps) reads it. */
export function compare(before, after, leads = {}) {
  const reach = (from) => { const seen = new Set([from]); for (const f of seen) for (const g of leads[f] ?? []) seen.add(g); return seen; }; const out = {};
  for (const [kind, was] of Object.entries(before)) {
    const now = after[kind] ?? {}; const moved = []; const gone = [];
    for (const n of Object.keys(was).filter((x) => !(x in now))) {
      const [script, option] = n.split(' '); const node = n.replace(/\.sh$/, '.mjs'); const to = kind === 'hook' ? (node !== n && node in now ? node : null) : kind === 'engine option' ? [...reach(script)].map((f) => `${f} ${option}`).find((x) => x in now) : / file$/.test(kind) ? Object.keys(now).find((x) => n.startsWith(`${x}/`)) ?? Object.keys(now).find((x) => path.basename(x) === path.basename(n) && !(x in was)) : null;
      if (to) moved.push({ name: n, to }); else gone.push(n);
    }
    const changed = Object.keys(was).filter((n) => n in now && now[n] !== was[n]).map((n) => ({ name: n, was: was[n], now: now[n] }));
    if (moved.length || gone.length || changed.length) out[kind] = { moved, gone, changed };
  }
  return out;
}

/** Which scripts of the engine name which others: { name: [names] }. */
export function leadsOf(root) {
  const dir = path.join(root, 'template_project/.claude'); const files = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.(mjs|js|sh)$/.test(f)); const known = new Set(files.map((f) => path.basename(f)));
  return Object.fromEntries(files.map((f) => [path.basename(f), [...new Set(fs.readFileSync(path.join(dir, f), 'utf8').match(/[\w.-]+\.(?:mjs|js|sh)\b/g) ?? [])].filter((n) => known.has(n))]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [a, b, c] = process.argv.slice(2);
  console.log(JSON.stringify(a === 'compare' ? compare(await surface(path.resolve(b)), await surface(path.resolve(c ?? '.')), leadsOf(path.resolve(c ?? '.'))) : await surface(path.resolve(a ?? '.')), null, 1));
}
