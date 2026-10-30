import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { archiveCycleSnapshot } from '../../template_project/.claude/ukit/runtime/resumable-run.mjs';
import { evaluateHandoffCursor } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

const HEAD = '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|---|---|---|---|---|---|---|---|\n';
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-archive-case-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const write = async (rel, text) => {
    const file = path.join(root, 'docs/AI_HANDOFF', rel);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text);
  };
  await write('RUN.md', 'Command: handoff-fullstack\nPhase: done\nExitPredicate: all(index:all-done)\n');
  await write('INDEX.md', HEAD);
  return { root, write };
}

test('new archive snapshot uses exact canonical ARCHIVE spelling', async (t) => {
  const { root, write } = await fixture(t);
  await write('INDEX.md', HEAD + '| TASK-001 | title | - | S | done | - | - | x |\n');
  await write('archive/cycle-07/TASK-001.md', '# TASK-001\n- Status: ready\n');
  // A legacy cycle may need a recovery snapshot, but no new lowercase path may be minted.
  // Rename only this isolated fixture to distinguish the canonical directory entry on any OS.
  await fs.rename(path.join(root, 'docs/AI_HANDOFF/archive'), path.join(root, 'docs/AI_HANDOFF/staging'));
  await fs.rename(path.join(root, 'docs/AI_HANDOFF/staging'), path.join(root, 'docs/AI_HANDOFF/ARCHIVE'));
  const source = await fs.readFile(new URL('../../template_project/.claude/ukit/runtime/resumable-run.mjs', import.meta.url), 'utf8');
  assert.match(source, /path\.join\(ai, 'ARCHIVE', `cycle-\$\{nn\}`\)/, 'canonical writer contract is explicit even on case-insensitive hosts');
  assert.equal((await archiveCycleSnapshot(root, 7)).ok, true);
  assert.ok((await fs.readdir(path.join(root, 'docs/AI_HANDOFF'))).includes('ARCHIVE'));
  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: root })).kind, 'none');
});

