// V5-17: sanitized recall explain mode. Temp dirs + temp HOME, real memory APIs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { addRecord } from '../../src/core/memory/storeV2.js';
import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { diagnoseRecall, formatRecallDiagnosis } from '../../src/core/memory/recallDiagnose.js';

let base; let home; let root; let projectId;
beforeAll(async () => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-diag-'));
  home = path.join(base, 'home'); fs.mkdirSync(home);
  root = path.join(base, 'app'); fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'app' }));
  ({ projectId } = await resolveProjectIdentity(root, { homeDir: home }));
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'),
    JSON.stringify({ memoryV2: { policy: { legacyNullProjectId: 'compat' } } }));
});
afterAll(() => { fs.rmSync(base, { recursive: true, force: true }); });

const seed = (text, extra = {}) => addRecord(root, {
  type: 'project_rule', scope: 'repo', text, createdBy: 'tester', projectId, ...extra,
}, { homeDir: home });
const diag = (q) => diagnoseRecall(q, { projectRoot: root, projectId, homeDir: home, now: 1 });

describe('diagnoseRecall', () => {
  it('reports score components, identity match and source for a normal hit', async () => {
    const rec = await seed('zebra crossing signal timing is forty seconds', {
      evidence: [{ kind: 'file', locator: 'docs/signal.md', observed_at: 1, trust_tier: 'verified' }],
    });
    const d = await diag('zebra crossing signal timing');
    const hit = d.hits.find((h) => h.id === rec.id);
    expect(hit.projectMatch).toBe('match');
    expect(hit.wrongScope).toBe(false);
    expect(hit.score.total).toBeGreaterThan(0);
    expect(hit.score.typePrior).toBe(1.2);
    expect(hit.source).toEqual({ kind: 'file', ref: 'docs/signal.md' });
  });

  it('flags a wrong-scope (unbound project) hit', async () => {
    const rec = await seed('quokka habitat survey cadence is monthly', { projectId: null });
    const d = await diag('quokka habitat survey cadence');
    const hit = d.hits.find((h) => h.id === rec.id);
    expect(hit?.projectMatch).toBe('unbound');
    expect(hit.wrongScope).toBe(true);
    expect(formatRecallDiagnosis(d)).toContain('WRONG-SCOPE');
  });

  it('reports superseded-by for a replaced record and keeps it out of hits', async () => {
    const old = await seed('walrus feeding window is nine am daily');
    const next = await seed('walrus feeding window is noon daily', { supersedes: [old.id] });
    const d = await diag('walrus feeding window');
    expect(d.hits.map((h) => h.id)).toContain(next.id);
    expect(d.hits.map((h) => h.id)).not.toContain(old.id);
    const entry = d.excluded.superseded.find((s) => s.id === old.id);
    expect(entry?.supersededBy).toBe(next.id);
    expect(formatRecallDiagnosis(d)).toContain(`${old.id} -> ${next.id}`);
  });

  it('never prints forgotten record content, only counts', async () => {
    const gone = await seed('ocelot secret codeword PINEAPPLE-FORGOTTEN-XYZ lives here');
    await forgetMemoryItem(root, gone.id, { homeDir: home });
    const d = await diag('ocelot secret codeword');
    const out = JSON.stringify(d) + formatRecallDiagnosis(d);
    expect(out).not.toContain('PINEAPPLE-FORGOTTEN-XYZ');
    expect(d.hits.map((h) => h.id)).not.toContain(gone.id);
    expect(d.excluded.forgottenOrArchived).toBeGreaterThanOrEqual(1);
    expect(out).not.toContain(gone.id); // a forgotten record is counted, never named
  });

  it('names a live out-of-scope (task-mismatch) record by id, never by content', async () => {
    const other = await seed('narwhal tusk audit belongs to TASKB-ONLY-TEXT', { scope: 'task', meta: { taskId: 'task-B' } });
    const d = await diagnoseRecall('narwhal tusk audit', { projectRoot: root, projectId, homeDir: home, now: 1, taskId: 'task-A' });
    const text = formatRecallDiagnosis(d);
    expect(d.hits.map((h) => h.id)).not.toContain(other.id);
    expect(d.excluded.idsByReason['task-mismatch']).toContain(other.id);
    expect(text).toContain(`excluded ${other.id} reason=task-mismatch`);
    expect(JSON.stringify(d) + text).not.toContain('TASKB-ONLY-TEXT');
  });

  it('names an expired record of this project, but never an expired foreign-project or user-scope one (cloned store)', async () => {
    const mine = await seed('okapi expired note for this project', { validUntil: 1 });
    const foreign = await seed('okapi expired note FOREIGN-ONLY-TEXT', { validUntil: 1, projectId: 'proj_foreign_clone' });
    const user = await seed('okapi expired note USER-ONLY-TEXT', { validUntil: 1, scope: 'user', projectId: null });
    const d = await diag('okapi expired note');
    const text = formatRecallDiagnosis(d);
    expect(d.excluded.idsByReason.expired).toContain(mine.id);
    expect(d.excluded.byReason.expired).toBeGreaterThanOrEqual(3); // all three still counted
    for (const id of [foreign.id, user.id]) {
      expect(JSON.stringify(d.excluded.idsByReason)).not.toContain(id);
      expect(text).not.toContain(id);
    }
    expect(JSON.stringify(d) + text).not.toMatch(/FOREIGN-ONLY-TEXT|USER-ONLY-TEXT/);
  });

  it('contains no absolute user or tmp paths', async () => {
    await seed('lemur path note refers to a location', {
      evidence: [{ kind: 'file', locator: path.join(root, 'docs', 'lemur.md'), observed_at: 1, trust_tier: 'verified' }],
    });
    const d = await diag(`lemur path note ${root}`);
    const out = JSON.stringify(d) + formatRecallDiagnosis(d);
    expect(out).not.toContain(base);
    expect(out).not.toContain(os.tmpdir());
    expect(out).not.toMatch(/\/Users\/|\/home\/|\/private\//);
    expect(out).toContain('docs/lemur.md');
  });
});
