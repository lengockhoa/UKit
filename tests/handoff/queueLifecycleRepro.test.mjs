// P0 queue lifecycle: stale / superseded detection for docs/AI_HANDOFF/queued/ packages.
// Reproduction (BAGuide 2026-11-06 incident, synthetic): a queued blueprint whose work was
// already delivered in an archived cycle and that the owner marked superseded kept a run-all
// goal open forever. Drives the REAL classifier + evaluateHandoffCursor on isolated fixtures.
// No fixture uses a real consumer slug/cycle; BG cases rename everything (no hardcoding).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RUNTIME = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const coord = await import(pathToFileURL(path.join(RUNTIME, 'stop-coordinator.mjs')).href);
const execFileAsync = promisify(execFile);

const HEAD = '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|-------|----------|------|--------|-------|----------|------|\n';
const AI = (d) => path.join(d, 'docs', 'AI_HANDOFF');
const ids = (n, prefix = 'TASK') => Array.from({ length: n }, (_, i) => `${prefix}-${String(i + 1).padStart(3, '0')}`);
const OWNED = { status: 'OWNED' };

async function sandbox(t) {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-qlife-'));
  t.after(() => fs.rm(d, { recursive: true, force: true }));
  await fs.mkdir(AI(d), { recursive: true });
  return d;
}
async function pkg(d, slug, { header = null, tasks = [], indexRows = null, extra = {} } = {}) {
  const dir = path.join(AI(d), 'queued', slug);
  await fs.mkdir(path.join(dir, 'tasks'), { recursive: true });
  for (const id of tasks) await fs.writeFile(path.join(dir, 'tasks', `${id}.md`), `# ${id}\n- Status: queued_blueprint\n`);
  if (header !== null) await fs.writeFile(path.join(dir, 'HANDOFF.md'), `# ${slug}\n${header}\n\nActivation notes.\n`);
  if (indexRows) await fs.writeFile(path.join(dir, 'INDEX.md'), HEAD + indexRows.map((id) => `| ${id} | t | P1 | S | queued_blueprint | - | r | tasks/${id}.md |`).join('\n') + '\n');
  for (const [name, body] of Object.entries(extra)) await fs.writeFile(path.join(dir, name), body);
  return dir;
}
async function archive(d, cycle, rows, { spelling = 'ARCHIVE', files = rows.map((r) => r[0]), snapshot = true, raw = null } = {}) {
  const dir = path.join(AI(d), spelling, cycle);
  await fs.mkdir(dir, { recursive: true });
  for (const id of files) await fs.writeFile(path.join(dir, `${id}.md`), `# ${id}\n`);
  if (raw !== null) await fs.writeFile(path.join(dir, 'INDEX.md'), raw);
  else if (snapshot) {
    const body = rows.map(([id, st, file]) => `| ${id} | t | P1 | S | ${st} | - | r | ${file || `tasks/${id}.md`} |`).join('\n');
    await fs.writeFile(path.join(dir, 'INDEX.md'), `# Archived INDEX snapshot (${cycle})\n\n${HEAD}${body}\n`);
  }
  return dir;
}
async function runAll(d, extra = '') {
  await fs.writeFile(path.join(AI(d), 'INDEX.md'), `# Handoff Task Index\n\n${HEAD}`);
  await fs.writeFile(path.join(AI(d), 'RUN.md'), `Command: handoff-fullstack\nGoal: all\nGoalScope: run-all\nPhase: done\n${extra}`);
}
const classify = (d, scope = null) => coord.classifyQueuedBlueprints(d, { scope });
const cursor = (d) => coord.evaluateHandoffCursor({ ownership: OWNED, projectRoot: d });
const state = (r, slug) => r.allKnownHandoffs.find((x) => x.slug === slug)?.state;
const diags = (r, slug) => (r.invalidOrBlockedHandoffs.find((x) => x.slug === slug)?.diagnostics || []).join(' | ');
const done = (list) => list.map((id) => [id, 'done']);

