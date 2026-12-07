// Fault/crash/interleaving matrix for the route publication protocol (docs/ROUTE_PUBLICATION.md):
//   pending marker (sidecar) -> shared write -> final sidecar (commit point).
// Both production writers run as real processes (skill-router.sh hook and route-task.mjs CLI) with the
// deterministic fault/barrier preload tests/hooks/fixtures/routePublicationFault.cjs. Assertions are on
// reader / Stop / provenance decisions, not only on JSON shape.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cloneTree } from '../helpers/fastFixture.js';
import { readRouteState } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { resolveCursorApplicability } from '../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';

const FAULT = path.resolve('tests/hooks/fixtures/routePublicationFault.cjs');
const LEDGER = path.resolve('template_project/.claude/ukit/runtime/execution-ledger.mjs');
const SESSION = 's1';
const PROMPT_A = 'Implement the export button in src/export.js';
const PROMPT_B = 'Refactor the billing module in src/billing.js';

let root;
let golden;
// One golden copy of the template tree per file; each case gets a copy-on-write clone instead of a full cp.
beforeAll(async () => {
  golden = await realpath(await mkdtemp(path.join(tmpdir(), 'ukit-route-matrix-golden-')));
  await cp(path.resolve('template_project/.claude'), path.join(golden, '.claude'), { recursive: true });
  await rm(path.join(golden, '.claude/ukit/skill-router-state.json'), { force: true });
});
afterAll(async () => { await rm(golden, { recursive: true, force: true }); });
beforeEach(async () => {
  // realpath: runtime entrypoints compare import.meta.url with argv[1], which differs under macOS /var symlinks.
  root = await realpath(await mkdtemp(path.join(tmpdir(), 'ukit-route-matrix-')));
  cloneTree(path.join(golden, '.claude'), path.join(root, '.claude'));
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

const shared = () => path.join(root, '.claude/ukit/skill-router-state.json');
const sidecar = () => path.join(root, '.ukit/storage/cache/route-state', `${SESSION}.json`);
const bytes = async file => readFile(file, 'utf8').catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)));
const snapshot = async () => ({ shared: await bytes(shared()), sidecar: await bytes(sidecar()) });

const WRITERS = {
  hook: prompt => ({ cmd: 'bash', args: [path.join(root, '.claude/hooks/skill-router.sh')], input: JSON.stringify({ session_id: SESSION, prompt }) }),
  cli: prompt => ({ cmd: process.execPath, args: [path.join(root, '.claude/ukit/index/route-task.mjs'), '--root', root, '--session-id', SESSION, '--target', 'src/x.js', prompt], input: '' }),
};
// Starts a real writer process; `extra` carries the fault/barrier configuration.
const startWriter = (kind, prompt, extra = {}) => {
  const { cmd, args, input } = WRITERS[kind](prompt);
  const faulted = Boolean(extra.FAULT_MODE);
  const child = spawn(cmd, args, {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, ...(faulted ? { NODE_OPTIONS: `--require=${FAULT}`, LOG: path.join(root, 'fault.log') } : {}), ...extra },
  });
  let stderr = '';
  child.stdout.resume();
  child.stderr.on('data', d => { stderr += d; });
  const done = new Promise((resolve, reject) => { child.on('error', reject); child.on('close', status => resolve({ status, stderr })); });
  child.stdin.end(input);
  return { child, done };
};
const write = (kind, prompt, extra) => startWriter(kind, prompt, extra).done;

const expectPending = async () => {
  const route = await readRouteState(root, { session_id: SESSION });
  expect(route).toMatchObject({ routePublicationIncomplete: true });
  expect(route.taskInstanceId).toBeUndefined();
  expect(route.routeSummary).toBeUndefined();
  await mkdir(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
  await writeFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'RunId: run-matrix\nPhase: I3\nPaused: yes\nNext: continue\n');
  // Provenance never reads a pending publication as an identity: ownership stays UNKNOWN (fail closed).
  expect(await resolveCursorApplicability({ projectRoot: root, sessionId: SESSION })).toMatchObject({ status: 'UNKNOWN', reason: 'route identity unavailable or foreign' });
};
const expectCommitted = async expectedTask => {
  const route = await readRouteState(root, { session_id: SESSION });
  expect(route.routePublicationIncomplete).toBeUndefined();
  expect(route.routeSummary).toBeTruthy();
  const disk = JSON.parse(await bytes(sidecar()));
  expect(disk.routePublicationIncomplete).toBeUndefined();
  expect(disk.routePersistenceRevision).toBe(route.routePersistenceRevision);
  if (expectedTask) expect(route.taskInstanceId).toBe(expectedTask);
  return route;
};
const prior = async kind => {
  expect((await write(kind, PROMPT_A)).status).toBe(0);
  const route = await expectCommitted();
  return { route, snap: await snapshot() };
};
const waitFor = async (file, ms = 15_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { await access(file); return; } catch { await new Promise(r => setTimeout(r, 20)); } }
  throw new Error(`barrier not reached: ${file}`);
};

