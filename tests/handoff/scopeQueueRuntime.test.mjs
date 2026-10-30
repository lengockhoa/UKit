// Frozen queue membership (RUN `ScopeQueue:`) against the REAL stop evaluator.
// Legacy (field absent) keeps counting every queued blueprint; a present ScopeQueue
// excludes a blueprint queued after the run froze its scope.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const coord = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/stop-coordinator.mjs')).href);

const HEADER = '# Handoff Task Index\n\n| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|-------|----------|------|--------|-------|----------|------|\n';
const AI = (d) => path.join(d, 'docs', 'AI_HANDOFF');

async function project(extraRunLines = []) {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-scopequeue-'));
  await fs.mkdir(path.join(AI(d), 'queued'), { recursive: true });
  await fs.writeFile(path.join(AI(d), 'INDEX.md'), HEADER);
  await fs.writeFile(path.join(AI(d), 'RUN.md'), [
    'Command: handoff-fullstack',
    'Goal: finish',
    'Phase: done',
    'GoalScope: run-all',
    ...extraRunLines,
  ].join('\n') + '\n');
  return d;
}
const blueprint = async (d, slug) => {
  const dir = path.join(AI(d), 'queued', slug);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'HANDOFF.md'), `# ${slug}\n`);
};
const evalStop = (d) => coord.evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: d });

test('parseScopeQueue: absent/blank is legacy null, none is empty set, list is trimmed set', () => {
  assert.equal(coord.parseScopeQueue(undefined), null);
  assert.equal(coord.parseScopeQueue(''), null);
  assert.equal(coord.parseScopeQueue('   '), null);
  assert.deepEqual([...coord.parseScopeQueue('none')], []);
  assert.deepEqual([...coord.parseScopeQueue(' a , b ,, c ')].sort(), ['a', 'b', 'c']);
});

test('legacy (no ScopeQueue): every queued blueprint keeps the run-all goal open', async () => {
  const d = await project();
  try {
    await blueprint(d, 'early');
    const r = await evalStop(d);
    assert.notEqual(r.kind, 'none', 'an unscoped queued blueprint still blocks completion');
    assert.match(JSON.stringify(r), /early/);
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('ScopeQueue excludes a late blueprint: the block names only the frozen slug, never the late one', async () => {
  const d = await project(['ScopeQueue: early']);
  try {
    await blueprint(d, 'early');
    await blueprint(d, 'late');
    const r = await evalStop(d);
    // `early` is frozen into scope and still unconsumed, so the goal correctly stays open.
    assert.equal(r.kind, 'block');
    const text = JSON.stringify(r);
    assert.match(text, /early/);
    assert.doesNotMatch(text, /\blate\b/, 'a late queued blueprint must never extend the frozen scope');
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('ScopeQueue: none freezes an empty scope, so no queued blueprint extends the run', async () => {
  const d = await project(['ScopeQueue: none']);
  try {
    await blueprint(d, 'late');
    const r = await evalStop(d);
    assert.equal(r.kind, 'none', 'an empty frozen scope releases even with a queued blueprint present');
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});
