// @test-size large
// b48 lane 5: the audit of the 48 test files removed since v4.0.0-rc.1. The record holds, per case, where it went and what
// the old file still says about today's tree; every statement is worked out again here from the tree itself.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { edit } from './l5-cargo.js';
import { mkBase, packPrefix, project, readJson, repoCopy, ukit } from './l5-installed.js';
import { REPO, evaluate, retained } from './l5-removals.js';
import { repo as uveRepo } from '../b27/_uve-fixture.js';

const RECORD = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-removals.json'));
const by = (d) => RECORD.removed.filter((r) => r.disposition === d);
const kept = by('kept'); const replaced = by('replaced'); const held = [...kept, ...replaced];
let base; let now;
beforeAll(() => { base = mkBase('removals'); now = retained(); }, 120_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const vitest = (root, files) => { const out = path.join(base, `r${Math.random()}.json`); spawnSync(process.execPath, [path.join(root, 'node_modules/vitest/vitest.mjs'), 'run', '--reporter=json', `--outputFile=${out}`, ...files], { cwd: root, encoding: 'utf8', timeout: 170_000 }); return new Map(readJson(out).testResults.map((f) => [path.relative(fs.realpathSync(root), f.name).split(path.sep).join('/'), f.assertionResults])); };
const failed = (list) => list.filter((a) => a.status === 'failed').map((a) => a.title).sort();

describe('b48 l5: what became of the removed tests', () => {
  it('V5-13:321 V5-13:331 every removed case is held by a named test of this tree that was seen to pass, or its subject is gone', () => {
    expect(RECORD.removed).toHaveLength(48); expect(new Set(RECORD.removed.map((r) => r.file)).size).toBe(48);
    expect(evaluate(RECORD, REPO, now)).toEqual([]);
    for (const r of held) for (const c of r.cases.filter((x) => x.now !== 'not-adopted')) {
      const run = RECORD.retained[c.into]; expect(run, c.into).toBeTruthy(); // the observed run of the file that holds it
      expect([c.into, run.failed, run.passed > 0]).toEqual([c.into, 0, true]);
    }
  });

  it('V5-13:327 old and retained coverage, check by check: a few cases changed what they assert and four files were rewritten for a field that came back in another shape, each with its reason', () => {
    const all = kept.flatMap((r) => r.cases); const count = (k) => all.filter((c) => c.now === k).length;
    // every kept case is one of the three; a case may move to 'updated' (with its reason, below) but none may leave the record
    expect({ files: kept.length, cases: count('same-body') + count('same-checks') + count('updated') }).toEqual({ files: 24, cases: all.length }); expect(all).toHaveLength(843); expect(count('updated')).toBeLessThan(30);
    for (const c of all.filter((x) => x.now === 'updated')) { expect(c.why.length, c.title).toBeGreaterThan(10); expect(c.nowChecks.length, c.title).toBe(c.checksAfter); expect(c.checksAfter, c.title).toBeGreaterThanOrEqual(c.checksBefore); }
    expect(replaced).toHaveLength(4); for (const c of replaced.flatMap((r) => r.cases)) { expect(c.why).toMatch(/c(?:a|o)me back/); if (c.now !== 'not-adopted') expect((c.fileChecks ?? c.nowChecks).length, c.title).toBeGreaterThan(0); }
    expect(all.filter((c) => c.now === 'same-checks').every((c) => c.checks.length > 0)).toBe(true);
  });

  it('V5-13:328 the removed cases without a successor are inapplicable for a stated, still true reason', () => {
    const gone = by('subject-removed'); const rejected = by('change-rejected'); const rows = by('rows-withdrawn');
    expect([gone.length, rejected.length, rows.length, held.length].reduce((a, b) => a + b)).toBe(48);
    for (const r of gone) { expect(r.modules.length, r.file).toBeGreaterThan(0); for (const m of r.modules) expect(fs.existsSync(path.join(REPO, m)), m).toBe(false); }
    const text = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
    expect(text('template_project/.claude/ukit/index/uve.mjs')).not.toMatch(/declaredRuntimeFiles|attemptOf/);
    expect(readJson(path.join(REPO, 'package.json')).files.some((f) => /^(?!!).*speed-compare/.test(f))).toBe(false);
    for (const r of [...rejected, ...rows]) expect(r.scope, r.file).toMatch(/rejected|reverted|not in the package|no row was accepted/);
  });

  it('V5-13:322 two files with the same cases really cover the same behaviour: one defect fails the same cases in both', () => {
    const root = repoCopy(base, 'dup'); const pair = ['tests/core/fixNounOutputSpecReadOnly.core.test.js', 'tests/index/fixNounOutputSpecReadOnly.test.js'];
    const shared = (r) => { const [a, b] = pair.map((f) => new Set(r.get(f).map((x) => x.title))); return [...a].filter((t) => b.has(t)); };
    const before = vitest(root, pair); const titles = shared(before); expect(titles.length).toBeGreaterThan(40);
    for (const f of pair) expect(failed(before.get(f))).toEqual([]);
    edit(root, 'template_project/.claude/ukit/index/publication-intent.mjs', ['const fixNouns = /\\bfix(?:es)?(?:', 'const fixNouns = /\\bnofix(?:es)?(?:']);
    const after = vitest(root, pair); const [a, b] = pair.map((f) => failed(after.get(f)).filter((t) => titles.includes(t)));
    expect(a.length).toBeGreaterThan(0); expect(b).toEqual(a);
  }, 400_000);

  it('V5-13:326 no removal hides a failure: each old case that fails today passes in its new form, tested a rejected change, or safe where users meet it', async () => {
    const hidden = []; for (const r of RECORD.removed) for (const t of r.failsInOldForm ?? []) {
      if (held.includes(r)) { const c = r.cases.find((x) => x.title.startsWith(t.slice(0, 150))); if (!c || (c.now === 'not-adopted' ? !c.why : RECORD.retained[c.into].failed)) hidden.push(t); } else if (!r.scope) hidden.push(t);
    }
    expect(hidden).toEqual([]);
    const fails = by('change-rejected').filter((r) => r.failsInOldForm).map((r) => path.basename(r.file)).sort();
    expect(fails).toEqual(['r2-uve-detect.test.js', 'r2-uve-provenance.test.js', 'w11StampInstalledOnly.test.js']);
    // the stamp: a folder without UKit is left as it was by the installed commands that read identity
    const prefix = packPrefix(base); project(base, 'has-ukit', { 'package.json': '{"name":"i"}\n' }, prefix); const foreign = project(base, 'foreign', { 'package.json': '{"name":"f"}\n' }); const seen = fs.readdirSync(foreign);
    for (const args of [['memory', 'recall', 'x'], ['memory', 'export'], ['memory', 'learn', 'x'], ['status']]) { expect(ukit(prefix, foreign, args).status, args.join(' ')).toBe(1); expect(fs.readdirSync(foreign)).toEqual(seen); }
    // the setup file: a broken dependency of it is never skipped, with or without the native reader
    const p = await uveRepo(undefined, { extraBase: { 'vitest.config.js': "export default { test: { setupFiles: ['./tests/boot.js'] } };\n", 'tests/boot.js': "import { seed } from '../src/seed.js';\nglobalThis.BOOT = seed;\n", 'src/seed.js': 'export const seed = 1;\n' } });
    try {
      p.write('src/seed.js', "throw new Error('broken seed');\nexport const seed = 1;\n"); await p.refresh('src/seed.js');
      const plan = (await p.json(['plan', '--changed'])).body.plan; expect(plan.counts).toMatchObject({ required: 2, unaffected: 0, cached: 0 });
      expect((await p.json(['run', '--changed'])).status).not.toBe(0);
    } finally { p.cleanup(); }
  }, 400_000);

  it('V5-13:337 the judgement is made again when the tree changes: a weakened, renamed or deleted successor, or a subject that returns, is named', () => {
    const root = repoCopy(base, 'later'); expect(evaluate(RECORD, root)).toEqual([]);
    const file = 'tests/hooks/skillRouterHook.p1.a.test.js'; const abs = path.join(root, file); const good = fs.readFileSync(abs, 'utf8');
    const one = kept.flatMap((r) => r.cases).find((c) => c.into === file && c.now === 'same-body'); const mark = `'${one.title}'`; expect(good.split(mark).length).toBe(2);
    fs.writeFileSync(abs, good.replace(mark, `'another title'`)); expect(evaluate(RECORD, root).join('\n')).toContain(`"${one.title}" is not held by ${file}`);
    const at = good.indexOf(mark); const check = good.indexOf('expect(', at); fs.writeFileSync(abs, `${good.slice(0, check)}void (${good.slice(check + 7)}`); expect(evaluate(RECORD, root).join('\n')).toContain(`"${one.title}"`);
    fs.unlinkSync(abs); expect(evaluate(RECORD, root).filter((l) => l.includes(file)).length).toBeGreaterThan(3);
    fs.writeFileSync(abs, good); expect(evaluate(RECORD, root)).toEqual([]);
    const m = by('subject-removed')[0].modules[0]; fs.mkdirSync(path.dirname(path.join(root, m)), { recursive: true }); fs.writeFileSync(path.join(root, m), 'export {};\n');
    expect(evaluate(RECORD, root).join('\n')).toContain(`its subject ${m} exists again`);
  }, 300_000);
});
