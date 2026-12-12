// @test-size small
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { diffInstallPlan } from '../../src/core/diffPlan.js';
import { mergeManagedTemplate, recordFor } from '../../src/core/managedTemplateMerge.js';

const TPL = '# T\n\nintro\n\n## Alpha\n\nalpha body\n\n## Beta\n\nbeta body\n';
const OWNER = '# T\n\nintro\n\n## Alpha\n\nalpha body\n';
const deepFreeze = (o) => { Object.values(o).forEach((v) => { if (v && typeof v === 'object') deepFreeze(v); }); return Object.freeze(o); };

const sha = (t) => createHash('sha256').update(t).digest('hex');
async function planFor(installed, recordedHash) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w171-mm-'));
  try {
    const targetPath = path.join(dir, 'GUIDE.md');
    fs.writeFileSync(targetPath, installed);
    const entry = { id: 'guide', type: 'file', mergeStrategy: 'managed_template', targetPath, renderedContent: TPL };
    const recorded = recordedHash ? new Map([[targetPath, recordedHash]]) : new Map();
    const [r] = await diffInstallPlan({ entries: [entry] }, { recordedManagedHashes: recorded, recordedManagedSections: new Map() });
    return r;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

describe('V5-06 managed merge records trigger, input representation, return value and side effects', () => {
  // V5-06 #152
  it('V5-06 #152 trigger: diffInstallPlan merges exactly when installed differs from both the template and the recorded hash', async () => {
    const merge = await planFor(OWNER, sha('# T\n\nolder recorded\n')); // installed != template, installed != recorded
    expect(merge.action).toBe('update');
    expect(merge.renderedContent.toString('utf8')).toBe(TPL);
    expect(merge.mergeNotices).toEqual([]); // only the merge path sets mergeNotices
    const plain = await planFor(OWNER, sha(OWNER)); // installed == recorded: plain update, no merge
    expect(plain.action).toBe('update');
    expect(plain.mergeNotices).toBeUndefined(); // the merge path always sets mergeNotices; plain update does not
    expect(plain.renderedContent).toBe(TPL);
    expect(plain.managedHash).toBe(sha(TPL));
    const same = await planFor(TPL, sha('x')); // installed == template
    expect(same.action).toBe('unchanged');
  });
  it('V5-06 #152 trigger, input representation, return value and side effects of a merge are all observable', () => {
    // trigger: an unrecorded owner file missing a template section
    const rec = deepFreeze({ ...recordFor(OWNER) });
    const snapshot = JSON.stringify(rec);
    // input representation: BOM + CRLF owner file
    const existing = `﻿${OWNER.replace(/\n/g, '\r\n')}`;
    const r = mergeManagedTemplate({ existing, template: TPL, recorded: null });
    // return value: content, changed, sections (record of the template) and notices
    expect(Object.keys(r).sort()).toEqual(expect.arrayContaining(['changed', 'content', 'notices', 'sections']));
    expect(r.changed).toBe(true);
    expect(r.notices).toEqual([]);
    expect(r.sections).toEqual(recordFor(TPL));
    // side effect: the appended section is present once, in the owner's representation (BOM kept, CRLF kept)
    expect(r.content.startsWith('﻿')).toBe(true);
    expect(r.content).toBe(`﻿${TPL.replace(/\n/g, '\r\n')}`);
    // side effect on inputs: a frozen recorded map is never mutated (would throw in strict mode) and keeps its value
    const again = mergeManagedTemplate({ existing: r.content, template: TPL, recorded: r.sections });
    expect(again.changed).toBe(false);
    expect(again.content).toBe(r.content);
    mergeManagedTemplate({ existing, template: TPL, recorded: rec });
    expect(JSON.stringify(rec)).toBe(snapshot);
  });
});
