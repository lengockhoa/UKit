#!/usr/bin/env node
/**
 * route-memory-v2.test.mjs — TASK-224 / SI-101
 *
 * Router v2-memory lane: `listMemoryItems` must also read
 * `.ukit/storage/memory/v2/records.json` so approved v2 records surface as
 * `previous-context` snippets (`record:` items).
 *
 * Plain node:test script — vitest.config.js excludes tests/handoff/**, so run via:
 *   node --test tests/handoff/cycle31/route-memory-v2.test.mjs
 * (also runnable under vitest with UKIT_TEST_HANDOFF=1).
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PROJECT_ID = 'demo-project';

let workRoot;
let routeTask;
let prevHome;
const registryRoots = [];

// The route resolves project identity READ-ONLY from the host registry (M01-05): a repo-bound
// record is eligible only when its project_id equals the registry-attested id for this root.
async function writeRegistry() {
  const regPath = path.join(process.env.HOME, '.ukit', 'storage', 'projects', 'registry.json');
  await fs.mkdir(path.dirname(regPath), { recursive: true });
  await fs.writeFile(regPath, JSON.stringify({
    schemaVersion: 1,
    projects: { [PROJECT_ID]: { roots: registryRoots, aliases: [], gitCommonDirs: [] } },
    aliasIndex: {},
  }));
}

async function seedFixtureRoot(name) {
  const root = path.join(workRoot, name);
  await fs.mkdir(path.join(root, '.ukit', 'storage', 'memory', 'v2'), { recursive: true });
  await fs.mkdir(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({ name: PROJECT_ID }, null, 2) + '\n',
    'utf8',
  );
  registryRoots.push(await fs.realpath(root));
  await writeRegistry();
  return root;
}

function makeRecord(overrides = {}) {
  return {
    id: `mem_${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`,
    type: 'project_rule',
    scope: 'repo',
    text: 'default record text',
    provenance: null,
    source_fingerprint: null,
    confidence: 1.0,
    created_by: 'test',
    created_at: Date.now(),
    valid_until: null,
    status: 'active',
    project_id: PROJECT_ID, // null project_id is denied by default (M01-05)
    meta: {},
    ...overrides,
  };
}

async function writeRecords(root, doc) {
  const recordsPath = path.join(root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
  await fs.mkdir(path.dirname(recordsPath), { recursive: true });
  await fs.writeFile(
    recordsPath,
    typeof doc === 'string' ? doc : JSON.stringify(doc, null, 2) + '\n',
    'utf8',
  );
}

function route(root, promptText = 'apply the checkout idempotency rule') {
  return routeTask(
    {
      rootDir: root,
      promptText,
      adapter: 'claude',
      commandNamespace: '.claude',
    },
    { deadlineMs: 20_000 },
  );
}

before(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-memory-v2-'));
  prevHome = process.env.HOME;
  process.env.HOME = path.join(workRoot, 'home');
  const mod = await import(
    pathToFileURL(path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs')).href
  );
  routeTask = mod.routeTask;
});

after(async () => {
  if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
  await fs.rm(workRoot, { recursive: true, force: true });
});

test('v2 active repo-scoped record joins the pool', async () => {
  const root = await seedFixtureRoot('v2-active');
  await writeRecords(root, {
    schemaVersion: 2,
    records: [
      makeRecord({
        id: 'mem_aabbccddeeff',
        type: 'project_rule',
        text: 'checkout must be idempotent',
        project_id: PROJECT_ID,
      }),
    ],
  });

  const result = await route(root);

  assert.ok(
    (result.previousContext?.selectedIds ?? []).includes('record:mem_aabbccddeeff'),
    `expected record:mem_aabbccddeeff in ${JSON.stringify(result.previousContext?.selectedIds)}`,
  );
  assert.ok(
    (result.previousContext?.line ?? '').includes('checkout must be idempotent'),
    `expected record text in line: ${result.previousContext?.line}`,
  );
});

test('snippet renders [<recordType>] <text> (≤120 chars)', async () => {
  const root = await seedFixtureRoot('v2-snippet');
  await writeRecords(root, {
    schemaVersion: 2,
    records: [
      makeRecord({
        id: 'mem_001122334455',
        type: 'procedure',
        text: 'run the idempotent checkout smoke procedure',
      }),
    ],
  });

  const result = await route(root);
  const line = result.previousContext?.line ?? '';

  assert.ok(
    line.includes('[procedure] run the idempotent checkout smoke procedure'),
    `expected [procedure] snippet, got: ${line}`,
  );
  for (const segment of line.split(' | ')) {
    assert.ok(
      segment.length <= 120 + '[procedure] '.length + 2,
      `segment too long (${segment.length}): ${segment}`,
    );
  }
});

test('malformed records.json is ignored — route succeeds, no throw', async () => {
  const root = await seedFixtureRoot('v2-malformed');
  await writeRecords(root, 'not json');

  const result = await route(root);

  assert.equal(result.cacheHit, false);
  assert.notEqual(result.routeMeta.reduced, true);
  assert.equal(typeof result.routeSummary.line, 'string');
});

test('empty v2 store is identical to a missing one (v1 path only)', async () => {
  const emptyRoot = await seedFixtureRoot('v2-empty');
  await writeRecords(emptyRoot, { schemaVersion: 2, records: [] });
  const missingRoot = await seedFixtureRoot('v2-missing');

  const withEmpty = await route(emptyRoot);
  const withMissing = await route(missingRoot);

  assert.equal(
    withEmpty.previousContext?.line ?? null,
    withMissing.previousContext?.line ?? null,
  );
  assert.deepEqual(
    withEmpty.previousContext?.selectedIds ?? [],
    withMissing.previousContext?.selectedIds ?? [],
  );
});

test('25 active records → score-before-cut: older matching records outside the newest 20 are recalled', async () => {
  const root = await seedFixtureRoot('v2-cap');
  const records = [];
  // The oldest 5 records are the only ones containing 'zebra'. The former
  // newest-20 pre-filter dropped them before scoring; the engine now scores
  // every eligible record and only then cuts.
  for (let index = 0; index < 25; index += 1) {
    records.push(makeRecord({
      type: 'procedure',
      text: index < 5
        ? 'zebra keeps repeating zebra'
        : 'plain filler content',
      created_at: 1_700_000_000_000 + index,
    }));
  }
  await writeRecords(root, { schemaVersion: 2, records });

  const result = await route(root, 'procedure zebra');
  const line = result.previousContext?.line ?? '';

  assert.ok(line.includes('zebra'), `older matching record must be recalled; got: ${line}`);
  assert.ok(!line.includes('plain filler'), `non-matching newest records must not win; got: ${line}`);
});

test('legacy content-free episodes never match on their template words in the hook lane', async () => {
  const root = await seedFixtureRoot('v2-legacy-episode');
  const records = [];
  for (let index = 0; index < 12; index += 1) {
    records.push(makeRecord({
      type: 'episode',
      provenance: 'exec-ledger',
      text: `Session s${index}: writeOk, verify=ok, ${index + 1} receipts, last command yarn test`,
      created_at: 1_700_000_000_000 + index,
    }));
  }
  await writeRecords(root, { schemaVersion: 2, records });

  const result = await route(root, 'why does the session verify step fail on the last command');
  const ids = result.previousContext?.selectedIds ?? [];

  assert.deepEqual(ids.filter((id) => id.startsWith('record:')), [], `stub episodes must not be recalled: ${JSON.stringify(ids)}`);
});

test('archived, expired, and foreign-project records are excluded', async () => {
  const root = await seedFixtureRoot('v2-filter');
  await writeRecords(root, {
    schemaVersion: 2,
    records: [
      makeRecord({ id: 'mem_a1a1a1a1a1a1', text: 'idempotent checkout keep' }),
      makeRecord({
        id: 'mem_bbbbbbbbbbbb',
        text: 'idempotent checkout archivedtext',
        status: 'archived',
      }),
      makeRecord({
        id: 'mem_cccccccccccc',
        text: 'idempotent checkout expiredtext',
        valid_until: Date.now() - 60_000,
      }),
      makeRecord({
        id: 'mem_dddddddddddd',
        text: 'idempotent checkout foreigntext',
        project_id: 'other-project',
      }),
    ],
  });

  const result = await route(root);
  const line = result.previousContext?.line ?? '';
  const ids = result.previousContext?.selectedIds ?? [];

  assert.ok(ids.includes('record:mem_a1a1a1a1a1a1'), `kept record missing: ${JSON.stringify(ids)}`);
  assert.ok(!ids.includes('record:mem_bbbbbbbbbbbb'));
  assert.ok(!ids.includes('record:mem_cccccccccccc'));
  assert.ok(!ids.includes('record:mem_dddddddddddd'));
  assert.ok(!line.includes('archivedtext'), `archived record leaked: ${line}`);
  assert.ok(!line.includes('expiredtext'), `expired record leaked: ${line}`);
  assert.ok(!line.includes('foreigntext'), `foreign record leaked: ${line}`);
});

test('template mirror is byte-identical to the working copy', async () => {
  const working = await fs.readFile(
    path.join(PROJECT_ROOT, '.claude', 'ukit', 'index', 'route-task.mjs'),
  );
  const mirror = await fs.readFile(
    path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs'),
  );

  assert.deepEqual(mirror, working);
});
