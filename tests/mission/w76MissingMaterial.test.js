// V5-01 wave-7 cluster A: required material (an attached appendix) that cannot be read at intake stays visible with its exact
// name and source prompt in closure and restore, never blocks received requirements, and recovers under the SAME task.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';

afterEach(cleanRoots);
const cap = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const master = 'Build the importer described in the attached appendix `appendix-a.md`.\nAlso add pagination to the audit table.';
async function verifyAll(c) {
  const g = await loadGraph(c);
  for (const a of Object.keys(g.state.acs)) g.recordEvidence(a, { kind: 'test', ref: `ok ${a}` });
  await persistGraph(g, c);
}

describe('missing material in closure and restore', () => {
  // V5-01 #106 #301
  it('closure names the exact missing attachment, its source prompt and the recovery action even when every requirement is verified', async () => {
    const c = await setup();
    await cap(c, master);
    await verifyAll(c);
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.materials).toEqual([{ ref: 'appendix-a.md', promptId: 'P-1', reason: 'ENOENT' }]);
    const item = r.items.find((x) => x.startsWith('missing material'));
    expect(item).toContain('appendix-a.md');
    expect(item).toContain('P-1');
    expect(item).toMatch(/next capture ingests it into this same task/);
  });

  // V5-01 #106
  it('nothing is reported when the master references no unreadable material', async () => {
    const c = await setup();
    await cap(c, 'Add pagination to the audit table.');
    await verifyAll(c);
    const r = await check(c);
    expect(r.materials).toEqual([]);
    expect(r.items.some((x) => /material/.test(x))).toBe(false);
    expect(r.verdict).toBe('closable');
  });

  // V5-01 #303
  it('the received requirements stay satisfied and only the missing material keeps the task open', async () => {
    const c = await setup();
    await cap(c, master);
    await verifyAll(c);
    const r = await check(c);
    expect(r.requirements.total).toBeGreaterThan(1);
    expect(r.requirements.satisfied).toBe(r.requirements.total); // received material is preserved and verified
    expect(r.unverified).toEqual([]);
    expect(r.items).toHaveLength(1); // the single open dependency is the missing appendix
    expect(r.items[0]).toMatch(/^missing material appendix-a\.md/);
  });

  // V5-01 #301 #118
  it('when the appendix arrives, the next capture ingests it under the same mission and the dependency closes; its new requirements stay open', async () => {
    const c = await setup();
    await cap(c, master);
    await verifyAll(c);
    fs.writeFileSync(path.join(c.projectRoot, 'appendix-a.md'), 'Importer must support CSV and JSON files.');
    await cap(c, 'Continue with the importer.');
    const r = await check(c);
    expect(r.missionId).toBe(c.missionId);
    expect(r.materials).toEqual([]);
    expect(r.items.some((x) => /missing material/.test(x))).toBe(false);
    expect(r.verdict).toBe('not-closable'); // the appendix requirement is real work and still unverified
    expect(r.unverified.length).toBeGreaterThan(0);
  });

  // V5-01 #183 #303
  it('restore in a new session lists the missing material with its source prompt id', async () => {
    const c = await setup();
    await cap(c, master);
    const out = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'other-session' });
    expect(out.text).toMatch(/MISSING MATERIAL appendix-a\.md \(referenced by P-1\)/);
    fs.writeFileSync(path.join(c.projectRoot, 'appendix-a.md'), 'Importer must support CSV and JSON files.');
    await cap(c, 'Continue with the importer.');
    const after = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'third-session' });
    expect(after.text).not.toMatch(/MISSING MATERIAL/);
  });
});
