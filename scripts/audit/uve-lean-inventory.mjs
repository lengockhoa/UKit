#!/usr/bin/env node
// Read-only inventory of repeated work around verification: what the test suite sets up again and again, copies of the same
// fixture or function, places that copy a tree, and verification scripts nobody calls. It names candidates; removing them is a separate decision.
//   node scripts/audit/uve-lean-inventory.mjs [--root <dir>] [--json <out>]
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanSource } from './test-speed-inventory.mjs';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const CODE = /\.(?:m?js|cjs)$/; const TEST = /\.test\.(?:m?js|cjs)$/;

/** Tracked files, so a build folder or a local scratch file is never reported. */
export function tracked(root) {
  const r = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', timeout: 60_000, maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error('not a git repository');
  return r.stdout.split('\0').filter((f) => f && fs.existsSync(path.join(root, f)) && fs.statSync(path.join(root, f)).isFile());
}

/** Named functions with their text: `function x(…) {…}` and `const x = (…) => {…}` that start a line. The end is the closing brace in the same column. */
export function functionsOf(text) {
  const out = []; const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^(\s*)(?:export\s+)?(?:(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)|(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^=]*\)|[\w$]+)\s*=>)/.exec(lines[i]); if (!m) continue;
    let end = i; if (/\{\s*$/.test(lines[i])) { end = lines.findIndex((l, j) => j > i && l.startsWith(`${m[1]}}`)); if (end < 0) continue; }
    out.push({ name: m[2] ?? m[3], line: i + 1, body: lines.slice(i, end + 1).join('\n') });
  }
  return out;
}

/** Function text without its name, comments, export keyword and spacing: two copies compare equal after a rename of the function itself. */
export const normalised = ({ name, body }) => body.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*/g, '$1').replace(/^\s*export\s+/, '').split(name).join('_').replace(/\s+/g, ' ').replace(/;\s*$/, '').trim();

/** The same function written in several files, longest first. */
export function duplicateFunctions(files, { min = 160 } = {}) {
  const by = new Map();
  for (const [file, text] of files) for (const f of functionsOf(text)) { const n = normalised(f); if (n.length < min) continue; const k = sha(n); const e = by.get(k) ?? { chars: n.length, copies: [] }; if (!e.copies.some((c) => c.file === file)) e.copies.push({ file, name: f.name, line: f.line }); by.set(k, e); }
  return [...by.values()].filter((e) => e.copies.length > 1).sort((a, b) => b.chars * (b.copies.length - 1) - a.chars * (a.copies.length - 1));
}

/** Fixture files with the same bytes. */
export function duplicateFixtures(files) {
  const by = new Map(); for (const [file, bytes] of files) if (bytes.length > 0) { const k = sha(bytes); const e = by.get(k) ?? { bytes: bytes.length, files: [] }; e.files.push(file); by.set(k, e); }
  return [...by.values()].filter((e) => e.files.length > 1).sort((a, b) => b.bytes * (b.files.length - 1) - a.bytes * (a.files.length - 1));
}

/** Test files that prepare an installation, a copied tree or a repository for every case, or start processes; most expensive kinds first. */
export function repeatedSetups(files) {
  const rows = files.map(([file, text]) => { const s = scanSource(file, text); return { file, cases: s.cases ?? s.declared ?? null, flags: s.flags, counts: s.counts }; });
  const perTest = rows.filter((r) => r.flags.includes('per-test-setup')).map((r) => ({ file: r.file, installs: r.counts.install, copies: r.counts['template-copy'], repositories: r.counts['git-init'] })).sort((a, b) => (b.installs * 8 + b.copies * 2 + b.repositories * 4) - (a.installs * 8 + a.copies * 2 + a.repositories * 4));
  const processes = rows.filter((r) => r.counts.spawn > 0).map((r) => ({ file: r.file, starts: r.counts.spawn })).sort((a, b) => b.starts - a.starts || (a.file < b.file ? -1 : 1));
  return { perTest, processes };
}