async function treeDigest(dir) {
  const h = crypto.createHash('sha256');
  async function walk(p) {
    const entries = (await fs.readdir(p, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const e of entries) {
      const f = path.join(p, e.name);
      const st = await fs.lstat(f);
      h.update(`${path.relative(dir, f)}|${st.mode}|${st.size}|${st.mtimeMs}\n`);
      if (e.isDirectory()) await walk(f);
      else if (e.isFile()) h.update(await fs.readFile(f));
    }
  }
  await walk(dir);
  return h.digest('hex');
}

// ─── BG-001 reproduction (was: pass 0 / fail 1 on 3.4.78) ─────────────────
test('BG-001 repro: verified-complete superseded slice must not stay pending backlog', async (t) => {
  const d = await sandbox(t);
  const list = ids(10);
  await pkg(d, 'old-slice', { header: 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-01', tasks: list });
  await archive(d, 'cycle-01', done(list));
  await runAll(d);
  assert.deepEqual(await coord.pendingQueuedBlueprints(d), [], 'superseded+verified slice is not pending');
  const r = await cursor(d);
  assert.equal(r.kind, 'none', `run-all goal must release, got ${JSON.stringify(r).slice(0, 300)}`);
});

// ─── QMET: queue metadata parsing + validation ────────────────────────────
test('QMET-001 no header / no Queue* lines → pending (legacy fold-in)', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'a', { tasks: ids(2) });
  await pkg(d, 'b', { header: 'Depends on: nothing', tasks: ids(2) });
  const r = await classify(d);
  assert.deepEqual(r.eligiblePendingHandoffs, ['a', 'b']);
});

test('QMET-002 deliberate-future stays a separate backlog (contract unchanged)', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'later', { header: 'QueueIntent: deliberate-future\nQueueOrder: 3\nQueueDrain: separate-backlog\nQueueSource: R-001', tasks: ids(3) });
  const r = await classify(d);
  assert.equal(state(r, 'later'), 'deliberate-future');
  assert.equal(r.allKnownHandoffs[0].order, 3);
  assert.deepEqual(r.eligiblePendingHandoffs, []);
});

test('QMET-003/004 superseded and stale with verified archive evidence are excluded with reasons', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'sup', { header: 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-02', tasks: ids(2) });
  await pkg(d, 'old', { header: 'QueueIntent: stale\nQueueSupersededBy: archive:cycle-2', tasks: ids(2) });
  await archive(d, 'cycle-02', done(ids(2)));
  const r = await classify(d);
  assert.equal(state(r, 'sup'), 'superseded');
  assert.equal(state(r, 'old'), 'stale');
  for (const x of r.excludedWithReasons) assert.match(x.reason, /2 task\(s\) proven delivered in cycle-02/);
});

const INVALID_HEADERS = [
  ['QMET-005 superseded without QueueSupersededBy', 'QueueIntent: superseded', /requires QueueSupersededBy/],
  ['QMET-005b stale without evidence', 'QueueIntent: stale', /requires QueueSupersededBy/],
  ['QMET-006 unknown intent', 'QueueIntent: done-ish', /unknown QueueIntent/],
  ['QMET-007 conflicting duplicate QueueIntent', 'QueueIntent: superseded\nQueueIntent: deliberate-future\nQueueSupersededBy: archive:cycle-01', /conflicting QueueIntent/],
  ['QMET-008 path traversal reference', 'QueueIntent: superseded\nQueueSupersededBy: ../../other-project/docs/AI_HANDOFF/ARCHIVE/cycle-01', /unsupported QueueSupersededBy reference.*paths are never accepted/],
  ['QMET-008b traversal inside queue ref', 'QueueIntent: superseded\nQueueSupersededBy: queue:../x', /unsupported/],
  ['QMET-008c traversal inside archive ref', 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-01/../../x', /unsupported/],
  ['QMET-009 absolute path reference', 'QueueIntent: superseded\nQueueSupersededBy: /tmp/elsewhere/ARCHIVE/cycle-01', /unsupported/],
  ['QMET-009b foreign project URL', 'QueueIntent: superseded\nQueueSupersededBy: https://example.com/archive/cycle-01', /unsupported/],
  ['QMET-010 self reference', 'QueueIntent: superseded\nQueueSupersededBy: queue:self', /references itself/],
  ['QMET-012 QueueSupersededBy without stale/superseded intent', 'QueueSupersededBy: archive:cycle-01', /requires QueueIntent: stale\|superseded/],
  ['QMET-012b deliberate-future + QueueSupersededBy', 'QueueIntent: deliberate-future\nQueueSupersededBy: archive:cycle-01', /requires QueueIntent/],
  ['QMET-013 mixed archive and queue refs', 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-01, queue:other', /mixes archive: and queue:/],
  ['QMET-013b empty reference list', 'QueueIntent: superseded\nQueueSupersededBy:  , ', /requires QueueSupersededBy|empty/],
];
for (const [name, header, re] of INVALID_HEADERS) {
  test(`${name} → invalid, fails closed (still counted) with diagnostic`, async (t) => {
    const d = await sandbox(t);
    await pkg(d, 'self', { header, tasks: ids(1) });
    await pkg(d, 'other', { tasks: ids(1) });
    await archive(d, 'cycle-01', done(ids(1)));
    const r = await classify(d);
    assert.equal(state(r, 'self'), 'invalid');
    assert.match(diags(r, 'self'), re);
    assert.ok((await coord.pendingQueuedBlueprints(d)).includes('self'), 'invalid metadata is never silently omitted');
  });
}

test('QMET-011 supersession cycle a→b→a is invalid for both, never an excluded loop', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'a', { header: 'QueueIntent: superseded\nQueueSupersededBy: queue:b', tasks: ids(1) });
  await pkg(d, 'b', { header: 'QueueIntent: superseded\nQueueSupersededBy: queue:a', tasks: ids(1) });
  const r = await classify(d);
  assert.equal(state(r, 'a'), 'invalid');
  assert.equal(state(r, 'b'), 'invalid');
  assert.match(diags(r, 'a'), /supersession cycle: a → b → a/);
  assert.deepEqual(await coord.pendingQueuedBlueprints(d), ['a', 'b']);
});

