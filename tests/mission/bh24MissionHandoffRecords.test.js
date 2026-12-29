import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { archiveCycleSnapshot, archiveSnapshotTaskTerminal } from '../../template_project/.claude/ukit/runtime/resumable-run.mjs';

const HEAD = '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|---|---|---|---|---|---|---|\n';
let root;
let ai;
const write = (name, text) => {
  fs.mkdirSync(path.dirname(path.join(ai, name)), { recursive: true });
  fs.writeFileSync(path.join(ai, name), text);
};
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-archive-'));
  ai = path.join(root, 'docs', 'AI_HANDOFF');
  write('ARCHIVE/cycle-01/TASK-001.md', '# TASK-001\n- Status: ready\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const snapshot = () => fs.readFileSync(path.join(ai, 'ARCHIVE/cycle-01/INDEX.md'), 'utf8');

describe('archive-cycle only writes snapshots it can read again', () => {
  it('keeps the status of a row whose title holds an escaped pipe, and can be re-run', async () => {
    write('INDEX.md', `${HEAD}| TASK-001 | the a \\| b column | P1 | S | done | - | - | x |\n`);
    expect((await archiveCycleSnapshot(root, 1)).stamped).toBe(1);
    expect(await archiveCycleSnapshot(root, 1)).toMatchObject({ ok: true, unchanged: true });
    expect(archiveSnapshotTaskTerminal(snapshot(), 'TASK-001')).toBe(true);
  });

  it('accepts a row whose cell ends in a backslash', async () => {
    write('INDEX.md', `${HEAD}| TASK-001 | dir C:\\| P1 | S | done | - | - | x |\n`);
    write('ARCHIVE/cycle-01/TASK-001.md', '# T\n- Status: ready\n');
    expect((await archiveCycleSnapshot(root, 1)).ok).toBe(true);
    expect((await archiveCycleSnapshot(root, 1)).ok).toBe(true);
  });

  it('refuses a row with a column too many before writing anything', async () => {
    write('INDEX.md', `${HEAD}| TASK-001 | a | b | P1 | S | done | - | - | x |\n`);
    expect(await archiveCycleSnapshot(root, 1)).toEqual({ ok: false, reason: 'index-row-malformed', task: 'TASK-001' });
    expect(fs.existsSync(path.join(ai, 'ARCHIVE/cycle-01/INDEX.md'))).toBe(false);
  });
});
