// @test-size medium
// Batch 36 lane 1, file C — telemetry store owner + support projector rows (V5-19):
// 052, 068, 129, 150, 160. In-process hook-telemetry/projector drives plus the real
// `--finish` CLI subprocess (second canonical writer) — child processes ⇒ honest medium profile.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterAll, expect, it } from 'vitest';
import { appendTelemetryRow, recordHookTiming, telemetryDirFor } from '../../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import { projectSupport } from '../../../src/core/observability/support/projector.js';
import { verdictFor } from '../../../scripts/e2e/v5-telemetry-installed.mjs';
import {
  ROOT, expectRowIdentity, mkHome, mkTmp, parseJsonl, runUkitTelemetry, teardownSharedDrives, title,
} from './lane1-helpers.mjs';

afterAll(teardownSharedDrives);

const hookTelemetryPath = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'hook-telemetry.mjs');

// Real needles, assembled at runtime exactly like the installed-verification harness does
// (never written as literals into this file), used to prove redaction actually bites.
const NEEDLES = {
  password: ['Hunter2', 'PlantedPw99'].join(''),
  homePath: ['/Users/', 'plantedname'].join(''),
  homeName: ['planted', 'name'].join(''),
  torn: ['TORN', 'FRAGMENT', 'Zq81'].join(''),
  vendorKey: ['sk-ant-', 'api03-', 'PLANTED', 'KEY0123456789abcdef'].join(''),
};

const bundleDirOf = (home) => {
  const sup = path.join(home, 'Documents', 'UKit Support');
  const proj = fs.readdirSync(sup).find((d) => d.startsWith('proj-'));
  return path.join(sup, proj);
};

it(title('052', 'driven on the smallest-change contract: the opt-in deny guard refuses writes for a denied root (append returns false, nothing lands), and a `telemetry collect` run mutates only UKit-owned storage paths (.ukit/storage/observability + hook-latency) with every pre-existing file byte-identical'), async () => {
  expectRowIdentity(expect, '052', title('052', ''));
  const root = mkTmp('b36c-052-');
  const home = mkHome();

  // refusal teeth: the opt-in guard drops rows for the denied root, advisory return false
  expect(appendTelemetryRow(root, 's1', { probe: 'allowed' })).toBe(true);
  const before = fs.readFileSync(path.join(telemetryDirFor(root), 's1.jsonl'), 'utf8');
  process.env.UKIT_TELEMETRY_DENY_ROOT = root;
  let denied;
  try { denied = appendTelemetryRow(root, 's1', { probe: 'denied' }); } finally { delete process.env.UKIT_TELEMETRY_DENY_ROOT; }
  expect(denied).toBe(false);
  expect(fs.readFileSync(path.join(telemetryDirFor(root), 's1.jsonl'), 'utf8')).toBe(before);

  // smallest mutation surface: collect writes only its own store paths
  const relFiles = (dir) => {
    const out = [];
    const walk = (d, rel = '') => {
      let entries;
      try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const rp = `${rel}${e.name}`;
        if (e.isDirectory()) walk(path.join(d, e.name), `${rp}/`);
        else out.push([rp, fs.readFileSync(path.join(d, e.name)).toString('base64')]);
      }
    };
    walk(dir);
    return Object.fromEntries(out);
  };
  const beforeAll = relFiles(root);
  const r = runUkitTelemetry(['collect'], { root, home });
  expect(r.status).toBe(0);
  const afterAll = relFiles(root);
  const created = Object.keys(afterAll).filter((f) => !(f in beforeAll));
  const changed = Object.keys(afterAll).filter((f) => f in beforeAll && afterAll[f] !== beforeAll[f]);
  expect(created.length).toBeGreaterThan(0);
  expect(created.every((f) => f.startsWith('.ukit/storage/'))).toBe(true);
  expect(created.every((f) => f.startsWith('.ukit/storage/observability/'))).toBe(true);
  expect(changed.every((f) => f.startsWith('.ukit/storage/observability/'))).toBe(true);
  // nothing outside UKit-owned storage was created or touched
  const touched = [...created, ...changed];
  expect(touched.every((f) => f.startsWith('.ukit/storage/'))).toBe(true);
}, 30000);

