// @test-size large
// b48 lane 4 on the packed, installed UKit: the tests picked for a change against the whole suite, and test runners, a device
// bridge and manual CI reached only through their supported entry points (V5-15). Cases: 4.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { workflowReferencedPaths } from '../../../template_project/.claude/ukit/index/ci-check.mjs';
import { closeCheck, events } from './l5-cargo.js';
import { batches, commitAll, linkDeps, mkBase, packPrefix, project, REPO, testFile, ukit, write } from './l5-installed.js';

const t = (from, name, call, want) => `import { test } from 'node:test'; import assert from 'node:assert';\nimport { ${name} } from '../src/${from}.js';\ntest('${name}', () => assert.equal(${call}, ${want}));\n`;
const FILES = {
  'package.json': '{"name":"shop","type":"module","scripts":{"test":"node --test"}}\n',
  '.gitignore': '.claude/\n.codex/\n.agents/\n.omp/\n.ukit/\n.cache/\nCLAUDE.md\nAGENTS.md\nPROJECT_IMPORTANT.md\ndocs/\n',
  'src/price.js': 'export function applyDiscount(price, percent) {\n  return price - price * percent;\n}\n',
  'src/cart.js': "import { applyDiscount } from './price.js';\nexport function cartTotal(items, percent) {\n  return applyDiscount(items.reduce((sum, i) => sum + i.price, 0), percent);\n}\n",
  'src/greet.js': 'export function greet(name) { return `hello ${name}`; }\n',
  'tests/price.test.js': t('price', 'applyDiscount', 'applyDiscount(100, 10)', 90), 'tests/cart.test.js': t('cart', 'cartTotal', 'cartTotal([{ price: 30 }, { price: 20 }], 10)', 45), 'tests/greet.test.js': t('greet', 'greet', "greet('a')", "'hello a'"),
};
let base; let prefix; let seed; let n = 0;
beforeAll(() => { base = mkBase('boundary'); prefix = packPrefix(base); seed = project(base, 'seed', FILES, prefix); commitAll(seed); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const fresh = () => { const root = path.join(base, `p${n += 1}`); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true }); return root; };
const run = (root, cmd, args, env = {}) => { const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', env: { ...prefix.env, ...env }, timeout: 120_000 }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const mission = (root, args) => { const r = ukit(prefix, root, ['mission', ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const close = (root) => closeCheck({ mission }, root);
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

describe.skipIf(process.platform === 'win32')('b48 l4: verification through the supported boundary', () => {
  it('V5-15:278 the picked tests and the whole suite give the same verdicts, and a change that breaks a dependent is refused by both', () => {
    const selected = (root) => [...new Set(/^commands: (.*)$/m.exec(run(root, process.execPath, ['.claude/ukit/index/verify-context.mjs', '--target', 'src/price.js', 'fix discount']).out)?.[1].match(/tests\/\w+\.test\.js/g) ?? [])].sort();
    const journey = (mode, body) => {
      const root = fresh(); mission(root, ['capture', 'Fix the discount in src/price.js: ten percent of 100 must give 90.']);
      const tests = mode === 'full' ? [] : selected(root); const command = ['node --test', ...tests].join(' '); const verify = () => mission(root, ['verify', 'all', 'test', command, '--run', '--files', 'src/price.js']).code;
      const before = verify(); fs.writeFileSync(path.join(root, 'src/price.js'), FILES['src/price.js'].replace('price - price * percent', body)); const early = close(root).verdict; const after = verify();
      const ran = run(root, process.execPath, ['--test', '--test-reporter=tap', ...tests]).out; const ledger = events(root, 'verify.run').map(({ data: e }) => ({ keys: Object.keys(e).sort(), status: e.status, exit: e.observed?.exitCode, expected: e.expected?.map((x) => x.text), engine: e.producer?.engine, head: Boolean(e.candidate?.head), dirty: Boolean(e.candidate?.dirtySha) }));
      return { root, tests, same: { before, early, after, verdict: close(root).verdict, ledger, changed: git(root, 'diff', '--name-only') }, ran: Number(/^# tests (\d+)/m.exec(ran)[1]) };
    };
    const good = 'price - price * percent / 100'; const [full, fast] = ['full', 'fast'].map((m) => journey(m, good));
    expect(fast.tests).toEqual(['tests/cart.test.js', 'tests/price.test.js']); expect(fast.same).toEqual(full.same); expect(fast.same).toMatchObject({ before: 1, early: 'not-closable', after: 0, verdict: 'closable', changed: 'src/price.js' }); expect(fast.same.ledger.map((e) => [e.status, e.exit])).toEqual([['failed', 1], ['passed', 0]]);
    expect([full.ran, fast.ran]).toEqual([3, 2]); // less is run; nothing about time is claimed here
    // the integrated result of the fast option holds in the whole suite and in the consumer itself
    expect(run(fast.root, 'npm', ['test']).code).toBe(0); expect(run(fast.root, process.execPath, ['--input-type=module', '-e', "import { cartTotal } from './src/cart.js'; process.exit(cartTotal([{ price: 200 }], 50) === 100 ? 0 : 1)"]).code).toBe(0);
    // right for the reported number, wrong for the cart: the owner's own test is satisfied, neither option accepts it
    const bad = ['full', 'fast'].map((m) => journey(m, 'price - percent')); expect(run(bad[1].root, process.execPath, ['--test', 'tests/price.test.js']).code).toBe(0); expect(bad[1].same).toEqual(bad[0].same); expect(bad[1].same).toMatchObject({ after: 1, verdict: 'not-closable' });
  }, 240_000);

  it('V5-15:135 V5-15:393 other worker, batch and memory limits change how the runner works, and keep what its callers read from it', () => {
    // 2026-12-23: the skip below is text of a generated fixture project, not a skipped test of this repository
    const root = path.join(base, 'limits'); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true }); linkDeps(root); write(root, 'package.json', '{"name":"shop","type":"module","devDependencies":{"vitest":"*"}}\n'); const names = ['a', 'b', 'c'].map((k) => `tests/unit/${k}.test.js`); const files = (bad) => names.forEach((f, i) => write(root, f, `import { expect, it } from 'vitest';\nit('case ${i}', () => expect(${bad && i === 1 ? 2 : 1}).toBe(1));\nit.skip('later ${i}', () => {});\n`));
    const settings = path.join(root, '.ukit/storage/test-batches.json'); const go = (config) => { fs.writeFileSync(settings, JSON.stringify(config)); const r = batches(root, ['run', '--json', '--', ...names]); return { r, seen: { code: r.code, verdict: r.json.verdict, exitCode: r.json.exitCode, counts: r.json.counts, failedIds: r.json.failedIds }, work: [r.json.batches?.completed, r.json.workers] }; };
    // what the callers read: the exit code (mission verify), and verdict, counts and failed cases (release check, reports)
    for (const bad of [false, true]) {
      files(bad); const [plain, narrow, wide] = [{}, { batchFiles: 1 }, { workers: 2 }].map(go); expect(narrow.seen).toEqual(plain.seen); expect(wide.seen).toEqual(plain.seen); expect(narrow.work[0]).toBeGreaterThan(plain.work[0]); expect(wide.work[1]).toBeGreaterThan(plain.work[1] ?? 1);
      expect(plain.seen).toMatchObject(bad ? { code: 1, verdict: 'FAIL' } : { code: 0, verdict: 'PASS', failedIds: [] }); expect(plain.seen.counts.skipped).toBe(3); expect(plain.seen.failedIds).toHaveLength(bad ? 1 : 0);
      mission(root, ['capture', `Keep the unit checks green, round ${bad}.`]); expect(mission(root, ['verify', 'all', 'test', `node .claude/ukit/index/test-batches.mjs run --json -- ${names.join(' ')}`, '--run']).code).toBe(bad ? 1 : 0);
    }
    // a memory limit no machine meets: the runner says it did not finish, and no caller can take that for a pass
    files(false); const none = go({ criticalFreeMb: 1e9, lowMemWaitMs: 1 }); expect(none.seen.code).not.toBe(0); expect(none.seen.verdict).not.toBe('PASS');
  }, 240_000);

  it('V5-15:340 device tests start only when the declared device bridge answers, with the runner that belongs to them (the bridge is a local stand-in)', async () => {
    const root = path.join(base, 'device'); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true }); linkDeps(root); write(root, 'package.json', '{"name":"shop","type":"module","devDependencies":{"vitest":"*"}}\n');
    const server = net.createServer((s) => s.end('device:ready\n')); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const { port } = server.address(); await new Promise((r) => server.close(r));
    write(root, 'tests/dev/phone.test.js', `import net from 'node:net'; import { expect, it } from 'vitest';\nit('talks to the device', async () => { const text = await new Promise((ok, no) => { const s = net.connect(${port}, '127.0.0.1'); let d = ''; s.on('data', (x) => { d += x; }); s.on('end', () => ok(d)); s.on('error', no); }); expect(text).toBe('device:ready\\n'); });\n`);
    write(root, '.ukit/storage/test-batches.json', JSON.stringify({ needs: [{ kind: 'service', name: 'device bridge', tests: ['tests/dev/phone.test.js'], check: { port: `127.0.0.1:${port}` }, remedy: 'start the device bridge' }] }));
    const absent = batches(root, ['run', '--json', '--', 'tests/dev/phone.test.js']); expect(absent.code).not.toBe(0); const text = JSON.stringify(absent.json) + absent.err; expect(text).toContain('need-missing'); expect(text).toContain('device bridge'); expect(text).toContain('start the device bridge'); expect(text).not.toContain('talks to the device');
    const child = path.join(base, 'bridge.mjs'); fs.writeFileSync(child, `import net from 'node:net'; net.createServer((s) => { s.on('error', () => {}); s.end('device:ready\\n'); }).listen(${port}, '127.0.0.1', () => console.log('up'));\n`);
    const { spawn } = await import('node:child_process'); const bridge = spawn(process.execPath, [child], { stdio: ['ignore', 'pipe', 'ignore'] }); await new Promise((r) => bridge.stdout.once('data', r));
    try { const there = batches(root, ['run', '--json', '--', 'tests/dev/phone.test.js']); expect(there.code, there.err).toBe(0); expect(JSON.stringify(there.json)).toMatch(/vitest/); } finally { bridge.kill(); }
  }, 180_000);

  it('V5-15:340 V5-15:393 manual CI is dispatched once and only for an explicit request, on the exact pushed commit (gh is a stand-in)', () => {
    const wf = '.github/workflows/cross-platform-ci.yml'; const yml = fs.readFileSync(path.join(REPO, wf), 'utf8'); const root = path.join(base, 'ci'); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true }); const cli = path.join(root, '.claude/ukit/index/ci-check.mjs'); fs.rmSync(path.join(root, 'package.json')); // no Node project, so the preflight needs no yarn and no network
    write(root, wf, yml); for (const rel of workflowReferencedPaths(yml)) if (!fs.existsSync(path.join(root, rel))) write(root, rel, '// ok\n'); git(root, 'add', '-A'); git(root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'ci'); git(root, 'branch', '-M', 'main');
    const remote = path.join(base, 'remote.git'); execFileSync('git', ['init', '-q', '--bare', remote]); git(root, 'remote', 'add', 'origin', remote); git(root, 'push', '-qu', 'origin', 'main'); const sha = git(root, 'rev-parse', 'HEAD');
    write(root, '.ukit/storage/config.json', JSON.stringify({ ciCheck: { discoverDelayMs: 1, discoverAttempts: 2 } }));
    const bin = path.join(base, 'gh'); const src = fs.readFileSync(path.join(REPO, 'tests/ci/ciCheckCli.test.js'), 'utf8'); const fake = /const FAKE_GH = `([\s\S]*?)`;\n/.exec(src)[1]; fs.mkdirSync(bin); fs.writeFileSync(path.join(bin, 'gh'), Function(`return \`${fake}\``)(), { mode: 0o755 }); fs.writeFileSync(path.join(bin, 'scenario.json'), JSON.stringify({ sha, branch: 'main' }));
    const ci = (...args) => { const r = spawnSync(process.execPath, [cli, ...args, '--json'], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...prefix.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, GH_FAKE_DIR: bin } }); return { code: r.status, out: r.stdout + r.stderr }; };
    const sent = () => (fs.existsSync(path.join(bin, 'calls.log')) ? fs.readFileSync(path.join(bin, 'calls.log'), 'utf8').split('\n').filter((l) => l.includes('"workflow","run"')) : []);
    const refused = ci(); expect(refused.code).not.toBe(0); expect(refused.out).toContain('--explicit'); expect(sent()).toEqual([]);
    expect(ci('--explicit', '--dry-run').out).toContain('DRY_RUN'); expect(sent()).toEqual([]);
    const done = ci('--explicit'); expect(done.out).toContain('DISPATCHED'); expect(done.out).toContain(sha); expect(sent()).toHaveLength(1);
  }, 180_000);
});