test('QMET-014 tolerant syntax: case-insensitive keys, CRLF, annotated value, identical duplicates', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'crlf', { header: 'queueintent: Superseded\r\nQueueSupersededBy: ARCHIVE:cycle-01 # owner 2026-11-06\r\nQueueIntent: superseded\r', tasks: ids(1) });
  await pkg(d, 'note', { header: 'QueueIntent: deliberate-future (owner: after GA)', tasks: ids(1) });
  await archive(d, 'cycle-01', done(ids(1)));
  const r = await classify(d);
  assert.equal(state(r, 'crlf'), 'superseded');
  assert.equal(state(r, 'note'), 'deliberate-future');
  assert.deepEqual(coord.parseQueueHeader('QueueIntent: superseded\nQueueSupersededBy: queue:x').diagnostics, []);
});

// ─── QDISC: read-only discovery / inventory ───────────────────────────────
test('QDISC-001 no queued/ → ok with empty inventory', async (t) => {
  const d = await sandbox(t);
  const r = await classify(d);
  assert.equal(r.ok, true);
  assert.deepEqual(r.allKnownHandoffs, []);
  assert.deepEqual(await coord.pendingQueuedBlueprints(d), []);
});

test('QDISC-002 unreadable queued/ (a file) → ok:false; legacy API null (unknown ≠ none)', async (t) => {
  const d = await sandbox(t);
  await fs.writeFile(path.join(AI(d), 'queued'), 'x');
  assert.equal((await classify(d)).ok, false);
  assert.equal(await coord.pendingQueuedBlueprints(d), null);
  await runAll(d);
  const r = await cursor(d);
  assert.equal(r.kind, 'block');
  assert.match(r.reason, /could not be read/);
});

test('QDISC-003/004 HANDOFF.md missing → legacy pending; HANDOFF.md as directory → invalid', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'nohdr', { tasks: ids(1) });
  const bad = await pkg(d, 'dirhdr', { tasks: ids(1) });
  await fs.mkdir(path.join(bad, 'HANDOFF.md'));
  const r = await classify(d);
  assert.equal(state(r, 'nohdr'), 'pending');
  assert.equal(state(r, 'dirhdr'), 'invalid');
  assert.match(diags(r, 'dirhdr'), /not a regular file/);
});

test('QDISC-005 symlinked package (cross-project content) → invalid, never trusted', async (t) => {
  const d = await sandbox(t);
  const foreign = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-qforeign-'));
  t.after(() => fs.rm(foreign, { recursive: true, force: true }));
  await fs.writeFile(path.join(foreign, 'HANDOFF.md'), 'QueueIntent: deliberate-future\n');
  await fs.mkdir(path.join(AI(d), 'queued'), { recursive: true });
  await fs.symlink(foreign, path.join(AI(d), 'queued', 'linked'));
  const r = await classify(d);
  assert.equal(state(r, 'linked'), 'invalid');
  assert.match(diags(r, 'linked'), /symlink/);
});

test('QDISC-006 stray files under queued/ are not packages', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'real', { tasks: ids(1) });
  await fs.writeFile(path.join(AI(d), 'queued', 'README.md'), '# readme\n');
  await fs.writeFile(path.join(AI(d), 'queued', '.DS_Store'), '');
  assert.deepEqual((await classify(d)).allKnownHandoffs.map((x) => x.slug), ['real']);
});

test('QDISC-007 legacy array API: sorted eligible + invalid slugs; excluded never listed', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'zeta', { tasks: ids(1) });
  await pkg(d, 'alpha', { header: 'QueueIntent: superseded', tasks: ids(1) });
  await pkg(d, 'mid', { header: 'QueueIntent: deliberate-future', tasks: ids(1) });
  assert.deepEqual(await coord.pendingQueuedBlueprints(d), ['alpha', 'zeta']);
});