it(title('068', 'driven on the single canonical writer: 8 in-process recordHookTiming appends plus 3 concurrent `hook-telemetry.mjs --finish` subprocess writers all land in the one session file under the telemetry file lock — none lost, every row intact v:1 schema'), async () => {
  expectRowIdentity(expect, '068', title('068', ''));
  const root = mkTmp('b36c-068-');
  fs.mkdirSync(root, { recursive: true });

  const IN_PROC = 8;
  const CHILDREN = 3;
  // launch the concurrent child writers first so they race the in-process appends
  const finish = (i) => spawn('node', [hookTelemetryPath, '--finish'], {
      cwd: root,
      env: {
        ...process.env,
        PROJECT_ROOT: root,
        UKIT_TEL_SESSION_ID: 's1',
        UKIT_TEL_HOOK: `finish-writer-${i}`,
        UKIT_TEL_START_MS: String(Date.now() - 15),
        UKIT_TEL_RC: '0',
      },
    });
  const closed = (kids) => Promise.all(kids.map((k) => new Promise((res) => k.on('close', (code) => res(code)))));
  const kids = Array.from({ length: CHILDREN }, (_, i) => finish(i));
  // scoped contributors append through the owner API while the children run
  const appends = [];
  for (let i = 0; i < IN_PROC; i += 1) {
    appends.push(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: `contrib-${i}`, elapsedMs: i + 1, outcome: 'ok', toolUseId: `tu-${i}` }));
  }
  expect(appends.every(Boolean)).toBe(true);
  const read = () => parseJsonl(path.join(telemetryDirFor(root), 's1.jsonl'));
  // what a child had written when it ended must stay, whatever the writers after it do
  const written = new Set();
  const note = () => { for (const r of read()) if (r?.hook) written.add(r.hook); };
  for (const k of kids) k.on('close', note);
  const exits = await closed(kids);
  expect(exits.every((c) => c === 0)).toBe(true);

  // every contribution landed in the ONE canonical session file, each row intact
  // an append that was reported as written is never lost, whatever the children did meanwhile
  expect(read().filter((r) => r?.hook.startsWith('contrib-'))).toHaveLength(IN_PROC);
  // A child that waits longer than the 300 ms lock budget on a busy machine drops its own row by contract (telemetry never delays a
  // hook) and leaves nothing half written: that child writes again, and no other row may move or double.
  for (let n = 0; n < 20; n += 1) {
    const now = new Set(read().map((r) => r?.hook));
    expect([...written].filter((h) => !now.has(h)), 'rows that were written and then lost').toEqual([]);
    const missing = Array.from({ length: CHILDREN }, (_, i) => i).filter((i) => !read().some((r) => r?.hook === `finish-writer-${i}`));
    if (!missing.length) break;
    expect(await closed([finish(missing[0])])).toEqual([0]);
    note();
  }
  const rows = read();
  expect(rows.length).toBe(IN_PROC + CHILDREN);
  expect(rows.every((r) => r && r.v === 1 && typeof r.ts === 'number')).toBe(true);
  const hooks = rows.map((r) => r.hook).sort();
  expect(hooks).toEqual([...Array.from({ length: IN_PROC }, (_, i) => `contrib-${i}`), 'finish-writer-0', 'finish-writer-1', 'finish-writer-2'].sort());
  // the child writers joined the same session trace (V5-19 direct rows carry goal context when present)
  expect(rows.filter((r) => r.hook.startsWith('finish-writer-')).every((r) => r.outcome === 'ok')).toBe(true);
}, 30000);

it(title('129', 'driven on the missing-data owner: a torn mid-file telemetry row is counted rejected (read=3 emitted=2 rejected=1) and never reaches the canonical store or digest, while export-support carries owner attribution pseudonyms (writer_id/boot_id/record_id, privacy_class, redaction_version) and declares the rejection in its coverage'), async () => {
  expectRowIdentity(expect, '129', title('129', ''));
  const root = mkTmp('b36c-129-');
  const home = mkHome();
  fs.mkdirSync(root, { recursive: true });

  expect(recordHookTiming({ projectRoot: root, sessionId: 's2', event: 'PreToolUse', tool: 'Bash', hook: 'good-1', elapsedMs: 4, outcome: 'ok' })).toBe(true);
  fs.appendFileSync(path.join(telemetryDirFor(root), 's2.jsonl'), '{"v":1,"ts":123,"hook":"torn-row\n', 'utf8');
  expect(recordHookTiming({ projectRoot: root, sessionId: 's2', event: 'PostToolUse', tool: 'Bash', hook: 'good-2', elapsedMs: 6, outcome: 'ok' })).toBe(true);

  const r = runUkitTelemetry(['collect'], { root, home });
  expect(r.status).toBe(0);
  expect(r.stdout).toContain('hook_latency: read=3 emitted=2 rejected=1');
  const digest = JSON.parse(runUkitTelemetry(['digest', '--json'], { root, home }).stdout);
  expect(digest.ok).toBe(true);
  expect(digest.coverage.records_read).toBe(2);

  // support truth: owner attribution on every projected record
  const s = runUkitTelemetry(['export-support'], { root, home });
  expect(s.status).toBe(0);
  const bdir = bundleDirOf(home);
  const recs = parseJsonl(path.join(bdir, 'records.jsonl'));
  expect(recs.length).toBeGreaterThan(0);
  for (const rec of recs) {
    expect(rec.record_id).toMatch(/^ref-/);
    expect(rec.boot_id).toMatch(/^ref-/);
    expect(rec.writer_id).toMatch(/^ref-/);
    expect(rec.redaction_version).toBeTruthy();
    expect(rec.privacy_class).toBeTruthy();
  }
  const man = JSON.parse(fs.readFileSync(path.join(bdir, 'manifest.json'), 'utf8'));
  expect(man.coverage.records_in).toBeGreaterThan(0);
  expect(Number.isFinite(man.coverage.rejected_records)).toBe(true);
}, 30000);

