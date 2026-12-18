// V5-17 #203/#214/#326/#286/#305/#402/#403: synthetic secret sanitization, idempotent forget, independent and duplicate records.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { addRecord, loadRecords } from '../../src/core/memory/storeV2.js';
import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { search } from '../../src/core/memory/retrieval.js';
import { diagnoseRecall, formatRecallDiagnosis } from '../../src/core/memory/recallDiagnose.js';

let base; let home; let root; let projectId;
// Synthetic, vendor-formatted values assembled at runtime (no secret-shaped literal sits in the source file).
const SECRET = ['AK', 'IA', 'ABCDEFGHIJKLMNOP'].join('');
const TOKEN = ['gh', 'p_', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('');
beforeAll(async () => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v517b-'));
  home = path.join(base, 'home'); fs.mkdirSync(home);
  root = path.join(base, 'app'); fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'app' }));
  ({ projectId } = await resolveProjectIdentity(root, { homeDir: home }));
});
afterAll(() => { fs.rmSync(base, { recursive: true, force: true }); });

const seed = (text, extra = {}) => addRecord(root, { type: 'project_rule', scope: 'repo', text, createdBy: 'tester', projectId, ...extra }, { homeDir: home });
const recall = (q) => search(q, 'all', 8, { projectRoot: root, projectId, homeDir: home, now: 1 });
const diag = (q) => diagnoseRecall(q, { projectRoot: root, projectId, homeDir: home, now: 1 });

describe('synthetic secret in restricted fixture data', () => {
  it('a record holding a synthetic secret is rejected at write, so it can never reach recall or diagnostics', async () => {
    await expect(seed(`gannet deploy credential is ${SECRET} and the token ${TOKEN} must rotate`)).rejects.toThrow(/secret-detected/);
    const d = await diag('gannet deploy credential token rotate');
    expect(d.hits).toEqual([]);
    expect(JSON.stringify(d) + formatRecallDiagnosis(d)).not.toContain(SECRET);
  });

  it('a secret typed into the diagnosed query is scrubbed from the echoed query', async () => {
    const d = await diag(`gannet deploy ${TOKEN}`);
    expect(JSON.stringify(d) + formatRecallDiagnosis(d)).not.toContain(TOKEN);
  });
});

describe('idempotent forget and independent records', () => {
  it('a duplicate delivery of the forget event leaves state unchanged and never resurrects the record', async () => {
    const keep = await seed('ibex grazing rotation uses the north meadow first');
    const gone = await seed('ibex grazing rotation also needs the quartz fence audit');
    const first = await forgetMemoryItem(root, gone.id, { homeDir: home });
    expect(first.removed).toBe(true);
    const snap = async () => JSON.stringify((await loadRecords(root, { homeDir: home })).map((r) => [r.id, r.status, r.superseded_by]));
    const before = await snap();
    const second = await forgetMemoryItem(root, gone.id, { homeDir: home });
    expect(second.ids ?? []).toEqual(first.ids);
    expect(await snap()).toBe(before);
    expect((await recall('ibex grazing rotation quartz fence audit')).map((h) => h.id)).not.toContain(gone.id);
    expect((await recall('ibex grazing rotation north meadow')).map((h) => h.id)).toContain(keep.id);
  });

  it('a scoped independent preference stays usable after another record is superseded', async () => {
    const indep = await seed('tapir logging preference is structured json lines', { type: 'procedure' });
    const old = await seed('tapir deploy window is friday evening');
    const next = await seed('tapir deploy window is tuesday morning', { supersedes: [old.id] });
    expect((await recall('tapir logging preference structured json')).map((h) => h.id)).toContain(indep.id);
    const win = (await recall('tapir deploy window')).map((h) => h.id);
    expect(win).toContain(next.id);
    expect(win).not.toContain(old.id);
    expect((await loadRecords(root, { homeDir: home })).find((r) => r.id === indep.id).status).not.toBe('archived');
  });

  it('near-duplicate records do not push a distinct important rule out of a small result window', async () => {
    const rule = await seed('okapi release gate requires a signed checksum manifest');
    for (let i = 0; i < 3; i += 1) await seed('okapi release gate notes: the standing meeting happens weekly');
    const hits = (await search('okapi release gate', 'all', 3, { projectRoot: root, projectId, homeDir: home, now: 1 })).map((h) => h.id);
    expect(hits).toContain(rule.id);
  });
});
