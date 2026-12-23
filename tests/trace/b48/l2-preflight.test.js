// Part 2 section 11: a project says what its tests need from the environment; the shipped `test-batches.mjs run` checks it
// first. A real git project, the real CLI, a real TCP server. The one test file writes a marker, so "no test ran" is a fact on disk.
import fs from 'node:fs';
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkRequirements } from '../../../template_project/.claude/ukit/index/uve-preflight.mjs';
import { makeRepo } from './l2-project.mjs';

const FILES = {
  'package.json': '{"name":"needs","version":"1.0.0","type":"module"}\n',
  'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false } };\n",
  '.gitignore': 'node_modules\n.cache\n.ukit\n.home\nran.txt\n',
  'tests/a.test.js': "import fs from 'node:fs';\nimport { it, expect } from 'vitest';\nit('a', () => { fs.writeFileSync('ran.txt', 'yes'); expect(1).toBe(1); });\n",
};
const SECRET = ['pg:/', '/u:hunter', '2@db'].join('');

describe('UVE part 2: environment preflight', () => {
  let p; let server; let port;
  const declare = (requires) => p.write('.ukit/storage/test-batches.json', typeof requires === 'string' ? requires : JSON.stringify({ requires }));
  const run = async (extra = {}, args = ['run']) => {
    fs.rmSync(p.abs('ran.txt'), { force: true });
    const r = await p.cli(args, extra);
    return { ...r, ran: fs.existsSync(p.abs('ran.txt')), ids: (r.json?.environment?.failures ?? []).map((c) => c.check ?? c.id) };
  };
  beforeAll(async () => {
    p = await makeRepo(FILES);
    server = net.createServer((s) => s.end());
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    port = server.address().port;
  }, 120_000);
  afterAll(async () => { await new Promise((r) => (server?.listening ? server.close(r) : r())); p?.cleanup(); });

  it('UVE-P2:L317 a missing or different environment variable is an environment error, and its value is never printed', async () => {
    declare({ env: ['L2_DB_URL', 'L2_ZONE=UTC'] });
    const missing = await run({ L2_ZONE: 'UTC' });
    expect([missing.status, missing.json.verdict, missing.ids, missing.ran]).toEqual([2, 'INCOMPLETE', ['env:L2_DB_URL'], false]);
    const different = await run({ L2_DB_URL: SECRET, L2_ZONE: SECRET });
    expect([different.ids, different.ran]).toEqual([['env:L2_ZONE'], false]);
    expect(different.stdout + different.stderr).not.toContain(SECRET);
    const ok = await run({ L2_DB_URL: SECRET, L2_ZONE: 'UTC' });
    expect([ok.status, ok.json.verdict, ok.ran]).toEqual([0, 'PASS', true]);
  }, 120_000);

  it('UVE-P2:L319 a service that does not answer is named, and the same run passes once it answers', async () => {
    declare({ services: [`127.0.0.1:${port}`] });
    const up = await run();
    expect([up.json.verdict, up.ran]).toEqual(['PASS', true]);
    await new Promise((r) => server.close(r));
    const down = await run();
    expect([down.status, down.ids, down.ran]).toEqual([2, [`service:127.0.0.1:${port}`], false]);
    expect(down.json.environment.failures[0]).toMatchObject({ class: 'environment', detail: `nothing answers on 127.0.0.1:${port}` });
  }, 120_000);

  it('UVE-P2:L320 the check comes before any test process, on a full run and on a changed-only run', async () => {
    declare({ env: ['L2_DB_URL'] });
    for (const args of [['run'], ['run', '--changed']]) {
      const r = await run({}, args);
      expect([r.status, r.ids, r.ran], args.join(' ')).toEqual([2, ['env:L2_DB_URL'], false]);
      expect(r.stderr).not.toContain('batch 1/');
      expect(r.json.error).toContain('this is not a test failure');
    }
  }, 120_000);

  it('UVE-P2:L321 the check is bounded for a silent service and gives the same answer every time', async () => {
    // accepts nothing: TEST-NET-1 is never routed, so the connection hangs or is refused, and both must end in time
    declare({ env: ['L2_B', 'L2_A'], services: ['192.0.2.1:81', '192.0.2.1:82', '192.0.2.1:83'] });
    const started = performance.now();
    const first = checkRequirements(p.root, { env: {}, timeoutMs: 300 });
    expect(performance.now() - started).toBeLessThan(5 * 300); // the three waits run together
    expect(first.map((c) => c.check)).toEqual(['env:L2_B', 'env:L2_A', 'service:192.0.2.1:81', 'service:192.0.2.1:82', 'service:192.0.2.1:83']);
    expect(first.every((c) => c.blocking === true && c.class === 'environment')).toBe(true);
    expect(checkRequirements(p.root, { env: {}, timeoutMs: 300 })).toEqual(first);
  });

  it('UVE-P2:L322 a required check that could not be performed is never a pass', async () => {
    const cases = [['{ not json', 'config-unreadable'], [{ env: ['NOT A NAME'] }, 'env:?'], [{ services: ['db'] }, 'service:?'], [{ licences: ['x'] }, 'requires.licences'], [{ env: 'L2_DB_URL' }, 'requires.env']];
    for (const [requires, id] of cases) {
      declare(requires);
      const r = await run();
      expect([r.status, r.json.verdict, r.ids, r.ran], id).toEqual([2, 'INCOMPLETE', [id], false]);
      // an unreadable declaration is refused as such; an unusable one says which required check did not run
      expect(r.json.environment.failures[0].detail).toContain(id === 'config-unreadable' ? 'not a valid JSON object' : 'was not performed');
    }
  }, 120_000);
});
