// @test-size heavy — breaks every command and every package path in copies of the repository
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO, mkBase, readJson, repoCopy } from './l5-installed.js';

const map = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-suite-map.json'));
const TIMEOUT = 175_000;
let base; const copies = {};
beforeAll(() => { base = mkBase('suitecov'); copies.commands = repoCopy(base, 'c'); copies.paths = repoCopy(base, 'p'); }, 240_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

const mark = (key) => `[path down: ${key}]`;
/** Makes one function throw its own mark. */
function breakIn(root, key, { file, fn }) {
  const p = path.join(root, file); const text = fs.readFileSync(p, 'utf8');
  const next = text.replace(new RegExp(`(^(?:export )?(?:async )?function ${fn}\\([\\s\\S]*?\\) \\{)`, 'm'), (x) => `${x} throw new Error('${mark(key)}');`);
  if (next === text) throw new Error(`${fn} not found in ${file}`);
  fs.writeFileSync(p, next);
}
function run(root, files) {
  const out = path.join(root, '..', `${path.basename(root)}.json`); fs.rmSync(out, { force: true });
  spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=2', '--reporter=json', `--outputFile=${out}`, ...new Set(files)], { cwd: root, encoding: 'utf8', timeout: TIMEOUT, maxBuffer: 1e8 });
  const cases = new Map();
  for (const f of readJson(out).testResults) cases.set(path.relative(fs.realpathSync(root), fs.realpathSync(f.name)), f.assertionResults.map((a) => ({ name: a.fullName, ok: a.status === 'passed', failed: a.status === 'failed', text: a.failureMessages.join('\n') })));
  return cases;
}
/** Entries whose named cases were green and do not fail once the entry's own function is down. */
function unnoticed(entries, green, broken) {
  return Object.entries(entries).filter(([key, e]) => {
    const pick = (m) => (m.get(e.test) ?? []).filter((c) => !e.case || c.name.includes(e.case));
    const good = new Set(pick(green).filter((c) => c.ok).map((c) => c.name));
    return !pick(broken).some((c) => good.has(c.name) && c.failed && (e.solo || c.text.includes(mark(key))));
  }).map(([key]) => key);
}
const dispatched = (text) => [...new Set([...text.matchAll(/^ {2}if \(command === '([a-z-]+)'\) \{/gm)].map((m) => m[1]))].sort();
/** Which part of the package a shipped code file belongs to. */
const partOf = (f) => (/^(bin|scripts\/[^/]+|src\/[^/]+|template_project\/\.claude\/(?:hooks|ukit\/[^/]+|skills\/)|template_project\/\.omp|template_user\/[^/]+)/.exec(f) ?? [f])[0];
const unmapped = (files, m) => [...new Set(files.map(partOf))].filter((p) => !m.paths[p] && !m.needsRegistry[p] && p !== m.outside.prefix).sort();

describe('V5-13:324 the remaining suite covers the package and command paths', () => {
  it('V5-13:324 every command and every part of the published package has a named test in the whole-suite plan, and a new one without a test is reported', () => {
    const index = fs.readFileSync(path.join(REPO, 'src/cli/index.js'), 'utf8');
    const missing = (text) => dispatched(text).filter((c) => !map.commands[c]);
    expect(dispatched(index).length).toBeGreaterThan(20);
    expect(missing(index)).toEqual([]);
    expect(missing(`${index}\n  if (command === 'brand-new') {\n`)).toEqual(['brand-new']);
    const r = spawnSync('npm', ['pack', '--ignore-scripts', '--dry-run', '--json'], { cwd: REPO, encoding: 'utf8', maxBuffer: 1e8, env: { ...process.env, npm_config_cache: path.join(base, 'npmc') } });
    const code = JSON.parse(r.stdout)[0].files.map((f) => f.path).filter((f) => /\.(m?js|cjs|sh|py)$|^bin\//.test(f));
    expect(unmapped(code, map)).toEqual([]);
    expect(unmapped([...code, 'src/brandnew/x.js'], map)).toEqual(['src/brandnew']);
    const planned = new Set(map.wholeSuite.batches.flatMap((b) => b.files));
    expect(planned.size).toBe(map.wholeSuite.files);
    expect(Object.values({ ...map.commands, ...map.paths, ...map.needsRegistry }).map((e) => e.test).filter((t) => !planned.has(t))).toEqual([]);
    expect(Object.keys(map.paths).filter((p) => !(map.wholeSuite.byPath[p] > 0))).toEqual([]);
  });

  for (const kind of ['commands', 'paths']) {
    it(`V5-13:324 the named tests notice when any one of the ${kind} stops working`, { timeout: 400_000 }, () => {
      const entries = map[kind]; const files = Object.values(entries).map((e) => e.test);
      const green = run(copies[kind], files);
      // Some tests see only an exit code or an empty result: those entries are broken alone, so the failure is theirs.
      const [solo, together] = [true, false].map((w) => Object.fromEntries(Object.entries(entries).filter(([, e]) => Boolean(e.solo) === w)));
      for (const [key, e] of Object.entries(solo)) {
        const before = fs.readFileSync(path.join(copies[kind], e.file)); breakIn(copies[kind], key, e);
        expect(unnoticed({ [key]: e }, green, run(copies[kind], [e.test])), key).toEqual([]);
        fs.writeFileSync(path.join(copies[kind], e.file), before);
      }
      for (const [key, e] of Object.entries(together)) breakIn(copies[kind], key, e);
      const broken = run(copies[kind], files);
      expect(unnoticed(together, green, broken)).toEqual([]);
      // The comparison itself reports an entry whose test stays green.
      expect(unnoticed(entries, green, green)).toEqual(Object.keys(entries));
    });
  }
});
