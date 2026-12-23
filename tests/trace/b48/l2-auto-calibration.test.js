// Part 2 sections 18 and 30: with one project setting nobody has to ask for the cache. An ordinary green `run --changed`
// starts the calibration itself, in the background; when it has passed, later runs skip proven work.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as uve from '../../../template_project/.claude/ukit/index/uve.mjs';
import { autoCalibrate } from '../../../template_project/.claude/ukit/index/uve-shadow.mjs';
import { CLI, makeRepo, PRODUCT } from './l2-project.mjs';

const keep = ['round', 'manday', 'payroll', 'invoice', 'capacity', 'serialize', 'mapper', 'permission', 'colour', 'title'];
const SMALL = Object.fromEntries(Object.entries(PRODUCT).filter(([f]) => !f.endsWith('.test.js') || keep.some((k) => f === `tests/${k}.test.js`)));
const STATE = '.ukit/storage/uve/auto-calibrate.json'; const LOG = '.ukit/storage/uve/auto-calibrate.log'; const GATE = '.ukit/storage/uve/shadow/gate.json';
const QUIET = { CI: '', GITHUB_ACTIONS: '' };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (ok, ms) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise((r) => { setTimeout(r, 200); }); return ok(); };

describe('UVE part 2: calibration by itself, when the project allows it', () => {
  let p; let off; let first; let tookMs; let pid; let during; let tree; let small; const left = {};
  beforeAll(async () => {
    p = await makeRepo(SMALL); p.write('node_modules/left-lib/package.json', '{"name":"left-lib","version":"1.2.3"}');
    off = (await p.cli(['run', '--changed'], QUIET)).json; left.off = fs.existsSync(p.abs(STATE));
    p.write('.ukit/storage/test-batches.json', '{"autoCalibrate":true}');
    tree = p.git('status', '--porcelain').stdout + p.git('rev-parse', 'HEAD').stdout + p.git('worktree', 'list').stdout;
    const t0 = Date.now(); first = (await p.cli(['run', '--changed'], QUIET)).json; tookMs = Date.now() - t0;
    left.running = !fs.existsSync(p.abs(GATE)); pid = JSON.parse(p.read(STATE)).pid;
    during = (await p.cli(['run', '--changed'], QUIET)).json; left.second = !fs.existsSync(p.abs(GATE));
    await until(() => fs.existsSync(p.abs(GATE)) && !alive(pid), 600_000);
    left.tree = p.git('status', '--porcelain').stdout + p.git('rev-parse', 'HEAD').stdout + p.git('worktree', 'list').stdout;
    await p.edit('src/ui/title.js', 'export const title = (s) => String(s).toUpperCase();\n'); small = (await p.cli(['run', '--changed'], QUIET)).json;
  }, 900_000);
  afterAll(() => { if (pid && alive(pid)) process.kill(pid, 'SIGTERM'); p?.cleanup(); });

  it('UVE-P2:L381 UVE-P2:L395 a user who only runs the usual verification gets the calibration and then the shorter runs', () => {
    expect(first).toMatchObject({ verdict: 'PASS', calibration: { started: true } });
    expect(JSON.parse(p.read(GATE))).toMatchObject({ open: true, missed: 0 });
    expect(small.verdict).toBe('PASS'); expect(small.selection).toMatchObject({ gateOpen: true, execute: 1, skipped: 9 });
    expect(small.calibration).toBeUndefined(); // the gate is open: nothing more to start
  });
  it('UVE-P2:L390 UVE-P2:L398 a pass recorded before is used again without a request once the gate is open', async () => {
    const again = (await p.cli(['run', '--changed'], QUIET)).json;
    expect(again).toMatchObject({ verdict: 'PASS', selection: { gateOpen: true, execute: 0 } });
    expect(Object.values(again.plan.files).filter((f) => f.status === 'required')).toEqual([]);
  });
  it('the run that starts it, and a run during it, end on their own and start no second one', () => {
    expect(left.running).toBe(true); expect(left.second).toBe(true); expect(tookMs).toBeLessThan(120_000);
    expect(during).toMatchObject({ verdict: 'PASS', calibration: { started: false, reason: 'a calibration is running' } });
    expect(during.selection.execute).toBe(10); // still everything: nothing is skipped before the evidence exists
  });
  it('without the setting nothing starts, and with it the project itself stays as it was', () => {
    expect(off.verdict).toBe('PASS'); expect(off.calibration).toBeUndefined(); expect(left.off).toBe(false);
    expect(left.tree).toBe(tree);
    expect(p.read(LOG)).toContain('"falseNegatives":0');
  });
});