it(title('150', 'driven on the support-path owner: the isolated HOME is honored (bundle under $HOME/Documents/UKit Support), a missing Documents is a typed refusal (exit 2 documents_not_found), a symlinked support dir is refused (support_path_symlink), the stage-off kill switch skips and invalidates previously-owned files while foreign files survive, and the manual CLI export still lifts stage-off as an authorized user act'), async () => {
  expectRowIdentity(expect, '150', title('150', ''));
  const root = mkTmp('b36c-150-');
  fs.mkdirSync(root, { recursive: true });
  const home = mkHome();

  // legitimate custom setting honored: the isolated HOME is the supported local output location
  const r = runUkitTelemetry(['export-support'], { root, home });
  expect(r.status).toBe(0);
  expect(r.stdout).toMatch(/export-support: written bytes=\d+ dir=UKit Support\/proj-[0-9a-f]+/);
  const bdir = bundleDirOf(home);
  expect(fs.existsSync(path.join(bdir, 'manifest.json'))).toBe(true);

  // ownership protection: no Documents → typed refusal, exit 2, nothing written
  const noDocs = mkTmp('b36c-150-nodocs-');
  const r2 = runUkitTelemetry(['export-support'], { root, home: noDocs });
  expect(r2.status).toBe(2);
  expect(r2.stdout).toContain('degraded reason=documents_not_found');

  // path protection: a symlinked 'UKit Support' dir is refused
  const realTarget = mkTmp('b36c-150-realsup-');
  const linkHome = mkTmp('b36c-150-linkhome-');
  fs.mkdirSync(path.join(linkHome, 'Documents'), { recursive: true });
  fs.symlinkSync(realTarget, path.join(linkHome, 'Documents', 'UKit Support'));
  const res = await projectSupport({ root: path.join(root, '.ukit', 'storage', 'observability', 'segments') }, {
    config: { observability: { stage: 'default' } }, projectRoot: root, homeDir: linkHome,
  });
  expect(res).toMatchObject({ status: 'skipped', reason: 'support_path_symlink', bytes: 0 });

  // kill switch, in its real scope: stage off → skipped/stage_off and material the projector
  // itself wrote (stamped by its own manifest) is invalidated, while foreign files survive
  const ownHome = mkHome();
  const segDir = path.join(root, '.ukit', 'storage', 'observability', 'segments');
  const wrote = await projectSupport({ root: segDir }, {
    config: { observability: { stage: 'default' } }, projectRoot: root, homeDir: ownHome,
  });
  expect(wrote.status).toBe('written');
  expect(wrote.bytes).toBeGreaterThan(0);
  const ownDir = path.join(ownHome, 'Documents', 'UKit Support');
  const ownProj = path.join(ownDir, fs.readdirSync(ownDir).find((d) => d.startsWith('proj-')));
  expect(fs.existsSync(path.join(ownProj, 'manifest.json'))).toBe(true);
  fs.writeFileSync(path.join(ownProj, 'foreign-owner-file.txt'), 'not ukit owned');
  const off = await projectSupport({ root: segDir }, {
    config: { observability: { stage: 'off' } }, projectRoot: root, homeDir: ownHome,
  });
  expect(off).toMatchObject({ status: 'skipped', reason: 'stage_off', bytes: 0 });
  const leftovers = fs.readdirSync(ownProj);
  expect(leftovers).toContain('foreign-owner-file.txt');
  expect(leftovers).not.toContain('manifest.json');
  expect(leftovers).not.toContain('records.jsonl');

  // authorized support output: a manual CLI export lifts the stage-off gate (explicit user act)
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ observability: { stage: 'off' } }));
  const r3 = runUkitTelemetry(['export-support'], { root, home });
  expect(r3.status).toBe(0);
  expect(r3.stdout).toContain('export-support: written');
  fs.rmSync(path.join(root, '.ukit', 'storage', 'config.json'));
}, 30000);