test('QDISC-007b queue: replacement that is deliberate-future backlog cannot carry a mandatory obligation', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'later', { header: 'QueueIntent: deliberate-future', tasks: ids(1) });
  await pkg(d, 'old', { header: 'QueueIntent: superseded\nQueueSupersededBy: queue:later', tasks: ids(1) });
  const r = await classify(d);
  assert.equal(state(r, 'old'), 'invalid');
  assert.match(r.invalidOrBlockedHandoffs.find((x) => x.slug === 'old').diagnostics.join(' '), /deliberate-future backlog/);
  assert.deepEqual(await coord.pendingQueuedBlueprints(d), ['old']);
});

test('QDISC-008 discovery is read-only: tree digest unchanged, no archive/move/write', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'sup', { header: 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-01', tasks: ids(3) });
  await pkg(d, 'bad', { header: 'QueueIntent: stale', tasks: ids(1) });
  await pkg(d, 'leg', { tasks: ids(1) });
  await archive(d, 'cycle-01', done(ids(3)));
  await runAll(d);
  const before = await treeDigest(AI(d));
  await classify(d);
  await coord.pendingQueuedBlueprints(d);
  await cursor(d);
  assert.equal(await treeDigest(AI(d)), before);
});

test('QDISC-009 queue/ + queued/ coexist → diagnostic; queue/ packages are not counted or migrated', async (t) => {
  const d = await sandbox(t);
  await fs.mkdir(path.join(AI(d), 'queue', 'legacy-plan'), { recursive: true });
  await pkg(d, 'real', { tasks: ids(1) });
  const r = await classify(d);
  assert.deepEqual(r.eligiblePendingHandoffs, ['real']);
  assert.match(r.diagnostics.join(' '), /queue\/ exists: only queued\/ is the canonical queue root/);
  await fs.access(path.join(AI(d), 'queue', 'legacy-plan'));
});

test('QDISC-010 queue:<slug> replacement still queued → old excluded, replacement counts', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'v1', { header: 'QueueIntent: superseded\nQueueSupersededBy: queue:v2', tasks: ids(4) });
  await pkg(d, 'v2', { tasks: ids(5) });
  const r = await classify(d);
  assert.equal(state(r, 'v1'), 'superseded');
  assert.deepEqual(r.eligiblePendingHandoffs, ['v2']);
  assert.match(r.excludedWithReasons[0].reason, /carried by queue:v2 \(pending\)/);
});

test('QDISC-011 queue:<slug> replacement consumed into archive/blueprints → excluded', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'v1', { header: 'QueueIntent: superseded\nQueueSupersededBy: queue:v2', tasks: ids(1) });
  await fs.mkdir(path.join(AI(d), 'archive', 'blueprints', 'v2'), { recursive: true });
  const r = await classify(d);
  assert.equal(state(r, 'v1'), 'superseded');
  assert.match(r.excludedWithReasons[0].reason, /consumed blueprint v2/);
});

test('QDISC-012 queue:<slug> replacement missing → invalid', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'v1', { header: 'QueueIntent: superseded\nQueueSupersededBy: queue:ghost', tasks: ids(1) });
  const r = await classify(d);
  assert.equal(state(r, 'v1'), 'invalid');
  assert.match(diags(r, 'v1'), /queue:ghost not found/);
});

test('QDISC-013 chain v1→v2→v3 resolves to the live carrier; invalid link poisons the chain', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'v1', { header: 'QueueIntent: superseded\nQueueSupersededBy: queue:v2', tasks: ids(1) });
  await pkg(d, 'v2', { header: 'QueueIntent: superseded\nQueueSupersededBy: queue:v3', tasks: ids(1) });
  await pkg(d, 'v3', { tasks: ids(1) });
  await pkg(d, 'w1', { header: 'QueueIntent: superseded\nQueueSupersededBy: queue:w2', tasks: ids(1) });
  await pkg(d, 'w2', { header: 'QueueIntent: superseded', tasks: ids(1) });
  const r = await classify(d);
  assert.equal(state(r, 'v1'), 'superseded');
  assert.match(r.excludedWithReasons.find((x) => x.slug === 'v1').reason, /carried by queue:v3/);
  assert.equal(state(r, 'w1'), 'invalid');
  assert.deepEqual(r.eligiblePendingHandoffs, ['v3']);
});

