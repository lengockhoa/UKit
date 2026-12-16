// Validates the committed S23 installed-update record (docs/release/evidence/v5-11-update-installed-*.json) and
// unit-tests the pure helpers of scripts/e2e/v5-update-installed.mjs. No network, no spawn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ITEM_MAP, KIND, NEEDLES, ROWS, buildItems, compareSemver, openIdsOf, scanForLeaks, verdictFor } from '../../scripts/e2e/v5-update-installed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = 'docs/release/evidence/v5-11-update-installed-2026-12-16.json';
const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
const record = JSON.parse(raw);
const ledgers = Object.fromEntries(ROWS.map((r) => [r, JSON.parse(fs.readFileSync(path.join(ROOT, `docs/release/v5-trace/${r}.json`), 'utf8'))]));
const byCheck = Object.fromEntries(record.checks.map((c) => [c.id, c]));
const byItem = Object.fromEntries(record.items.map((i) => [i.item, i]));

describe('S23 installed update record', () => {
  it('has the declared kind, versions and top-level fields', () => {
    expect(record.kind).toBe(KIND);
    expect(record.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const k of ['recordedAt', 'route', 'layout', 'checks', 'items', 'limits', 'totals']) expect(record[k], k).toBeTruthy();
    expect(record.layout.realHomeTouched).toBe(false);
    expect(record.layout.realHomeUkitUntouched).toBe(true);
  });

  it('records a predecessor older than the candidate, from a published tarball, through the registry', () => {
    expect(compareSemver(record.version, record.route.predecessor.version)).toBeGreaterThan(0);
    expect(record.route.predecessor.integrity).toMatch(/^sha512-/);
    expect(record.route.candidate.integrity).toMatch(/^sha512-/);
    expect(byCheck['S23.predecessor-installed'].observed.tarballEqualsPublished).toBe(true);
    const up = byCheck['S23.update-lands-candidate-from-registry'].observed;
    expect(up.globalVersion).toBe(record.version);
    expect(up.projectInstallVersion).toBe(record.version);
    expect(up.registryRequests.some((r) => r.endsWith(`ukit-${record.version}.tgz`))).toBe(true);
  });

  it('every check has an id, a mode, a reason and non-empty observed data, and passed', () => {
    expect(record.checks.length).toBeGreaterThanOrEqual(20);
    for (const c of record.checks) {
      expect(c.id).toMatch(/^S23\./);
      expect(['cli', 'replay', 'finding']).toContain(c.mode);
      expect(String(c.why).length, c.id).toBeGreaterThan(10);
      expect(JSON.stringify(c.observed ?? ''), c.id).not.toBe('""');
      expect(c.ok, c.id).toBe(true);
    }
  });

  it('discriminating values: owner bytes backed up, second update is a no-op, interruption was real', () => {
    expect(byCheck['S23.managed-user-modified-handled'].observed.backupHoldsExactOwnerBytes).toBe(true);
    expect(byCheck['S23.second-update-noop'].observed.installSummary).toMatchObject({ create: 0, update: 0 });
    const i = byCheck['S23.interrupted-update-recovers'].observed;
    expect(i.interrupted.journalStatusAfterKill).toBe('in-progress');
    expect(i.interrupted.projectLedgerVersionAfterKill).toBe(record.route.predecessor.version);
    expect(i.rerun.managedPathsDifferingFromCleanUpdate).toEqual([]);
    const f = byCheck['S23.failed-refresh-rolls-back'].observed;
    expect(f.updateExit).not.toBe(0);
    expect(f.globalAfterFailedUpdate).toBe(record.route.predecessor.version);
    expect(f.managedPathsChangedAfterRestore).toEqual([]);
  });

  it('stop and job state observations hold', () => {
    const s = byCheck['S23.stopped-stays-stopped'].observed;
    expect(s.stopBefore.promptId).toBe(s.stopAfter.promptId);
    expect(s.nextStepAfter.kind).toBe('stopped');
    expect(s.guardAfterExit).toBe(1);
    expect(s.ownerStopAfterNewOwnerPrompt).toBeNull();
    const h = byCheck['S23.stop-hook-after-update'].observed;
    expect(h.stoppedProject.afterUpdate[0].policyOwner).toBe('owner-stop');
    expect(h.activeProjectBlocksBeforeAndAfter.after[0].decision).toBe('block');
    expect(byCheck['S23.job-notice-replay-single'].observed.replayedNotice).toMatch(/already ended/);
  });

  it('every open ledger requirement of every row is listed exactly once with its textSha', () => {
    for (const row of ROWS) {
      const got = record.items.filter((i) => i.item.startsWith(`${row}:`)).map((i) => i.item.split(':')[1]);
      expect(new Set(got).size).toBe(got.length);
      for (const id of openIdsOf(ledgers[row])) expect(got, `${row}:${id}`).toContain(id);
    }
    for (const i of record.items) expect(i.textSha, i.item).toMatch(/^[0-9a-f]{16,64}$/);
  });

  it('totals match the items and each proved item maps only to passing checks', () => {
    expect(record.totals.proved).toBe(record.items.filter((i) => i.verdict === 'proved').length);
    expect(record.totals.notProved).toBe(record.items.filter((i) => i.verdict !== 'proved').length);
    for (const i of record.items.filter((x) => x.verdict === 'proved')) {
      expect(i.checks.length, i.item).toBeGreaterThan(0);
      for (const c of i.checks) expect(byCheck[c]?.ok, `${i.item} ${c}`).toBe(true);
      expect(ITEM_MAP.proved[i.item], i.item).toBeTruthy();
    }
    for (const i of record.items.filter((x) => x.verdict !== 'proved')) expect(String(i.why).length, i.item).toBeGreaterThan(10);
  });

  it('record items agree with the ITEM_MAP of the script', () => {
    const rebuilt = buildItems(Object.fromEntries(ROWS.map((r) => [r, record.items.filter((i) => i.item.startsWith(`${r}:`)).map((i) => i.item.split(':')[1])])), ITEM_MAP, byCheck);
    for (const r of rebuilt) expect(byItem[r.item].verdict, r.item).toBe(r.verdict);
  });

  it('items the scenario cannot cover stay not-proved (v4 identity, npm candidate, authorization)', () => {
    for (const k of ['V5-11:242', 'V5-11:243', 'V5-11:404', 'V5-11:265', 'V5-11:267', 'V5-11:303', 'V5-11:257']) if (byItem[k]) expect(byItem[k].verdict, k).toBe('not-proved');
  });

  it('privacy: no planted needle, personal path or secret-shaped value in the record', () => {
    expect(scanForLeaks({ record: raw }, NEEDLES)).toEqual([]);
    expect(raw).not.toMatch(/\/Users\/[a-z]/i);
    expect(raw).not.toMatch(/npm_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{20,}/);
  });
});

