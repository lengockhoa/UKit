// Services a project declares for its tests, and packages that are not the ones the lockfile names. The shipped CLI over
// fixture projects with a real local port and a stand-in container program that writes down every call.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { declaredNeeds } from '../../../template_project/.claude/ukit/index/uve-evidence-inputs.mjs';
import { resourceMap } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { runPreflight } from '../../../template_project/.claude/ukit/index/uve-preflight.mjs';
import { A, O, passed as start, project, t } from './l1-kit.js';

const open = []; afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); });
const make = async (files, needs) => { const p = await project(files, { index: false }); open.push(p); if (needs) p.config({ needs }); return p; };
const listen = async () => { const s = net.createServer((c) => c.end()); await new Promise((r) => s.listen(0, '127.0.0.1', r)); open.push({ cleanup: () => new Promise((r) => (s.listening ? s.close(r) : r())) }); return s; };
const DB = 'tests/db/orders.test.js'; const PLAIN = 'tests/plain.test.js';
const LOGGED = "import fs from 'node:fs';\nimport { expect, it } from 'vitest';\nit('runs', () => { fs.appendFileSync(process.env.L1_LOG, 'x'); expect(1).toBe(1); });\n";
const run = async (p, args = [], env = {}) => { const log = path.join(p.home, 'ran'); fs.rmSync(log, { force: true }); const body = JSON.parse((await p.cli(['run', '--json', ...args], { L1_LOG: log, ...env })).stdout); return { body, ran: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').length : 0 }; };
const need = (kind, check, more = {}) => ({ kind, name: 'orders', tests: ['tests/db/'], check, ...more });

describe('declared needs', () => {
  it('UVE:147 UVE:286 a plan records which database, cache, queue, browser and service each test needs', async () => {
    const kinds = ['database', 'cache', 'queue', 'browser', 'service'];
    const p = await start({ [DB]: LOGGED, [A]: t("import { subject } from '../src/subject.js';", 'subject') }, (q) => { q.env.L1_LOG = path.join(q.home, 'ran'); q.config({ needs: kinds.map((k) => need(k, {}, { name: `${k}-1` })) }); }, open);
    const { plan } = await p.status({ 'src/v.js': 'export const v = 2;\n' });
    expect(plan.files[DB].needs).toEqual(kinds.map((k) => `${k} ${k}-1`)); expect([plan.files[A].needs, plan.files[O].needs]).toEqual([undefined, undefined]);
  }, 180_000);

  it('UVE:286 a database that does not answer is an environment failure that names its tests; tests without that need still run', async () => {
    const server = await listen(); const { port } = server.address();
    const p = await make({ [DB]: LOGGED, [PLAIN]: LOGGED }, [need('database', { port: `127.0.0.1:${port}` }, { remedy: 'start the orders database' })]);
    const up = await run(p); expect([up.body.verdict, up.ran]).toEqual(['PASS', 2]);
    await new Promise((r) => server.close(r)); const down = await run(p);
    expect([down.body.verdict, down.body.failureClass, down.ran]).toEqual(['INCOMPLETE', 'environment', 0]);
    expect(down.body.environment.failures).toEqual([{ id: 'need-missing', class: 'environment', blocking: true, detail: `database "orders" for ${DB}: nothing answers on 127.0.0.1:${port}`, remedy: 'start the orders database' }]);
    const only = await run(p, ['--', PLAIN]); expect([only.body.verdict, only.ran]).toEqual(['PASS', 1]);
  }, 180_000);

  it('UVE:286 a variable or program that is missing is named without its value, and a declaration nobody can read stops the run', async () => {
    const p = await make({ [DB]: LOGGED }, [need('cache', { env: 'L1_CACHE_URL', command: 'l1-no-such-program' })]); const secret = ['cache', 'pass', 'word'].join('-');
    expect((await run(p)).body.environment.failures[0].detail).toBe(`cache "orders" for ${DB}: the environment variable L1_CACHE_URL is not set; l1-no-such-program is not on PATH`);
    const r = await run(p, [], { L1_CACHE_URL: secret }); expect(r.body.environment.failures[0].detail).toBe(`cache "orders" for ${DB}: l1-no-such-program is not on PATH`); expect(JSON.stringify(r.body)).not.toContain(secret);
    for (const [needs, why] of [['x', '"needs" is not a list'], [[need('oven', {})], /^need 1: kind is not one of/], [[need('cache', {}, { name: ' ' })], 'need 1: it has no name'], [[need('cache', {}, { tests: [] })], 'need 1: "tests" is not a list of paths'], [[need('cache', { shell: 'ls' })], /^need 1: check is not one of/], [[need('container', { container: 'db;ls' })], /^need 1: check is not one of/]]) expect(declaredNeeds('', { needs }).problems[0]).toMatch(why);
    p.config({ needs: [need('oven', {})] }); const bad = await run(p); expect([bad.ran, bad.body.environment.failures.map((f) => f.id)]).toEqual([0, ['needs-invalid']]);
  }, 180_000);

  it.skipIf(process.platform === 'win32')('UVE:289 the container program is asked only for a declared container, only whether it runs, and never to start one', async () => {
    const p = await make({ [DB]: LOGGED, [PLAIN]: LOGGED, 'docker-compose.yml': 'services:\n  orders: {}\n' }); const bin = path.join(p.home, 'bin'); const calls = path.join(p.home, 'calls'); const state = path.join(p.home, 'up');
    fs.mkdirSync(bin); for (const tool of ['docker', 'podman']) fs.writeFileSync(path.join(bin, tool), `#!/bin/sh\necho "${tool} $*" >> '${calls}'\n[ -f '${state}' ] && echo abc123\nexit 0\n`, { mode: 0o755 });
    const env = { PATH: `${bin}:${process.env.PATH}` }; const seen = () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : []);
    expect((await run(p, [], env)).ran).toBe(2); expect(seen()).toEqual([]); // a compose file alone is no reason
    p.config({ needs: [need('container', { container: 'orders' })] });
    const off = await run(p, [], env); expect([off.ran, off.body.environment.failures[0].detail]).toEqual([0, `container "orders" for ${DB}: container orders is not running`]);
    fs.writeFileSync(state, ''); expect((await run(p, [], env)).body.verdict).toBe('PASS');
    expect((await run(p, ['--', PLAIN], env)).body.verdict).toBe('PASS');
    expect(seen()).toEqual(Array(2).fill('docker ps --quiet --filter name=^/?orders$'));
  }, 180_000);

  it('UVE:147 UVE:286 a pass that depended on a service is reused only while the declared version is the same', async () => {
    const files = { [A]: t("import { subject } from '../src/subject.js';", 'subject') }; const mine = (version) => ({ needs: [{ kind: 'database', name: 'orders', tests: [A], ...(version ? { version } : {}) }] });
    const p = await start(files, (q) => q.config(mine('16')), open); const back = async () => { await p.edit({ 'src/subject.js': 'export const subject = 2;\n' }); await p.pass(); return (await p.status({ 'src/subject.js': 'export const subject = 1;\n' })).plan.files[A]; };
    expect((await back()).status).toBe('cached');
    p.config(mine('17')); expect((await p.plan()).files[A]).toMatchObject({ status: 'required', evidence: expect.stringContaining('needed service database orders') });
    p.config(mine(null)); expect((await p.plan()).files[A].evidence).toContain('needs database "orders", whose version is not declared');
  }, 240_000);

  it('UVE:286 UVE:287 tests that share an exclusive service run one after the other, and two runs at once get temporary folders of their own', async () => {
    const body = "import fs from 'node:fs';\nimport { expect, it } from 'vitest';\nit('runs', async () => { const at = Date.now(); const dir = process.env.UKIT_TEST_TMPDIR; fs.writeFileSync(`${dir}/state`, String(process.pid)); await new Promise((r) => setTimeout(r, 150)); expect(fs.readFileSync(`${dir}/state`, 'utf8')).toBe(String(process.pid)); fs.appendFileSync(process.env.L1_LOG, `${JSON.stringify([at, Date.now(), dir])}\\n`); });\n";
    const p = await make({ 'tests/db/a.test.js': body, 'tests/db/b.test.js': body }, [need('database', {}, { exclusive: true })]); const log = path.join(p.home, 'spans'); const spans = () => fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).sort((a, b) => a[0] - b[0]);
    expect((await p.json(['run', '--workers', '2'], { L1_LOG: log })).body.verdict).toBe('PASS'); const [x, y] = spans(); expect(y[0]).toBeGreaterThanOrEqual(x[1]);
    fs.rmSync(log); p.config({}); const both = [0, 1].map(() => p.start(['run', '--workers', '1'], { L1_LOG: log })); for (const r of both) expect((await r.done).body.verdict).toBe('PASS');
    const dirs = new Set(spans().map((s) => s[2])); expect([spans().length, dirs.size]).toEqual([4, 2]); for (const d of dirs) expect(fs.existsSync(d)).toBe(false);
  }, 240_000);

  it('UVE:704 the workers of a run stay below the connections a database accepts, counting what each opens while its fixtures start', async () => {
    let now = 0; let most = 0; const s = net.createServer((c) => { now += 1; most = Math.max(most, now); c.on('error', () => {}).on('close', () => { now -= 1; }); c.write('hi'); }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); open.push({ cleanup: () => new Promise((r) => s.close(r)) });
    // Every file opens two connections while it starts, keeps one, and waits until another file has started too, or for three seconds.
    const body = "import fs from 'node:fs';\nimport net from 'node:net';\nimport { afterAll, beforeAll, it } from 'vitest';\nconst open = () => new Promise((r) => { const c = net.connect(Number(process.env.L1_PORT), '127.0.0.1'); c.once('data', () => r(c)); });\nconst shut = (c) => new Promise((r) => { c.once('close', r); c.destroy(); });\nlet kept;\nbeforeAll(async () => { const extra = await open(); kept = await open(); await new Promise((r) => setTimeout(r, 150)); await shut(extra); });\nafterAll(() => shut(kept));\nit('uses it', async () => { fs.appendFileSync(process.env.L1_LOG, 'x'); for (let i = 0; i < 120 && fs.readFileSync(process.env.L1_LOG, 'utf8').length < 2; i += 1) await new Promise((r) => setTimeout(r, 25)); });\n";
    const files = Object.fromEntries(['a', 'b', 'c', 'd'].map((n) => [`tests/db/${n}.test.js`, body])); const p = await make({ ...files, 'tests/plain.test.js': LOGGED });
    const go = async (connections) => { most = 0; p.config({ workers: 4, needs: [need('database', {}, { connections })] }); const { body: b } = await run(p, [], { L1_PORT: String(s.address().port) }); expect([b.verdict, b.batchDetail.length]).toEqual(['PASS', 1]); return [JSON.parse(fs.readFileSync(path.join(p.runDir(b), 'batch-001', 'request.json'), 'utf8')).inputs.runtime.workers, most]; };
    const [w2, m2] = await go({ limit: 5, perWorker: 1, atSetup: 2 }); expect(w2).toBe(2); expect(m2).toBeGreaterThan(2); expect(m2).toBeLessThanOrEqual(4);
    expect(await go({ limit: 3, atSetup: 2 })).toEqual([1, 2]);
    expect((await go(undefined))[0]).toBe(4); // without a limit all four workers start
  }, 240_000);

  it('UVE:704 a connection limit that is no whole number or leaves no room for one worker is refused, and a service with a limit is held by one run at a time', () => {
    const of = (connections) => declaredNeeds('', { needs: [need('database', {}, { connections })] });
    for (const c of [5, {}, { limit: 0 }, { limit: 2.5 }, { limit: 4, perWorker: 5 }, { limit: 4, atSetup: 5 }, { limit: 4, perWorker: 0 }, null]) expect(of(c).problems, JSON.stringify(c)).toEqual([expect.stringContaining('need 1: connections is not')]);
    expect([of({ limit: 9, perWorker: 2 }), of({ limit: 9, perWorker: 2, atSetup: 4 }), of({ limit: 9, perWorker: 4, atSetup: 1 }), of({ limit: 9 })].map((x) => x.needs[0].workers)).toEqual([4, 2, 2, 9]); expect(of(undefined).needs[0].workers).toBeUndefined();
    expect(resourceMap({ needs: [need('database', {}, { connections: { limit: 9 } }), need('cache', {})] })).toEqual({ 'database:orders': ['tests/db/'] });
  });
});

