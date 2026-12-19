// @test-size small
// Lane 3 / project-master binding rows (V5-15:041, V5-15:242) and the approved-scope refusal row
// (V5-14:206). Every row drives the REAL shipped modules: mission/hooks.mjs parseMasterRef +
// readMasterFile (realpath-confined master admission), mission/store.mjs per-checkout mission
// ownership, runtime/handoff-task-scope.mjs selectTaskScope (the frozen RUN scope selection), and
// the mission plan expansion fold. In-process over temp fixture checkouts; no child processes.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { expectGapTie, ledgerRow, masterBindingDrive, scopeRefusalDrive, sentenceOf, sha16 } from './lane3-helpers.mjs';

beforeAll(() => { vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {}); });
afterAll(() => { vi.restoreAllMocks(); });

const assertRowIdentity = (ws, id) => {
  const sentence = sentenceOf(ws, id);
  const row = ledgerRow(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  expectGapTie(ws, id, `${ws}:${id} row identity`);
  return sentence;
};

describe('b36 lane 3 — scope and master binding (V5-15:041/242, V5-14:206)', () => {
  it('V5-15:041 — "[Implement Project and master binding] Establish the current implementation and expected effect of authorized checkout, admitted master, and ownership." (master binding admission)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-15', '041');
    const d = await masterBindingDrive();
    // Master reference parsing: --master is explicit, @file is implicit, no reference is null.
    expect(d.parsedExplicit.ref).toBe('docs/master.md');
    expect(d.parsedExplicit.explicit).toBe(true);
    expect(d.parsedAt.ref).toBe('notes/task.md');
    expect(d.parsedAt.explicit).toBe(false);
    expect(d.parsedNone).toBeNull();
    // Admitted master: the checkout's own master file is admitted with its text and rel path.
    expect(d.ownA.ok).toBe(true);
    expect(d.ownA.rel).toBe('docs/master.md');
    expect(d.ownA.text).toContain('# Checkout A master');
    // Refusals are typed: traversal, cross-root absolute paths, symlink escapes, non-files,
    // empty files and missing files each refuse with their own reason.
    expect(d.traversal.reason).toBe('outside-project-root');
    expect(d.crossRoot.reason).toBe('outside-project-root');
    expect(d.symlinkEscape.reason).toBe('outside-project-root');
    expect(d.notAFile.reason).toBe('not-a-file');
    expect(d.empty.reason).toBe('empty');
    expect(d.missing.reason).toBe('ENOENT');
    // Ownership: the session owns one mission per checkout, never a shared mission id.
    expect(d.midA).toBeTruthy();
    expect(d.midB).toBeTruthy();
    expect(d.midA).not.toBe(d.midB);
  });

  it('V5-15:242 — "Prepare similar code in an authorized UKit checkout and a separate project." (two checkouts, same rel path, isolated journals)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-15', '242');
    const d = await masterBindingDrive();
    // Same rel path in both checkouts, each admitting ITS OWN content.
    expect(d.ownA.rel).toBe('docs/master.md');
    expect(d.ownB.rel).toBe('docs/master.md');
    expect(d.ownA.ok).toBe(true);
    expect(d.ownB.ok).toBe(true);
    expect(d.ownA.text).toContain('# Checkout A master');
    expect(d.ownB.text).toContain('# Separate project master');
    expect(d.ownA.text).not.toBe(d.ownB.text);
    // Identical refusal vocabulary in both checkouts: the same traversal is refused with the
    // same typed reason.
    expect(d.traversal.reason).toBe('outside-project-root');
    expect(d.traversalB.reason).toBe('outside-project-root');
    // Journal isolation: an event recorded in checkout A is not visible in checkout B.
    expect(d.evA.length).toBe(1);
    expect(d.evB.length).toBe(0);
  });

  it('V5-14:206 — "Keep unrelated workflow redesign outside the approved change." (approved-scope refusal)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-14', '206');
    const d = await scopeRefusalDrive();
    // The frozen RUN scope selection: a row mapped inside the approved queue is included; a row
    // mapped to another queue is EXCLUDED even though it is in the row set.
    const included = d.scoped.rows.map((r) => r.id);
    expect(included).toContain('V5-14:041');
    expect(included).not.toContain('V5-15:999');
    // Fail-safe inclusion: an unmapped row stays included FOR RECONCILIATION with a diagnostic.
    expect(included).toContain('V5-14:081');
    expect(d.scoped.reconciliation.join(' ')).toContain('unmapped row V5-14:081');
    expect(d.scoped.reconciliation.join(' ')).toContain('included for reconciliation');
    // Without scope lines nothing is excluded.
    expect(d.legacy.rows.length).toBe(3);
    // The plan-level refusal teeth: an unrelated workflow redesign is proposed as an expansion
    // and declined; milestones are unchanged and the x- milestone is refused as unadmitted.
    expect(d.proposed.ok).toBe(true);
    expect(d.declined.ok).toBe(true);
    expect(JSON.stringify(d.st)).toContain('redesign');
    expect(JSON.stringify(d.st)).toContain('declined');
    expect(d.refusedMilestone.ok).toBe(false);
    expect(d.refusedMilestone.reason).toBe('unadmitted-expansion (declined)');
    expect(JSON.stringify(d.st)).not.toContain('x-redesign');
  });
});
