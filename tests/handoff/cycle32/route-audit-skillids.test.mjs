#!/usr/bin/env node
/**
 * route-audit-skillids.test.mjs — TASK-228 / FR-202a
 *
 * Every route-audit entry written by route-task.mjs's main() must carry
 * `skillIds: string[]` derived from the active skills (SPEC §4a). The field is
 * additive telemetry — it must NOT feed dedupeKey/requestKey/fingerprint
 * inputs (route identity unchanged).
 *
 * Plain node:test script — vitest.config.js excludes tests/handoff/**, run via:
 *   node --test tests/handoff/cycle32/route-audit-skillids.test.mjs
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKTREE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ROUTE_TASK = path.join(WORKTREE_ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');

let workRoot;

async function seedFixtureRoot(name, { withCodeReviewSkill = true } = {}) {
  const root = path.join(workRoot, name);
  if (withCodeReviewSkill) {
    await fs.mkdir(path.join(root, '.claude', 'skills', 'code-review'), { recursive: true });
    await fs.writeFile(
      path.join(root, '.claude', 'skills', 'code-review', 'SKILL.md'),
      '# code-review\nReview diffs and audits.\n',
      'utf8',
    );
  }
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.writeFile(path.join(root, 'src', 'app.js'), 'export const app = true;\n', 'utf8');
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture' }), 'utf8');
  return root;
}

function runRouter(root, prompt) {
  return execFileSync(process.execPath, [ROUTE_TASK, '--root', root, '--adapter', 'claude', prompt], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 30_000,
  });
}

async function readAuditEntries(root) {
  const auditPath = path.join(root, '.ukit', 'storage', 'cache', 'route-audit.json');
  const parsed = JSON.parse(await fs.readFile(auditPath, 'utf8'));
  return parsed?.entries ?? [];
}

before(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-audit-skillids-'));
});

after(async () => {
  await fs.rm(workRoot, { recursive: true, force: true });
});

// Case 1 — audit entry carries skillIds when a skill is active.
test('audit entry carries skillIds: [code-review] when the skill is active', async () => {
  const root = await seedFixtureRoot('with-skill');
  runRouter(root, 'review the diff and audit this change');

  const entries = await readAuditEntries(root);
  assert.ok(entries.length >= 1, 'expected at least one audit entry');
  const entry = entries[0];
  assert.ok(Array.isArray(entry.skillIds), `expected skillIds array, got ${JSON.stringify(entry.skillIds)}`);
  assert.ok(entry.skillIds.includes('code-review'), `expected code-review in ${JSON.stringify(entry.skillIds)}`);
});

// Case 2 — no active skills → field present, empty array.
test('empty skills → skillIds:[] present on the audit entry', async () => {
  const root = await seedFixtureRoot('no-skill', { withCodeReviewSkill: false });
  runRouter(root, 'review the diff and audit this change');

  const entries = await readAuditEntries(root);
  assert.ok(entries.length >= 1, 'expected at least one audit entry');
  const entry = entries[0];
  assert.ok(Object.hasOwn(entry, 'skillIds'), 'expected skillIds field to be present');
  assert.deepEqual(entry.skillIds, []);
});

// Case 3 — regression: skillIds must not feed dedupe/fingerprint inputs.
// Two identical route invocations must produce the same requestKey and still
// collapse to a single audit entry via the unchanged dedupeKey.
test('dedupe/fingerprint unchanged — identical runs share requestKey and dedupe to one entry', async () => {
  const root = await seedFixtureRoot('dedupe');
  runRouter(root, 'review the diff and audit this change');
  const firstEntries = await readAuditEntries(root);
  assert.ok(firstEntries.length >= 1);

  runRouter(root, 'review the diff and audit this change');
  const secondEntries = await readAuditEntries(root);

  // appendRouteAuditEntry dedupes on {requestKey, executionMode, nextActionType,
  // nextMilestone, repeatCount, rescueMode} — skillIds absent from that digest,
  // so an identical route collapses to a single entry.
  assert.equal(secondEntries.length, 1, `expected dedupe to keep 1 entry, got ${secondEntries.length}`);

  const requestKeys = new Set([firstEntries[0].requestKey, secondEntries[0].requestKey]);
  requestKeys.delete(null);
  assert.equal(requestKeys.size, 1, `expected stable requestKey, got ${[...requestKeys].join(', ')}`);
  assert.ok(secondEntries[0].skillIds.includes('code-review'));
});