describe('S23 helpers', () => {
  const checks = { a: { id: 'a', ok: true, observed: { x: 1 } }, b: { id: 'b', ok: false, observed: { x: 1 } }, c: { id: 'c', ok: true, observed: '' } };
  it('verdictFor proves only when every mapped check holds with data', () => {
    expect(verdictFor({ checks: ['a'], basis: 'ok' }, checks).verdict).toBe('proved');
    expect(verdictFor({ checks: ['a', 'b'] }, checks).verdict).toBe('not-proved');
    expect(verdictFor({ checks: ['c'] }, checks).verdict).toBe('not-proved');
    expect(verdictFor({ checks: ['zzz'] }, checks).verdict).toBe('not-proved');
    expect(verdictFor({ checks: [] }, checks).verdict).toBe('not-proved');
  });
  it('openIdsOf skips done and na', () => {
    expect(openIdsOf({ requirements: [{ id: '001', status: 'done' }, { id: '002', status: 'na' }, { id: '003', status: 'open' }] })).toEqual(['003']);
  });
  it('scanForLeaks finds a planted needle and compareSemver orders versions', () => {
    expect(scanForLeaks({ f: `x ${NEEDLES.password} y` }, NEEDLES)).toEqual([{ file: 'f', needle: 'password' }]);
    expect(compareSemver('5.2.63', '5.2.62')).toBeGreaterThan(0);
    expect(compareSemver('5.10.0', '5.9.9')).toBeGreaterThan(0);
  });
});

describe('S23 ledger closure', () => {
  it('the ledger closes only S23 items the independent audit accepted', () => {
    expect(record.audit?.accepted).toBeGreaterThan(0);
    const proved = record.items.filter((i) => i.verdict === 'proved');
    for (const i of proved) expect(['accepted', 'rejected'], i.item).toContain(i.audit?.verdict);
    const accepted = new Set(proved.filter((i) => i.audit.verdict === 'accepted').map((i) => i.item));
    for (const [row, led] of Object.entries(ledgers)) {
      const docKey = Object.keys(led.refs).find((k) => led.refs[k] === `doc:${rel}`);
      if (!docKey) continue;
      for (const q of led.requirements.filter((x) => x.status === 'done' && (x.evidence ?? []).includes(docKey))) {
        const other = q.evidence.filter((e) => e !== docKey && !/v5UpdateInstalled/.test(led.refs[e]));
        if (other.length === 0) expect(accepted.has(`${row}:${q.id}`), `${row}:${q.id}`).toBe(true);
      }
    }
    for (const item of accepted) {
      const [row, id] = item.split(':');
      expect(ledgers[row].requirements.find((q) => q.id === id).status, item).toBe('done');
    }
  });
});
