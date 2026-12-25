// @test-size app-heavy
// b28 lane C: the batch runner (test-batches.mjs) as the normal supported host — a real vitest process it
// launches itself (verdict from the runner's own aggregation, plus a failing-run control proving the host is
// real), expected skips and unavailable platforms represented honestly, unverified/unknown statuses kept
// explicit where the adapter cannot observe, and Windows/macOS/Linux runtime distinctions rechecked.
// Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanTmp, mkTmp, REPO } from './_c-helpers.js';

const BATCHES = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'test-batches.mjs');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
let tb; let fx; let fxFail; let summary; let failSummary; let runLog;

const makeRoot = (name) => {
  const root = mkTmp(`ukit-b28-${name}-`);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: `b28-${name}`, private: true }));
  fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(root, 'node_modules'), 'dir');
  fs.mkdirSync(path.join(root, 'tests'), { recursive: true });
  return root;
};
const runHost = (root, out) => {
  const r = spawnSync(process.execPath, [BATCHES, 'run', '--framework', 'vitest', '--root', root, '--out', out], { encoding: 'utf8', timeout: 180000 });
  runLog = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  return { code: r.status, summary: readJson(path.join(root, out, 'summary.json')) };
};

beforeAll(async () => {
  tb = await import(pathToFileURL(BATCHES).href);
  // passing fixture: real work + an explicit skip + a windows-only case (unavailable on this host)
  fx = makeRoot('c7-pass');
  fs.writeFileSync(path.join(fx, 'tests', 'real.test.js'), [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    "import { describe, expect, it } from 'vitest';",
    "describe('launched by the host', () => {",
    "  it('computes for real', () => { expect([...Array(5).keys()].reduce((a, b) => a + b, 0)).toBe(10); });",
    "  it('runs inside the launched process', () => {",
    "    fs.writeFileSync(path.join(__dirname, '..', 'launched.txt'), String(process.pid));",
    "    expect(fs.readFileSync(path.join(__dirname, '..', 'launched.txt'), 'utf8')).toBe(String(process.pid));",
    '  });',
    '});',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(fx, 'tests', 'skip.test.js'), [
    "import { describe, expect, it } from 'vitest';",
    "describe('platform and draft representation', () => {",
    "  it('always runs', () => { expect(1 + 1).toBe(2); });",
    "  // 2026-12-17: intentional draft — the fixture itself proves skipped-count bookkeeping",
    "  it.skip('draft case not finished', () => { expect(true).toBe(false); });",
    "  it.runIf(process.platform === 'win32')('windows-only registry path', () => { expect(true).toBe(false); });",
    '});',
    '',
  ].join('\n'));
  const passRun = runHost(fx, 'run-out');
  summary = passRun.summary;
  passCode = passRun.code;
  // failing-run control: the same host must not be able to call a real failure a pass
  fxFail = makeRoot('c7-fail');
  fs.writeFileSync(path.join(fxFail, 'tests', 'fail.test.js'), [
    "import { describe, expect, it } from 'vitest';",
    "describe('honest failure', () => {",
    "  it('actually fails', () => { expect(1).toBe(2); });",
    "  it('passes', () => { expect(true).toBe(true); });",
    '});',
    '',
  ].join('\n'));
  const failRun = runHost(fxFail, 'run-out');
  failSummary = failRun.summary;
  failCode = failRun.code;
}, 240000);
let passCode; let failCode;
afterAll(() => { cleanTmp(); });

describe('b28 lane C: the batch runner as the normal supported host', () => {
  it('[V5-10:262] a real test is launched through the normal supported host and its verdict comes from the run itself', () => {
    expect(passCode, `runner log: ${runLog?.slice(-800)}`).toBe(0);
    expect(summary.verdict).toBe('PASS');
    expect(summary.counts.passed).toBe(3);
    expect(summary.counts.failed).toBe(0);
    // the launched vitest process really executed the test body (side effect written by the test itself)
    expect(fs.existsSync(path.join(fx, 'launched.txt'))).toBe(true);
    // the runner's own batch record: a completed fresh process that reported every case
    const batchDir = fs.readdirSync(path.join(fx, 'run-out')).filter((n) => /^batch-\d+$/.test(n)).sort()[0];
    const batch = readJson(path.join(fx, 'run-out', batchDir, 'batch.json'));
    expect(batch.complete).toBe(true);
    expect(batch.exitCode).toBe(0);
    expect(batch.resultCount).toBe(5); // 3 passed + 2 reported skips
    expect(batch.durationMs).toBeGreaterThan(0);
    // the failing control: the same host reports FAIL with exit 1, never a vacuous green
    expect(failCode).toBe(1);
    expect(failSummary.verdict).toBe('FAIL');
    expect(failSummary.counts.failed).toBe(1);
    expect(failSummary.failedIds.length).toBe(1);
  }, 120000);

  it('[V5-10:364] expected skips and unavailable platforms are accurately represented, never counted as runs or failures', () => {
    expect(summary.counts.skipped).toBe(2); // the it.skip draft + the win32-gated case unavailable on this host
    expect(summary.counts.passed + summary.counts.skipped + summary.counts.failed).toBe(5);
    expect(summary.verdict).toBe('PASS'); // expected skips never fail the verdict
    expect(summary.failedIds).toEqual([]);
    // the inventory (collection) lists only runnable cases; skips are reported at run time, not lost
    expect(summary.inventory.tests).toBe(3);
    expect(summary.reported).toBe(5);
    // unavailable runtime surfaces keep their documented representation: Windows has no /usr/bin/time wrapper
    expect(tb.timeWrapper('win32', () => true)).toBeNull();
    if (process.platform === 'darwin') expect(summary.batches.completed).toBe(1);
  }, 60000);

  it('[V5-16:217] parts of test performance engineering the adapter cannot observe keep an explicit unverified status', () => {
    // no comparable measurement for both modes: reuse stays off and the status says unverified
    const none = tb.benchReuseDecision({ batchMs: [], reuseMs: [] });
    expect(none.persistentReuse).toBe(false);
    expect(none.speedupVsBatch).toBeNull();
    expect(none.reason).toMatch(/unverified/);
    // measured but not faster: the reason states the measurement, not a guess
    const slow = tb.benchReuseDecision({ batchMs: [1000, 1100], reuseMs: [1000] });
    expect(slow.persistentReuse).toBe(false);
    expect(slow.reason).toContain('not >=20% faster');
    // faster but order-dependent: speed never waives the isolation gate
    const orderDep = tb.benchReuseDecision({ batchMs: [1000], reuseMs: [500], orderDiffs: { reuseVsFresh: ['x'] } });
    expect(orderDep.persistentReuse).toBe(false);
    expect(orderDep.reason).toContain('order/isolation dependence');
    // measured, faster and clean: reuse is allowed with the policy note
    const ok = tb.benchReuseDecision({ batchMs: [1000, 1200], reuseMs: [600] });
    expect(ok.persistentReuse).toBe(true);
    expect(ok.speedupVsBatch).toBe(1.67);
    // an adapter without an explicit reuse contract never reuses, and says why
    expect(tb.reuseDeclaration(null)).toMatchObject({ declared: false });
    expect(tb.reuseDeclaration({ isolation: { reuseSafe: true } }).reason).toMatch(/isolation.reason/);
    expect(tb.isolationPolicy('vitest', {}).mode).toBe('fresh-process-batch');
    expect(tb.isolationPolicy('vitest', {}).reasons.length).toBeGreaterThan(0);
    // unknown measurements stay unknown: never coerced to 0
    expect(tb.toMb(null)).toBeNull();
    expect(tb.toMb(tb.parseTimeRss('no rss line here'))).toBeNull();
  }, 60000);

  it('[V5-16:178] Windows/macOS/Linux runtime distinctions are rechecked: RSS units, time wrappers and free memory', () => {
    // /usr/bin/time -l (macOS/BSD) prints bytes; GNU -v prints KiB — the same text parses per platform
    const bsdText = '16000000 maximum resident set size';
    expect(tb.parseTimeRss(bsdText, 'darwin')).toBe(16000000);
    expect(tb.parseTimeRss(bsdText, 'linux')).toBe(16000000 * 1024);
    const gnuText = 'Maximum resident set size (kbytes): 16000';
    expect(tb.parseTimeRss(gnuText, 'linux')).toBe(16000 * 1024);
    expect(tb.parseTimeRss(gnuText, 'darwin')).toBe(16000 * 1024);
    expect(tb.parseTimeRss('nothing here', 'darwin')).toBeNull();
    expect(tb.toMb(tb.parseTimeRss(bsdText, 'darwin'))).toBe(15); // bytes → MB
    // the wrapper selection follows the platform's time implementation
    expect(tb.timeWrapper('darwin', () => true)).toEqual({ cmd: '/usr/bin/time', flag: '-l' });
    expect(tb.timeWrapper('linux', () => true)).toEqual({ cmd: '/usr/bin/time', flag: '-v' });
    expect(tb.timeWrapper('darwin', () => false)).toBeNull(); // no wrapper → unknown, handled by plugin/fallback
    // free-memory probes per platform, with a deterministic fallback and an unknown-safe null
    const vmStat = 'page size of 4096 bytes\nPages free: 100000\nPages inactive: 50000\nPages speculative: 20000\nPages purgeable: 30000\n';
    expect(tb.availableMemoryMb({ platform: 'darwin', run: () => ({ stdout: vmStat }), freemem: () => 0 })).toBe(781);
    const linuxMb = tb.availableMemoryMb({ platform: 'linux', run: () => { throw new Error('no /proc on this host'); }, freemem: () => 3 * 2 ** 30 });
    if (process.platform === 'linux') expect(linuxMb).toBeGreaterThan(0); // this host does have /proc/meminfo and it is read first
    else expect(linuxMb).toBe(3072);
    expect(tb.availableMemoryMb({ platform: 'win32', run: () => { throw new Error('unused'); }, freemem: () => 2 * 2 ** 30 })).toBe(2048);
    expect(tb.availableMemoryMb({ platform: 'win32', run: () => { throw new Error('unused'); }, freemem: () => NaN })).toBeNull();
  }, 60000);
});
