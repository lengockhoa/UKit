// Lock takeover race (two real child processes + file barrier) and the late pending follow-up.
import { describe, expect, it, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildCodeIndex } from '../../src/index/buildIndex.js';

const run = promisify(execFile);
const LANE = path.resolve('src/index/semanticLane.js');
const SCRIPT = path.resolve('template_project/.claude/ukit/index/embed-index.mjs');
const exists = (p) => fs.access(p).then(() => true, () => false);
let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-lockrace-')); await fs.mkdir(path.join(root, '.cache', 'index'), { recursive: true }); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

const CHILD = `
import fs from 'node:fs';
const [lane, dir, id] = process.argv.slice(1);
const { acquireEmbedLock } = await import(lane);
fs.writeFileSync(dir + '/ready-' + id, '1');
while (!fs.existsSync(dir + '/go')) await new Promise((r) => setTimeout(r, 2));
const t = acquireEmbedLock(dir);
fs.writeFileSync(dir + '/res-' + id, String(t));
while (!(fs.existsSync(dir + '/res-a') && fs.existsSync(dir + '/res-b'))) await new Promise((r) => setTimeout(r, 5));
`;

describe('lock takeover race', () => {
  it('two real takers on a dead-pid lock: exactly one wins and the lock names the winner', async () => {
    const dir = path.join(root, '.cache', 'index');
    await fs.writeFile(path.join(dir, 'embed.lock'), JSON.stringify({ pid: 2147483646, token: 'dead', at: 1 }));
    const kids = ['a', 'b'].map((id) => spawn(process.execPath, ['--input-type=module', '-e', CHILD, '--', LANE, dir, id], { stdio: 'ignore' }));
    const done = kids.map((k) => new Promise((r) => k.on('exit', r)));
    // Condition-based barrier: release only once both children have loaded the module and
    // reported ready (no fixed sleep); bounded so a broken child fails the test instead of hanging.
    const deadline = Date.now() + 10_000;
    while (!((await exists(path.join(dir, 'ready-a'))) && (await exists(path.join(dir, 'ready-b'))))) {
      if (Date.now() > deadline) throw new Error('children never reached the barrier');
      await new Promise((r) => setImmediate(r));
    }
    await fs.writeFile(path.join(dir, 'go'), '1');
    await Promise.all(done);
    const res = [await fs.readFile(path.join(dir, 'res-a'), 'utf8'), await fs.readFile(path.join(dir, 'res-b'), 'utf8')];
    const winners = res.filter((t) => t !== 'null');
    expect(winners).toHaveLength(1);
    const held = JSON.parse(await fs.readFile(path.join(dir, 'embed.lock'), 'utf8'));
    expect(held.token).toBe(winners[0]);
    expect((await fs.readdir(dir)).filter((n) => /embed\.lock\.(?:reap|take|new|stale)/.test(n))).toEqual([]);
  });
});

describe('late pending follow-up', () => {
  let server; let port; let requests; let onRequest;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', async () => {
        const parsed = JSON.parse(body || '{}');
        requests.push(parsed.input);
        const n = requests.length;
        if (onRequest) await onRequest(n);
        if (onRequest?.fail) { res.statusCode = 500; res.end('boom'); return; }
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ data: parsed.input.map((_, index) => ({ index, embedding: [1, 0, 0, 0] })) }));
      });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    port = server.address().port;
  });
  afterAll(async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); });

  beforeEach(async () => {
    requests = []; onRequest = null;
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(path.join(root, 'package.json'), '{"name":"lr","version":"1.0.0"}\n');
    await fs.writeFile(path.join(root, 'src/a.js'), '// a\nexport const a = 1;\n');
    await buildCodeIndex({ rootDir: root });
  });
  const pend = path.join('.cache', 'index', 'embed.pending');
  const go = () => run(process.execPath, [SCRIPT, '--root', root, '--background'], {
    env: { ...process.env, HOME: root, USERPROFILE: root, UKIT_INDEX_EMBED_URL: `http://127.0.0.1:${port}/v1`, UKIT_INDEX_EMBED_MODEL: 'm', UKIT_INDEX_EMBED_AUTO: '1' },
  }).catch((e) => e);

  it('a marker written during the follow-up pass gets exactly one more pass; later markers are left, never looped', async () => {
    onRequest = (n) => fs.writeFile(path.join(root, pend), String(n)); // every request leaves a marker
    // Foreground: every pass probes, so every pass leaves a marker -> the bound is visible.
    await run(process.execPath, [SCRIPT, '--root', root], {
      env: { ...process.env, HOME: root, USERPROFILE: root, UKIT_INDEX_EMBED_URL: `http://127.0.0.1:${port}/v1`, UKIT_INDEX_EMBED_MODEL: 'm' },
    }).catch((e) => e);
    // pass 1 (batch) -> follow-up (probe) -> one late pass (probe); the marker from it stays
    expect(requests).toHaveLength(3);
    expect(await exists(path.join(root, pend))).toBe(true);
    expect(await exists(path.join(root, '.cache/index/embed.lock'))).toBe(false);
  });

  it('after a provider error the pending marker never triggers another pass', async () => {
    const fail = async (n) => { await fs.writeFile(path.join(root, pend), String(n)); };
    fail.fail = true;
    onRequest = fail;
    await go();
    expect(requests.length).toBeLessThanOrEqual(2);
    expect(await exists(path.join(root, '.cache/index/embed.lock'))).toBe(false);
  });
});
