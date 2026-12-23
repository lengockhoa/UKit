// V5-09 a worker or background job carries the requirement revision it was started under, and a late result says when the
// owner has since had another master text accepted. Real prompt hook, goal records and mission CLI in a temp project.
// Plan: 3 cases, one temp project each.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchEnd, dispatchStart, jobEnd, jobStart } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readActive, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../bin/ukit');
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const A = 'Fix the parser crash in src/parse.js.\nAdd tests for the parser.\n'; const B = `${A}Keep the old error text.\n`;
let root; let missionId; const s = 's1';
const admit = async (text) => { fs.writeFileSync(path.join(root, 'master.md'), text); await captureStep({ projectRoot: root, payload: { session_id: s, prompt: text, ukit_master_file: 'master.md' } }); missionId = readActive(root).sessions[s].missionId; };
const ev = (kind) => readEvents(root, missionId).filter((e) => e.kind === kind).at(-1).data;
const at = () => ({ projectRoot: root, missionId, sessionKey: s });
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-rev-')); fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true }); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

describe('accepted requirement revision of started work', () => {
  it('V5-09:254 worker and job records name the accepted master text by file, prompt and content hash', async () => {
    await admit(A);
    await dispatchStart({ ...at(), toolUseId: 'd1', description: 'edit' }); await jobStart({ ...at(), taskId: 'j1', command: 'npm test' });
    const want = { prompt: 'P-1', master: { file: 'master.md', promptId: 'P-1', sha256: sha(A) } };
    expect([ev('dispatch').accepted, ev('goal.job').accepted]).toEqual([want, want]);
  });

  it('V5-09:300 a result that arrives after another master was accepted is marked; under the same master it is not', async () => {
    await admit(A);
    for (const id of ['d1', 'd2']) await dispatchStart({ ...at(), toolUseId: id, description: id });
    for (const id of ['j1', 'j2']) await jobStart({ ...at(), taskId: id, command: 'npm test' });
    await captureStep({ projectRoot: root, payload: { session_id: s, prompt: 'Also mention the file name in the test titles.' } });
    await dispatchEnd({ ...at(), toolUseId: 'd1' }); await jobEnd({ ...at(), taskId: 'j1' });
    expect([ev('dispatch.end').masterMoved, ev('goal.job.end').masterMoved]).toEqual([undefined, undefined]);
    await admit(B); await dispatchEnd({ ...at(), toolUseId: 'd2' }); await jobEnd({ ...at(), taskId: 'j2' });
    expect([ev('dispatch.end'), ev('goal.job.end')]).toEqual([expect.objectContaining({ toolUseId: 'd2', masterMoved: true }), expect.objectContaining({ taskId: 'j2', masterMoved: true })]);
  });

  it('V5-09:277 `ukit mission job status` tells which master a running job was started under and which is accepted now', async () => {
    await admit(A); await dispatchStart({ ...at(), toolUseId: 'd1', description: 'edit' }); await jobStart({ ...at(), taskId: 'j1', command: 'npm test' });
    const status = () => spawnSync(process.execPath, [CLI, 'mission', 'job', 'status', '--session', s], { cwd: root, encoding: 'utf8' }).stdout;
    expect(status()).toContain('job j1 running'); expect(status()).not.toContain('started under master');
    await admit(B);
    expect(status()).toContain(`started under master P-1 (${sha(A).slice(0, 12)}), accepted now: P-2 (${sha(B).slice(0, 12)})`);
  });
});