test('QDISC-014 oversized / binary HANDOFF.md does not crash; only the bounded head is parsed', async (t) => {
  const d = await sandbox(t);
  const dir = await pkg(d, 'big', { tasks: ids(1) });
  await fs.writeFile(path.join(dir, 'HANDOFF.md'), Buffer.concat([Buffer.from('QueueIntent: deliberate-future\n'), crypto.randomBytes(512 * 1024)]));
  const dir2 = await pkg(d, 'late-line', { tasks: ids(1) });
  await fs.writeFile(path.join(dir2, 'HANDOFF.md'), `${'x'.repeat(70 * 1024)}\nQueueIntent: deliberate-future\n`);
  const r = await classify(d);
  assert.equal(state(r, 'big'), 'deliberate-future');
  assert.equal(state(r, 'late-line'), 'pending', 'a header line past the cap is ignored → fail closed to legacy pending');
});

test('QDISC-015 performance: 1/10/100/1000 packages classified within bounds', async (t) => {
  const d = await sandbox(t);
  const list = ids(3);
  await archive(d, 'cycle-01', done(list));
  const timings = {};
  let made = 0;
  for (const n of [1, 10, 100, 1000]) {
    for (; made < n; made += 1) {
      const kind = made % 4;
      await pkg(d, `p-${String(made).padStart(4, '0')}`, {
        header: kind === 0 ? null : kind === 1 ? 'QueueIntent: deliberate-future' : kind === 2 ? 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-01' : 'QueueIntent: stale',
        tasks: list,
      });
    }
    const t0 = process.hrtime.bigint();
    const r = await classify(d);
    timings[n] = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.equal(r.allKnownHandoffs.length, n);
  }
  t.diagnostic(`queue classify ms: ${JSON.stringify(timings)}`);
  assert.ok(timings[1000] < 2500, `1000 packages took ${timings[1000]}ms (Stop hook budget is 3000ms)`);
});

// ─── QSCP: frozen ScopeQueue ──────────────────────────────────────────────
async function scopeFixture(t) {
  const d = await sandbox(t);
  await pkg(d, 'a', { tasks: ids(1) });
  await pkg(d, 'b', { tasks: ids(1) });
  await pkg(d, 'sup', { header: 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-01', tasks: ids(1) });
  await archive(d, 'cycle-01', done(ids(1)));
  return d;
}

test('QSCP-001 ScopeQueue absent → legacy: every non-excluded package counts', async (t) => {
  const d = await scopeFixture(t);
  assert.deepEqual((await classify(d, coord.parseScopeQueue(''))).eligiblePendingHandoffs, ['a', 'b']);
});

test('QSCP-002 ScopeQueue: none → nothing in scope; all recorded as excluded (not silently lost)', async (t) => {
  const d = await scopeFixture(t);
  const r = await classify(d, coord.parseScopeQueue('none'));
  assert.deepEqual(r.eligiblePendingHandoffs, []);
  assert.equal(r.excludedWithReasons.length, 3);
  assert.ok(r.excludedWithReasons.every((x) => x.reason === 'outside the frozen ScopeQueue'));
});

test('QSCP-003/004 single and multi scope', async (t) => {
  const d = await scopeFixture(t);
  assert.deepEqual((await classify(d, coord.parseScopeQueue('a'))).eligiblePendingHandoffs, ['a']);
  assert.deepEqual((await classify(d, coord.parseScopeQueue(' a , b '))).eligiblePendingHandoffs, ['a', 'b']);
});

test('QSCP-005 a package queued after the scope froze is not absorbed', async (t) => {
  const d = await scopeFixture(t);
  await runAll(d, 'ScopeQueue: a\n');
  await pkg(d, 'late', { tasks: ids(2) });
  const r = await classify(d, coord.parseScopeQueue('a'));
  assert.deepEqual(r.eligiblePendingHandoffs, ['a']);
  const c = await cursor(d);
  assert.equal(c.kind, 'block');
  assert.doesNotMatch(c.reason, /late/);
});

test('QSCP-006 explicitly selecting a superseded package → warning + advisory, never a silent run', async (t) => {
  const d = await scopeFixture(t);
  const r = await classify(d, coord.parseScopeQueue('sup'));
  assert.deepEqual(r.eligiblePendingHandoffs, []);
  assert.match(r.warnings.join(' '), /ScopeQueue selects sup, but it is superseded/);
  await runAll(d, 'ScopeQueue: sup\n');
  const c = await cursor(d);
  assert.equal(c.kind, 'advisory');
  assert.match(c.systemMessage, /selects sup, but it is superseded/);
});

test('QSCP-007 scoped superseded package whose replacement is outside the scope → invalid', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'v1', { header: 'QueueIntent: superseded\nQueueSupersededBy: queue:v2', tasks: ids(1) });
  await pkg(d, 'v2', { tasks: ids(1) });
  const r = await classify(d, coord.parseScopeQueue('v1'));
  assert.equal(state(r, 'v1'), 'invalid');
  assert.match(diags(r, 'v1'), /outside the frozen ScopeQueue/);
  assert.deepEqual((await classify(d, coord.parseScopeQueue('v1,v2'))).eligiblePendingHandoffs, ['v2']);
});

