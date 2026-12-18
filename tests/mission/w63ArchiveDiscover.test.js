// V5-08 wave 6: unfinished work stays discoverable in the active handoff path; a completed fixture is archived by convention.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { archiveCycleSnapshot, archiveSnapshotTaskTerminal } from '../../template_project/.claude/ukit/runtime/resumable-run.mjs';

const RR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/ukit/runtime/resumable-run.mjs');
const HEAD = '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|---|---|---|---|---|---|---|---|\n';
const row = (id, status) => `| ${id} | title ${id} | - | S | ${status} | - | - | tasks/${id}.md |\n`;
let root; let ai;
const put = (rel, text) => { const f = path.join(ai, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const get = (rel) => fs.readFileSync(path.join(ai, rel), 'utf8');
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'w63-archive-')); ai = path.join(root, 'docs', 'AI_HANDOFF'); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('archive and active handoff path', () => {
  // V5-08 #385
  it('archiving a finished task leaves the unfinished task in the live tasks folder and live INDEX, and out of the archive snapshot', async () => {
    put('INDEX.md', HEAD + row('TASK-001', 'done') + row('TASK-002', 'in_progress'));
    put('ARCHIVE/cycle-01/TASK-001.md', '# TASK-001\n- Status: ready\n');
    put('tasks/TASK-002.md', '# TASK-002\n- Status: in_progress\n');
    const r = await archiveCycleSnapshot(root, 1);
    expect(r).toMatchObject({ ok: true, snapshotted: 1, stamped: 1 });
    const snap = get('ARCHIVE/cycle-01/INDEX.md');
    expect(snap).toContain('TASK-001');
    expect(snap).not.toContain('TASK-002');
    expect(get('INDEX.md')).toMatch(/TASK-002 .*in_progress/);
    expect(get('tasks/TASK-002.md')).toContain('Status: in_progress');
    expect(fs.existsSync(path.join(ai, 'ARCHIVE/cycle-01/TASK-002.md'))).toBe(false);
  });

  // V5-08 #386
  it('a completed fixture is archived under ARCHIVE/cycle-NN with a stamped task file and a snapshot that proves the task terminal', async () => {
    put('INDEX.md', HEAD + row('TASK-001', 'done'));
    put('ARCHIVE/cycle-02/TASK-001.md', '# TASK-001\n- Status: ready\n');
    const r = await archiveCycleSnapshot(root, 2);
    expect(r).toMatchObject({ ok: true, cycle: '02', snapshotted: 1, stamped: 1 });
    expect(get('ARCHIVE/cycle-02/TASK-001.md')).toContain('Status: done');
    expect(archiveSnapshotTaskTerminal(get('ARCHIVE/cycle-02/INDEX.md'), 'TASK-001')).toBe(true);
    expect(archiveSnapshotTaskTerminal(get('ARCHIVE/cycle-02/INDEX.md'), 'TASK-002')).toBe(false);
    expect(fs.readdirSync(ai).filter((n) => /^archive$/i.test(n))).toEqual(['ARCHIVE']);
  });

  // V5-08 #386
  it('the recovery command line runs the same archive step on a fixture and reports the snapshot, a second run changes nothing', () => {
    put('INDEX.md', HEAD + row('TASK-001', 'done'));
    put('ARCHIVE/cycle-03/TASK-001.md', '# TASK-001\n- Status: ready\n');
    const run = () => spawnSync(process.execPath, [RR, 'archive-cycle', root, '03'], { encoding: 'utf8', timeout: 20000 });
    const a = run();
    expect(a.status).toBe(0);
    expect(JSON.parse(a.stdout)).toMatchObject({ ok: true, snapshotted: 1, stamped: 1 });
    expect(JSON.parse(run().stdout)).toMatchObject({ ok: true, unchanged: true, stamped: 0 });
  });
});