describe('UVE part 2: the limits of a calibration that starts by itself', () => {
  let p; const calls = [];
  const start = (cmd, args, opt) => { calls.push({ cmd, args, opt }); return { pid: 2 ** 30, on() {}, unref() { calls.at(-1).unref = true; } }; };
  const ask = (over = {}) => autoCalibrate(p.root, { setting: true, suiteMs: 1000, framework: 'vitest', env: {}, start, ...over });
  beforeAll(async () => { p = await makeRepo({ 'package.json': '{"name":"x"}', '.gitignore': '.ukit\n.home\nnode_modules\n.cache\n' }); }, 120_000);
  afterAll(() => p?.cleanup());

  it('starts nothing on CI, for a release, inside a calibration, or when it cannot end in the allowed time', () => {
    for (const env of [{ CI: 'true' }, { UKIT_RELEASE_VERIFY: '1' }, { UKIT_UVE_AUTO: '60' }]) expect(ask({ env }).started).toBe(false);
    expect(ask({ suiteMs: 10 * 60_000 })).toMatchObject({ started: false, reason: expect.stringMatching(/about 250 min and 60 min are allowed/) });
    expect(ask({ suiteMs: 60_000, setting: { minutes: 5 } }).reason).toMatch(/5 min are allowed/);
    expect(calls).toEqual([]); expect(fs.existsSync(p.abs(STATE))).toBe(false);
  });
  it('starts one detached, time-limited process without a run slot, and once per commit', () => {
    expect(ask().started).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ unref: true, opt: { detached: true, env: { UKIT_UVE_AUTO: '60', UKIT_UVE_SLOTS: '0' } } });
    expect(ask()).toMatchObject({ started: false, reason: 'already tried for this commit' });
    p.git('commit', '--allow-empty', '-qm', 'next');
    expect(ask().started).toBe(true); expect(calls).toHaveLength(2);
  });
  it('a recorded calibration of the same rules is final: a closed gate is not tried again and again', () => {
    p.git('commit', '--allow-empty', '-qm', 'third');
    p.write('.ukit/storage/uve/shadow/shadow-x.json', JSON.stringify({ kind: 'uve-shadow', rulesHash: uve.rulesHash(), platform: uve.prebuildKey() }));
    expect(ask()).toMatchObject({ started: false, reason: expect.stringMatching(/already recorded/) });
    expect(calls).toHaveLength(2);
  });
  it('a calibration that runs out of time stops, removes its clone and leaves the gate closed', async () => {
    const q = await makeRepo(SMALL); q.write('node_modules/left-lib/package.json', '{"name":"left-lib","version":"1.2.3"}'); q.write('.home/tmp/x', '');
    const r = await q.node([CLI, 'uve', 'shadow', '--root', q.root, '--framework', 'vitest'], { ...QUIET, UKIT_UVE_AUTO: '0.05', TMPDIR: q.abs('.home/tmp') });
    try {
      expect(r.status).toBe(130); expect(r.stderr).toContain('time is over');
      expect(fs.readdirSync(q.abs('.home/tmp')).filter((n) => n.startsWith('ukit-uve-shadow-'))).toEqual([]);
      expect(fs.existsSync(q.abs(GATE))).toBe(false);
    } finally { q.cleanup(); }
  }, 120_000);
});
