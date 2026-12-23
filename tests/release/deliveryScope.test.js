// @test-size small
// V5 #461/#462: whether a slice is still open or final is read from its own ledger rows and a recorded owner authorization.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { V5_SLICES, buildDeliveryScopeDetermination, readSliceState } from '../../scripts/release/delivery-scope-determination.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/release/delivery-scope-determination.mjs', import.meta.url));
const version = '9.1.0';
const candidate = 'ab12'.repeat(8);
const PROOF = 'tests/release/deliveryScope.test.js'; // the accepted rows cite cases that are really in this checkout
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

// V5-02 has open work, V5-03 has only its own determination left, every other slice is closed.
function ledger() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-'));
  dirs.push(dir);
  for (const ws of V5_SLICES) {
    const requirements = [{ id: '1', status: 'done', evidence: ['r1', 'r2'] }, { id: '2', status: 'n/a' }, { id: '3', status: 'na' }, { id: '461', status: ws === 'V5-03' ? 'partial' : 'done' }];
    if (ws === 'V5-02') requirements.push({ id: '7', status: 'partial', evidence: ['r3'] }, { id: '8', status: 'open' });
    fs.writeFileSync(path.join(dir, `${ws}.json`), JSON.stringify({ row: ws, requirements, refs: { r1: `test:${PROOF}#a finished slice the owner authorized`, r2: `test:${PROOF}#an open slice is carried forward`, r3: 'test:tests/open.test.js#x' } }));
  }
  return dir;
}
const owner = (over = {}) => ({ authority: 'project-owner', statement: 'V5-03 is final', recordedAt: '2026-12-22T00:00:00Z', slices: ['V5-02', 'V5-03'], version, candidate, ...over });
const build = (over) => buildDeliveryScopeDetermination({ version, candidate, ledgerDir: ledger(), ...over });
const slice = (record, ws) => record.slices.find((s) => s.workstream === ws);

describe('delivery scope per slice', () => {
  it('an open slice is carried forward with its own open rows, accepted rows and the current candidate', () => {
    const record = build();
    expect(slice(record, 'V5-02')).toMatchObject({ determination: 'carried-forward', openItems: ['V5-02:7', 'V5-02:8'], accepted: { rows: 4, total: 6, proof: [`test:${PROOF}`] }, version, candidate });
    expect(slice(record, 'V5-03')).toMatchObject({ determination: 'carried-forward', openItems: [] });
  });

  it('a finished slice the owner authorized for this candidate is final', () => {
    const record = build({ finalSlices: ['V5-03'], authorization: owner() });
    expect(slice(record, 'V5-03')).toMatchObject({ determination: 'final-delivery', authorization: { statement: 'V5-03 is final' } });
    expect(record.counts).toEqual({ total: 20, carriedForward: 19, finalDelivery: 1 });
  });

  it('final is refused with open rows, without an authorization, or with one for another slice, version or candidate', () => {
    expect(() => build({ finalSlices: ['V5-02'], authorization: owner() })).toThrow(/2 open row/);
    expect(() => build({ finalSlices: ['V5-03'] })).toThrow(/no recorded owner authorization/);
    expect(() => build({ finalSlices: ['V5-03'], authorization: owner({ slices: ['V5-04'] }) })).toThrow(/does not name it/);
    expect(() => build({ finalSlices: ['V5-03'], authorization: owner({ version: '9.0.9' }) })).toThrow(/not this candidate/);
    expect(() => build({ finalSlices: ['V5-03'], authorization: owner({ candidate: 'cd34'.repeat(8) }) })).toThrow(/not this candidate/);
  });

  it('a missing ledger is unknown, not finished', () => {
    const dir = ledger();
    fs.rmSync(path.join(dir, 'V5-09.json'));
    expect(() => buildDeliveryScopeDetermination({ version, candidate, ledgerDir: dir })).toThrow(/no ledger for V5-09/);
  });

  it('the command reads the real repository ledger', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--version', version, '--candidate', candidate], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    for (const s of JSON.parse(r.stdout).slices) {
      const real = readSliceState(s.workstream);
      expect(s.openItems).toEqual(real.openItems);
      expect(s.accepted.ledgerSha256).toBe(real.ledgerSha256);
    }
  });
});
