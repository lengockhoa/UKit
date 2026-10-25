import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const cliPath = fileURLToPath(new URL('../../template_project/.claude/ukit/runtime/resumable-run.mjs', import.meta.url));

function releaseCli(root, cycle, generation) {
  return spawnSync(process.execPath, [cliPath, 'release', root, 'TASK-001', '--owner', 'main:session', '--cycle', cycle, '--generation', String(generation)], { encoding: 'utf8' });
}

// Ghost-claim takeover of an ARCHIVED older cycle requires PROOF of completion, not a path:
// a non-symlink directory chain (docs/AI_HANDOFF/ARCHIVE/cycle-NN) AND a readable archived INDEX
// snapshot (ARCHIVE/cycle-NN/INDEX.md) with a terminal row for the claimed task. Anything else
// (regular file, symlink, empty dir, malformed/unreadable snapshot, nonterminal or missing row)
// denies takeover. A mere cycle change never displaces a live worker by itself.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RT = pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/resumable-run.mjs')).href;
const rt = await import(RT);

const HEAD = '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|---|---|---|---|---|---|---|---|\n';
const snap = (rows) => `${HEAD}${rows.map(([id, st]) => `| ${id} | t | P1 | M | ${st} | - | - | tasks/${id}.md |`).join('\n')}\n`;

