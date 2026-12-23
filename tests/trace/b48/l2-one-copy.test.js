// UVE:457 "Prefer concise reusable interfaces and deterministic implementations over duplicated procedural scripts."
// The scripts of the index and test engine share their helpers through lib/kit.mjs and lib/context-cli.mjs. The first test reads
// every shipped script of that folder and finds functions with the same body in two of them; there is no list of exceptions.
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseAst } from 'rollup/parseAst';
import * as kit from '../../../template_project/.claude/ukit/index/lib/kit.mjs';

const INDEX = path.resolve(import.meta.dirname, '../../../template_project/.claude/ukit/index');
const KIT = path.join(INDEX, 'lib/kit.mjs');
const made = []; const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'l2-one-copy-')); made.push(d); return d; };
afterAll(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

const scripts = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? scripts(path.join(dir, e.name)) : e.name.endsWith('.mjs') ? [path.join(dir, e.name)] : [])).sort();
/** Top-level functions of 40 characters or more whose parameters and body are the same text, white space aside, in two files. */
function copies(dir) {
  const seen = new Map();
  for (const file of scripts(dir)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const outer of parseAst(text.replace(/^#!/, '//')).body) {
      const node = outer.declaration ?? outer;
      const found = node.type === 'FunctionDeclaration' ? [[node.id?.name, node.id?.end ?? node.start, node.end]] : (node.declarations ?? []).filter((d) => /Function/.test(d.init?.type)).map((d) => [d.id.name, d.init.start, d.init.end]);
      for (const [name, start, end] of found) {
        const body = text.slice(start, end).replace(/\/\/ .*$/gm, '').replace(/\s+/g, ' ').replace(/ ?([(){};,=<>+]) ?/g, '$1');
        if (body.length >= 40) seen.set(body, [...(seen.get(body) ?? []), `${path.relative(dir, file).split(path.sep).join('/')}:${name}`]);
      }
    }
  }
  return [...seen.values()].filter((at) => new Set(at.map((x) => x.split(':')[0])).size > 1).map((at) => at.join(' = '));
}
/** Names a module uses but neither declares nor imports, over the whole file: what a move to a shared module leaves behind. */
function unknownNames(text) {
  const known = new Set([...Object.getOwnPropertyNames(globalThis), ...'process Buffer console undefined arguments module require'.split(' ')]); const used = new Set();
  const bind = (p) => { if (p?.type === 'Identifier') known.add(p.name); else for (const q of p?.properties ?? p?.elements ?? [p?.argument ?? p?.left].filter(Boolean)) if (q) bind(q.type === 'Property' ? q.value : q); };
  const visit = (n, key, up) => {
    if (Array.isArray(n)) { for (const x of n) visit(x, key, up); return; }
    if (!n || typeof n !== 'object' || (n.type === 'ExportNamedDeclaration' && n.source)) return;
    if (n.type === 'VariableDeclarator') bind(n.id); if (/^(Function|Class)/.test(n.type)) bind(n.id); if (/Function/.test(n.type)) n.params.forEach(bind); if (n.type === 'CatchClause') bind(n.param);
    if (/^Import\w*Specifier$/.test(n.type)) { bind(n.local); return; }
    if (n.type === 'Identifier') { if (!(((key === 'property' || key === 'key') && !up.computed) || key === 'label' || key === 'exported' || up.type === 'MetaProperty')) used.add(n.name); return; }
    for (const [k, v] of Object.entries(n)) visit(v, k, n);
  };
  visit(parseAst(text.replace(/^#!/, '//')), '', {}); return [...used].filter((n) => !known.has(n));
}
const node = (code, input = '', args = []) => spawnSync(process.execPath, ['--input-type=module', '-e', `import * as kit from ${JSON.stringify(new URL(`file://${KIT}`).href)};\n${code}`, ...args], { input, encoding: 'utf8', timeout: 20_000, maxBuffer: 1 << 26 });

describe('UVE:457 one copy of every shared helper', () => {
  it('UVE:457 no function body exists in two scripts of the index and test engine', () => {
    expect(scripts(INDEX).length).toBeGreaterThan(70); expect(copies(INDEX)).toEqual([]);
  });
  it('UVE:457 the search does find a copy, also under another name and with other white space', () => {
    const d = tmp(); fs.mkdirSync(path.join(d, 'lib'));
    fs.writeFileSync(path.join(d, 'a.mjs'), '#!/usr/bin/env node\nfunction read(file) {\n  // once\n  try { return JSON.parse(file); } catch { return null; }\n}\nread("1");\n');
    fs.writeFileSync(path.join(d, 'lib/b.mjs'), 'export const other = 1;\nexport function parse(file) { try { return JSON.parse(file); }\n catch { return null; } }\n');
    expect(copies(d)).toEqual(['a.mjs:read = lib/b.mjs:parse']);
  });
  it('UVE:457 every helper of the shared module serves at least two scripts, or another helper that does', () => {
    const texts = scripts(INDEX).filter((f) => f !== KIT).map((f) => fs.readFileSync(f, 'utf8')); const own = fs.readFileSync(KIT, 'utf8');
    const users = (name) => texts.filter((t) => new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from '\\.[^']*/kit\\.mjs'`).test(t)).length;
    const idle = Object.keys(kit).filter((name) => users(name) < 2 && (own.match(new RegExp(`\\b${name}\\b`, 'g')) ?? []).length < 2);
    expect(idle).toEqual([]);
  });
});

describe('UVE:457 the move left no caller behind', () => {
  it('UVE:457 every name a script of the engine uses is declared in it or imported', () => {
    expect(scripts(INDEX).flatMap((f) => unknownNames(fs.readFileSync(f, 'utf8')).map((n) => `${path.basename(f)}: ${n}`))).toEqual([]);
    expect(unknownNames("import a, { b as c } from 'x'; const { d: [e = 1], ...g } = a; export { q } from 'y'; function f(h) { return h.k + c(e, g) + lost({ m: 1, gone }); } class Z { z() {} } new Z(f);")).toEqual(['lost', 'gone']);
  });
});

describe('UVE:457 the shared helpers do what the copies did', () => {
  it('UVE:457 a path that does not exist yet is inside its folder, also through a symlink, and a neighbour with the same start is not', () => {
    const d = tmp(); fs.mkdirSync(path.join(d, 'real/in'), { recursive: true }); fs.mkdirSync(path.join(d, 'real-2')); fs.symlinkSync(path.join(d, 'real'), path.join(d, 'link'), 'junction');
    expect(kit.isInsideOrEqual(path.join(d, 'link/in/new/file.js'), path.join(d, 'real'))).toBe(true); expect(kit.isInsideOrEqual(path.join(d, 'real'), path.join(d, 'link'))).toBe(true);
    expect(kit.isInsideOrEqual(path.join(d, 'real-2/x'), path.join(d, 'real'))).toBe(false); expect(kit.isInsideOrEqual(path.join(d, 'link/../real-2'), path.join(d, 'real'))).toBe(false);
  });
  it('UVE:457 flags, positional words and the project folder are read the same way everywhere', () => {
    const argv = ['fix', '--root', '/p', '--max-old-space-size exceeded', '--type=simple', '--target', '--limit', '3'];
    expect(kit.readFlagValue(argv, '--type')).toBe('simple'); expect(kit.readFlagValue(argv, '--target')).toBe(null); expect(kit.readFlagValue(argv, '--limit')).toBe('3');
    expect(kit.collectPositionalArgs(argv, ['--root', '--limit'])).toBe('fix --max-old-space-size exceeded'); expect(kit.getRootDir(argv)).toBe(path.resolve('/p')); expect(kit.getRootDir([])).toBe(process.cwd());
  });
  it('UVE:457 the project setting wins, the rest of the user setting stays and a hostile key is dropped', () => {
    const home = tmp(); const root = tmp(); const put = (d, text) => { fs.mkdirSync(path.join(d, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(d, '.ukit/storage/config.json'), text); };
    put(home, '{"plane":{"stage":"off","model":"m"},"list":[1,2]}'); put(root, '{"plane":{"stage":"shadow"},"list":[3],"__proto__":{"polluted":true}}');
    const merged = kit.readMergedConfig(root, home); expect(merged).toEqual({ plane: { stage: 'shadow', model: 'm' }, list: [3] }); expect({}.polluted).toBeUndefined(); expect(merged.polluted).toBeUndefined();
    put(root, 'not json'); expect(kit.readMergedConfig(root, home).plane.stage).toBe('off'); expect(kit.readMergedConfig(null, home).list).toEqual([1, 2]);
  });
  it('UVE:457 standard input is read whole, and one that is longer than the limit gives null without being kept', () => {
    const read = (arg) => `const t = await kit.readStdin(${arg}); console.log(t === null ? 'null' : t.length);`; const word = 'é'.repeat(50_000);
    expect(node(read(''), word).stdout.trim()).toBe('50000'); expect(node(read('100000'), word).stdout.trim()).toBe('50000'); expect(node(read('99999'), word).stdout.trim()).toBe('null');
  });
  it('UVE:457 a script knows it was started directly, also through a symlinked folder, and stays quiet when imported', () => {
    const d = tmp(); fs.mkdirSync(path.join(d, 'real')); const file = path.join(d, 'real/s.mjs'); fs.symlinkSync(path.join(d, 'real'), path.join(d, 'link'), 'junction');
    fs.writeFileSync(file, `import { isDirectRun } from ${JSON.stringify(new URL(`file://${KIT}`).href)};\nif (isDirectRun(import.meta.url)) console.log('ran');\n`); fs.writeFileSync(path.join(d, 'user.mjs'), "import './real/s.mjs';\n");
    const run = (f) => spawnSync(process.execPath, [f], { encoding: 'utf8', timeout: 20_000 }).stdout.trim();
    expect([run(file), run(path.join(d, 'link/s.mjs')), run(path.join(d, 'user.mjs'))]).toEqual(['ran', 'ran', '']);
  });
  it('UVE:457 a message for the user reaches a closed-down process and package managers are read from package.json', () => {
    expect(JSON.parse(node("kit.emitSystemMessage('hết giờ'); process.exit(0);").stdout)).toEqual({ systemMessage: 'hết giờ' });
    expect(['pnpm@9', 'YARN@1', 'bun@1', 'npm@10', 'x@1', undefined].map((packageManager) => kit.getDeclaredPackageManager({ packageManager }))).toEqual(['pnpm', 'yarn', 'bun', 'npm', null, null]);
  });
});