const COPY = [['git-worktree', /['"`]worktree['"`]\s*,\s*['"`]add['"`]|git worktree add/], ['git-clone', /\[\s*['"`]clone['"`]\s*,/], ['copy-tree', /\bcp(?:Sync)?\s*\([^;]*recursive\s*:\s*true|\(\s*['"`]cp['"`]\s*,/], ['archive', /['"`]git['"`]\s*,\s*\[\s*['"`]archive['"`]|git archive/], ['link-modules', /symlink(?:Sync)?\s*\([^;]*node_modules/]];
/** Lines that create a snapshot of a tree or copy an environment. */
export function copySites(files) {
  const out = [];
  for (const [file, text] of files) text.split('\n').forEach((l, i) => { if (/^\s*(?:\/\/|\*|#)/.test(l)) return; for (const [kind, re] of COPY) if (re.test(l)) out.push({ file, line: i + 1, kind }); });
  return out;
}

/** Regular expressions that decide whether a path is a test file, each written out where it is used. */
export function testFilePatterns(files) {
  const out = []; const re = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/g;
  for (const [file, text] of files) text.split('\n').forEach((l, i) => { if (/^\s*(?:\/\/|\*)/.test(l)) return; for (const m of l.match(re) ?? []) if (/(?<![a-z])\\\.\(?(?:\?:)?(?:test|spec)\|?(?:test|spec)?\)?\\\.|test_[\[.]|_test\\?\.|_test\)/.test(m)) out.push({ file, line: i + 1, pattern: m }); });
  return out;
}

/** Scripts and who names them; `callers` leaves out tests and documents, which do not make a script part of the workflow. */
export function scriptCallers(scripts, files) {
  return scripts.map((s) => {
    const base = path.basename(s); const re = new RegExp(`(?<![\\w-])${base.replace(/[.]/g, '\\.')}(?![\\w-])`);
    const named = files.filter(([f, t]) => f !== s && re.test(t)).map(([f]) => f); const part = (p) => named.filter(p);
    return { script: s, callers: part((f) => !/^(?:tests|docs)\//.test(f) && !/(?:^|\/)(?:CHANGELOG|README|CLAUDE|AGENTS)[^/]*$/.test(f)), tests: part((f) => f.startsWith('tests/')).length, docs: part((f) => f.startsWith('docs/')).length };
  });
}

export function inventory(root) {
  const list = tracked(root); const text = (f) => fs.readFileSync(path.join(root, f), 'utf8'); const load = (p) => list.filter(p).map((f) => [f, text(f)]);
  const tests = load((f) => f.startsWith('tests/') && TEST.test(f)); const support = load((f) => f.startsWith('tests/') && CODE.test(f) && !f.startsWith('tests/fixtures/'));
  const engine = load((f) => /^template_project\/\.claude\/ukit\/index\/[^/]+\.mjs$/.test(f)); const product = load((f) => CODE.test(f) && /^(?:src|scripts|bin|template_project)\//.test(f));
  const fixtures = list.filter((f) => /^tests\/(?:.*\/)?fixtures\//.test(f)).map((f) => [f, fs.readFileSync(path.join(root, f))]);
  const named = load((f) => /\.(?:m?js|cjs|json|ya?ml|sh|md)$/.test(f) && !f.startsWith('docs/release/v5-trace') && !/^docs\/release\/(?:evidence|uve-evidence)\//.test(f));
  const setups = repeatedSetups(tests);
  return {
    schema: 1, kind: 'uve-lean-inventory', testFiles: tests.length,
    suite: { perTestSetups: { files: setups.perTest.length, top: setups.perTest.slice(0, 40) }, processStarts: { files: setups.processes.length, sites: setups.processes.reduce((n, r) => n + r.starts, 0), top: setups.processes.slice(0, 40) }, duplicateFixtures: duplicateFixtures(fixtures), duplicateHelpers: duplicateFunctions(support).slice(0, 60) },
    engine: { modules: engine.length, duplicateFunctions: duplicateFunctions(engine, { min: 80 }), testFilePatterns: testFilePatterns([...engine, ...load((f) => /^template_project\/\.claude\/ukit\/index\/lib\/[^/]+\.mjs$/.test(f))]) },
    copySites: copySites(product),
    scripts: scriptCallers(list.filter((f) => /^scripts\/(?:release|test|bench|audit|dev|e2e|uve)\/[^/]+\.mjs$/.test(f)), named).filter((s) => s.callers.length === 0),
  };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const doc = inventory(path.resolve(arg('--root') ?? '.')); const s = `${JSON.stringify(doc, null, 1)}\n`; if (arg('--json')) fs.writeFileSync(arg('--json'), s); else process.stdout.write(s);
}