async function sandbox(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-claim-proof-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

// Live cycle-02 worker holds TASK-001 under cycle-01 (session died), cycle-02 now claims it.
async function ghostScenario(root, { archive }) {
  const first = await rt.acquireTaskClaim(root, 'TASK-001', { owner: 'worker-a', cycle: 'cycle-01' });
  assert.equal(first.ok, true);
  if (archive) await archive(root);
  return rt.acquireTaskClaim(root, 'TASK-001', { owner: 'worker-b', cycle: 'cycle-02' });
}

const cycleDir = (root) => path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-01');

test('valid archived directory with a delivered snapshot row for the claimed task takes over (ghost)', async (t) => {
  const root = await sandbox(t);
  const taken = await ghostScenario(root, {
    archive: async (r) => {
      await fs.mkdir(cycleDir(r), { recursive: true });
      await fs.writeFile(path.join(cycleDir(r), 'INDEX.md'), snap([['TASK-001', 'done']]));
    },
  });
  assert.equal(taken.ok, true, JSON.stringify(taken));
});

test('dispatch cannot use an archived done row as proof that a delegated worker terminated', async (t) => {
  const root = await sandbox(t);
  await rt.acquireTaskClaim(root, 'TASK-001', {
    owner: 'deleg:still-running', sessionId: 's1', cycle: 'cycle-01',
  });
  await fs.mkdir(cycleDir(root), { recursive: true });
  await fs.writeFile(path.join(cycleDir(root), 'INDEX.md'), snap([['TASK-001', 'done']]));
  const before = await fs.readFile(rt.taskClaimsPath(root), 'utf8');
  const denied = await rt.acquireTaskClaim(root, 'TASK-001', {
    owner: 'deleg:successor', sessionId: 's1', cycle: 'cycle-02', requireTermination: true,
  });
  assert.equal(denied.ok, false, 'delivery status is not worker termination authority');
  assert.equal(await fs.readFile(rt.taskClaimsPath(root), 'utf8'), before);
});

test('dispatch cannot regrant the same delegated owner in a newer cycle without handback', async (t) => {
  const root = await sandbox(t);
  await rt.acquireTaskClaim(root, 'TASK-001', {
    owner: 'deleg:reused-launch', sessionId: 's1', cycle: 'cycle-01',
  });
  const before = await fs.readFile(rt.taskClaimsPath(root), 'utf8');
  const denied = await rt.acquireTaskClaim(root, 'TASK-001', {
    owner: 'deleg:reused-launch', sessionId: 's1', cycle: 'cycle-02', requireTermination: true,
  });
  assert.equal(denied.ok, false, 'cycle change cannot replace the unresolved original grant');
  assert.equal(await fs.readFile(rt.taskClaimsPath(root), 'utf8'), before);
});

test('grounded superseded task with a valid terminal successor in the snapshot takes over', async (t) => {
  const root = await sandbox(t);
  const taken = await ghostScenario(root, {
    archive: async (r) => {
      await fs.mkdir(cycleDir(r), { recursive: true });
      await fs.writeFile(path.join(cycleDir(r), 'INDEX.md'), snap([['TASK-001', 'cancelled_superseded'], ['TASK-001-R1', 'done']]));
    },
  });
  assert.equal(taken.ok, true, JSON.stringify(taken));
});

test('duplicate normalized archive task IDs never authorize takeover', async (t) => {
  for (const rows of [
    [['TASK-001', 'ready'], ['task-001', 'done']],
    [['TASK-001', 'done'], ['TASK-001', 'done']],
  ]) {
    const root = await sandbox(t);
    const taken = await ghostScenario(root, { archive: async (r) => {
      await fs.mkdir(cycleDir(r), { recursive: true });
      await fs.writeFile(path.join(cycleDir(r), 'INDEX.md'), snap(rows));
    } });
    assert.equal(taken.ok, false);
    assert.equal(taken.reason, 'active-claim');
  }
});

test('an earlier delivered repair cannot discharge a later cancelled repair claim', async (t) => {
  const root = await sandbox(t);
  await rt.acquireTaskClaim(root, 'TASK-001-R2', { owner: 'worker-a', cycle: '1' });
  await fs.mkdir(cycleDir(root), { recursive: true });
  await fs.writeFile(path.join(cycleDir(root), 'INDEX.md'), snap([
    ['TASK-001', 'cancelled_superseded'], ['TASK-001-R1', 'done'], ['TASK-001-R2', 'cancelled_superseded'],
  ]));
  const denied = await rt.acquireTaskClaim(root, 'TASK-001-R2', { owner: 'worker-b', cycle: '2' });
  assert.equal(denied.ok, false);
  await fs.appendFile(path.join(cycleDir(root), 'INDEX.md'), snap([['TASK-001-R3', 'done']]).split('\n').slice(2).join('\n'));
  const taken = await rt.acquireTaskClaim(root, 'TASK-001-R2', { owner: 'worker-b', cycle: '2' });
  assert.equal(taken.ok, true);
});

test('CLI release forwards cycle and generation fences without deleting a newer grant', async (t) => {
  const root = await sandbox(t);
  const first = await rt.acquireTaskClaim(root, 'TASK-001', { owner: 'main:session', cycle: '1' });
  const second = await rt.acquireTaskClaim(root, 'TASK-001', { owner: 'main:session', cycle: '2' });
  const staleCycle = releaseCli(root, '1', first.claim.generation);
  assert.equal(staleCycle.status, 3, staleCycle.stdout);
  assert.equal(JSON.parse(staleCycle.stdout).reason, 'cycle-mismatch');
  const staleGeneration = releaseCli(root, '2', first.claim.generation);
  assert.equal(staleGeneration.status, 3, staleGeneration.stdout);
  assert.equal(JSON.parse(staleGeneration.stdout).reason, 'generation-mismatch');
  assert.equal((await rt.readTaskClaim(root, 'TASK-001')).claim.generation, second.claim.generation);
  const current = releaseCli(root, '2', second.claim.generation);
  assert.equal(current.status, 0, current.stderr);
  assert.equal(JSON.parse(current.stdout).released, true);
});

test('regular FILE at ARCHIVE/cycle-01 is not archive proof: takeover denied', async (t) => {
  const root = await sandbox(t);
  const taken = await ghostScenario(root, {
    archive: async (r) => {
      await fs.mkdir(path.join(r, 'docs/AI_HANDOFF/ARCHIVE'), { recursive: true });
      await fs.writeFile(cycleDir(r), 'not a directory');
    },
  });
  assert.equal(taken.ok, false);
  assert.equal(taken.reason, 'active-claim');
});

test('symlink at ARCHIVE/cycle-01 (even to a valid archive) is not proof: takeover denied', async (t) => {
  const root = await sandbox(t);
  const taken = await ghostScenario(root, {
    archive: async (r) => {
      const real = path.join(r, 'elsewhere');
      await fs.mkdir(real, { recursive: true });
      await fs.writeFile(path.join(real, 'INDEX.md'), snap([['TASK-001', 'done']]));
      await fs.mkdir(path.join(r, 'docs/AI_HANDOFF/ARCHIVE'), { recursive: true });
      await fs.symlink(real, cycleDir(r));
    },
  });
  assert.equal(taken.ok, false);
  assert.equal(taken.reason, 'active-claim');
});

test('empty archived directory (no INDEX snapshot) is not proof: takeover denied', async (t) => {
  const root = await sandbox(t);
  const taken = await ghostScenario(root, {
    archive: async (r) => { await fs.mkdir(cycleDir(r), { recursive: true }); },
  });
  assert.equal(taken.ok, false);
  assert.equal(taken.reason, 'active-claim');
});

test('malformed INDEX snapshot is not proof: takeover denied', async (t) => {
  const root = await sandbox(t);
  const taken = await ghostScenario(root, {
    archive: async (r) => {
      await fs.mkdir(cycleDir(r), { recursive: true });
      await fs.writeFile(path.join(cycleDir(r), 'INDEX.md'), '| TASK-001 | short |\n');
    },
  });
  assert.equal(taken.ok, false);
  assert.equal(taken.reason, 'active-claim');
});

test('snapshot without a row for the claimed task is not proof: takeover denied', async (t) => {
  const root = await sandbox(t);
  const taken = await ghostScenario(root, {
    archive: async (r) => {
      await fs.mkdir(cycleDir(r), { recursive: true });
      await fs.writeFile(path.join(cycleDir(r), 'INDEX.md'), snap([['TASK-999', 'done']]));
    },
  });
  assert.equal(taken.ok, false);
  assert.equal(taken.reason, 'active-claim');
});

test('nonterminal snapshot row for the claimed task is not proof: takeover denied', async (t) => {
  for (const st of ['ready', 'pending_review', 'approved', 'cancelled']) {
    const root = await sandbox(t);
    const taken = await ghostScenario(root, {
      archive: async (r) => {
        await fs.mkdir(cycleDir(r), { recursive: true });
        await fs.writeFile(path.join(cycleDir(r), 'INDEX.md'), snap([['TASK-001', st]]));
      },
    });
    assert.equal(taken.ok, false, st);
    assert.equal(taken.reason, 'active-claim', st);
  }
});

test('an unreadable snapshot (directory where INDEX.md should be) is not proof: takeover denied', async (t) => {
  const root = await sandbox(t);
  const taken = await ghostScenario(root, {
    archive: async (r) => {
      await fs.mkdir(path.join(cycleDir(r), 'INDEX.md'), { recursive: true });
    },
  });
  assert.equal(taken.ok, false);
  assert.equal(taken.reason, 'active-claim');
});

test('unarchived older cycle keeps the deny; a mere cycle change never displaces a live worker', async (t) => {
  const root = await sandbox(t);
  const taken = await ghostScenario(root, {});
  assert.equal(taken.ok, false);
  assert.equal(taken.reason, 'active-claim');
});

test('late old-generation operations after a valid archive takeover stay fenced', async (t) => {
  const root = await sandbox(t);
  const first = await rt.acquireTaskClaim(root, 'TASK-001', { owner: 'worker-a', cycle: 'cycle-01' });
  await fs.mkdir(cycleDir(root), { recursive: true });
  await fs.writeFile(path.join(cycleDir(root), 'INDEX.md'), snap([['TASK-001', 'done']]));
  const taken = await rt.acquireTaskClaim(root, 'TASK-001', { owner: 'worker-b', cycle: 'cycle-02' });
  assert.equal(taken.ok, true);
  const late = await rt.releaseTaskClaim(root, 'TASK-001', { owner: 'worker-a', cycle: 'cycle-01', generation: first.claim.generation });
  assert.equal(late.ok, false);
  const stillB = await rt.acquireTaskClaim(root, 'TASK-001', { owner: 'worker-c', cycle: 'cycle-02' });
  assert.equal(stillB.reason, 'active-claim');
});
