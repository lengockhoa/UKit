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

test('parseScopeQueue: absent/blank is legacy null, none is empty set, list is trimmed set', () => {
  assert.equal(coord.parseScopeQueue(undefined), null);
  assert.equal(coord.parseScopeQueue(''), null);
  assert.equal(coord.parseScopeQueue('   '), null);
  assert.deepEqual([...coord.parseScopeQueue('none')], []);
  assert.deepEqual([...coord.parseScopeQueue(' a , b ,, c ')].sort(), ['a', 'b', 'c']);
});