test('archive snapshot stamps the enumerated lowercase task filename', async (t) => {
  const { root, write } = await fixture(t);
  await write('INDEX.md', HEAD + '| TASK-001 | title | - | S | done | - | - | x |\n');
  await write('ARCHIVE/cycle-08/task-001.md', '# TASK-001\n- Status: ready\n');
  const result = await archiveCycleSnapshot(root, 8);
  assert.equal(result.ok, true);
  assert.equal(result.stamped, 1);
  assert.match(await fs.readFile(path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-08/task-001.md'), 'utf8'), /Status: done/);
  assert.equal((await archiveCycleSnapshot(root, 8)).stamped, 0, 'recovery is idempotent');
});

test('archive recovery refuses a malformed prior snapshot without overwriting it', async (t) => {
  const { root, write } = await fixture(t);
  await write('INDEX.md', HEAD + '| TASK-001 | title | - | S | done | - | - | x |\n');
  await write('ARCHIVE/cycle-03/TASK-001.md', '# TASK-001\n- Status: ready\n');
  const broken = 'damaged snapshot: TASK-001 evidence unavailable\n';
  await write('ARCHIVE/cycle-03/INDEX.md', broken);
  const result = await archiveCycleSnapshot(root, 3);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'prior-snapshot-malformed');
  assert.equal(await fs.readFile(path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-03/INDEX.md'), 'utf8'), broken);
  assert.match(await fs.readFile(path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-03/TASK-001.md'), 'utf8'), /Status: ready/);
});

test('archive recovery refuses an unreadable prior snapshot without stamping tasks', async (t) => {
  const { root, write } = await fixture(t);
  await write('INDEX.md', HEAD + '| TASK-001 | title | - | S | done | - | - | x |\n');
  await write('ARCHIVE/cycle-04/TASK-001.md', '# TASK-001\n- Status: ready\n');
  await fs.mkdir(path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-04/INDEX.md'));
  const result = await archiveCycleSnapshot(root, 4);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'prior-snapshot-unreadable');
  assert.match(await fs.readFile(path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-04/TASK-001.md'), 'utf8'), /Status: ready/);
});

test('archive writer refuses a cycle symlink outside the handoff root', async (t) => {
  const { root, write } = await fixture(t);
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-archive-outside-'));
  t.after(() => fs.rm(outside, { recursive: true, force: true }));
  await write('INDEX.md', HEAD + '| TASK-001 | title | - | S | done | - | - | x |\n');
  const original = '# TASK-001\n- Status: ready\n';
  await fs.writeFile(path.join(outside, 'TASK-001.md'), original);
  await fs.mkdir(path.join(root, 'docs/AI_HANDOFF/ARCHIVE'));
  await fs.symlink(outside, path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-06'), 'dir');
  assert.equal((await archiveCycleSnapshot(root, 6)).ok, false);
  assert.equal(await fs.readFile(path.join(outside, 'TASK-001.md'), 'utf8'), original);
  await assert.rejects(fs.access(path.join(outside, 'INDEX.md')), { code: 'ENOENT' });
});

test('task enumeration errors refuse the whole snapshot rather than partial evidence', async (t) => {
  const { root, write } = await fixture(t);
  await write('INDEX.md', HEAD + '| TASK-001 | one | - | S | done | - | - | x |\n| TASK-002 | two | - | S | done | - | - | y |\n');
  await write('ARCHIVE/cycle-11/TASK-001.md', '# TASK-001\n- Status: ready\n');
  await write('ARCHIVE/cycle-11/TASK-002.md', '# TASK-002\n- Status: ready\n');
  const lstat = fs.lstat.bind(fs);
  t.mock.method(fs, 'lstat', async (file, ...args) => {
    if (String(file).endsWith('TASK-002.md')) throw Object.assign(new Error('unreadable task'), { code: 'EACCES' });
    return lstat(file, ...args);
  });
  assert.deepEqual(await archiveCycleSnapshot(root, 11), { ok: false, reason: 'archive-unreadable' });
  await assert.rejects(fs.access(path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-11/INDEX.md')), { code: 'ENOENT' });
});

test('archive access failure returns structured refusal instead of throwing', async (t) => {
  const { root, write } = await fixture(t);
  await write('ARCHIVE', 'not a directory');
  assert.deepEqual(await archiveCycleSnapshot(root, 8), { ok: false, reason: 'archive-unreadable' });
});

test('archive writer refuses a task-file symlink without changing its target', async (t) => {
  const { root, write } = await fixture(t);
  await write('INDEX.md', HEAD + '| TASK-001 | title | - | S | done | - | - | x |\n');
  await write('outside-task.md', '# TASK-001\n- Status: ready\n');
  const outside = path.join(root, 'docs/AI_HANDOFF/outside-task.md');
  const dir = path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-09');
  await fs.mkdir(dir, { recursive: true });
  await fs.symlink(outside, path.join(dir, 'TASK-001.md'));
  assert.deepEqual(await archiveCycleSnapshot(root, 9), { ok: false, reason: 'archive-symlink' });
  assert.match(await fs.readFile(outside, 'utf8'), /Status: ready/);
  await assert.rejects(fs.access(path.join(dir, 'INDEX.md')), { code: 'ENOENT' });
});

test('archive writer refuses a snapshot symlink without changing its target', async (t) => {
  const { root, write } = await fixture(t);
  const snapshot = HEAD + '| TASK-001 | title | - | S | done | - | - | x |\n';
  await write('outside-index.md', snapshot);
  await write('ARCHIVE/cycle-10/TASK-001.md', '# TASK-001\n- Status: ready\n');
  const outside = path.join(root, 'docs/AI_HANDOFF/outside-index.md');
  await fs.symlink(outside, path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-10/INDEX.md'));
  assert.deepEqual(await archiveCycleSnapshot(root, 10), { ok: false, reason: 'archive-symlink' });
  assert.equal(await fs.readFile(outside, 'utf8'), snapshot);
});

test('legacy lowercase archived snapshots remain readable without mutation', async (t) => {
  const { root, write } = await fixture(t);
  const snapshot = HEAD + '| TASK-001 | title | - | S | done | - | - | x |\n';
  await write('archive/cycle-02/TASK-001.md', '# TASK-001\n- Status: ready\n');
  await write('archive/cycle-02/INDEX.md', snapshot);
  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: root })).kind, 'none');
  assert.equal(await fs.readFile(path.join(root, 'docs/AI_HANDOFF/archive/cycle-02/INDEX.md'), 'utf8'), snapshot);
});
