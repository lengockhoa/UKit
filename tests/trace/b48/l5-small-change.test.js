// @test-size large
// b48 lane 5: a small defect fix through the ordinary installed path: the project's own index tools find it, safe-patch
// changes it, verify-context names the tests and the installed mission judges the result (V5-15 narrow implementation).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck, edit, events } from './l5-cargo.js';
import { commitAll, mkBase, packPrefix, project, readJson, REPO, sha256, ukit, write } from './l5-installed.js';

const t = (from, name, call, want) => `import { test } from 'node:test'; import assert from 'node:assert';\nimport { ${name} } from '../src/${from}.js';\ntest('${name}', () => assert.equal(${call}, ${want}));\n`;
const FILES = {
  'package.json': '{"name":"shop","type":"module","scripts":{"test":"node --test"}}\n',
  '.gitignore': '.claude/\n.codex/\n.agents/\n.omp/\n.ukit/\n.cache/\nCLAUDE.md\nAGENTS.md\nPROJECT_IMPORTANT.md\ndocs/\n',
  'src/price.js': 'export function applyDiscount(price, percent) {\n  return price - price * percent;\n}\n',
  'src/cart.js': "import { applyDiscount } from './price.js';\nexport function cartTotal(items, percent) {\n  return applyDiscount(items.reduce((sum, i) => sum + i.price, 0), percent);\n}\n",
  'src/greet.js': 'export function greet(name) { return `hello ${name}`; }\n',
  'tests/price.test.js': t('price', 'applyDiscount', 'applyDiscount(100, 10)', 90),
  'tests/cart.test.js': t('cart', 'cartTotal', 'cartTotal([{ price: 60 }, { price: 40 }], 10)', 90),
  'tests/greet.test.js': t('greet', 'greet', "greet('a')", "'hello a'"),
};
const FIX = ['price * percent;', 'price * percent / 100;'];
const PRICE = 'node --test tests/price.test.js'; const CART = 'node --test tests/cart.test.js';
let base; let prefix; let seed; let n = 0;
beforeAll(() => { base = mkBase('small'); prefix = packPrefix(base); seed = project(base, 'seed', FILES, prefix); commitAll(seed); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const fresh = () => { const root = path.join(base, `p${n += 1}`); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true }); return root; };
const run = (root, cmd, args, env = {}) => { const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', env: { ...prefix.env, ...env }, timeout: 120_000 }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const tool = (root, name, args, dir = path.join(root, '.claude/ukit/index')) => run(root, process.execPath, [path.join(dir, `${name}.mjs`), ...args]);
const shell = (root, command) => { const r = spawnSync(command, { cwd: root, shell: true, encoding: 'utf8', env: prefix.env, timeout: 120_000 }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const line = (out, key) => new RegExp(`^${key}: (.*)$`, 'm').exec(out)?.[1] ?? '';
const mission = (root, args, env) => { const r = ukit(prefix, root, ['mission', ...args], env); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const S = { mission: (root, args) => mission(root, args) };
const close = (root) => closeCheck(S, root);
const patch = (root, [from, to] = FIX, extra = [], dir) => tool(root, 'safe-patch', ['--json', '--file', 'src/price.js', '--anchor', 'return price', '--old', from, '--new', to, ...extra], dir);
const runs = (root) => events(root, 'verify.run').map((e) => e.data);
const verify = (root, id, command, env) => mission(root, ['verify', id, 'test', command, '--run', '--files', 'src/price.js'], env).code;
const changed = (root) => spawnSync('git', ['diff', '--name-only'], { cwd: root, encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);
/** Tests the installed verify-context selects for src/price.js. */
const selected = (root, dir) => [...new Set(line(tool(root, 'verify-context', ['--target', 'src/price.js', 'fix discount'], dir).out, 'commands').match(/tests\/\w+\.test\.js/g) ?? [])].sort();

describe('b48 l5: a small change through the installed path', () => {
  it('V5-15:081 V5-15:082 the reported symptom leads to the function that owns the defect, its callers and the expected effect', () => {
    const root = fresh();
    expect(shell(root, CART).code).toBe(1); // the symptom is reported on the cart
    const triage = tool(root, 'triage', ['AssertionError cartTotal discount']).out;
    expect(line(triage, 'suspects')).toBe('src/cart.js, src/price.js');
    const owner = tool(root, 'query-index', ['applyDiscount']).out;
    expect(owner).toMatch(/1\. src\/price\.js[\s\S]*symbol_exact:applyDiscount[\s\S]*1: export function applyDiscount/);
    const impact = tool(root, 'resolve-context', ['--target', 'src/price.js', 'fix discount']).out;
    expect(line(impact, 'callers')).toBe('src/cart.js, tests/price.test.js');
    // the mechanism, reproduced: compensating in the cart hides the symptom and leaves the owner wrong
    edit(root, 'src/cart.js', [', percent);', ', percent / 100);']);
    expect([shell(root, CART).code, shell(root, PRICE).code]).toEqual([0, 1]);
    edit(root, 'src/cart.js', [', percent / 100);', ', percent);']);
    mission(root, ['capture', 'Fix the discount in src/price.js: ten percent of 100 must give 90.']);
    expect(verify(root, 'all', PRICE)).toBe(1);
    expect(runs(root)[0]).toMatchObject({ status: 'failed', expected: [{ text: expect.stringContaining('ten percent of 100 must give 90') }], observed: { exitCode: 1 } });
    expect(patch(root).code).toBe(0);
    expect([shell(root, CART).code, shell(root, PRICE).code]).toEqual([0, 0]);
  }, 120_000);

  it('V5-15:281 V5-15:092 the same small change works through the tools every host is given: route, patch, selected tests, verdict', () => {
    for (const [engine, dir] of [['claude-code', '.claude/ukit/index'], ['codex', '.codex/ukit/index'], ['omp', '.claude/ukit/index']]) {
      const root = fresh(); const at = path.join(root, dir);
      const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
      mission(root, ['capture', 'Fix the discount in src/price.js: ten percent of 100 must give 90.'], { UKIT_HOST: engine });
      expect(tool(root, 'route-task', ['fix cartTotal discount wrong'], at).out, engine).toMatch(/playbook: bug-fix/);
      const tests = selected(root, at);
      expect(tests, engine).toEqual(['tests/cart.test.js', 'tests/price.test.js']);
      const command = `node --test ${tests.join(' ')}`;
      expect(verify(root, 'all', command, { UKIT_HOST: engine }), engine).toBe(1);
      expect(patch(root, FIX, [], at).code, engine).toBe(0);
      expect(changed(root), engine).toEqual(['src/price.js']);
      expect(spawnSync('git', ['diff', '--numstat'], { cwd: root, encoding: 'utf8' }).stdout.trim(), engine).toBe('1\t1\tsrc/price.js');
      expect(close(root).verdict, engine).toBe('not-closable');
      expect(verify(root, 'all', command, { UKIT_HOST: engine }), engine).toBe(0);
      expect(close(root).verdict, engine).toBe('closable');
      expect(runs(root).map((r) => [r.status, r.producer.engine, r.candidate.head]), engine).toEqual([['failed', engine, head], ['passed', engine, head]]);
    }
  }, 180_000);

  it('V5-15:290 a packaging defect that leaves the source tests green breaks the installed path, and reinstalling repairs it', () => {
    const root = fresh();
    const rel = '.claude/ukit/index/safe-patch.mjs';
    const imported = [...fs.readFileSync(path.join(root, rel), 'utf8').matchAll(/from '(\.[^']+)'/g)].map((m) => path.join(path.dirname(rel), m[1]))[0];
    expect(fs.existsSync(path.join(root, imported)), imported).toBe(true);
    fs.renameSync(path.join(root, imported), path.join(root, 'gone.mjs')); // as if the package had not shipped it
    const source = tool(root, 'safe-patch', ['--json', '--file', 'src/greet.js', '--anchor', 'hello', '--old', 'hello', '--new', 'hi'], path.join(REPO, 'template_project/.claude/ukit/index'));
    expect(source.code, source.out).toBe(0);
    expect(patch(root)).toMatchObject({ code: 1, out: expect.stringContaining('ERR_MODULE_NOT_FOUND') });
    expect(changed(root)).toEqual(['src/greet.js']);
    expect(ukit(prefix, root, ['install']).status).toBe(0);
    expect(patch(root).code).toBe(0);
    expect(shell(root, PRICE).code).toBe(0);
  }, 120_000);

  it('V5-15:087 V5-15:445 the packaged and installed tools are the edited source, byte for byte and in what they do', () => {
    const root = fresh();
    const list = (dir, rel = '') => fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(dir, path.join(rel, e.name)) : /\.mjs$/.test(e.name) ? [path.join(rel, e.name)] : []));
    const source = path.join(REPO, 'template_project/.claude/ukit');
    const files = [...list(source, 'index'), ...list(source, 'runtime')];
    expect(files.length).toBeGreaterThan(100);
    for (const at of [path.join(prefix.pkg, 'template_project/.claude/ukit'), path.join(root, '.claude/ukit'), path.join(root, '.codex/ukit')]) {
      expect(files.filter((f) => !fs.existsSync(path.join(at, f)) || sha256(path.join(at, f)) !== sha256(path.join(source, f))), at).toEqual([]);
    }
    tool(root, 'refresh-index', []);
    for (const [name, args] of [['triage', ['AssertionError cartTotal discount']], ['resolve-context', ['--target', 'src/price.js', 'fix discount']], ['verify-context', ['--target', 'src/price.js', 'fix discount']]]) {
      const a = tool(root, name, args, path.join(source, 'index')); const b = tool(root, name, args);
      expect(b.out, name).toContain('price');
      expect(b, name).toEqual(a);
    }
    mission(root, ['capture', 'Fix the discount in src/price.js: ten percent of 100 must give 90.']);
    const cli = spawnSync(process.execPath, [path.join(REPO, 'bin/ukit'), 'mission', 'close-check', '--json'], { cwd: root, env: prefix.env, encoding: 'utf8' });
    expect(cli.status).toBe(1);
    expect(cli.stdout).toBe(ukit(prefix, root, ['mission', 'close-check', '--json']).stdout);
  }, 120_000);

  it('V5-15:097 V5-15:289 V5-15:098 a finding is reused while the file is unchanged, lapses with a corrective change and is rebuilt under the same ids', () => {
    const root = fresh();
    mission(root, ['capture', 'Fix the discount in src/price.js: ten percent of 100 must give 90.']);
    patch(root); expect(verify(root, 'all', PRICE)).toBe(0);
    const first = close(root);
    expect(first).toMatchObject({ verdict: 'closable', stale: [] });
    expect(close(root)).toEqual(first); // reused: a second reader needs no new run
    expect(runs(root)).toHaveLength(1);
    edit(root, 'src/greet.js', ['hello', 'hi']); // outside the finding's scope
    expect(close(root).verdict).toBe('closable');
    patch(root, ['price * percent / 100', '(price * percent) / 100']); // a corrective change of the proven file
    expect(close(root)).toMatchObject({ verdict: 'not-closable', stale: [{ id: 'R-1', files: ['src/price.js'] }], items: ['R-1: stale evidence (src/price.js)'] });
    expect(verify(root, 'all', PRICE)).toBe(0);
    const again = close(root);
    expect(again.verdict).toBe('closable');
    const ids = (c) => c.audit.map((a) => [a.id, a.promptId, ...new Set(a.results.map((r) => r.acId))]);
    expect(ids(again)).toEqual(ids(first));
    expect(ids(first)).toEqual([['R-1', 'P-1', 'AC-1']]);
    expect(runs(root).map((r) => r.expected)).toEqual([runs(root)[0].expected, runs(root)[0].expected]);
  }, 120_000);

  it('V5-15:091 V5-15:299 V5-15:100 each run keeps its trigger, input, result, side effect, candidate and host apart from the others', () => {
    const root = fresh();
    mission(root, ['capture', 'Fix the discount in src/price.js: ten percent of 100 must give 90.']);
    const look = "node .claude/ukit/index/resolve-context.mjs --target src/price.js 'fix discount'";
    const apply = "node .claude/ukit/index/safe-patch.mjs --json --file src/price.js --anchor 'return price' --old 'price * percent;' --new 'price * percent / 100;'";
    verify(root, 'all', PRICE, { UKIT_HOST: 'codex' });
    verify(root, 'all', look, { UKIT_HOST: 'claude-code' });
    verify(root, 'all', apply, { UKIT_HOST: 'claude-code' });
    verify(root, 'all', PRICE, { UKIT_HOST: 'omp' });
    const [before, read, wrote, after] = runs(root);
    expect(runs(root).map((r) => [r.command, r.status, r.observed.exitCode, r.producer.engine])).toEqual([[PRICE, 'failed', 1, 'codex'], [look, 'passed', 0, 'claude-code'], [apply, 'passed', 0, 'claude-code'], [PRICE, 'passed', 0, 'omp']]);
    expect(read.observed.output).toMatch(/tests\/cart\.test\.js/); // what it returned
    expect(wrote.observed.output).toContain(`"sha256":"${sha256(path.join(root, 'src/price.js'))}"`); // the bytes it left behind
    // the candidate each run left behind: the read did not move it, the patch did, the last check judged the patched one
    expect(read.candidate).toEqual(before.candidate);
    expect(wrote.candidate.head).toBe(before.candidate.head);
    expect(wrote.candidate.dirtySha).not.toBe(before.candidate.dirtySha);
    expect(after.candidate).toEqual(wrote.candidate);
    for (const r of runs(root)) expect(r).toMatchObject({ env: { platform: process.platform, arch: process.arch }, observed: { timedOut: false, durationMs: expect.any(Number) } });
    expect(before.observed.sha256).not.toBe(after.observed.sha256);
  }, 120_000);

  it('V5-15:296 V5-15:300 an unobserved requirement stays open with what it needs, also when the accepted master gains it later', () => {
    const root = fresh();
    const one = '# Master\n\n- AC-1: `src/price.js` gives 90 for ten percent of 100.\n'; const two = '- AC-2: `src/price.js` never returns a negative price.\n';
    write(root, 'docs/master.md', one);
    mission(root, ['capture', '--master', 'docs/master.md']);
    patch(root); expect(verify(root, 'AC-1', PRICE)).toBe(0);
    expect(close(root)).toMatchObject({ verdict: 'closable', requirements: { total: 1, satisfied: 1 } });
    write(root, 'docs/master.md', one + two); // the revision the owner now accepts
    mission(root, ['capture', '--master', 'docs/master.md']);
    const open = close(root);
    expect(open.verdict).toBe('not-closable');
    expect(open.requirements.satisfied).toBeLessThan(open.requirements.total);
    const revision = open.audit.at(-1).promptId;
    expect(revision).not.toBe(open.audit[0].promptId);
    expect(open.audit[0]).toMatchObject({ id: 'R-1', outcome: 'satisfied' }); // proven for the revision it was run on
    expect(open.items).toContain(`${open.audit.at(-1).id}: no verified AC evidence`);
    expect(mission(root, ['status']).out).toMatch(/AC-2: `src\/price\.js` never returns a negative price/);
    // a run that does not pass is no observation
    const bound = "node -e \"import('./src/price.js').then((m) => process.exit(m.applyDiscount(1, 200) < 0 ? 1 : 0))\"";
    expect(verify(root, 'all', bound)).toBe(1);
    expect(close(root).items).toEqual([...open.items, 'R-1: stale evidence (later-run-failed)']); // the failed run was about R-1 as well
    patch(root, ['price - price * percent / 100', 'Math.max(0, price - price * percent / 100)']);
    expect(verify(root, 'all', `${PRICE} && ${bound}`)).toBe(0);
    expect(close(root)).toMatchObject({ verdict: 'closable', items: [] });
  }, 120_000);

  it('V5-15:089 V5-15:298 the owner\'s settings and the refusals that protect the file survive the change, a reinstall and a resumed session', () => {
    const root = fresh();
    const settings = path.join(root, '.claude/settings.json'); const config = path.join(root, '.ukit/storage/config.json');
    const s = readJson(settings); s.permissions.deny = [...(s.permissions.deny ?? []), 'Read(./private/**)']; s.env = { ...s.env, SHOP_MODE: 'strict' };
    fs.writeFileSync(settings, `${JSON.stringify(s, null, 2)}\n`);
    fs.writeFileSync(config, `${JSON.stringify({ ...readJson(config), shopNote: 'owner' }, null, 2)}\n`);
    mission(root, ['capture', 'Fix the discount in src/price.js: ten percent of 100 must give 90.', '--session', 'one']);
    const seen = sha256(path.join(root, 'src/price.js'));
    expect(patch(root, FIX, ['--expect-sha', seen]).code).toBe(0);
    const text = fs.readFileSync(path.join(root, 'src/price.js'), 'utf8');
    expect(patch(root, ['price * percent / 100', 'price'], ['--expect-sha', seen])).toMatchObject({ code: 1, out: expect.stringContaining('Stale snapshot') });
    expect(tool(root, 'safe-patch', ['--file', '../outside.js', '--anchor', 'a', '--old', 'a', '--new', 'b'])).toMatchObject({ code: 1, out: expect.stringContaining('escapes project root') });
    expect(fs.readFileSync(path.join(root, 'src/price.js'), 'utf8')).toBe(text);
    expect(verify(root, 'all', PRICE)).toBe(0);
    expect(ukit(prefix, root, ['install']).status).toBe(0);
    expect(readJson(settings).permissions.deny).toContain('Read(./private/**)');
    expect(readJson(settings).env.SHOP_MODE).toBe('strict');
    expect(readJson(config).shopNote).toBe('owner');
    expect(fs.readFileSync(path.join(root, 'src/price.js'), 'utf8')).toBe(text);
    expect(mission(root, ['restore', '--session', 'two']).out).toContain('ten percent of 100 must give 90');
    expect(close(root).verdict).toBe('closable');
    expect(selected(root)).toEqual(['tests/cart.test.js', 'tests/price.test.js']);
  }, 120_000);

  it('V5-15:293 V5-15:295 the diagnostic names a runnable check, also after its index is damaged inside the fixture', () => {
    const root = fresh();
    const ask = () => tool(root, 'triage', ['AssertionError cartTotal discount']).out;
    const good = ask();
    const check = line(good, 'test');
    expect(check).toBe('npm test -- tests/cart.test.js');
    expect(shell(root, check).code).toBe(1);
    for (const f of fs.readdirSync(path.join(root, '.cache/index'))) if (f.endsWith('.json')) fs.writeFileSync(path.join(root, '.cache/index', f), '{broken');
    const healed = ask();
    expect(healed).toContain('stale index refreshed');
    expect(healed.replace(/^.*stale index refreshed.*\n/, '')).toBe(good.replace(/^.*stale index refreshed.*\n/, ''));
    expect(() => readJson(path.join(root, '.cache/index/files.json'))).not.toThrow();
    expect(changed(root)).toEqual([]);
    expect(patch(root).code).toBe(0);
    expect(shell(root, check).code).toBe(0);
  }, 120_000);

  it('V5-15:181 the selected tests are the ones that catch the defect, and the release obligation is a separate gate', () => {
    const root = fresh();
    write(root, 'docs/plan.json', JSON.stringify({ objective: 'fix and ship', milestones: [{ id: 'M1', title: 'fix' }], releaseGates: ['release-verify'] }));
    mission(root, ['capture', 'Fix the discount in src/price.js: ten percent of 100 must give 90.']);
    expect(mission(root, ['plan', 'set', 'docs/plan.json']).code).toBe(0);
    mission(root, ['plan', 'candidate', spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim(), '1.0.0']);
    const tests = selected(root);
    expect(tests).toEqual(['tests/cart.test.js', 'tests/price.test.js']); // the unrelated greeting test is not owed
    expect(tests.map((f) => shell(root, `node --test ${f}`).code)).toEqual([1, 1]);
    patch(root);
    expect(tests.map((f) => shell(root, `node --test ${f}`).code)).toEqual([0, 0]);
    expect(verify(root, 'all', `node --test ${tests.join(' ')}`)).toBe(0);
    expect(mission(root, ['guard', 'npm', 'publish'])).toMatchObject({ code: 1, out: expect.stringContaining('missing: release-verify') });
    expect(mission(root, ['plan', 'evidence', 'release-verify', 'run-1']).code).toBe(0);
    expect(mission(root, ['guard', 'npm', 'publish']).code).toBe(0);
  }, 120_000);
});