test('QSCP-008 scoped package with invalid metadata blocks with RECONCILE guidance', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'x', { header: 'QueueIntent: stale', tasks: ids(1) });
  await runAll(d, 'ScopeQueue: x\n');
  const c = await cursor(d);
  assert.equal(c.kind, 'block');
  assert.match(c.reason, /invalid stale\/superseded metadata and still count \(fail closed\): x \[/);
  assert.match(c.reason, /RECONCILE/);
  assert.doesNotMatch(c.reason, /CONTINUE IMMEDIATELY/);
});

test('QSCP-009 invalid package OUTSIDE the frozen scope does not extend the run', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'x', { header: 'QueueIntent: stale', tasks: ids(1) });
  await runAll(d, 'ScopeQueue: none\n');
  assert.equal((await cursor(d)).kind, 'none');
});

test('QSCP-010 deliberate-future selected in scope stays excluded (existing contract)', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'df', { header: 'QueueIntent: deliberate-future', tasks: ids(1) });
  const r = await classify(d, coord.parseScopeQueue('df'));
  assert.deepEqual(r.eligiblePendingHandoffs, []);
  assert.equal(r.excludedWithReasons[0].state, 'deliberate-future');
});

test('QSCP-011 non-run-all goal ignores the queue entirely (unchanged)', async (t) => {
  const d = await scopeFixture(t);
  await fs.writeFile(path.join(AI(d), 'INDEX.md'), `# Handoff Task Index\n\n${HEAD}`);
  await fs.writeFile(path.join(AI(d), 'RUN.md'), 'Command: handoff-fullstack\nGoal: cycle\nPhase: done\n');
  assert.equal((await cursor(d)).kind, 'none');
});

