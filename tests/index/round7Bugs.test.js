import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const IDX = path.resolve(here, '../../template_project/.claude/ukit/index');
const SRC_IDX = path.resolve(here, '../../src/index');
const load = (p) => import(pathToFileURL(p).href);
let tmp;

beforeEach(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r7-'))); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('round 7: review-verdict foldBatchResult pairs buckets by id', () => {
  const answers = (extra) => ({
    status: 'accepted',
    answers: [
      { decisionKey: 'review.verdict.v1', validationStatus: 'valid', value: 'APPROVED' },
      ...extra,
    ],
  });
  const findings = [
    { id: 'a', severity: 'minor', claim: 'x' },
    { id: 'b', severity: 'critical', claim: 'y' },
  ];

  it('an answer for an unknown finding id yields no phantom bucket', async () => {
    const rv = await load(path.join(IDX, 'review-verdict.mjs'));
    const built = rv.buildReviewVerdictBatch({ findings });
    const out = rv.foldBatchResult(answers([
      { decisionKey: 'review.finding-bucket.v1#ghost', validationStatus: 'valid', value: 'Dismissed' },
      { decisionKey: 'review.finding-bucket.v1#a', validationStatus: 'valid', value: 'Dismissed' },
    ]), built, 'solo', 'canary');
    const ids = (out.buckets ?? out.findingBuckets ?? []).map((b) => b.findingId);
    expect(ids).not.toContain('ghost');
    expect(JSON.stringify(out)).not.toContain('ghost');
  });

  it('the critical finding keeps its safety floor next to a phantom answer', async () => {
    const rv = await load(path.join(IDX, 'review-verdict.mjs'));
    const built = rv.buildReviewVerdictBatch({ findings });
    const out = rv.foldBatchResult(answers([
      { decisionKey: 'review.finding-bucket.v1#ghost', validationStatus: 'valid', value: 'Dismissed' },
      { decisionKey: 'review.finding-bucket.v1#b', validationStatus: 'valid', value: 'Dismissed' },
    ]), built, 'solo', 'canary');
    const buckets = out.buckets ?? out.findingBuckets ?? [];
    const b = buckets.find((x) => x.findingId === 'b');
    expect(b?.bucket).toBe('Act on');
  });
});

describe('round 7: triage keeps a signature that starts with --', () => {
  it('"--max-old-space-size exceeded" is not swallowed as a flag', () => {
    fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'src', 'a.js'), 'export function a() { return 1; }\n');
    const r = spawnSync(process.execPath, [path.join(IDX, 'triage.mjs'), '--root', tmp, '--max-old-space-size exceeded'],
      { cwd: tmp, encoding: 'utf8', timeout: 60000 });
    expect(r.stdout).toContain('signature: --max-old-space-size exceeded');
  });

  it('a real --flag is still excluded from the signature', () => {
    fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'src', 'a.js'), 'export function a() { return 1; }\n');
    const r = spawnSync(process.execPath, [path.join(IDX, 'triage.mjs'), '--root', tmp, 'boom crash', '--json'],
      { cwd: tmp, encoding: 'utf8', timeout: 60000 });
    expect(r.stdout).toContain('signature: boom crash');
  });
});

describe('round 7: tier map with a far-future derivedAt is rejected', () => {
  const write = (rel, derivedAt) => {
    const file = path.join(tmp, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ version: 1, derivedAt, joinedRoutes: 99, agreement: 1, decision: 'promote', byMode: {} }));
  };
  for (const [label, file] of [['mirror', path.join(IDX, 'tier-selection.mjs')], ['src twin', path.join(SRC_IDX, 'tierSelection.js')]]) {
    it(`${label}: 10 days ahead -> null`, async () => {
      const m = await load(file);
      write(m.TIER_MAP_PATH_REL, new Date(Date.now() + 10 * 86400000).toISOString());
      expect(await m.loadTierMap(tmp)).toBeNull();
    });
    it(`${label}: fresh timestamp still loads`, async () => {
      const m = await load(file);
      write(m.TIER_MAP_PATH_REL, new Date().toISOString());
      expect((await m.loadTierMap(tmp))?.decision).toBe('promote');
    });
  }
});

describe('round 7: test-batches aggregate does not let a passing twin hide a failure', () => {
  const run = async (results) => {
    const tb = await load(path.join(IDX, 'test-batches.mjs'));
    const inventory = tb.buildInventory({ files: ['a.test.js'], tests: [{ id: 'x', file: 'a.test.js' }] });
    const batches = [{ index: 1, files: ['a.test.js'] }];
    return tb.aggregate({
      inventory, batches,
      batchResults: [{ index: 1, complete: true, files: ['a.test.js'], results }],
      framework: 'vitest', version: '1', runId: 'r', startedAt: 0, finishedAt: 1,
    });
  };
  it('passed then failed with the same id -> FAIL', async () => {
    const r = await run([{ id: 'x', outcome: 'passed' }, { id: 'x', outcome: 'failed' }]);
    expect(r.verdict).toBe('FAIL');
    expect(r.counts.failed).toBe(1);
    expect(r.counts.passed).toBe(0);
  });
  it('failed then passed with the same id stays FAIL and is counted once', async () => {
    const r = await run([{ id: 'x', outcome: 'failed' }, { id: 'x', outcome: 'passed' }]);
    expect(r.verdict).toBe('FAIL');
    expect(r.counts.failed).toBe(1);
    expect(r.counts.passed).toBe(0);
  });
});
