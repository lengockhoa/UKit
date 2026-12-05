import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Cross-ID supersession: a `cancelled_superseded` row may declare successors in the INDEX File cell
// with the explicit arrow form (`→ TASK-A, TASK-B` / `-> TASK-A`). It is RESOLVED iff EVERY declared
// successor exists in the same scoped task set and is itself terminal (done, or a resolved
// cancelled_superseded). Duplicate ids fail closed (every row for the id must be resolved). Free text
// without an arrow declares nothing. An unresolved superseded row is an OWNER/PLANNER obligation, never
// executor-executable: in `Phase: blocked` it releases UNFINISHED instead of ordering CONTINUE IMMEDIATELY.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RT = pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/resumable-run.mjs')).href;
const rt = await import(RT);

const HEAD = ['|ID|Title|Priority|Size|Status|Owner|Reviewer|File|', '|---|---|---|---|---|---|---|---|'];
const row = (id, status, file) => `|${id}|t|P1|M|${status}|-|-|${file ?? `tasks/${id}.md`}|`;

const sup = (id, to, status = 'cancelled_superseded') => row(id, status, `→ ${to}`);


const snap = (rows) => `${HEAD.join('\n')}\n${rows.join('\n')}\n`;
const PARITY = [
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'done')], true],
  [[sup('TASK-001', 'TASK-002, TASK-003'), row('TASK-002', 'done'), row('TASK-003', 'done')], true],
  [[sup('TASK-001', 'TASK-002, TASK-003'), row('TASK-002', 'done')], false],
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'ready')], false],
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'blocked')], false],
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'pending_review')], false],
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'cancelled_superseded')], false],
  [[sup('TASK-001', 'TASK-002'), sup('TASK-002', 'TASK-003'), row('TASK-003', 'done')], true],
  [[sup('TASK-001', 'TASK-002'), sup('TASK-002', 'TASK-001')], false],
  [[sup('TASK-001', 'TASK-001')], false],
  [[row('TASK-001', 'cancelled_superseded', 'TASK-002 + TASK-003'), row('TASK-002', 'done'), row('TASK-003', 'done')], false],
  [[row('TASK-001', 'cancelled_superseded'), row('TASK-001-R1', 'done')], true],
  [[row('TASK-001', 'cancelled_superseded'), row('TASK-001-R1', 'ready')], false],
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'cancelled_superseded'), row('TASK-002-R1', 'done')], true],
];

test('archive-snapshot predicate resolves every cross-ID supersession case', async () => {
  for (const [rows, resolved] of PARITY) {
    const ids = [...new Set(rows.map((r) => r.split('|')[1]))];
    const archived = ids.every((id) => rt.archiveSnapshotTaskTerminal(snap(rows), id));
    assert.equal(archived, resolved, `archive ${rows.join(' / ')}`);
  }
});

test('archive snapshot: duplicate ids still fail closed (null snapshot => not terminal)', () => {
  const rows = [sup('TASK-001', 'TASK-002'), row('TASK-002', 'done'), row('TASK-002', 'done')];
  assert.equal(rt.archiveSnapshotTaskTerminal(snap(rows), 'TASK-001'), false);
});

test('ghost-claim takeover accepts a cross-ID resolved superseded claim row; denies an unresolved one', async () => {
  for (const [rows, expected] of [[[sup('TASK-001', 'TASK-002'), row('TASK-002', 'done')], true], [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'ready')], false]]) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-cross-id-claim-'));
    try {
      assert.equal((await rt.acquireTaskClaim(root, 'TASK-001', { owner: 'worker-a', cycle: 'cycle-01' })).ok, true);
      const dir = path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-01');
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, 'INDEX.md'), snap(rows));
      assert.equal((await rt.acquireTaskClaim(root, 'TASK-001', { owner: 'worker-b', cycle: 'cycle-02' })).ok, expected);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  }
});

