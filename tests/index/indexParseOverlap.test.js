import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildCodeIndex, extractImports, extractSymbols } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-parse-overlap-'));
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

// Each text alone, so it holds none of the words the other patterns look for.
const SYMBOLS = [
  ['a.js', 'export async function run() {}', ['function run']],
  ['a.ts', 'export abstract class Box {}', ['class Box']],
  ['a.js', 'const f = (a) => a;', ['callable f']],
  ['a.js', 'let g = async x => x;', ['callable g']],
  ['a.js', 'export default function main() {}', ['default-function main', 'default-export default']],
  ['a.js', 'export default class App {}', ['default-class App', 'default-export default']],
  ['a.js', 'export default thing;', ['default-reference thing', 'default-export default']],
  ['a.js', "defineOptions({ name: 'One' })", ['component-name One']],
  ['a.js', "defineComponent({ name: 'Two' })", ['component-name Two']],
  ['a.js', "export default { name: 'Three' }", ['component-name Three', 'default-export default']],
  ['a.js', '  function local() {}', ['local-function local']],
  ['a.js', 'var h = function () {}', ['callable h']],
  ['a.js', 'class K {\n  go() {}\n}', ['local-class K', 'method go']],
  ['a.js', 'window.a = 1;', ['global a']],
  ['a.js', 'globalThis.b = 1;', ['global b']],
  ['a.js', "global['c'] = 1;", ['global c']],
  ['a.js', 'app.config.globalProperties.$d = 1;', ['global $d']],
  ['a.js', 'Vue.prototype.$e = 1;', ['global $e']],
  ['a.js', "app.provide('f1', 1);", ['global f1']],
  ['a.js', "vueApp.component('G1', x);", ['global G1']],
  ['a.js', 'x = { methods: {\n save() { }\n} }', ['method save']],
  ['a.js', 'export { p as q };', ['named-export q']],
];
const IMPORTS = [
  ["import x from './a'", 'import'], ["import('./a')", 'dynamic-import'], ["require('./a')", 'require'],
  ["export { x } from './a'", 're-export'], ["export * from './a'", 're-export-all'],
];
const CALLERS = ['export async function run() { go(); }', 'function run() { go(); }', 'export const run = (a) => { go(a); };', 'const run = async a => { go(a); };'];

describe('index parsing', () => {
  it('finds every kind of name in a text that holds nothing else', () => {
    for (const [file, text, want] of SYMBOLS) {
      const found = extractSymbols(file, text).map((s) => `${s.type} ${s.name}`);
      for (const name of want) expect(found, text).toContain(name);
    }
    for (const [text, kind] of IMPORTS) expect(extractImports('a.js', text).map((i) => `${i.kind} ${i.to}`), text).toContain(`${kind} ./a`);
    expect(extractSymbols('a.js', 'x = 1;')).toEqual([]);
  });

  it('finds the caller of a call in every form of function, each in a file of its own', async () => {
    const root = path.join(base, 'callers'); fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    CALLERS.forEach((text, i) => fs.writeFileSync(path.join(root, `src/c${i}.js`), `${text}\n`));
    await buildCodeIndex({ rootDir: root });
    const calls = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/calls.json'), 'utf8')).items;
    CALLERS.forEach((source, i) => expect(calls, source).toContainEqual({ filePath: `src/c${i}.js`, symbol: 'run', exported: source.startsWith('export'), calls: ['go'] }));
  });

  it.skipIf(process.platform === 'win32')('gives the same index whether the native answer comes at once, late or never', async () => {
    // Stands in for the program: strips by marking the text, answers after the given time, or refuses.
    const program = (name, body) => { const f = path.join(base, name); fs.writeFileSync(f, `#!${process.execPath}\nconst fs = require('fs'); const q = JSON.parse(fs.readFileSync(0)); const say = (o) => process.stdout.write(JSON.stringify({ protocol: q.protocol, ...o }) + '\\n');\n${body}\n`, { mode: 0o755 }); return f; };
    const answer = (ms) => `if (q.op === 'handshake') say({ ok: true, name: 'ukit-native', capabilities: ['strip'] });
else if (q.op === 'strip') { fs.appendFileSync(__filename + '.ops', q.op); setTimeout(() => say({ ok: true, files: q.files.map((p) => ({ path: p, stripped: "import './native-answer.js'\\n" })) }), ${ms}); }
else say({ ok: false, error: { code: 'unknown-op' } });`;
    const build = async (name, bin) => {
      const root = path.join(base, `p-${name}`); fs.mkdirSync(path.join(root, 'src'), { recursive: true });
      for (let i = 0; i < 40; i += 1) fs.writeFileSync(path.join(root, `src/m${i}.js`), `import './m${(i + 1) % 40}.js';\nexport function f${i}() { return g(${i}); }\n`);
      const kept = { on: process.env.UKIT_NATIVE, bin: process.env.UKIT_NATIVE_BIN };
      Object.assign(process.env, { UKIT_NATIVE: bin ? '1' : '0', UKIT_NATIVE_BIN: bin ?? '' });
      try { await buildCodeIndex({ rootDir: root }); } finally {
        for (const [k, v] of [['UKIT_NATIVE', kept.on], ['UKIT_NATIVE_BIN', kept.bin]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
      const read = (f) => JSON.parse(fs.readFileSync(path.join(root, '.cache/index', f), 'utf8')).items;
      return { symbols: read('symbols.json'), calls: read('calls.json'), imports: read('imports.json') };
    };
    const js = await build('js', null);
    expect(js.imports).toHaveLength(40);
    const bins = { quick: program('quick', answer(0)), late: program('late', answer(400)), refuses: program('refuses', "say(q.op === 'handshake' ? { ok: true, name: 'ukit-native', capabilities: ['strip'] } : { ok: false, error: { code: 'internal' } });") };
    for (const name of ['quick', 'late']) {
      const seen = await build(name, bins[name]);
      expect(fs.readFileSync(`${bins[name]}.ops`, 'utf8'), name).toBe('strip');
      expect(new Set(seen.imports.map((i) => i.to)), name).toEqual(new Set(['./native-answer.js']));
      expect(seen.imports.map((i) => i.from), name).toEqual(js.imports.map((i) => i.from));
      expect([seen.symbols, seen.calls], name).toEqual([js.symbols, js.calls]);
    }
    expect(await build('refuses', bins.refuses)).toEqual(js);
  });
});