describe.each(['hook', 'cli'])('route publication matrix — %s writer', kind => {
  it('M1 fails before the pending marker: nothing changes and the prior route stays committed', async () => {
    const { route, snap } = await prior(kind);
    await write(kind, PROMPT_B, { FAULT_STEP: '1', FAULT_MODE: 'throw' });
    expect(await snapshot()).toEqual(snap);
    await expectCommitted(route.taskInstanceId);
  });

  it('M1b crashes before the pending marker commits: nothing changes', async () => {
    const { route, snap } = await prior(kind);
    await write(kind, PROMPT_B, { FAULT_STEP: '1', FAULT_MODE: 'exit-before' });
    expect(await snapshot()).toEqual(snap);
    await expectCommitted(route.taskInstanceId);
  });

  it('M2 crashes after the marker and before the shared write: pending, fail closed', async () => {
    const { snap } = await prior(kind);
    await write(kind, PROMPT_B, { FAULT_STEP: '2', FAULT_MODE: 'exit-before' });
    const after = await snapshot();
    expect(after.shared).toBe(snap.shared);
    expect(JSON.parse(after.sidecar)).toMatchObject({ routePublicationIncomplete: true });
    await expectPending();
  });

  it('M3 shared write failure with the shared slot unchanged: rolls the marker back byte-exactly', async () => {
    const { route, snap } = await prior(kind);
    await write(kind, PROMPT_B, { FAULT_STEP: '2', FAULT_MODE: 'throw' });
    expect(await snapshot()).toEqual(snap);
    await expectCommitted(route.taskInstanceId);
  });

  it('M3b shared write failure when another session took the slot: the marker stays and readers fail closed', async () => {
    const { route } = await prior(kind);
    await write(kind, PROMPT_B, { FAULT_STEP: '2', FAULT_MODE: 'replace-throw' });
    expect(JSON.parse(await bytes(shared()))).toMatchObject({ sessionId: 'other' });
    expect(JSON.parse(await bytes(sidecar()))).toMatchObject({ routePublicationIncomplete: true });
    const read = await readRouteState(root, { session_id: SESSION });
    expect(read).toMatchObject({ routePublicationIncomplete: true });
    expect(read.taskInstanceId).not.toBe(route.taskInstanceId);
    expect(read.taskInstanceId).not.toBe('other-task');
    await expectPending();
  });

  it('M4 crashes after the shared write and before the final sidecar: pending, never committed', async () => {
    const { snap } = await prior(kind);
    await write(kind, PROMPT_B, { FAULT_STEP: '2', FAULT_MODE: 'exit-after' });
    const after = await snapshot();
    expect(after.shared).not.toBe(snap.shared);
    expect(JSON.parse(after.sidecar)).toMatchObject({ routePublicationIncomplete: true, routePersistenceRevision: JSON.parse(after.shared).routePersistenceRevision });
    await expectPending();
  });

  it('M5 final sidecar failure: pending marker stays, the publication is not reported committed', async () => {
    await prior(kind);
    await write(kind, PROMPT_B, { FAULT_STEP: '3', FAULT_MODE: 'throw' });
    expect(JSON.parse(await bytes(sidecar()))).toMatchObject({ routePublicationIncomplete: true });
    await expectPending();
  });

  it('M6 crashes after the commit point: committed with the new revision', async () => {
    const { route } = await prior(kind);
    await write(kind, PROMPT_B, { FAULT_STEP: '3', FAULT_MODE: 'exit-after' });
    const next = await expectCommitted();
    expect(next.routePersistenceRevision).not.toBe(route.routePersistenceRevision);
  });

  it.each([['1', 'marker'], ['2', 'shared write']])('M7 a reader interleaved after the %s (%s) step sees incomplete, then committed after release', async step => {
    await prior(kind);
    const ready = path.join(root, 'ready');
    const release = path.join(root, 'release');
    const writer = startWriter(kind, PROMPT_B, { FAULT_STEP: step, FAULT_MODE: 'pause-after', READY: ready, RELEASE: release });
    await waitFor(ready);
    await expectPending();
    await writeFile(release, 'go');
    expect((await writer.done).status).toBe(0);
    await expectCommitted();
  }, 30_000);

  it('M8 recovery next to new writers: a crashed publication is superseded by one committed publication and never rewound', async () => {
    const { route } = await prior(kind);
    await write(kind, PROMPT_B, { FAULT_STEP: '2', FAULT_MODE: 'exit-after' });
    await expectPending();
    const [first, second] = await Promise.all([write(kind, PROMPT_B), write(kind, 'Add pagination to src/list.js')]);
    expect([first.status, second.status]).toContain(0);
    const committed = await expectCommitted();
    expect(committed.routePersistenceRevision).not.toBe(route.routePersistenceRevision);
    // A pending predecessor is not a continuation source: the earlier task id is never resurrected.
    expect(committed.taskInstanceId).not.toBe(route.taskInstanceId);
    const final = await snapshot();
    expect(JSON.parse(final.shared).routePersistenceRevision).toBe(JSON.parse(final.sidecar).routePersistenceRevision);
  }, 30_000);
});