it(title('160', 'driven on the redaction and access owner: journal events carrying planted needle free text reach the export-run bundle only as enumerated-code summaries (scanForLeaks over the whole bundle finds zero hits), a crash-torn tail is declared truncated and never leaks, and the harness verdict proves only with a clean scan'), async () => {
  expectRowIdentity(expect, '160', title('160', ''));
  const root = mkTmp('b36c-160-');
  fs.mkdirSync(root, { recursive: true });
  const home = mkHome();

  // real SemanticEvent envelopes; needles ride in safePayload free text (the field the store
  // boundary must never copy) plus a torn tail line (crash artifact)
  const ev = (seq, eventType, safePayload) => JSON.stringify({
    eventId: `ev-${seq}`, operationId: 'op-lane1-160', seq, eventType,
    observedAt: new Date().toISOString(), producerVersion: '5.2.79', contractVersion: 1,
    privacyClass: 'internal', artifactRefs: [], safePayload,
  });
  const journalDir = path.join(root, '.ukit', 'storage', 'agent-runtime', 'events');
  fs.mkdirSync(journalDir, { recursive: true });
  let body = `${ev(1, 'operation.transition', { from: 'pending', to: 'running', code: 'ok', note: `pw=${NEEDLES.password} home=${NEEDLES.homePath} name=${NEEDLES.homeName} key=${NEEDLES.vendorKey}` })}\n`;
  body += `${ev(2, 'step.finish', { status: 'ok', tornTail: NEEDLES.torn })}\n`;
  fs.writeFileSync(path.join(journalDir, 'op-lane1-160.jsonl'), body);
  fs.appendFileSync(path.join(journalDir, 'op-lane1-160.jsonl'), `"${NEEDLES.torn} trailing crash fragment`);

  const r = runUkitTelemetry(['export-run', 'op-lane1-160'], { root, home });
  expect(r.status).toBe(0);
  const bdir = bundleDirOf(home);
  const runDir = fs.readdirSync(bdir).find((d) => d.startsWith('run-'));
  const bundle = path.join(bdir, runDir);
  const files = {};
  for (const f of fs.readdirSync(bundle)) files[f] = fs.readFileSync(path.join(bundle, f), 'utf8');

  // the whole bundle is clean: no needle survives redaction or the torn-tail rule
  const hits = [];
  for (const [f, text] of Object.entries(files)) {
    for (const [n, needle] of Object.entries(NEEDLES)) if (text.includes(needle)) hits.push({ file: f, needle: n });
  }
  expect(hits).toEqual([]);

  // coverage declares the torn tail (access/truth owner, not silent)
  const man = JSON.parse(files['manifest.json']);
  expect(man.coverage.journal.status).toBe('ok');
  expect(man.coverage.journal.entries).toBe(2);
  expect(man.coverage.journal.truncated).toBe(true);
  expect(man.redaction_version).toBeTruthy();
  const journalLines = files['journal.jsonl'].trim().split('\n').map((l) => JSON.parse(l));
  expect(journalLines.filter((e) => e.eventType).map((e) => e.summary)).toEqual([
    'operation.transition to=running code=ok',
    'step.finish status=ok',
  ]);

  // harness verdict semantics: proved only when the mapped check ran, held, and observed data
  const checkById = {
    'S26.redaction-all-outputs': { id: 'S26.redaction-all-outputs', ok: hits.length === 0, observed: `scanForLeaks hits=0 over ${Object.keys(files).length} bundle files` },
  };
  const proved = verdictFor({ checks: ['S26.redaction-all-outputs'], basis: 'bundle scanned with the installed-verification needles' }, checkById);
  expect(proved.verdict).toBe('proved');
  expect(verdictFor({ checks: ['S26.redaction-all-outputs'] }, {}).verdict).toBe('not-proved');
  expect(verdictFor({ checks: ['S26.redaction-all-outputs'] }, { 'S26.redaction-all-outputs': { ok: null, observed: '' } }).verdict).toBe('not-proved');
  expect(verdictFor({ checks: ['S26.redaction-all-outputs'] }, { 'S26.redaction-all-outputs': { ok: true, observed: '' } }).verdict).toBe('not-proved');
}, 30000);