describe('installed packages', () => {
  const yarn = (v) => `# yarn lockfile v1\n\n\n"@s/one@^1.0.0", "@s/one@^1.1.0":\n  version "${v}"\n  resolved "https://registry.invalid/one-${v}.tgz#aa"\n\ntwo@^2.0.0:\n  version "2.0.0"\n  resolved "https://registry.invalid/two-2.0.0.tgz#bb"\n`;
  const integrity = (v) => JSON.stringify({ lockfileEntries: { '@s/one@^1.0.0': `https://registry.invalid/one-${v}.tgz#aa`, '@s/one@^1.1.0': `https://registry.invalid/one-${v}.tgz#aa`, 'two@^2.0.0': 'https://registry.invalid/two-2.0.0.tgz#bb' } });
  const npm = (v, more = {}) => JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/one': { version: v }, ...more } });
  it('UVE:282 packages that are not the ones the lockfile names are reported, stop a release verification, and name the reproducible install', async () => {
    const p = await make({ [PLAIN]: LOGGED }); fs.unlinkSync(path.join(p.root, 'node_modules')); fs.mkdirSync(path.join(p.root, 'node_modules'));
    const drift = (purpose) => { const r = runPreflight(p.root, { purpose }); return [r.ok, [...r.failures, ...r.warnings].filter((x) => x.id === 'dependencies-drift').map((x) => `${x.detail} - ${x.remedy}`)]; };
    expect(drift('release')).toEqual([true, []]); // no lockfile, no record
    p.write('yarn.lock', yarn('1.2.0')); p.write('node_modules/.yarn-integrity', integrity('1.2.0')); expect(drift('release')).toEqual([true, []]);
    p.write('yarn.lock', yarn('1.3.0')); const said = ['not as in yarn.lock: @s/one@^1.0.0, @s/one@^1.1.0 - run `yarn install --frozen-lockfile`']; expect(drift('release')).toEqual([false, said]); expect(drift('daily')).toEqual([true, said]);
    fs.rmSync(path.join(p.root, 'yarn.lock')); const optional = { 'node_modules/other-os': { version: '1.0.0', optional: true } };
    p.write('package-lock.json', npm('1.0.0', optional)); p.write('node_modules/.package-lock.json', npm('1.0.0')); expect(drift('release')).toEqual([true, []]);
    p.write('package-lock.json', npm('1.0.1', { ...optional, 'node_modules/gone': { version: '3.0.0' } })); expect(drift('release')).toEqual([false, ['not as in package-lock.json: one, gone - run `npm ci`']]);
    fs.rmSync(path.join(p.root, 'package-lock.json')); p.write('pnpm-lock.yaml', 'a: 1\n'); p.write('node_modules/.pnpm/lock.yaml', 'a: 1\n'); expect(drift('release')).toEqual([true, []]);
    p.write('node_modules/.pnpm/lock.yaml', 'a: 2\n'); expect(drift('release')[1][0]).toMatch(/pnpm install --frozen-lockfile/);
  }, 60_000);
});