describe('route publication matrix — metadata and legacy snapshots', () => {
  const seed = async (sharedState, sidecarState) => {
    await mkdir(path.dirname(shared()), { recursive: true });
    await mkdir(path.dirname(sidecar()), { recursive: true });
    const text = value => (typeof value === 'string' ? value : JSON.stringify(value));
    if (sharedState !== null) await writeFile(shared(), text(sharedState));
    if (sidecarState !== null) await writeFile(sidecar(), text(sidecarState));
  };
  const route = { sessionId: SESSION, taskInstanceId: 'task-legacy', routeGeneration: 'task-legacy', routeSummary: { executionMode: 'local-build' } };

  it('legacy snapshots without publication metadata keep their pre-protocol meaning', async () => {
    await seed(route, route);
    expect(await readRouteState(root, { session_id: SESSION })).toMatchObject({ taskInstanceId: 'task-legacy' });
  });
  it('a shared snapshot with a revision but no sidecar is incomplete', async () => {
    await seed({ ...route, routePersistenceRevision: 'r1' }, null);
    expect(await readRouteState(root, { session_id: SESSION })).toMatchObject({ routePublicationIncomplete: true });
  });
  it('a shared snapshot with a revision and a corrupt sidecar is incomplete', async () => {
    await seed({ ...route, routePersistenceRevision: 'r1' }, '{not json');
    expect(await readRouteState(root, { session_id: SESSION })).toMatchObject({ routePublicationIncomplete: true });
  });
  it('a mismatched revision is incomplete', async () => {
    await seed({ ...route, routePersistenceRevision: 'r2' }, { ...route, routePersistenceRevision: 'r1' });
    expect(await readRouteState(root, { session_id: SESSION })).toMatchObject({ routePublicationIncomplete: true });
  });
  it('a pending marker over a legacy shared snapshot is incomplete (no revision is not a commit)', async () => {
    await seed(route, { sessionId: SESSION, taskInstanceId: 'task-new', routePersistenceRevision: 'r9', routePublicationIncomplete: true });
    expect(await readRouteState(root, { session_id: SESSION })).toMatchObject({ routePublicationIncomplete: true });
  });
  it('a matching committed pair is returned with its full routeSummary', async () => {
    await seed({ ...route, routePersistenceRevision: 'r1' }, { ...route, routePersistenceRevision: 'r1' });
    expect(await readRouteState(root, { session_id: SESSION })).toMatchObject({ taskInstanceId: 'task-legacy', routeSummary: { executionMode: 'local-build' } });
  });
  it('a pending sidecar is never treated as an ordinary task by the writers: the next prompt mints a fresh committed task', async () => {
    await seed(route, { sessionId: SESSION, taskInstanceId: 'task-legacy', routePersistenceRevision: 'r9', routePublicationIncomplete: true });
    expect((await write('hook', 'continue')).status).toBe(0);
    const next = await readRouteState(root, { session_id: SESSION });
    expect(next.routePublicationIncomplete).toBeUndefined();
    expect(next.taskInstanceId).not.toBe('task-legacy');
  });
});

describe('route publication matrix — advisory readers', () => {
  const reinject = () => spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/reinject-context.mjs')], {
    cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: SESSION, hook_event_name: 'PreCompact' }), encoding: 'utf8', timeout: 15_000,
  }).stdout;
  it('reinject-context surfaces a committed route and never a pending or unconfirmed one', async () => {
    expect((await write('hook', PROMPT_A)).status).toBe(0);
    expect(reinject()).toContain('Recent routed lane');
    const committed = JSON.parse(await bytes(sidecar()));
    await writeFile(sidecar(), JSON.stringify({ ...committed, routePublicationIncomplete: true }));
    expect(reinject()).not.toContain('Recent routed lane');
    await writeFile(sidecar(), JSON.stringify({ ...committed, routePersistenceRevision: 'other-revision' }));
    expect(reinject()).not.toContain('Recent routed lane');
  }, 30_000);
});
