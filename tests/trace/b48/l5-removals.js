// b48 lane 5: the audit of removed test files. For every test file a commit deleted since v4.0.0-rc.1, what became of each case:
// kept (the same body in a file that still runs), retired with the module it tested, or replaced. Recording needs history;
// reading the record back against a tree does not.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseAst } from 'vite';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const git = (...a) => { const r = spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }); if (r.status) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout; };
const root = (n) => { while (n && n.type !== 'Identifier') n = n.type === 'CallExpression' ? n.callee : n.type === 'AwaitExpression' ? n.argument : n.type === 'MemberExpression' ? n.object : n.type === 'TaggedTemplateExpression' ? n.tag : null; return n?.name; };
/** The outermost expect(...) chains below a node. */
function expects(n, out = []) {
  if (!n || typeof n !== 'object') return out;
  if (Array.isArray(n)) { n.forEach((x) => expects(x, out)); return out; }
  if (n.type === 'CallExpression' && root(n.callee) === 'expect') { out.push(n); return out; }
  for (const k of Object.keys(n)) if (k !== 'type' && typeof n[k] === 'object') expects(n[k], out);
  return out;
}
/** Every it()/test() of a source: its title as written and a digest of its whole call without spacing and trailing timeout. */
export function cases(text) {
  const src = text.replace(/^#!.*/, '');
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.type === 'CallExpression' && ['it', 'test', 'itc'].includes(root(n.callee))) {
      const fn = n.arguments.find((a) => /FunctionExpression$/.test(a.type)); const t = n.arguments[0];
      if (fn && t && t !== fn) {
        const raw = src.slice(t.start, t.end); const table = n.callee.type === 'CallExpression' ? src.slice(n.callee.start, n.callee.end) : '';
        out.push({ title: t.type === 'Literal' ? String(t.value) : raw.replace(/^`|`$/g, ''), sha: crypto.createHash('sha256').update((table + src.slice(fn.start, fn.end)).replace(/\s+/g, '')).digest('hex').slice(0, 16), expects: expects(fn).map((e) => src.slice(e.start, e.end).replace(/\s+/g, '')) });
        return;
      }
    }
    for (const k of Object.keys(n)) if (k !== 'type' && typeof n[k] === 'object') walk(n[k]);
  };
  walk(parseAst(src).body);
  return out;
}
/** Repo paths a source imports statically. */
export const imports = (text, file) => parseAst(text).body.filter((n) => n.type === 'ImportDeclaration' && String(n.source.value).startsWith('.')).map((n) => path.posix.normalize(path.posix.join(path.posix.dirname(file), n.source.value)));
export const testFiles = (dir = path.join(REPO, 'tests')) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? testFiles(path.join(dir, e.name)) : e.name.endsWith('.test.js') ? [path.join(dir, e.name)] : []));
/** title -> [{file, sha}] over the tests a tree holds now. */
export function retained(base = REPO) {
  const map = new Map();
  for (const f of testFiles(path.join(base, 'tests'))) { const text = fs.readFileSync(f, 'utf8'); for (const c of cases(text)) { if (!map.has(c.title)) map.set(c.title, []); map.get(c.title).push({ file: path.relative(base, f).split(path.sep).join('/'), sha: c.sha, expects: c.expects }); } }
  return map;
}
export function removals(since = 'v4.0.0-rc.1') {
  const out = new Map(); let c;
  for (const l of git('log', '--no-merges', '--diff-filter=D', '--no-renames', '--name-only', '--format=@%h|%as|%s', `${since}..HEAD`, '--', 'tests/').split('\n')) {
    if (l.startsWith('@')) { const [commit, date, ...s] = l.slice(1).split('|'); c = { commit, date, subject: s.join('|') }; } else if (l.endsWith('.test.js') && !fs.existsSync(path.join(REPO, l)) && !out.has(l)) out.set(l, { ...c });
  }
  return [...out].map(([file, x]) => { const text = git('show', `${x.commit}^:${file}`); return { file, ...x, text, cases: cases(text), gone: imports(text, file).filter((i) => /^(src|template_project)\//.test(i) && !fs.existsSync(path.join(REPO, i))) }; });
}

/** A check without the names a split changed: where the project directory and the shared state are kept. */
export const normal = (check) => check.replace(/currentDir\(\)|\bdir\b/g, 'tmpDir').replace(/\bstate\./g, '').replace(/,\)/g, ')');
export const digest = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 10);
/** Checks a file makes in helpers its cases share. */
export const checkLines = (text) => text.split('\n').filter((l) => /^\s*expect\(/.test(l)).map((l) => digest(l.trim()));
const sources = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : sources(path.join(dir, e.name))) : /\.m?js$/.test(e.name) ? [path.join(dir, e.name)] : []));
/** What the record claims that the tree at `base` no longer bears out. */
export function evaluate(record, base = REPO, now = retained(base)) {
  const out = [];
  const shipped = ['src', 'template_project/.claude'].flatMap((d) => sources(path.join(base, d))).map((f) => fs.readFileSync(f, 'utf8'));
  const claimed = fs.readdirSync(path.join(base, 'docs/release/v5-trace')).filter((f) => /^V5-\d+\.json$/.test(f)).map((f) => fs.readFileSync(path.join(base, 'docs/release/v5-trace', f), 'utf8')).join('\n');
  for (const r of record.removed) {
    if (fs.existsSync(path.join(base, r.file))) out.push(`${r.file}: back in the tree`);
    if (r.disposition === 'kept' || r.disposition === 'replaced') {
      for (const c of r.cases) {
        if (c.now === 'not-adopted') { if (shipped.some((t) => t.replace(/function \w+\(/g, '').includes(c.absent))) out.push(`${r.file}: ${c.absent} is used again and "${c.title}" has no test here`); continue; }
        if (c.fileChecks && !c.fileChecks.every((k) => checkLines(fs.existsSync(path.join(base, c.into)) ? fs.readFileSync(path.join(base, c.into), 'utf8') : '').includes(k))) out.push(`${r.file}: ${c.into} checks less than when "${c.title}" was judged`);
        const at = (now.get(c.as ?? c.title) ?? []).filter((x) => x.file === c.into);
        const checks = at.map((x) => x.expects.map((e) => digest(normal(e))));
        const held = c.now === 'same-body' ? at.some((x) => x.sha === c.sha) : c.now === 'same-checks' ? checks.some((x) => c.checks.every((k) => x.includes(k))) : checks.some((x) => c.nowChecks.every((k) => x.includes(k)) && Boolean(c.why));
        if (!held) out.push(`${r.file}: "${c.title}" is not held by ${c.into} any more`);
      }
    } else if (r.disposition === 'subject-removed') {
      for (const m of r.modules) {
        if (fs.existsSync(path.join(base, m))) out.push(`${r.file}: its subject ${m} exists again and has no test here`);
        const tail = m.split('/').slice(-1)[0]; const like = new RegExp(`(?:from|import\\()\\s*['"][^'"]*/${tail.replace('.', '\\.')}['"]`);
        if (!m.endsWith('/context.js') && shipped.some((t) => like.test(t))) out.push(`${r.file}: ${m} is still imported by shipped code`);
      }
    } else if (claimed.includes(r.file)) out.push(`${r.file}: withdrawn, but a ledger row still rests on it`);
  }
  return out;
}