test('QSCP-012 ExitPredicate index:all-done over a finalized cycle applies the same exclusion', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'sup', { header: 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-01', tasks: ids(2) });
  await archive(d, 'cycle-01', done(ids(2)));
  await runAll(d, 'ExitPredicate: all(index:all-done)\n');
  const ok = await cursor(d);
  assert.equal(ok.kind, 'none', JSON.stringify(ok).slice(0, 300));
  await pkg(d, 'bad', { header: 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-09', tasks: ids(1) });
  const bad = await cursor(d);
  assert.equal(bad.kind, 'block');
  assert.match(JSON.stringify(bad), /bad \[archive cycle-9 not found\]/);
});

// ─── QARC: archive evidence ───────────────────────────────────────────────
async function arcCase(t, { tasks = ids(4), rows, opts = {}, ref = 'archive:cycle-01' } = {}) {
  const d = await sandbox(t);
  await pkg(d, 'p', { header: `QueueIntent: superseded\nQueueSupersededBy: ${ref}`, tasks });
  if (rows !== null) await archive(d, 'cycle-01', rows ?? done(tasks), opts);
  return { d, r: await classify(d) };
}

test('QARC-001 complete coverage → excluded', async (t) => {
  const { r } = await arcCase(t);
  assert.equal(state(r, 'p'), 'superseded');
});

test('QARC-002 partial archive (3 of 4 tasks) does not prove the package', async (t) => {
  const { r } = await arcCase(t, { rows: done(ids(3)) });
  assert.equal(state(r, 'p'), 'invalid');
  assert.match(diags(r, 'p'), /does not prove 1\/4 package task\(s\) delivered: TASK-004/);
});

test('QARC-003 snapshot row not terminal (ready / bare cancelled / pending_review) → invalid', async (t) => {
  for (const st of ['ready', 'cancelled', 'pending_review', 'blocked']) {
    const { r } = await arcCase(t, { rows: [...done(ids(3)), ['TASK-004', st]] });
    assert.equal(state(r, 'p'), 'invalid', st);
  }
});

test('QARC-004 snapshot says done but the task file was never archived → invalid', async (t) => {
  const { r } = await arcCase(t, { opts: { files: ids(3) } });
  assert.equal(state(r, 'p'), 'invalid');
  assert.match(diags(r, 'p'), /TASK-004/);
});

test('QARC-005 archive without INDEX snapshot (partial archive) → invalid', async (t) => {
  const { r } = await arcCase(t, { opts: { snapshot: false } });
  assert.match(diags(r, 'p'), /no INDEX snapshot/);
});

test('QARC-006 malformed snapshot (9-column consumer layout) → invalid, not reinterpreted', async (t) => {
  const raw = '| ID | Title | Pri | Size | Status | Owner | Reviewer | File | Extra |\n|--|--|--|--|--|--|--|--|--|\n'
    + ids(4).map((id) => `| ${id} | t | P1 | S | done | - | r | tasks/${id}.md | x |`).join('\n') + '\n';
  const { r } = await arcCase(t, { opts: { raw } });
  assert.match(diags(r, 'p'), /malformed/);
});

test('QARC-007 referenced archive cycle missing → invalid', async (t) => {
  const { r } = await arcCase(t, { rows: null });
  assert.match(diags(r, 'p'), /archive cycle-1 not found/);
});

test('QARC-008 symlinked archive cycle (foreign evidence) → invalid', async (t) => {
  const d = await sandbox(t);
  const foreign = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-qforeign-'));
  t.after(() => fs.rm(foreign, { recursive: true, force: true }));
  await archive(foreign, 'cycle-01', done(ids(2)));
  await pkg(d, 'p', { header: 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-01', tasks: ids(2) });
  await fs.mkdir(path.join(AI(d), 'ARCHIVE'), { recursive: true });
  await fs.symlink(path.join(AI(foreign), 'ARCHIVE', 'cycle-01'), path.join(AI(d), 'ARCHIVE', 'cycle-01'));
  const r = await classify(d);
  assert.match(diags(r, 'p'), /symlink/);
});

test('QARC-009 package split across two cycles: both refs jointly prove; one alone does not', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'both', { header: 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-03, archive:cycle-04', tasks: ids(4) });
  await pkg(d, 'one', { header: 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-03', tasks: ids(4) });
  await archive(d, 'cycle-03', done(ids(2)));
  await archive(d, 'cycle-04', done(ids(4).slice(2)));
  const r = await classify(d);
  assert.equal(state(r, 'both'), 'superseded');
  assert.equal(state(r, 'one'), 'invalid');
});

test('QARC-010 legacy lowercase archive/, unpadded numbers, grounded cancellation, mislabelled snapshot', async (t) => {
  const d = await sandbox(t);
  await pkg(d, 'lc', { header: 'QueueIntent: stale\nQueueSupersededBy: archive:cycle-7', tasks: ['TASK-001', 'TASK-002'] });
  await archive(d, 'cycle-07', [['TASK-001', 'done'], ['TASK-002', 'cancelled_superseded', 'tasks/TASK-002.md → TASK-002-R1'], ['TASK-002-R1', 'done']], { spelling: 'archive' });
  await pkg(d, 'lbl', { header: 'QueueIntent: stale\nQueueSupersededBy: archive:cycle-08', tasks: ['TASK-001'] });
  const dir = await archive(d, 'cycle-08', done(['TASK-001']), { spelling: 'archive' });
  const snap = await fs.readFile(path.join(dir, 'INDEX.md'), 'utf8');
  await fs.writeFile(path.join(dir, 'INDEX.md'), snap.replace('(cycle-08)', '(cycle 05)'));
  await pkg(d, 'noid', { header: 'QueueIntent: stale\nQueueSupersededBy: archive:cycle-07' });
  const r = await classify(d);
  assert.equal(state(r, 'lc'), 'stale', diags(r, 'lc'));
  assert.match(diags(r, 'lbl'), /labelled cycle 05/);
  assert.match(diags(r, 'noid'), /declares no TASK ids/);
});

// ─── BG: synthetic consumer-shaped scenarios (renamed; no hardcoded slugs/cycles) ─
async function consumerShape(t, { sliceHeader, sliceArchive = 'ok' }) {
  const d = await sandbox(t);
  const slice = `slice-${crypto.randomBytes(3).toString('hex')}`;
  const cycleNum = 90 + crypto.randomInt(9);
  const cyc = `cycle-${String(cycleNum).padStart(3, '0')}`;
  const tasks = ids(10);
  await pkg(d, slice, {
    header: sliceHeader?.replaceAll('{CYCLE}', cyc) ?? null,
    tasks,
    indexRows: tasks,
    extra: { 'STALE-NOTE.md': '# Stale\nThis slice was delivered elsewhere.\n', 'ACTIVE.md': 'Status: planning_done\n' },
  });
  if (sliceArchive === 'ok') await archive(d, cyc, done(tasks));
  if (sliceArchive === 'nine-col') {
    await archive(d, cyc, [], { files: tasks, raw: '| ID | Title | Pri | Size | Status | Owner | Reviewer | File | PIP |\n|--|--|--|--|--|--|--|--|--|\n'
      + tasks.map((id) => `| ${id} | t | P1 | S | done | - | r | tasks/${id}.md | y |`).join('\n') + '\n' });
  }
  await pkg(d, 'future-a', { header: 'QueueIntent: deliberate-future\nQueueOrder: 4\nQueueDrain: separate-backlog\nQueueSource: X-1', tasks: ids(72) });
  await pkg(d, 'future-b', { header: 'QueueIntent: deliberate-future\nQueueOrder: 3\nQueueDrain: separate-backlog\nQueueSource: X-2', tasks: ids(5) });
  await runAll(d);
  return { d, slice };
}

test('BG-002 a stale NOTE alone never auto-stales a package (no metadata → still pending)', async (t) => {
  const { d, slice } = await consumerShape(t, { sliceHeader: null });
  const r = await classify(d);
  assert.deepEqual(r.eligiblePendingHandoffs, [slice]);
  const c = await cursor(d);
  assert.equal(c.kind, 'block');
  assert.match(c.reason, new RegExp(`1 queued blueprint\\(s\\) remain: ${slice}`));
});

test('BG-003 deliberate-future packages (72 + 5 tasks) never block run-all completion', async (t) => {
  const { d, slice } = await consumerShape(t, { sliceHeader: 'QueueIntent: superseded\nQueueSupersededBy: archive:{CYCLE}' });
  const r = await classify(d);
  assert.deepEqual(r.eligiblePendingHandoffs, []);
  assert.deepEqual(r.excludedWithReasons.map((x) => [x.slug, x.state]).sort(), [['future-a', 'deliberate-future'], ['future-b', 'deliberate-future'], [slice, 'superseded']].sort());
  assert.equal((await cursor(d)).kind, 'none');
});

test('BG-004 real pending work next to excluded packages still blocks, naming only the real work', async (t) => {
  const { d, slice } = await consumerShape(t, { sliceHeader: 'QueueIntent: superseded\nQueueSupersededBy: archive:{CYCLE}' });
  await pkg(d, 'replan', { tasks: ids(10) });
  const c = await cursor(d);
  assert.equal(c.kind, 'block');
  assert.match(c.reason, /1 queued blueprint\(s\) remain: replan\./);
  assert.match(c.reason, new RegExp(`Excluded \\(verified superseded\\): ${slice}`));
  assert.match(c.reason, /CONTINUE IMMEDIATELY/);
});

test('BG-005 superseded claim over a consumer-specific 9-column snapshot → invalid, RECONCILE (no reinterpretation)', async (t) => {
  const { d, slice } = await consumerShape(t, { sliceHeader: 'QueueIntent: superseded\nQueueSupersededBy: archive:{CYCLE}', sliceArchive: 'nine-col' });
  const c = await cursor(d);
  assert.equal(c.kind, 'block');
  assert.match(c.reason, new RegExp(`${slice} \\[archive cycle-\\d+ INDEX snapshot malformed`));
  assert.match(c.reason, /RECONCILE/);
});

test('BG-006 superseded claim with no archive at all → invalid, never "done"', async (t) => {
  const { d, slice } = await consumerShape(t, { sliceHeader: 'QueueIntent: superseded\nQueueSupersededBy: archive:{CYCLE}', sliceArchive: 'none' });
  const r = await classify(d);
  assert.equal(state(r, slice), 'invalid');
  assert.equal((await cursor(d)).kind, 'block');
});

test('BG-007 ownership is still required: NOT_OWNED → none, UNKNOWN → blocked-outcome advisory', async (t) => {
  const { d } = await consumerShape(t, { sliceHeader: null });
  assert.equal((await coord.evaluateHandoffCursor({ ownership: { status: 'NOT_OWNED' }, projectRoot: d })).kind, 'none');
  const unknown = await coord.evaluateHandoffCursor({ projectRoot: d });
  assert.equal(unknown.kind, 'advisory');
  assert.equal(unknown.blockedOutcome, true);
});

test('BG-008 queue-status CLI reports the same inventory read-only', async (t) => {
  const { d, slice } = await consumerShape(t, { sliceHeader: 'QueueIntent: superseded\nQueueSupersededBy: archive:{CYCLE}' });
  const before = await treeDigest(AI(d));
  const { stdout } = await execFileAsync(process.execPath, [path.join(RUNTIME, 'resumable-run.mjs'), 'queue-status', d]);
  const out = JSON.parse(stdout);
  assert.equal(out.ok, true);
  assert.deepEqual(out.eligiblePendingHandoffs, []);
  assert.ok(out.excludedWithReasons.some((x) => x.slug === slice && x.state === 'superseded'));
  const scoped = JSON.parse((await execFileAsync(process.execPath, [path.join(RUNTIME, 'resumable-run.mjs'), 'queue-status', d, '--scope', slice])).stdout);
  assert.match(scoped.warnings.join(' '), /but it is superseded/);
  assert.equal(await treeDigest(AI(d)), before);
});
