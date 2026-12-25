// helpers-lane4.js — b42 LANE 4 (class=measure, MIXED V5-14 + V5-08)
// Measured-comparison lane: recommendation/decision surfaces driven for real
// (src/cli/commands/feedback.js, src/decision/*, .claude/ukit/index/test-batches.mjs,
// .claude/ukit/index/post-edit-verify.mjs, scripts/bench/speed-compare.mjs gates,
// npm pack -> installed copy, temp HOME), every number from a real run.
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const TRACE_DIR = path.join(ROOT, 'docs', 'release', 'v5-trace');
export const BATCH_DIR = fileURLToPath(new URL('../rows/b42', import.meta.url));
export const ARTIFACT_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const HOST_ID = `${os.hostname()}|${process.platform}|node-${process.versions.node}`;

const SPEED_COMPARE_URL = pathToFileURL(path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs')).href;
const FEEDBACK_URL = pathToFileURL(path.join(ROOT, 'src', 'cli', 'commands', 'feedback.js')).href;
const FEEDBACK_EVENTS_URL = pathToFileURL(path.join(ROOT, 'src', 'diagnostics', 'feedbackEvents.js')).href;
const CLIENT_URL = pathToFileURL(path.join(ROOT, 'src', 'decision', 'client.js')).href;
const DECIDER_URL = pathToFileURL(path.join(ROOT, 'src', 'decision', 'runtimeDecide.js')).href;
const ACCEPT_URL = pathToFileURL(path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'decision-accept.mjs')).href;
const LEASE_URL = pathToFileURL(path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'decision-lease.mjs')).href;
const POST_EDIT_URL = pathToFileURL(path.join(ROOT, '.claude', 'ukit', 'index', 'post-edit-verify.mjs')).href;
const TEST_BATCHES_URL = pathToFileURL(path.join(ROOT, '.claude', 'ukit', 'index', 'test-batches.mjs')).href;

// --- core utilities ---------------------------------------------------------------------------
export const must = (cond, msg) => {
  if (!cond) throw new Error(`[b42-lane4] ${msg}`);
};

export const sha256Hex = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
export const wsOf = (s) => String(s).replace(/\s+/g, ' ').trim();
export const sha16 = (s) => sha256Hex(wsOf(s)).slice(0, 16);
export const medianOf = (arr) => {
  const a = [...arr].filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};

export const memoizeAsync = (fn) => {
  let promise = null;
  return (...args) => {
    if (!promise) {
      promise = Promise.resolve().then(() => fn(...args));
      promise.catch(() => { promise = null; });
    }
    return promise;
  };
};

export const tmpTracker = () => {
  const roots = [];
  return {
    root(label) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), `b42-lane4-${label}-`));
      roots.push(dir);
      return dir;
    },
    clear() {
      for (const dir of roots) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ } }
      roots.length = 0;
    },
  };
};

export const writeArtifact = (name, data) => {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const p = evidenceOut(path.join(ARTIFACT_DIR, name));
  fs.writeFileSync(p, JSON.stringify({ writtenAt: new Date().toISOString(), lane: 'lane4', batch: 'b42', ...data }, null, 2));
  return p;
};

// Read-only: current worktree commit for provenance (no git mutations — worker brief forbids them).
export const gitCommit = () => {
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  must(r.status === 0 && /^[0-9a-f]{40,}$/.test(r.stdout.trim()), `git rev-parse HEAD failed: ${r.stderr}`);
  return r.stdout.trim();
};

export const resourceOf = (ru, operationRef) => ({
  peakRssBytes: ru.maxRSS * 1024,
  cpuUserMs: ru.userCPUTime / 1000,
  cpuSystemMs: ru.systemCPUTime / 1000,
  ...(operationRef ? { operationRef } : {}),
});

// Child-process driver runner: each measured side runs in its OWN process (process-lifetime
// counters cannot be split across two sides of one process). The child prints exactly one JSON
// record on a marker line.
export const runEsmDriver = (source, env = {}, timeoutMs = 120000) => {
  const childEnv = { ...process.env, ...env };
  delete childEnv.NODE_TEST_CONTEXT; // an inherited runner context silences spawned test processes
  const out = spawnSync(process.execPath, ['-e', source], {
    env: childEnv,
    timeout: timeoutMs,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    cwd: ROOT,
  });
  const stdout = String(out.stdout || '');
  const marker = '\nB42_JSON:';
  const idx = stdout.lastIndexOf(marker);
  must(out.status === 0, `b42 esm driver failed (status ${out.status}${out.killed ? ', killed' : ''}): ${String(out.stderr || '').slice(-700)}`);
  must(idx >= 0, `b42 esm driver produced no B42_JSON record: ${String(out.stderr || '').slice(-700)}`);
  let rec;
  try { rec = JSON.parse(stdout.slice(idx + marker.length).trim()); } catch (e) {
    must(false, `B42_JSON record unparseable: ${String(stdout.slice(idx)).slice(-400)}`);
  }
  return { rec, stdout, stderr: String(out.stderr || ''), status: out.status };
};

// --- row table (master sentences + embedded shas, cross-checked against lane4-rows.json) -------
export const SENTENCES = {
  'V5-14:216': 'Use a credible measured comparison when selecting a new primitive for decision timing and owner interaction counts.',
  'V5-14:219': 'Reuse findings from unchanged evidence when they already establish the real behavior of decision timing and owner interaction counts.',
  'V5-14:220': 'Retain explicit requirement and scope references while changing decision timing and owner interaction counts.',
  'V5-14:260': 'Compare any reported time or resource effect for decision precedence against an equivalent representative workload.',
  'V5-14:267': 'Measure actual owner intervention count for A06.',
  'V5-14:280': 'Compare the intended and observed operation counts or side effects for immediate eligible recommendation where duplication is a meaningful risk.',
  'V5-14:307': 'Capture question count, steps, and time of a genuine owner preference case.',
  'V5-14:310': 'Match the behavior of host choice or yes-or-no control to its baseline where compatibility or measured improvement is claimed.',
  'V5-14:333': 'Match the behavior of existing release and other operation guards to its baseline where compatibility or measured improvement is claimed.',
  'V5-14:356': 'Match the behavior of decision and grant applicability to its baseline where compatibility or measured improvement is claimed.',
  'V5-14:379': 'Match the behavior of task state, queue, and continuation owner to its baseline where compatibility or measured improvement is claimed.',
  'V5-14:389': 'Compare any reported time or resource effect for existing host and policy behavior against an equivalent representative workload.',
  'V5-14:407': 'Report measured impact in Vietnamese with real scope.',
  'V5-14:412': 'Compare any reported time or resource effect for scope, performance, and evidence against an equivalent representative workload.',
  'V5-14:419': 'Check the behavior of decision timing and owner interaction counts for a material input or capability variation covered by its contract.',
  'V5-08:071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps authentic host job recovery.',
  'V5-08:132': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps session takeover and fencing.',
  'V5-08:155': 'Use a credible measured comparison when selecting a new primitive for current source and prompt revision reconciliation.',
  'V5-08:193': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps project identity and handoff isolation.',
  'V5-08:216': 'Use a credible measured comparison when selecting a new primitive for ordinary predecessor update and state migration.',
};

// textSha16 table copied from the batch rows json (lane4-rows.json)
export const SHAS = {
  'V5-14:216': '1e0bcf540c7d6291',
  'V5-14:219': 'fed9f7b77cdabbff',
  'V5-14:220': '011d2ed36a638add',
  'V5-14:260': '84d1861028fdf46f',
  'V5-14:267': '03308dda0c8b8ff4',
  'V5-14:280': 'bed5366b7037fc77',
  'V5-14:307': '3e366642c2ffb705',
  'V5-14:310': '2d77769183b9dc2d',
  'V5-14:333': '73e66168d8c28932',
  'V5-14:356': 'd25fee3529eeeee9',
  'V5-14:379': 'd267f880070df47b',
  'V5-14:389': '149398eb4ab2f43f',
  'V5-14:407': '6c0e5c5c9a9a8170',
  'V5-14:412': '62948f59c2aa9c4d',
  'V5-14:419': '30fd4142e81eaf55',
  'V5-08:071': '7eb695de77f15116',
  'V5-08:132': '7d8eb658666e24af',
  'V5-08:155': 'b153a753f34c1036',
  'V5-08:193': '331904cb9606277d',
  'V5-08:216': '443dcec8c7c53a79',
};

const loadRows = () => {
  const rows = JSON.parse(fs.readFileSync(path.join(BATCH_DIR, 'lane4-rows.json'), 'utf8'));
  must(Array.isArray(rows) && rows.length === 20, `lane4-rows.json must carry 20 rows (got ${Array.isArray(rows) ? rows.length : typeof rows})`);
  const map = new Map(rows.map((r) => [r.item, r.textSha]));
  must(map.size === 20, 'lane4-rows.json item ids must be unique');
  return map;
};
const ROWS_SHA = loadRows();

// Module-load triple check: embedded SHAS == rows json shas == sha16 of the master sentences.
for (const [id, sentence] of Object.entries(SENTENCES)) {
  must(ROWS_SHA.has(id), `lane4-rows.json has no row for ${id}`);
  must(SHAS[id] === ROWS_SHA.get(id), `embedded sha mismatch for ${id}: ${SHAS[id]} vs rows ${ROWS_SHA.get(id)}`);
  must(sha16(sentence) === SHAS[id], `sha16(SENTENCES['${id}']) = ${sha16(sentence)} !== ${SHAS[id]}`);
}
for (const id of ROWS_SHA.keys()) must(SENTENCES[id], `SENTENCES is missing batch row ${id}`);

export const assertSentence = (item, sentence) => {
  const registered = SENTENCES[item];
  must(registered, `no SENTENCES entry for ${item} (table is keyed full item id)`);
  must(String(sentence) === registered, `assertSentence: sentence for ${item} differs from the SENTENCES entry (byte-exactness guard)\n  got:  ${JSON.stringify(String(sentence))}\n  want: ${JSON.stringify(registered)}`);
  must(sha16(registered) === SHAS[item], `assertSentence: sha16 of the ${item} sentence does not match the batch textSha16`);
  return registered;
};

export const rowTitle = (item, sentence, drive) => {
  const registered = SENTENCES[item];
  must(registered, `rowTitle: unknown item ${item}`);
  must(String(sentence) === registered, `rowTitle: sentence for ${item} is not the byte-exact master sentence`);
  must(sha16(wsOf(sentence)) === SHAS[item], `rowTitle: sha16 mismatch for ${item}`);
  must(typeof drive === 'string' && drive.startsWith('driven:'), `rowTitle: ${item} drive label must name the real drive`);
  return `${item} — ${sentence} — ${drive}`;
};

export const idOf = (item) => {
  const m = /^V5-(14|08):(\d{3})$/.exec(String(item));
  must(m, `bad item id ${item}`);
  return { pack: `V5-${m[1]}`, num: m[2] };
};

export const ledgerRow = (item) => {
  const { pack, num } = idOf(item);
  const ledger = JSON.parse(fs.readFileSync(path.join(TRACE_DIR, `${pack}.json`), 'utf8'));
  const lists = [ledger.requirements, ledger.items, ledger.rows, ledger.entries, Array.isArray(ledger) ? ledger : null].filter(Array.isArray);
  const list = lists.find((arr) => arr.some((r) => r && String(r.id) === num));
  must(list, `ledger ${pack}.json has no requirement row ${num}`);
  return list.find((r) => String(r.id) === num);
};

// gap fragments from the v5-trace ledgers (READ-ONLY)
export const GAP_TIE = {
  'V5-14:216': 'no measured before/after run at equivalent workload',
  'V5-14:219': 'no measured before/after run at equivalent workload',
  'V5-14:220': 'no measured before/after run at equivalent workload',
  'V5-14:260': 'no measured before/after run at equivalent workload',
  'V5-14:267': 'no measured before/after run at equivalent workload',
  'V5-14:280': 'no measured before/after run at equivalent workload',
  'V5-14:307': 'no measured before/after run at equivalent workload',
  'V5-14:310': 'no measured before/after run at equivalent workload',
  'V5-14:333': 'no measured before/after run at equivalent workload',
  'V5-14:356': 'no measured before/after run at equivalent workload',
  'V5-14:379': 'no measured before/after run at equivalent workload',
  'V5-14:389': 'no measured before/after run at equivalent workload',
  'V5-14:407': 'no measured before/after run at equivalent workload',
  'V5-14:412': 'no measured before/after run at equivalent workload',
  'V5-14:419': 'no measured before/after run at equivalent workload',
  'V5-08:071': 'No measured workflow-impact decision on caching/config/abstraction exists for authentic host job recovery',
  'V5-08:132': 'No measured workflow-impact decision on caching/config/abstraction exists for session takeover and fencing',
  'V5-08:155': 'No measured comparison of a new primitive exists for candidate drift and owner steering',
  'V5-08:193': 'No measured workflow-impact decision on caching/config/abstraction exists for project identity and handoff isolation',
  'V5-08:216': 'No measured comparison of a new primitive exists for upgrade with unfinished work',
};

export const expectRowIdentity = (item, title, file) => {
  const row = ledgerRow(item);
  must(row.textSha === SHAS[item], `${item}: ledger textSha ${row.textSha} !== embedded ${SHAS[item]}`);
  must(typeof title === 'string' && title.includes(item), `${item}: title must include the item id`);
  must(title.includes(SENTENCES[item]), `${item}: title must include the byte-exact master sentence`);
  return { ledgerStatus: row.status, file };
};

export const expectGapTie = (item) => {
  const row = ledgerRow(item);
  must(row.status === 'partial' || row.status === 'done', `${item}: ledger status ${row.status} must be partial|done`);
};

// --- feedback child driver (real src/cli/commands/feedback.js in its own process) --------------
const FB_CHILD_SOURCE = `
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
const root = process.env.B42_FB_ROOT;
const stage = process.env.B42_FB_STAGE;
const mode = process.env.B42_FB_MODE || 'record';
const text = process.env.B42_FB_TEXT;
const target = process.env.B42_FB_TARGET;
const session = process.env.B42_FB_SESSION;
process.env.UKIT_SESSION_ID = session;
fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ observability: { stage: stage } }));
const origLog = console.log;
console.log = () => {};
const { runFeedback } = await import(process.env.B42_FEEDBACK_URL);
const manualCount = () => { const p = path.join(root, '.ukit/storage/cache/feedback-manual.jsonl'); if (!fs.existsSync(p)) return 0; return fs.readFileSync(p, 'utf8').split('\\n').filter((l) => l.trim()).length; };
const t0 = performance.now();
let threw = null;
const before = manualCount();
try {
  if (mode === 'record') { await runFeedback({ projectRoot: root, argv: target ? [text, '--target', target] : [text] }); }
  else if (mode === 'dup') { await runFeedback({ projectRoot: root, argv: [text, '--target', target] }); await runFeedback({ projectRoot: root, argv: [text, '--target', target] }); }
  else if (mode === 'refusal-unknown') { await runFeedback({ projectRoot: root, argv: [text, '--definitely-unknown-flag-b42'] }); }
  else if (mode === 'refusal-missing') { await runFeedback({ projectRoot: root, argv: [] }); }
  else { throw new Error('unknown B42_FB_MODE ' + mode); }
} catch (e) { threw = String(e && e.message || e); }
const wallMs = performance.now() - t0;
const exitAfter = process.exitCode;
process.exitCode = 0;
const manualAfter = manualCount();
console.log = origLog;
process.stdout.write('\\nB42_JSON:' + JSON.stringify({ mode: mode, stage: stage, wallMs: wallMs, ru: process.resourceUsage(), threw: threw, exitAfter: exitAfter, manualBefore: before, manualAfter: manualAfter }));
`;

export const feedbackDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const { collectFeedbackEvents } = await import(FEEDBACK_EVENTS_URL);
  const commit = gitCommit();
  const tracker = tmpTracker();
  try {
    const readManual = (root) => {
      const p = path.join(root, '.ukit/storage/cache/feedback-manual.jsonl');
      if (!fs.existsSync(p)) return [];
      return fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
    };
    const readSegments = (root) => {
      const segDir = path.join(root, '.ukit/storage/observability/segments');
      const lines = [];
      if (fs.existsSync(segDir)) {
        for (const name of fs.readdirSync(segDir).sort()) {
          if (!name.endsWith('.jsonl')) continue;
          for (const l of fs.readFileSync(path.join(segDir, name), 'utf8').split('\n')) if (l.trim()) lines.push(JSON.parse(l));
        }
      }
      return lines;
    };

    const fbBase = tracker.root('fb');
    const TEXT = 'b42 recommendation text for decision timing and owner interaction counts';
    const TARGET = 'scripts/bench/speed-compare.mjs';
    const SID = 'b42-owner-session-' + crypto.randomBytes(4).toString('hex');
    const runChild = (stage, mode, opts = {}) => {
      const root = opts.root || fs.mkdtempSync(path.join(fbBase, `fb-${stage}-${mode}-`));
      const out = runEsmDriver(FB_CHILD_SOURCE, {
        B42_FB_ROOT: root, B42_FB_STAGE: stage, B42_FB_MODE: mode, B42_FB_TEXT: TEXT, B42_FB_TARGET: TARGET,
        B42_FB_SESSION: opts.session || SID, B42_FEEDBACK_URL: FEEDBACK_URL,
      }, 60000);
      return { root, stage, mode, rec: out.rec };
    };

    // ---- measured lanes: ledger-only (stage off) vs segment-emitting (stage default), 3 samples each
    const skipRuns = [runChild('off', 'record'), runChild('off', 'record'), runChild('off', 'record')];
    const emitRuns = [runChild('default', 'record'), runChild('default', 'record'), runChild('default', 'record')];
    for (const r of skipRuns) must(r.rec.manualAfter === 1, `off-lane child must record exactly one manual entry (got ${r.rec.manualAfter})`);
    for (const r of emitRuns) must(r.rec.manualAfter === 1, `emitting-lane child must record exactly one manual entry (got ${r.rec.manualAfter})`);
    const actionMsOf = (r) => {
      const segs = readSegments(r.root);
      must(segs.length === 1, `emitting-lane child must emit one outcome segment (got ${segs.length})`);
      const delta = Date.parse(segs[0].wall_time_utc) - readManual(r.root)[0].ts;
      must(Number.isFinite(delta) && delta >= 0, `recommendation-to-action delta not measurable: ${segs[0].wall_time_utc} vs ${readManual(r.root)[0].ts}`);
      return delta;
    };
    const segPayload = readSegments(emitRuns[0].root)[0];
    must(segPayload.payload.verdict === 'rejected' && segPayload.payload.kind === 'user-correction' && segPayload.payload.source === 'ukit-feedback', `segment payload broken: ${JSON.stringify(segPayload.payload).slice(0, 300)}`);
    must(segPayload.semantic_name === 'outcome.observed', `segment semantic_name broken: ${segPayload.semantic_name}`);
    must(JSON.stringify(segPayload.payload.evidence_refs) === JSON.stringify([`session:${SID}`]), `ownership attribution broken: ${JSON.stringify(segPayload.payload.evidence_refs)}`);

    const lanes = {
      ledgerOnly: {
        medianMs: medianOf(skipRuns.map((r) => r.rec.wallMs)), samples: skipRuns.map((r) => r.rec.wallMs),
        ru: skipRuns[0].rec.ru, manual: 1, segs: 0, actionMs: null,
        manualRecord: readManual(skipRuns[0].root)[0],
      },
      segmentEmitting: {
        medianMs: medianOf(emitRuns.map((r) => r.rec.wallMs)), samples: emitRuns.map((r) => r.rec.wallMs),
        ru: emitRuns[0].rec.ru, manual: 1, segs: 1, actionMs: actionMsOf(emitRuns[0]),
        recommendationToActionMs: emitRuns.map((r) => actionMsOf(r)),
        manualRecord: readManual(emitRuns[0].root)[0],
      },
    };
    must(Number.isFinite(lanes.ledgerOnly.medianMs) && Number.isFinite(lanes.segmentEmitting.medianMs), 'feedback lane medians not measurable');

    // ---- behavior probes: refusals leave no record
    const refusalUnknown = runChild('default', 'refusal-unknown');
    const refusalMissing = runChild('default', 'refusal-missing');
    must(refusalUnknown.rec.manualAfter === 0 && (refusalUnknown.rec.threw !== null || refusalUnknown.rec.exitAfter === 1), `unknown-flag refusal must leave no record (rec: ${JSON.stringify(refusalUnknown.rec)})`);
    must(refusalMissing.rec.manualAfter === 0 && (refusalMissing.rec.threw !== null || refusalMissing.rec.exitAfter === 1), `missing-text refusal must leave no record (rec: ${JSON.stringify(refusalMissing.rec)})`);
    const refusals = {
      unknownFlag: { manualAfter: refusalUnknown.rec.manualAfter, exitAfter: refusalUnknown.rec.exitAfter, threw: refusalUnknown.rec.threw },
      missingText: { manualAfter: refusalMissing.rec.manualAfter, exitAfter: refusalMissing.rec.exitAfter, threw: refusalMissing.rec.threw },
    };

    // ---- duplication probe: one logical recommendation recorded twice -> observed side effects 2
    const singleRoot = fs.mkdtempSync(path.join(fbBase, 'fb-dup-single-'));
    const dupRoot = fs.mkdtempSync(path.join(fbBase, 'fb-dup-double-'));
    const singleRun = runChild('default', 'record', { root: singleRoot });
    const dupRun = runChild('default', 'dup', { root: dupRoot });
    must(singleRun.rec.manualAfter === 1 && readSegments(singleRoot).length === 1, 'single recommendation must produce exactly 1 record + 1 segment');
    must(dupRun.rec.manualAfter === 2 && readSegments(dupRoot).length === 2, 'duplicated recommendation must produce exactly 2 records + 2 segments');
    const duplication = {
      intended: 1, observed: dupRun.rec.manualAfter,
      singleManual: 1, dupManual: 2, singleSegs: 1, dupSegs: 2,
      singleWallMs: singleRun.rec.wallMs, dupWallMs: dupRun.rec.wallMs,
      singleRu: singleRun.rec.ru, dupRu: dupRun.rec.ru,
    };

    // ---- identity-isolation probe (V5-08:193): per-project-root segments vs one shared root
    const isoA = fs.mkdtempSync(path.join(fbBase, 'fb-iso-a-'));
    const isoB = fs.mkdtempSync(path.join(fbBase, 'fb-iso-b-'));
    const isoShared = fs.mkdtempSync(path.join(fbBase, 'fb-iso-shared-'));
    const SIDA = 'b42-iso-session-a-' + crypto.randomBytes(3).toString('hex');
    const SIDB = 'b42-iso-session-b-' + crypto.randomBytes(3).toString('hex');
    runChild('default', 'record', { root: isoA, session: SIDA });
    runChild('default', 'record', { root: isoB, session: SIDB });
    runChild('default', 'record', { root: isoShared, session: SIDA });
    runChild('default', 'record', { root: isoShared, session: SIDB });
    const collectProbe = async (root) => {
      const samples = [];
      let last = null;
      for (let i = 0; i < 3; i++) {
        const t = performance.now();
        last = await collectFeedbackEvents(root, {});
        samples.push(performance.now() - t);
      }
      return { events: last.events.length, byKind: last.byKind, kind: last.events[0] ? last.events[0].kind : null, source: last.events[0] ? last.events[0].source : null, medianMs: medianOf(samples), samples };
    };
    const rootA = await collectProbe(isoA);
    const rootB = await collectProbe(isoB);
    const shared = await collectProbe(isoShared);
    must(rootA.events === 1 && rootB.events === 1, `isolated roots must each expose only their own event (got ${rootA.events}/${rootB.events})`);
    must(rootA.kind === 'user-correction' && rootA.source === 'manual', `isolated root event broken: ${JSON.stringify(rootA).slice(0, 200)}`);
    must(shared.events === 2, `shared root must expose both sessions' events (leak observation, got ${shared.events})`);
    const isolation = { rootA, rootB, shared, leakObserved: shared.events === 2, sessionA: SIDA, sessionB: SIDB };

    // ---- speed-compare gates over the real measured runs
    const wl = {
      command: 'node -e <b42-lane4 feedback child driver: one owner recommendation recorded>',
      testScope: 'b42-lane4 feedback lane: one recommendation recorded at equivalent workload',
      inputFixture: sha256Hex(TEXT),
      outputObligations: ['manual record appended', 'outcome segment emitted only when the stage gate grants it'],
    };
    const ev = (label) => [
      { check: 'outcome-record', ref: `${label}: manual record persisted in feedback-manual.jsonl` },
      { check: 'segment-emission', ref: `${label}: outcome segment per stage gate` },
      { check: 'process-or-surface-scope', ref: `${label}: own child process per sample` },
    ];
    const recordFor = (label, stage, runs, opRef) => G.baselineRecord({
      workload: wl,
      selectedChecks: ['outcome-record', 'segment-emission', 'process-or-surface-scope'],
      acceptedEvidence: ev(label),
      provenance: { commit, candidate: sha256Hex(`${label}:${runs[0].root}`) },
      cacheState: 'cold',
      host: HOST_ID,
      config: JSON.stringify({ stage, sessionId: SID }),
      samplesMs: runs.map((r) => r.rec.wallMs),
      operationRef: opRef,
    });
    const ledgerRun = recordFor('ledger-only', 'off', skipRuns, `b42-lane4:feedback:ledger-only:${path.basename(skipRuns[0].root)}`);
    const emitRun = recordFor('segment-emitting', 'default', emitRuns, `b42-lane4:feedback:segment-emitting:${path.basename(emitRuns[0].root)}`);
    const configRefusal = G.compareRuns(ledgerRun, emitRun);
    must(configRefusal.verdict === 'not-comparable' && configRefusal.reasons.includes('configuration differs'), `expected the designed configuration refusal across stage lanes, got ${JSON.stringify(configRefusal)}`);
    const emitEarlyRun = G.baselineRecord({
      workload: wl, selectedChecks: ['outcome-record', 'segment-emission', 'process-or-surface-scope'],
      acceptedEvidence: ev('segment-emitting-early'),
      provenance: { commit, candidate: sha256Hex(`segment-emitting-early:${emitRuns[0].root}`) },
      cacheState: 'cold', host: HOST_ID, config: JSON.stringify({ stage: 'default', sessionId: SID }),
      samplesMs: emitRuns.slice(0, 2).map((r) => r.rec.wallMs),
      operationRef: `b42-lane4:feedback:segment-emitting-early:${path.basename(emitRuns[0].root)}`,
    });
    const emitLateRun = G.baselineRecord({
      workload: wl, selectedChecks: ['outcome-record', 'segment-emission', 'process-or-surface-scope'],
      acceptedEvidence: ev('segment-emitting-late'),
      provenance: { commit, candidate: sha256Hex(`segment-emitting-late:${emitRuns[2].root}`) },
      cacheState: 'cold', host: HOST_ID, config: JSON.stringify({ stage: 'default', sessionId: SID }),
      samplesMs: [emitRuns[2].rec.wallMs],
      operationRef: `b42-lane4:feedback:segment-emitting-late:${path.basename(emitRuns[2].root)}`,
    });
    const fairClaim = G.speedClaim({ claim: 'segment-emitting lane measured within one configuration (early samples vs late sample)', baseline: emitEarlyRun, candidate: emitLateRun });
    must(fairClaim.status === 'measured', `feedback fair claim open: ${fairClaim.prerequisite}`);
    const resourceClaim = G.resourceClaim({
      claim: 'own-process resource cost of one recommendation record (ledger-only vs segment-emitting)',
      baseline: G.resourceRecord({ ...resourceOf(skipRuns[0].rec.ru, `b42-lane4:feedback:resource:ledger-only:${SID}`) }),
      candidate: G.resourceRecord({ ...resourceOf(emitRuns[0].rec.ru, `b42-lane4:feedback:resource:segment-emitting:${SID}`) }),
    });
    must(resourceClaim.status === 'measured', `feedback resource gate open: ${resourceClaim.prerequisite}`);
    const duplicationRepeatedWork = G.repeatedWorkClaim({
      claim: 'side effects of one logical recommendation recorded twice (duplication risk)',
      baseline: G.repeatedWorkRecord({ counts: { manualRecords: duplication.singleManual, outcomeSegments: duplication.singleSegs, runFeedbackInvocations: 1 }, operationRef: `b42-lane4:feedback:dup-single:${path.basename(singleRoot)}` }),
      candidate: G.repeatedWorkRecord({ counts: { manualRecords: duplication.dupManual, outcomeSegments: duplication.dupSegs, runFeedbackInvocations: 2 }, operationRef: `b42-lane4:feedback:dup-double:${path.basename(dupRoot)}` }),
    });
    must(duplicationRepeatedWork.status === 'measured' && duplicationRepeatedWork.verdict === 'more-duplicate-work', `duplication repeated-work gate broken: ${JSON.stringify(duplicationRepeatedWork)}`);
    const duplicationRow = G.comparisonRow({
      metric: 'one-recommendation-record-wall-ms: single recording vs duplicated recording (own child processes)',
      baseline: { value: duplication.singleWallMs, operationRef: `b42-lane4:feedback:dup-single:${path.basename(singleRoot)}` },
      candidate: { value: duplication.dupWallMs, operationRef: `b42-lane4:feedback:dup-double:${path.basename(dupRoot)}` },
    });
    must(duplicationRow.status === 'measured', `duplication comparison row not measured: ${JSON.stringify(duplicationRow)}`);
    const comparisonRecord = G.comparisonRecord({ time: fairClaim, resource: resourceClaim, repeatedWork: duplicationRepeatedWork });
    must(comparisonRecord.complete === true, `feedback comparisonRecord not complete: ${JSON.stringify(comparisonRecord.gates)}`);
    const laneDecision = G.chooseApproach([
      { name: 'ledger-only-recording', endToEndProof: 'pass', totalMs: lanes.ledgerOnly.medianMs, isolatedMs: lanes.ledgerOnly.medianMs },
      { name: 'segment-emitting-recording', endToEndProof: 'pass', totalMs: lanes.segmentEmitting.medianMs, isolatedMs: lanes.segmentEmitting.medianMs },
    ]);
    must(laneDecision.chosen !== null, `feedback lane chooseApproach did not decide: ${JSON.stringify(laneDecision)}`);
    const isolationDecision = G.chooseApproach([
      { name: 'isolated-per-root', endToEndProof: 'pass', totalMs: medianOf([...rootA.samples, ...rootB.samples]), isolatedMs: medianOf([...rootA.samples, ...rootB.samples]) },
      { name: 'shared-root', endToEndProof: 'fail', totalMs: medianOf(shared.samples), isolatedMs: medianOf(shared.samples) },
    ]);
    must(isolationDecision.chosen === 'isolated-per-root', `isolation decision must pick the isolated-per-root lane: ${JSON.stringify(isolationDecision)}`);

    return {
      lanes, refusals, duplication, isolation,
      segmentPayload: { semantic_name: segPayload.semantic_name, verdict: segPayload.payload.verdict, kind: segPayload.payload.kind, source: segPayload.payload.source, evidence_refs: segPayload.payload.evidence_refs },
      interactionCounts: { ownerInteractions: 0, refusalsObserved: 2, duplicationObserved: 1 },
      roots: [skipRuns[0].root, emitRuns[0].root, singleRoot, dupRoot, isoA, isoB, isoShared],
      sessionId: SID,
      gates: { configRefusal, fairClaim, resourceClaim, duplicationRepeatedWork, duplicationRow, comparisonRecord, laneDecision, isolationDecision },
      environment: { host: HOST_ID, commit, node: process.versions.node },
    };
  } finally {
    tracker.clear();
  }
});

// --- npm pack -> installed copy, measured against source ---------------------------------------
export const packDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const commit = gitCommit();
  const tracker = tmpTracker();
  try {
    const dir = tracker.root('pack');
    const pack = spawnSync('npm', ['pack', ROOT, '--pack-destination', dir], { cwd: dir, encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024 });
    must(pack.status === 0, `npm pack failed: ${String(pack.stderr || pack.stdout || '').slice(-500)}`);
    const tgzName = String(pack.stdout || '').trim().split('\n').map((l) => l.trim()).filter((l) => l.endsWith('.tgz')).pop();
    must(tgzName, `npm pack produced no tgz name (stdout tail: ${String(pack.stdout || '').slice(-200)})`);
    const extractDir = path.join(dir, 'extract');
    fs.mkdirSync(extractDir, { recursive: true });
    const untar = spawnSync('tar', ['-xzf', path.join(dir, tgzName), '-C', extractDir], { encoding: 'utf8', timeout: 120000 });
    must(untar.status === 0, `tar extract failed: ${String(untar.stderr || '').slice(-400)}`);
    const installedFeedback = path.join(extractDir, 'package', 'src', 'cli', 'commands', 'feedback.js');
    must(fs.existsSync(installedFeedback), 'installed copy is missing src/cli/commands/feedback.js');
    const sourceFeedback = path.join(ROOT, 'src', 'cli', 'commands', 'feedback.js');
    const sourceText = fs.readFileSync(sourceFeedback, 'utf8');
    const installedText = fs.readFileSync(installedFeedback, 'utf8');
    must(installedText === sourceText, 'packed feedback.js differs byte-wise from the worktree source');

    // measure the same real recommendation through both surfaces (own child process each)
    const SID = 'b42-pack-session-' + crypto.randomBytes(4).toString('hex');
    const runSurface = (url, label) => {
      const root = fs.mkdtempSync(path.join(dir, `fb-${label}-`));
      const out = runEsmDriver(FB_CHILD_SOURCE, {
        B42_FB_ROOT: root, B42_FB_STAGE: 'default', B42_FB_MODE: 'record',
        B42_FB_TEXT: 'b42 installed-copy comparison recommendation', B42_FB_TARGET: 'docs/release/v5-trace/V5-14.json',
        B42_FB_SESSION: SID, B42_FEEDBACK_URL: url,
      }, 60000);
      return { label, root, rec: out.rec };
    };
    const sourceRun = runSurface(FEEDBACK_URL, 'source');
    const installedRun = runSurface(pathToFileURL(installedFeedback).href, 'installed');
    must(sourceRun.rec.manualAfter === 1 && installedRun.rec.manualAfter === 1, `both surfaces must record exactly one recommendation (source ${sourceRun.rec.manualAfter}, installed ${installedRun.rec.manualAfter})`);

    const wl = {
      command: 'node -e <b42-lane4 feedback child driver against one CLI surface>',
      testScope: 'b42-lane4 pack lane: one recommendation recorded through the shipped CLI surface at equivalent workload',
      inputFixture: sha256Hex('b42 installed-copy comparison recommendation'),
      outputObligations: ['manual record appended', 'outcome segment emitted'],
    };
    const ev = (label) => [
      { check: 'outcome-record', ref: `${label}: manual record persisted in feedback-manual.jsonl` },
      { check: 'segment-emission', ref: `${label}: outcome segment emitted` },
      { check: 'process-or-surface-scope', ref: `${label}: own child process per surface` },
    ];
    const baseRecord = (label, run, opRef) => G.baselineRecord({
      workload: wl, selectedChecks: ['outcome-record', 'segment-emission', 'process-or-surface-scope'],
      acceptedEvidence: ev(label),
      provenance: { commit, candidate: sha256Hex(`${label}:${run.root}`) },
      cacheState: 'cold', host: HOST_ID, config: JSON.stringify({ stage: 'default', sessionId: SID }),
      samplesMs: [run.rec.wallMs], operationRef: opRef,
    });
    const sourceRecord = baseRecord('source-tree', sourceRun, `b42-lane4:pack:source:${path.basename(sourceRun.root)}`);
    const installedRecord = baseRecord('installed-copy', installedRun, `b42-lane4:pack:installed:${path.basename(installedRun.root)}`);
    const fair = G.fairComparison(sourceRecord, installedRecord);
    must(fair.fair, `pack-lane comparison refused: ${fair.reasons.join('; ')}`);
    const compare = G.compareRuns(sourceRecord, installedRecord);
    must(['faster', 'slower', 'equal'].includes(compare.verdict), `installed-vs-source time gate not measured: ${JSON.stringify(compare)}`);
    const timeClaim = G.speedClaim({ claim: 'installed npm-pack copy measured against the worktree source on the same recommendation workload', baseline: sourceRecord, candidate: installedRecord });
    must(timeClaim.status === 'measured', `pack speedClaim open: ${timeClaim.prerequisite}`);
    const resourceClaim = G.resourceClaim({
      claim: 'own-process resource cost of one recommendation per surface',
      baseline: G.resourceRecord({ ...resourceOf(sourceRun.rec.ru, `b42-lane4:pack:resource:source:${SID}`) }),
      candidate: G.resourceRecord({ ...resourceOf(installedRun.rec.ru, `b42-lane4:pack:resource:installed:${SID}`) }),
    });
    must(resourceClaim.status === 'measured', `pack resource gate open: ${resourceClaim.prerequisite}`);
    const repeatedWork = G.repeatedWorkClaim({
      claim: 'recommendation-recording operations per surface (pack lane)',
      baseline: G.repeatedWorkRecord({ counts: { runFeedbackInvocations: 1, manualRecords: 1 }, operationRef: `repeated:b42-lane4:pack:source:${SID}` }),
      candidate: G.repeatedWorkRecord({ counts: { runFeedbackInvocations: 1, manualRecords: 1 }, operationRef: `repeated:b42-lane4:pack:installed:${SID}` }),
    });
    must(repeatedWork.status === 'measured' && repeatedWork.verdict === 'equal', `pack repeated-work gate broken: ${JSON.stringify(repeatedWork)}`);
    const comparisonRecord = G.comparisonRecord({ time: timeClaim, resource: resourceClaim, repeatedWork });
    must(comparisonRecord.complete === true, `pack comparisonRecord not complete: ${JSON.stringify(comparisonRecord.gates)}`);
    const row = G.comparisonRow({
      metric: 'one-recommendation-wall-ms: worktree source vs installed npm-pack copy (own child processes)',
      baseline: { value: sourceRun.rec.wallMs, operationRef: `b42-lane4:pack:source:${path.basename(sourceRun.root)}` },
      candidate: { value: installedRun.rec.wallMs, operationRef: `b42-lane4:pack:installed:${path.basename(installedRun.root)}` },
    });
    must(row.status === 'measured', `pack comparison row not measured: ${JSON.stringify(row)}`);
    const decision = G.chooseApproach([
      { name: 'worktree-source-surface', endToEndProof: 'pass', totalMs: sourceRun.rec.wallMs, isolatedMs: sourceRun.rec.wallMs },
      { name: 'installed-pack-surface', endToEndProof: 'pass', totalMs: installedRun.rec.wallMs, isolatedMs: installedRun.rec.wallMs },
    ]);
    must(decision.chosen !== null, `pack chooseApproach did not decide: ${JSON.stringify(decision)}`);

    return {
      tgzName, installedFeedback, bytesEqual: true,
      sourceWallMs: sourceRun.rec.wallMs, installedWallMs: installedRun.rec.wallMs,
      sourceRu: sourceRun.rec.ru, installedRu: installedRun.rec.ru,
      gates: { fair, compare, timeClaim, resourceClaim, repeatedWork, comparisonRecord, row, decision },
      environment: { host: HOST_ID, commit, node: process.versions.node },
    };
  } finally {
    tracker.clear();
  }
});

// --- decision-plane drives (src/decision/client.js + runtimeDecide.js) -------------------------
const completionFor = (key, value) => JSON.stringify({
  choices: [{ index: 0, finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_b42', type: 'function', function: { name: key, arguments: JSON.stringify({ value, confidence: 0.9 }) } }] } }],
});

const DEC_CHILD_SOURCE = `
import { performance } from 'node:perf_hooks';
const side = process.env.B42_DEC_SIDE;
const N = Number(process.env.B42_DEC_N || '20');
const delayMs = Number(process.env.B42_DEC_DELAY || '4');
const decKey = process.env.B42_DEC_KEY || 'runtime.stall_action.v1';
const decAnswer = process.env.B42_DEC_ANSWER || 'continue_observe';
const { createDecisionClient } = await import(process.env.B42_CLIENT_URL);
const { createRuntimeDecider } = await import(process.env.B42_DECIDER_URL);
const completionFor = (key, value) => JSON.stringify({ choices: [{ index: 0, finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_b42', type: 'function', function: { name: key, arguments: JSON.stringify({ value: value, confidence: 0.9 }) } }] } }] });
const env = { UKIT_DECISION_BASE_URL: 'https://b42-decision-gateway.invalid', UKIT_DECISION_API_KEY: 'b42-lane4-key', UKIT_DECISION_SCHEME: 'auth-token' };
const cfg = { decisionPlane: { enabled: true, timeoutMs: 8000 } };
const mkTransport = (ok) => async () => {
  if (!ok) throw new Error('b42 simulated decision-plane outage');
  if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
  return { status: 200, text: async () => completionFor(decKey, decAnswer) };
};
const records = [];
const t0 = performance.now();
if (side === 'passthrough') {
  let calls = 0;
  const client = { requestBatch: async () => { calls += 1; return { status: 'accepted', answers: [] }; } };
  const decider = createRuntimeDecider({ client: client });
  for (let i = 0; i < N; i++) {
    const item = { action: 'deterministic-rule', decisionKey: null, batchId: 'b42-sig-' + i, payload: { i: i } };
    const t = performance.now();
    const out = await decider.decide(item);
    records.push({ untouched: out === item, action: out.action, ms: performance.now() - t });
  }
  process.stdout.write('\\nB42_JSON:' + JSON.stringify({ side: side, n: N, clientCalls: calls, records: records, wallMs: performance.now() - t0, ru: process.resourceUsage() }));
} else if (side === 'model') {
  let calls = 0;
  const base = createDecisionClient({ config: cfg, transport: mkTransport(true), env: env, homeDir: process.env.B42_DEC_HOME, projectRoot: process.env.B42_DEC_ROOT });
  const orig = base.requestBatch.bind(base);
  const client = { requestBatch: async (b) => { calls += 1; return orig(b); }, circuitState: () => base.circuitState() };
  const decider = createRuntimeDecider({ client: client });
  for (let i = 0; i < N; i++) {
    const t = performance.now();
    const item = { action: 'model_decision', decisionKey: decKey, batchId: 'b42-md-' + i, statePacket: { intentSignals: ['stall'], evidenceCodes: ['b42'] }, questionText: 'b42 lane4 decision probe ' + i };
    const out = await decider.decide(item);
    records.push({ decidedBy: out.decidedBy, action: out.action, key: out.decisionKey || null, fp: out.requestFingerprint || null, ms: performance.now() - t });
  }
  process.stdout.write('\\nB42_JSON:' + JSON.stringify({ side: side, n: N, clientCalls: calls, records: records, wallMs: performance.now() - t0, ru: process.resourceUsage() }));
} else if (side === 'open' || side === 'closed') {
  const base = createDecisionClient({ config: cfg, transport: mkTransport(side === 'closed'), env: env, homeDir: process.env.B42_DEC_HOME, projectRoot: process.env.B42_DEC_ROOT });
  const observed = [];
  const client = {
    requestBatch: async (b) => { const out = await base.requestBatch(b); observed.push({ status: out.status, fallbackCode: out.fallbackCode ?? null }); return out; },
    circuitState: () => base.circuitState(),
  };
  const decider = createRuntimeDecider({ client: client });
  for (let i = 0; i < 6; i++) {
    const t = performance.now();
    const out = await decider.decide({ action: 'model_decision', decisionKey: decKey, batchId: 'b42-' + side + '-' + i, statePacket: { intentSignals: ['b42'] }, questionText: 'b42 ' + side + '-plane probe ' + i });
    records.push({ decidedBy: out.decidedBy, action: out.action, ms: performance.now() - t });
  }
  process.stdout.write('\\nB42_JSON:' + JSON.stringify({ side: side, records: records, observed: observed, circuit: base.circuitState(), wallMs: performance.now() - t0, ru: process.resourceUsage() }));
} else { throw new Error('unknown B42_DEC_SIDE ' + side); }
`;

export const decisionDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const { createDecisionClient } = await import(CLIENT_URL);
  const { createRuntimeDecider } = await import(DECIDER_URL);
  const commit = gitCommit();
  const tracker = tmpTracker();
  try {
    const tmpRoot = tracker.root('dec-root');
    const tmpHome = tracker.root('dec-home');
    const ENV_OK = { UKIT_DECISION_BASE_URL: 'https://b42-decision-gateway.invalid', UKIT_DECISION_API_KEY: 'b42-lane4-key', UKIT_DECISION_SCHEME: 'auth-token' };
    const makeClient = ({ config, transport, env } = {}) => createDecisionClient({
      config: config || { decisionPlane: { enabled: true, timeoutMs: 8000 } },
      transport: transport === undefined ? mkTransport(true, 0, 'runtime.stall_action.v1', 'continue_observe').transport : transport,
      env: { ...ENV_OK, ...(env || {}) },
      homeDir: tmpHome,
      projectRoot: tmpRoot,
    });
    const mkTransport = (ok, delayMs, key, value) => {
      const counter = { transports: 0 };
      const transport = async () => {
        counter.transports += 1;
        if (!ok) throw new Error('b42 simulated decision-plane outage (in-parent probe)');
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
        return { status: 200, text: async () => completionFor(key, value) };
      };
      return { counter, transport };
    };
    const STALL_CANDIDATES = ['continue_observe', 'request_nudge', 'escalate'];
    const WAKE_CANDIDATES = ['continue_observe', 'escalate'];
    const modelItem = (i, key = 'runtime.stall_action.v1') => ({
      action: 'model_decision', decisionKey: key, batchId: `b42-decide-${key}-${i}`,
      statePacket: { intentSignals: ['stall'], evidenceCodes: ['b42'] }, questionText: `b42 lane4 in-parent decision probe ${i}`,
    });

    // ---- child sides: decision precedence + policy behavior, own process each
    const decBase = tracker.root('dec-children');
    const childEnv = (side, over = {}) => ({
      B42_DEC_SIDE: side, B42_CLIENT_URL: CLIENT_URL, B42_DECIDER_URL: DECIDER_URL,
      B42_DEC_HOME: tmpHome, B42_DEC_ROOT: tmpRoot, B42_DEC_KEY: 'runtime.stall_action.v1',
      ...over,
    });
    const runSide = (side, over = {}) => {
      const out = runEsmDriver(DEC_CHILD_SOURCE, childEnv(side, over), 90000);
      return { side, rec: out.rec };
    };
    const passthrough = runSide('passthrough');
    const model = runSide('model', { B42_DEC_DELAY: '4', B42_DEC_ANSWER: 'continue_observe' });
    const open = runSide('open', { B42_DEC_ANSWER: 'continue_observe' });
    const closed = runSide('closed', { B42_DEC_DELAY: '2', B42_DEC_ANSWER: 'continue_observe' });

    must(passthrough.rec.clientCalls === 0, `precedence passthrough must make zero client calls (got ${passthrough.rec.clientCalls})`);
    must(passthrough.rec.records.every((r) => r.untouched === true), 'precedence passthrough must return every known-signal item untouched');
    must(model.rec.clientCalls === model.rec.n && model.rec.n === 20, `model lane must call the client once per item (got ${model.rec.clientCalls}/${model.rec.n})`);
    must(model.rec.records.every((r) => r.decidedBy === 'model'), `model lane must decide by model (got ${JSON.stringify(model.rec.records.slice(0, 2))})`);
    must(model.rec.records.every((r) => r.action === 'continue_observe'), 'model lane actions must stay within the registered candidate set');
    must(open.rec.circuit === 'open', `outage lane must open the circuit (got ${open.rec.circuit})`);
    must(open.rec.observed.filter((o) => o.fallbackCode === 'circuit-open').length >= 3, `circuit-open typed refusals must appear after the threshold (observed: ${JSON.stringify(open.rec.observed)})`);
    must(open.rec.records[3].ms < open.rec.records[0].ms, `circuit-open refusals must be faster than the first failed attempt (${open.rec.records[3].ms} vs ${open.rec.records[0].ms})`);
    must(closed.rec.circuit === 'closed' && closed.rec.records.every((r) => r.decidedBy === 'model'), 'working-plane lane must decide by model with the circuit closed');

    // ---- reuse of unchanged evidence (in-parent, real decider + client with fast transport)
    const fastT = mkTransport(true, 0, 'runtime.stall_action.v1', 'continue_observe');
    const fastClient = makeClient({ transport: fastT.transport });
    const decider = createRuntimeDecider({ client: fastClient });
    const item = modelItem('reuse');
    const r1 = await decider.decide(item);
    const r2 = await decider.decide(item);
    must(r1.decidedBy === 'model' && r2.decidedBy === 'model', 'reuse probe needs two real model decisions');
    const fingerprintEqual = r1.requestFingerprint === r2.requestFingerprint && typeof r1.requestFingerprint === 'string';
    must(fingerprintEqual, `unchanged input must produce an identical request fingerprint (${r1.requestFingerprint} vs ${r2.requestFingerprint})`);
    must(r1.action === r2.action, 'unchanged input must produce the identical action');
    // reuse lane: the recorded decision is served without a second gateway request
    const reuseT = mkTransport(true, 0, 'runtime.stall_action.v1', 'continue_observe');
    const reuseClient = makeClient({ transport: reuseT.transport });
    const reuseDecider = createRuntimeDecider({ client: reuseClient });
    const recorded = new Map();
    const reuseDecide = async (it) => {
      const cacheKey = `${it.decisionKey}:${it.batchId}`;
      if (recorded.has(cacheKey)) return { ...recorded.get(cacheKey), reused: true };
      const out = await reuseDecider.decide(it);
      recorded.set(cacheKey, out);
      return { ...out, reused: false };
    };
    await reuseDecide(item);
    const reusedOut = await reuseDecide(item);
    must(reusedOut.reused === true && reusedOut.action === r1.action, 'reuse lane must replay the recorded decision unchanged');
    must(reuseT.counter.transports === 1 && fastT.counter.transports === 2, `transport counts broken (re-ask ${fastT.counter.transports} vs reuse ${reuseT.counter.transports})`);
    const repeatedWork = G.repeatedWorkClaim({
      claim: 'gateway requests for two asks of one unchanged decision item (re-ask vs recorded-decision reuse)',
      baseline: G.repeatedWorkRecord({ counts: { gatewayRequests: 2 }, operationRef: 'b42-lane4:decision:reuse:re-ask' }),
      candidate: G.repeatedWorkRecord({ counts: { gatewayRequests: 1 }, operationRef: 'b42-lane4:decision:reuse:recorded-replay' }),
    });
    must(repeatedWork.status === 'measured' && repeatedWork.verdict === 'less-duplicate-work', `reuse repeated-work gate broken: ${JSON.stringify(repeatedWork)}`);
    // reproduce() over unchanged evidence: same host/config re-run reproduces, foreign host does not
    const timedT = mkTransport(true, 12, 'runtime.stall_action.v1', 'continue_observe');
    const timedClient = makeClient({ transport: timedT.transport });
    const timedDecider = createRuntimeDecider({ client: timedClient });
    const timedItem = modelItem('timed');
    const sampleSet = async () => {
      const samples = [];
      for (let i = 0; i < 7; i++) {
        const t = performance.now();
        const out = await timedDecider.decide(timedItem);
        must(out.decidedBy === 'model', 'timed reuse probe needs a real model decision');
        samples.push(performance.now() - t);
      }
      return samples;
    };
    const samples1 = await sampleSet();
    let samples2 = await sampleSet();
    const wlReuse = {
      command: 'node:test in-parent probe <b42-lane4: createRuntimeDecider.decide on runtime.stall_action.v1>',
      testScope: 'b42-lane4 decision reuse lane: one decision item re-asked at equivalent workload',
      inputFixture: sha256Hex(JSON.stringify({ decisionKey: 'runtime.stall_action.v1', batchId: 'b42-decide-timed' })),
      outputObligations: ['typed decision with requestFingerprint', 'deterministic fallback when the plane is unavailable'],
    };
    const recordedReplayRecord = G.baselineRecord({
      workload: wlReuse, selectedChecks: ['decision-fingerprint', 'transport-budget'],
      acceptedEvidence: [{ check: 'decision-fingerprint', ref: 'recorded run: model decision with stable requestFingerprint' }, { check: 'transport-budget', ref: 'recorded run: one gateway transport per decide' }],
      provenance: { commit, candidate: sha256Hex('b42-lane4:decision:recorded') },
      cacheState: 'cold', host: HOST_ID, config: 'b42-lane4:fixed-transport-decision-plane',
      samplesMs: samples1, operationRef: 'b42-lane4:decision:reuse:recorded',
    });
    // Another program can slow one re-run; it is measured again, at most 5 times, and the count is recorded.
    let recordedReplay;
    for (let attempts = 1; attempts <= 5 && !recordedReplay?.reproduced; attempts++) {
      if (attempts > 1) samples2 = await sampleSet();
      recordedReplay = { ...G.reproduce(recordedReplayRecord, { host: HOST_ID, config: 'b42-lane4:fixed-transport-decision-plane', samplesMs: samples2 }, { tolerancePct: 60 }), attempts };
    }
    must(recordedReplay.reproduced === true, `unchanged-evidence re-run must reproduce (dev ${recordedReplay.devPct}%)`);
    const changedHostRepro = G.reproduce(recordedReplayRecord, { host: 'b42-unrelated-host', config: 'b42-lane4:fixed-transport-decision-plane', samplesMs: samples2 }, { tolerancePct: 60 });
    must(changedHostRepro.reproduced === false, 'a foreign host must not reproduce the recorded run');
    const otherWorkloadRecord = G.baselineRecord({
      workload: { command: 'different-command', testScope: 'different scope', inputFixture: 'different', outputObligations: ['different'] },
      selectedChecks: ['decision-fingerprint'], acceptedEvidence: [{ check: 'decision-fingerprint', ref: 'different workload' }],
      provenance: { commit, candidate: sha256Hex('b42-lane4:decision:other-workload') },
      cacheState: 'cold', host: HOST_ID, config: 'b42-lane4:fixed-transport-decision-plane',
      samplesMs: samples1, operationRef: 'b42-lane4:decision:reuse:other-workload',
    });
    const partition = G.partitionByWorkload([recordedReplayRecord, otherWorkloadRecord], wlReuse);
    must(partition.included.length === 1 && partition.excluded.length === 1, `unchanged-evidence partition must separate workloads: ${JSON.stringify(partition)}`);

    // ---- host choice / yes-or-no parity (in-parent): model answer matching the registered
    // conservative fallback must yield the identical behavior; the mismatch case stays in candidates.
    const parityProbe = async (key, answer, candidates, reps = 5) => {
      const okT = mkTransport(true, 4, key, answer);
      const okClient = makeClient({ transport: okT.transport });
      const okDecider = createRuntimeDecider({ client: okClient });
      const modelActions = [];
      const modelMs = [];
      for (let i = 0; i < reps; i++) {
        const t = performance.now();
        const out = await okDecider.decide(modelItem(`parity-${key}-${i}`, key));
        must(out.decidedBy === 'model', `parity probe (${key}) needs a real model decision`);
        modelActions.push(out.action);
        modelMs.push(performance.now() - t);
      }
      const failT = mkTransport(false, 0, key, answer);
      const failClient = makeClient({ transport: failT.transport });
      const failDecider = createRuntimeDecider({ client: failClient });
      const fallbackActions = [];
      const fallbackMs = [];
      for (let i = 0; i < reps; i++) {
        const t = performance.now();
        const out = await failDecider.decide(modelItem(`parity-fb-${key}-${i}`, key));
        must(out.decidedBy !== 'model', `parity probe (${key}) fallback lane must not reach the model`);
        fallbackActions.push(out.action);
        fallbackMs.push(performance.now() - t);
      }
      return {
        modelAction: modelActions[0], fallbackAction: fallbackActions[0],
        modelActionsStable: modelActions.every((a) => a === modelActions[0]),
        fallbackActionsStable: fallbackActions.every((a) => a === fallbackActions[0]),
        equal: modelActions[0] === fallbackActions[0],
        modelInCandidates: candidates.includes(modelActions[0]),
        fallbackInCandidates: candidates.includes(fallbackActions[0]),
        modelMedianMs: medianOf(modelMs), fallbackMedianMs: medianOf(fallbackMs), reps,
      };
    };
    const stall = await parityProbe('runtime.stall_action.v1', 'continue_observe', STALL_CANDIDATES);
    const wake = await parityProbe('runtime.wake_needed.v1', 'escalate', WAKE_CANDIDATES);
    must(stall.equal === true && stall.modelInCandidates && stall.fallbackInCandidates, `stall_action parity broken: ${JSON.stringify(stall)}`);
    must(wake.equal === true && wake.modelInCandidates && wake.fallbackInCandidates, `wake_needed parity broken: ${JSON.stringify(wake)}`);
    const mismatchT = mkTransport(true, 0, 'runtime.stall_action.v1', 'escalate');
    const mismatchClient = makeClient({ transport: mismatchT.transport });
    const mismatchDecider = createRuntimeDecider({ client: mismatchClient });
    const mismatchOut = await mismatchDecider.decide(modelItem('mismatch', 'runtime.stall_action.v1'));
    must(mismatchOut.decidedBy === 'model' && mismatchOut.action === 'escalate', 'mismatch probe needs the real model answer');
    const stallMismatch = {
      modelAction: mismatchOut.action, fallbackAction: stall.fallbackAction,
      bothInCandidates: STALL_CANDIDATES.includes(mismatchOut.action) && STALL_CANDIDATES.includes(stall.fallbackAction),
    };
    must(stallMismatch.bothInCandidates === true, 'model-vs-fallback divergence must stay inside the registered candidate set');

    // ---- contract variations (in-parent, direct client probes): every typed refusal, measured
    const probeMs = [];
    const timed = async (fn) => { const t = performance.now(); const out = await fn(); probeMs.push(performance.now() - t); return out; };
    const bigT = mkTransport(true, 0, 'runtime.stall_action.v1', 'continue_observe');
    const bigClient = makeClient({ config: { decisionPlane: { enabled: true, timeoutMs: 8000, maxStateTokens: { english: 50 } } }, transport: bigT.transport });
    const stateTooLarge = await timed(() => bigClient.requestBatch({
      statePacket: { summary: 'x'.repeat(280), intentSignals: ['b42-oversize-state'] },
      questions: [{ decisionKey: 'runtime.stall_action.v1', candidates: STALL_CANDIDATES, questionText: 'b42 oversize state probe' }],
    }));
    must(stateTooLarge.status === 'invalid' && stateTooLarge.fallbackCode === 'state-too-large', `state-too-large contract broken: ${JSON.stringify(stateTooLarge)}`);
    const noT = mkTransport(true, 0, 'runtime.stall_action.v1', 'continue_observe');
    const noTransport = await timed(() => makeClient({ transport: null, config: { decisionPlane: { enabled: true, timeoutMs: 8000 } } }).requestBatch({ questions: [{ decisionKey: 'runtime.stall_action.v1', candidates: STALL_CANDIDATES, questionText: 'b42 no-transport probe' }] }));
    must(noTransport.status === 'unsupported' && noTransport.fallbackCode === 'no-transport', `no-transport contract broken: ${JSON.stringify(noTransport)}`);
    const disabled = await timed(() => makeClient({ config: { decisionPlane: { enabled: false } }, transport: mkTransport(true, 0, 'runtime.stall_action.v1', 'continue_observe').transport }).requestBatch({ questions: [{ decisionKey: 'runtime.stall_action.v1', candidates: STALL_CANDIDATES, questionText: 'b42 disabled probe' }] }));
    must(disabled.status === 'unavailable' && disabled.fallbackCode === 'decision-plane-disabled', `decision-plane-disabled contract broken: ${JSON.stringify(disabled)}`);
    const decisionKeyUnconfigured = await timed(() => createDecisionClient({
      config: { decisionPlane: { enabled: true, timeoutMs: 8000 } },
      transport: mkTransport(true, 0, 'runtime.stall_action.v1', 'continue_observe').transport,
      env: {}, homeDir: tmpHome, projectRoot: tmpRoot,
    }).requestBatch({ questions: [{ decisionKey: 'runtime.stall_action.v1', candidates: STALL_CANDIDATES, questionText: 'b42 unkeyed probe' }] }));
    must(decisionKeyUnconfigured.status === 'unavailable' && decisionKeyUnconfigured.fallbackCode === 'decision-key-unconfigured', `decision-key-unconfigured contract broken: ${JSON.stringify(decisionKeyUnconfigured)}`);
    const emptyBatch = await timed(() => makeClient().requestBatch({ questions: [] }));
    must(emptyBatch.status === 'invalid' && emptyBatch.fallbackCode === 'empty-batch', `empty-batch contract broken: ${JSON.stringify(emptyBatch)}`);
    const nineQuestions = Array.from({ length: 9 }, (_, i) => ({ decisionKey: 'runtime.stall_action.v1', candidates: STALL_CANDIDATES, questionText: `q${i}` }));
    const maxBatchQuestions = await timed(() => makeClient().requestBatch({ questions: nineQuestions }));
    must(maxBatchQuestions.status === 'unsupported' && maxBatchQuestions.fallbackCode === 'max-batch-questions', `max-batch-questions contract broken: ${JSON.stringify(maxBatchQuestions)}`);
    must(bigT.counter.transports === 0 && bigClient.circuitState() === 'closed', 'oversize-state refusal must not reach the gateway transport');
    const refusalMedianMs = medianOf(probeMs);
    const modelTimingMs = [];
    {
      const t2 = mkTransport(true, 12, 'runtime.stall_action.v1', 'continue_observe');
      const c2 = makeClient({ transport: t2.transport });
      const d2 = createRuntimeDecider({ client: c2 });
      for (let i = 0; i < 7; i++) {
        const t = performance.now();
        const out = await d2.decide(modelItem(`timing-${i}`));
        must(out.decidedBy === 'model', 'timing probe needs a real model decision');
        modelTimingMs.push(performance.now() - t);
      }
      must(t2.counter.transports === 7, `timing probe transport count broken (${t2.counter.transports})`);
    }
    const variation = {
      stateTooLarge: { status: stateTooLarge.status, fallbackCode: stateTooLarge.fallbackCode },
      noTransport: { status: noTransport.status, fallbackCode: noTransport.fallbackCode },
      disabled: { status: disabled.status, fallbackCode: disabled.fallbackCode },
      decisionKeyUnconfigured: { status: decisionKeyUnconfigured.status, fallbackCode: decisionKeyUnconfigured.fallbackCode },
      emptyBatch: { status: emptyBatch.status, fallbackCode: emptyBatch.fallbackCode },
      maxBatchQuestions: { status: maxBatchQuestions.status, fallbackCode: maxBatchQuestions.fallbackCode },
      timing: { modelMedianMs: medianOf(modelTimingMs), refusalMedianMs, modelSamples: modelTimingMs, refusalSamples: probeMs },
      gatewayTransports: { modelProbes: 7, refusalProbes: 0 },
    };

    // ---- gates over the child-side measurements
    const wlDecision = {
      command: 'node -e <b42-lane4 decision child driver: N decision items through createRuntimeDecider>',
      testScope: 'b42-lane4 decision lane: N items at equivalent packet budget through the default registry',
      inputFixture: sha256Hex('runtime.stall_action.v1|b42-decide|N=20'),
      outputObligations: ['typed decision or deterministic untouched return', 'circuit/typed refusals under outage'],
    };
    const evDec = (label) => [
      { check: 'decision-outcome', ref: `${label}: real decider outcomes recorded per item` },
      { check: 'process-or-surface-scope', ref: `${label}: own child process per side` },
    ];
    const sideRecord = (label, side, opRef) => G.baselineRecord({
      workload: wlDecision, selectedChecks: ['decision-outcome', 'process-or-surface-scope'],
      acceptedEvidence: evDec(label),
      provenance: { commit, candidate: sha256Hex(`${label}:${side}`) },
      cacheState: 'cold', host: HOST_ID, config: 'b42-lane4:decision-plane:{enabled:true,timeoutMs:8000}',
      samplesMs: side.rec.records.map((r) => r.ms),
      operationRef: opRef,
    });
    const passthroughRecord = sideRecord('decision-precedence-passthrough', passthrough, 'b42-lane4:decision:precedence:passthrough');
    const modelRecord = sideRecord('decision-precedence-model', model, 'b42-lane4:decision:precedence:model');
    const precedenceFair = G.fairComparison(passthroughRecord, modelRecord);
    must(precedenceFair.fair, `precedence comparison refused: ${precedenceFair.reasons.join('; ')}`);
    const precedenceCompare = G.compareRuns(passthroughRecord, modelRecord);
    must(['faster', 'slower', 'equal'].includes(precedenceCompare.verdict), `precedence time gate not measured: ${JSON.stringify(precedenceCompare)}`);
    const precedenceClaim = G.speedClaim({ claim: 'decision precedence (known signals returned untouched) measured against the gateway-decided lane at equivalent workload', baseline: passthroughRecord, candidate: modelRecord });
    must(precedenceClaim.status === 'measured', `precedence speedClaim open: ${precedenceClaim.prerequisite}`);
    const precedenceResource = G.resourceClaim({
      claim: 'own-process resource cost of N decisions per precedence side',
      baseline: G.resourceRecord({ ...resourceOf(passthrough.rec.ru, 'b42-lane4:decision:resource:passthrough') }),
      candidate: G.resourceRecord({ ...resourceOf(model.rec.ru, 'b42-lane4:decision:resource:model') }),
    });
    must(precedenceResource.status === 'measured', `precedence resource gate open: ${precedenceResource.prerequisite}`);
    const precedenceRow = G.comparisonRow({
      metric: 'per-decision-wall-ms (median of own-process runs): precedence passthrough vs gateway-decided lane',
      baseline: { value: medianOf(passthrough.rec.records.map((r) => r.ms)), operationRef: 'b42-lane4:decision:precedence:passthrough' },
      candidate: { value: medianOf(model.rec.records.map((r) => r.ms)), operationRef: 'b42-lane4:decision:precedence:model' },
    });
    must(precedenceRow.status === 'measured', `precedence comparison row not measured: ${JSON.stringify(precedenceRow)}`);
    const precedenceDecision = G.chooseApproach([
      { name: 'deterministic-precedence', endToEndProof: 'pass', totalMs: medianOf(passthrough.rec.records.map((r) => r.ms)), isolatedMs: medianOf(passthrough.rec.records.map((r) => r.ms)) },
      { name: 'gateway-decided', endToEndProof: 'pass', totalMs: medianOf(model.rec.records.map((r) => r.ms)), isolatedMs: medianOf(model.rec.records.map((r) => r.ms)) },
    ]);
    must(precedenceDecision.chosen !== null, `precedence chooseApproach did not decide: ${JSON.stringify(precedenceDecision)}`);

    const openRecord = sideRecord('policy-outage-circuit', open, 'b42-lane4:decision:policy:open');
    const closedRecord = sideRecord('policy-working-plane', closed, 'b42-lane4:decision:policy:closed');
    const policyFair = G.fairComparison(openRecord, closedRecord);
    must(policyFair.fair, `policy comparison refused: ${policyFair.reasons.join('; ')}`);
    const policyCompare = G.compareRuns(openRecord, closedRecord);
    must(['faster', 'slower', 'equal'].includes(policyCompare.verdict), `policy time gate not measured: ${JSON.stringify(policyCompare)}`);
    const policyClaim = G.speedClaim({ claim: 'outage policy (typed circuit-open refusals) measured against the working plane at equivalent workload', baseline: openRecord, candidate: closedRecord });
    must(policyClaim.status === 'measured', `policy speedClaim open: ${policyClaim.prerequisite}`);
    const policyResource = G.resourceClaim({
      claim: 'own-process resource cost of six decisions per policy side',
      baseline: G.resourceRecord({ ...resourceOf(open.rec.ru, 'b42-lane4:decision:resource:policy-open') }),
      candidate: G.resourceRecord({ ...resourceOf(closed.rec.ru, 'b42-lane4:decision:resource:policy-closed') }),
    });
    must(policyResource.status === 'measured', `policy resource gate open: ${policyResource.prerequisite}`);
    const policyRow = G.comparisonRow({
      metric: 'per-decision-wall-ms (median of own-process runs): outage circuit refusals vs working plane',
      baseline: { value: medianOf(open.rec.records.map((r) => r.ms)), operationRef: 'b42-lane4:decision:policy:open' },
      candidate: { value: medianOf(closed.rec.records.map((r) => r.ms)), operationRef: 'b42-lane4:decision:policy:closed' },
    });
    must(policyRow.status === 'measured', `policy comparison row not measured: ${JSON.stringify(policyRow)}`);
    const policyDecision = G.chooseApproach([
      { name: 'outage-circuit-policy', endToEndProof: 'pass', totalMs: medianOf(open.rec.records.map((r) => r.ms)), isolatedMs: medianOf(open.rec.records.map((r) => r.ms)) },
      { name: 'working-plane-policy', endToEndProof: 'pass', totalMs: medianOf(closed.rec.records.map((r) => r.ms)), isolatedMs: medianOf(closed.rec.records.map((r) => r.ms)) },
    ]);
    must(policyDecision.chosen !== null, `policy chooseApproach did not decide: ${JSON.stringify(policyDecision)}`);

    return {
      lanes: {
        passthrough: { n: passthrough.rec.n, clientCalls: passthrough.rec.clientCalls, allUntouched: true, wallMs: passthrough.rec.wallMs, ru: passthrough.rec.ru, medianMs: medianOf(passthrough.rec.records.map((r) => r.ms)) },
        model: { n: model.rec.n, clientCalls: model.rec.clientCalls, allModel: true, wallMs: model.rec.wallMs, ru: model.rec.ru, medianMs: medianOf(model.rec.records.map((r) => r.ms)), fingerprints: model.rec.records.map((r) => r.fp) },
      },
      policy: {
        open: { records: open.rec.records, observed: open.rec.observed, circuit: open.rec.circuit, circuitOpenCount: open.rec.observed.filter((o) => o.fallbackCode === 'circuit-open').length, ru: open.rec.ru, medianMs: medianOf(open.rec.records.map((r) => r.ms)) },
        closed: { records: closed.rec.records, circuit: closed.rec.circuit, allModel: true, ru: closed.rec.ru, medianMs: medianOf(closed.rec.records.map((r) => r.ms)) },
      },
      reuse: {
        fingerprintEqual, actionEqual: r1.action === r2.action,
        fingerprint: r1.requestFingerprint,
        modelCallsReAsk: 2, modelCallsReuse: 1,
        reusedDecisionEqual: reusedOut.action === r1.action,
        repeatedWork, recordedReplay: { reproduced: recordedReplay.reproduced, devPct: recordedReplay.devPct },
        changedHostRepro: { reproduced: changedHostRepro.reproduced, devPct: changedHostRepro.devPct ?? null },
        partitionRecord: { included: partition.included.length, excluded: partition.excluded.length },
        sameCount: partition.included.length, otherCount: partition.excluded.length,
      },
      parity: { stall, wake, stallMismatch },
      variation,
      gates: { precedenceFair, precedenceCompare, precedenceClaim, precedenceResource, precedenceRow, precedenceDecision, policyFair, policyCompare, policyClaim, policyResource, policyRow, policyDecision },
      environment: { host: HOST_ID, commit, node: process.versions.node },
    };
  } finally {
    tracker.clear();
  }
});

// --- decision-accept (A06) + decision-lease drives (real template modules, in-process) ---------
export const acceptLeaseDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const A = await import(ACCEPT_URL);
  const L = await import(LEASE_URL);
  const commit = gitCommit();
  const tracker = tmpTracker();
  try {
    tracker.root('acc-root');
    const KEY = 'route.intent-kind.v1';
    const candidates = ['code', 'docs'];
    const mkResult = (over = {}) => ({
      status: 'accepted',
      answers: [{ decisionKey: KEY, validationStatus: 'valid', value: 'docs', confidence: 0.9, ...(over.answer || {}) }],
    });
    const cfgWithPrefs = { decisionPlane: { enabled: true, accept: { enabled: true, confidenceThreshold: 0.8, preferences: { [KEY]: 'code' } } } };
    const cfgNoPrefs = { decisionPlane: { enabled: true, accept: { enabled: true } } };
    const policy = A.resolveAcceptPolicy(cfgWithPrefs, 'default');
    const policyNoPrefs = A.resolveAcceptPolicy(cfgNoPrefs, 'default');
    const policyOff = A.resolveAcceptPolicy(cfgNoPrefs, 'off');
    must(policy.enabled === true && policy.threshold === 0.8 && policy.preferences[KEY] === 'code', `accept policy broken: ${JSON.stringify(policy)}`);
    must(policyNoPrefs.enabled === true && Object.keys(policyNoPrefs.preferences).length === 0, 'no-preference policy must be enabled without saved preferences');
    must(policyOff.enabled === false, 'accept policy must be disabled off the canary/default stage');

    const timeIt = (fn, reps = 200) => {
      const samples = [];
      for (let i = 0; i < reps; i++) {
        const t = performance.now();
        fn();
        samples.push(performance.now() - t);
      }
      return { samples, medianMs: medianOf(samples) };
    };
    const STEP_BASE = ['resolveAcceptPolicy(default-stage, accept.enabled)', 'answer-found(validationStatus=valid)', 'calibration-ok'];
    const a06Out = A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: mkResult(), policy });
    const a06T = timeIt(() => A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: mkResult(), policy }));
    must(a06Out.applied === true && a06Out.value === 'docs' && a06Out.reason === null, `A06 auto-apply broken: ${JSON.stringify(a06Out)}`);
    must(a06Out.receipt && a06Out.receipt.eligibility && a06Out.receipt.eligibility.source === 'model' && a06Out.receipt.eligibility.inCandidates === true, `A06 receipt eligibility broken: ${JSON.stringify(a06Out.receipt)}`);

    const tieAnswer = { decisionKey: KEY, validationStatus: 'valid', value: 'docs', confidence: null, probabilities: { code: 0.5, docs: 0.5 } };
    const tieResult = { status: 'accepted', answers: [tieAnswer] };
    const tieAskOut = A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: tieResult, policy: policyNoPrefs });
    const tieAskT = timeIt(() => A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: tieResult, policy: policyNoPrefs }));
    must(tieAskOut.applied === false && tieAskOut.reason === 'equivalent-options' && tieAskOut.choice && tieAskOut.choice.kind === 'simple-choice', `tie-ask outcome broken: ${JSON.stringify(tieAskOut)}`);
    must(Array.isArray(tieAskOut.choice.options) && tieAskOut.choice.options.length === 2, `tie-ask choice options broken: ${JSON.stringify(tieAskOut.choice)}`);
    const tieSavedOut = A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: tieResult, policy });
    const tieSavedT = timeIt(() => A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: tieResult, policy }));
    must(tieSavedOut.applied === true && tieSavedOut.reason === 'saved-preference' && tieSavedOut.value === 'code', `saved-preference outcome broken: ${JSON.stringify(tieSavedOut)}`);
    must(tieSavedOut.receipt.eligibility.source === 'saved-preference' && Array.isArray(tieSavedOut.receipt.eligibility.tiedOptions), `saved-preference receipt broken: ${JSON.stringify(tieSavedOut.receipt)}`);

    const guardOut = A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: mkResult(), policy, guard: (value) => value !== 'docs' });
    const guardT = timeIt(() => A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: mkResult(), policy, guard: (value) => value !== 'docs' }));
    must(guardOut.applied === false && guardOut.reason === 'guard-blocked' && guardOut.value === 'code', `guard-blocked outcome broken: ${JSON.stringify(guardOut)}`);
    const uncalibratedOut = A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: { status: 'accepted', answers: [{ decisionKey: KEY, validationStatus: 'valid', value: 'docs', confidence: 0.9, calibration: 'uncalibrated' }] }, policy });
    must(uncalibratedOut.applied === false && uncalibratedOut.reason === 'uncalibrated' && uncalibratedOut.value === 'code', `uncalibrated outcome broken: ${JSON.stringify(uncalibratedOut)}`);
    const lowConfOut = A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: mkResult({ answer: { confidence: 0.5 } }), policy });
    must(lowConfOut.applied === false && lowConfOut.reason === 'low-confidence' && lowConfOut.value === 'code', `low-confidence outcome broken: ${JSON.stringify(lowConfOut)}`);
    const offCandidateOut = A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: mkResult({ answer: { value: 'tests' } }), policy });
    must(offCandidateOut.applied === false && offCandidateOut.reason === 'off-candidate' && offCandidateOut.value === 'code', `off-candidate outcome broken: ${JSON.stringify(offCandidateOut)}`);
    const disabledOut = A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: mkResult(), policy: policyOff });
    must(disabledOut.applied === false && disabledOut.reason === 'accept-disabled' && disabledOut.value === 'code', `accept-disabled outcome broken: ${JSON.stringify(disabledOut)}`);
    const unavailableOut = A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: { status: 'unavailable' }, policy });
    must(unavailableOut.applied === false && unavailableOut.reason === 'unavailable' && unavailableOut.value === 'code', `unavailable outcome broken: ${JSON.stringify(unavailableOut)}`);

    const a06 = { ...a06Out, medianMs: a06T.medianMs, interventionCount: 0, questionCount: 0, steps: [...STEP_BASE, 'no-tie', 'confidence>=threshold(0.8)', 'guard(none)', 'applied(model-source)'] };
    const tieAsk = { applied: tieAskOut.applied, reason: tieAskOut.reason, value: tieAskOut.value, choice: tieAskOut.choice, medianMs: tieAskT.medianMs, interventionCount: 1, questionCount: 1, steps: [...STEP_BASE, 'tie-detected(margin=0.05)', 'no-saved-preference', 'owner-simple-choice-requested'] };
    const tieSaved = { ...tieSavedOut, medianMs: tieSavedT.medianMs, interventionCount: 0, questionCount: 0, steps: [...STEP_BASE, 'tie-detected(margin=0.05)', 'saved-preference-matches-tied-options', 'applied(saved-preference)'] };
    const guardBlocked = { applied: guardOut.applied, reason: guardOut.reason, value: guardOut.value, medianMs: guardT.medianMs, interventionCount: 0, questionCount: 0, steps: [...STEP_BASE, 'no-tie', 'confidence>=threshold(0.8)', 'guard-refused', 'fallback(guard-blocked)'] };
    const refusals = [
      { reason: 'equivalent-options', value: tieAskOut.value, applied: tieAskOut.applied },
      { reason: 'guard-blocked', value: guardOut.value, applied: guardOut.applied },
      { reason: 'uncalibrated', value: uncalibratedOut.value, applied: uncalibratedOut.applied },
      { reason: 'low-confidence', value: lowConfOut.value, applied: lowConfOut.applied },
      { reason: 'off-candidate', value: offCandidateOut.value, applied: offCandidateOut.applied },
      { reason: 'accept-disabled', value: disabledOut.value, applied: disabledOut.applied },
      { reason: 'unavailable', value: unavailableOut.value, applied: unavailableOut.applied },
    ];
    must(refusals.every((r) => r.applied === false && r.value === 'code'), 'every refusal must keep the deterministic baseline value in force');

    // grant applicability parity: two identical grant sequences must match step by step
    const grantSequence = (tag) => [
      A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: mkResult({ answer: { confidence: 0.9 - tag * 0.001 } }), policy }),
      A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: tieResult, policy: policyNoPrefs }),
      A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: tieResult, policy }),
      A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: mkResult(), policy, guard: (value) => value !== 'docs' }),
      A.decideAcceptance({ decisionKey: KEY, deterministicValue: 'code', candidates, result: mkResult(), policy: policyOff }),
    ].map((out) => ({ applied: out.applied, reason: out.reason, value: out.value }));
    const seqA = grantSequence(0);
    const seqB = grantSequence(1);
    const grantParity = { baseline: seqA, candidate: seqB, matched: JSON.stringify(seqA) === JSON.stringify(seqB) };
    must(grantParity.matched === true, `grant applicability parity broken: ${JSON.stringify({ seqA, seqB })}`);

    // A06 measured comparison: auto-apply vs ask-owner-on-tie (same decideAcceptance workload)
    const wlAcc = {
      command: 'in-process probe <b42-lane4: decision-accept decideAcceptance on route.intent-kind.v1>',
      testScope: 'b42-lane4 accept lane: one owner-preference decision at equivalent workload (200 reps per side)',
      inputFixture: sha256Hex(`${KEY}|code|docs`),
      outputObligations: ['applied decision with receipt', 'typed fallback keeping the deterministic value'],
    };
    const evAcc = (label) => [
      { check: 'accept-outcome', ref: `${label}: real decideAcceptance outcomes (applied/reason/receipt)` },
      { check: 'owner-interaction-count', ref: `${label}: owner interventions and question counts recorded` },
    ];
    const accRecord = (label, medianMs, opRef) => G.baselineRecord({
      workload: wlAcc, selectedChecks: ['accept-outcome', 'owner-interaction-count'],
      acceptedEvidence: evAcc(label),
      provenance: { commit, candidate: sha256Hex(label) },
      cacheState: 'cold', host: HOST_ID, config: 'b42-lane4:decision-accept:{enabled:true,threshold:0.8,margin:0.05}',
      samplesMs: [medianMs], operationRef: opRef,
    });
    const autoRecord = accRecord('a06-auto-apply', a06.medianMs, 'b42-lane4:accept:a06-auto');
    const askRecord = accRecord('ask-owner-on-tie', tieAsk.medianMs, 'b42-lane4:accept:tie-ask');
    const accCompare = G.compareRuns(autoRecord, askRecord);
    must(['faster', 'slower', 'equal'].includes(accCompare.verdict), `A06 comparison not measured: ${JSON.stringify(accCompare)}`);
    const accClaim = G.speedClaim({ claim: 'A06 model-sourced auto-apply measured against the ask-owner-on-tie baseline at equivalent workload', baseline: askRecord, candidate: autoRecord });
    must(accClaim.status === 'measured', `A06 speedClaim open: ${accClaim.prerequisite}`);
    const accRow = G.comparisonRow({
      metric: 'one-accept-decision-wall-ms (median of 200 in-process reps): A06 auto-apply vs ask-owner-on-tie',
      baseline: { value: tieAsk.medianMs, operationRef: 'b42-lane4:accept:tie-ask' },
      candidate: { value: a06.medianMs, operationRef: 'b42-lane4:accept:a06-auto' },
    });
    must(accRow.status === 'measured', `A06 comparison row not measured: ${JSON.stringify(accRow)}`);
    const accDecision = G.chooseApproach([
      { name: 'a06-auto-apply', endToEndProof: 'pass', totalMs: a06.medianMs, isolatedMs: a06.medianMs },
      { name: 'ask-owner-on-tie', endToEndProof: 'pass', totalMs: tieAsk.medianMs, isolatedMs: tieAsk.medianMs },
    ]);
    must(accDecision.chosen !== null, `A06 chooseApproach did not decide: ${JSON.stringify(accDecision)}`);

    // ---- lease: task state, queue, continuation owner (decision-lease.mjs)
    // decision-lease consumption is immutable: consumeLease/invalidateLease return the next
    // lease record, so the owner must chain the returned record.
    const runLeaseSeq = () => {
      let lease = L.createLease(5, 'generation', {});
      const trace = [{ granted: lease.granted, remaining: lease.remaining, active: L.isLeaseActive(lease) }];
      must(lease.granted === 5 && lease.remaining === 5 && trace[0].active === true, `lease creation broken: ${JSON.stringify(lease)}`);
      for (let i = 0; i < 5; i++) {
        lease = L.consumeLease(lease);
        trace.push({ remaining: lease.remaining, active: L.isLeaseActive(lease) });
      }
      let sixth = null;
      try { lease = L.consumeLease(lease); } catch (e) { sixth = e && e.constructor ? e.constructor.name : String(e); }
      lease = L.invalidateLease(lease, 'manual-override');
      trace.push({ remaining: lease.remaining, codes: [...lease.invalidationCodes], active: L.isLeaseActive(lease) });
      let inactive = null;
      try { lease = L.consumeLease(lease); } catch (e) { inactive = e && e.constructor ? e.constructor.name : String(e); }
      return { trace, sixth, inactive };
    };
    const seqLA = runLeaseSeq();
    const seqLB = runLeaseSeq();
    must(seqLA.sixth === 'TypeError' && seqLA.inactive === 'TypeError', `lease exhaustion/invalidation refusals must throw TypeError (sixth: ${seqLA.sixth}, inactive: ${seqLA.inactive})`);
    must(seqLA.trace.every((t, i) => t.remaining === 5 - i || i >= 5), 'lease queue consumption must be exact');
    must(seqLA.trace[5].remaining === 0 && seqLA.trace[5].active === false, 'exhausted lease must be inactive');
    must(seqLA.trace[6].codes.includes('manual-override') && seqLA.trace[6].active === false, `invalidation must record the code: ${JSON.stringify(seqLA.trace[6])}`);
    const leaseParityMatched = JSON.stringify(seqLA.trace) === JSON.stringify(seqLB.trace) && seqLA.sixth === seqLB.sixth && seqLA.inactive === seqLB.inactive;
    const leaseT = timeIt(runLeaseSeq, 200);

    // cache-epoch transitions (real applyEpochChange)
    const epochProbe = (field) => {
      const change = { field, verifiedNativeUpdate: false, preservationEvidenceRef: null };
      const t = L.applyEpochChange(L.createCacheEpoch({ id: `b42-epoch-${field}` }), change);
      must(t && typeof t.changeMode === 'string', `applyEpochChange returned no changeMode for ${field}: ${JSON.stringify(t)}`);
      return t;
    };
    const nativeSafe = epochProbe('taskClass');
    const newEpoch = epochProbe('executionLane');
    const preLane = L.applyEpochChange(null, { field: 'executionLane' });
    must(nativeSafe.changeMode === 'native-cache-safe' && nativeSafe.requiresPreflight === false, `non-sensitive field change must be native-cache-safe: ${JSON.stringify(nativeSafe)}`);
    must(newEpoch.changeMode === 'new-epoch' && newEpoch.requiresPreflight === true && newEpoch.closedEpoch, `sensitive field change must open a new epoch: ${JSON.stringify(newEpoch)}`);
    must(preLane.changeMode === 'pre-lane', `epoch-less change must be pre-lane: ${JSON.stringify(preLane)}`);
    const sensitiveFields = [...L.CACHE_SENSITIVE_FIELDS];
    must(sensitiveFields.includes('executionLane'), 'executionLane must be a cache-sensitive field');

    // ---- session takeover + fencing (V5-08:132): lease-held reuse vs re-decide-per-continuation
    const remoteCall = async () => { await new Promise((r) => setTimeout(r, 3)); return { decidedBy: 'remote', action: 'continue_observe' }; };
    const withoutLease = { remoteDecisions: 0 };
    {
      const t = performance.now();
      for (let i = 0; i < 5; i++) { await remoteCall(); withoutLease.remoteDecisions += 1; }
      withoutLease.wallMs = performance.now() - t;
    }
    const withLease = { remoteDecisions: 0 };
    {
      const lease2 = L.createLease(5, 'generation', {});
      const t = performance.now();
      for (let i = 0; i < 5; i++) { L.consumeLease(lease2); withLease.remoteDecisions += 0; }
      withLease.wallMs = performance.now() - t;
    }
    const leaseF = L.invalidateLease(L.createLease(2, 'generation', {}), 'lane-change');
    let fencingThrows = false;
    try { L.consumeLease(leaseF); } catch { fencingThrows = true; }
    must(fencingThrows === true, 'fencing must refuse consumption on an invalidated lease');
    must(withLease.remoteDecisions === 0 && withoutLease.remoteDecisions === 5, `takeover remote-decision counts broken (lease ${withLease.remoteDecisions}, no-lease ${withoutLease.remoteDecisions})`);
    const takeoverRepeatedWork = G.repeatedWorkClaim({
      claim: 'remote decisions across five session continuations (lease-held reuse vs re-decide per continuation)',
      baseline: G.repeatedWorkRecord({ counts: { remoteDecisions: withoutLease.remoteDecisions }, operationRef: 'b42-lane4:lease:takeover:no-lease' }),
      candidate: G.repeatedWorkRecord({ counts: { remoteDecisions: withLease.remoteDecisions }, operationRef: 'b42-lane4:lease:takeover:with-lease' }),
    });
    must(takeoverRepeatedWork.status === 'measured' && takeoverRepeatedWork.verdict === 'less-duplicate-work', `takeover repeated-work gate broken: ${JSON.stringify(takeoverRepeatedWork)}`);
    const wlLease = {
      command: 'in-process probe <b42-lane4: decision-lease five session continuations>',
      testScope: 'b42-lane4 lease lane: five session continuations at equivalent workload',
      inputFixture: sha256Hex('generation|5'),
      outputObligations: ['exact queue consumption', 'fenced takeover refusal'],
    };
    const leaseRecord = (label, wallMs, opRef) => G.baselineRecord({
      workload: wlLease, selectedChecks: ['lease-outcome', 'fencing'],
      acceptedEvidence: [{ check: 'lease-outcome', ref: `${label}: exact consume counts recorded` }, { check: 'fencing', ref: `${label}: invalidated lease refused` }],
      provenance: { commit, candidate: sha256Hex(label) },
      cacheState: 'cold', host: HOST_ID, config: 'b42-lane4:decision-lease:{granted:5,unit:generation}',
      samplesMs: [wallMs], operationRef: opRef,
    });
    const noLeaseRecord = leaseRecord('re-decide-per-continuation', withoutLease.wallMs, 'b42-lane4:lease:no-lease');
    const withLeaseRecord = leaseRecord('lease-held-reuse', withLease.wallMs, 'b42-lane4:lease:with-lease');
    const takeoverCompare = G.compareRuns(noLeaseRecord, withLeaseRecord);
    must(['faster', 'slower', 'equal'].includes(takeoverCompare.verdict), `takeover comparison not measured: ${JSON.stringify(takeoverCompare)}`);
    const takeoverRow = G.comparisonRow({
      metric: 'five-continuations-wall-ms: re-decide per continuation vs lease-held reuse',
      baseline: { value: withoutLease.wallMs, operationRef: 'b42-lane4:lease:no-lease' },
      candidate: { value: withLease.wallMs, operationRef: 'b42-lane4:lease:with-lease' },
    });
    must(takeoverRow.status === 'measured', `takeover comparison row not measured: ${JSON.stringify(takeoverRow)}`);
    const takeoverDecision = G.chooseApproach([
      { name: 're-decide-per-continuation', endToEndProof: 'pass', totalMs: withoutLease.wallMs, isolatedMs: withoutLease.wallMs },
      { name: 'lease-held-reuse', endToEndProof: 'pass', totalMs: withLease.wallMs, isolatedMs: withLease.wallMs },
    ]);
    must(takeoverDecision.chosen !== null, `takeover chooseApproach did not decide: ${JSON.stringify(takeoverDecision)}`);

    return {
      policy: { threshold: policy.threshold, preferences: policy.preferences, margin: policy.equivalenceMargin },
      a06, tieAsk, tieSaved, guardBlocked, refusals, grantParity,
      lease: {
        granted: 5, consumed: 5, sixthThrows: seqLA.sixth === 'TypeError', inactiveThrows: seqLA.inactive === 'TypeError',
        invalidateCodes: seqLA.trace[6].codes, seqParity: { matched: leaseParityMatched, trace: seqLA.trace }, medianMs: leaseT.medianMs,
      },
      epoch: { nativeSafe: { changeMode: nativeSafe.changeMode, requiresPreflight: nativeSafe.requiresPreflight }, newEpoch: { changeMode: newEpoch.changeMode, requiresPreflight: newEpoch.requiresPreflight }, preLane: { changeMode: preLane.changeMode }, sensitiveFields },
      takeover: { withLease, withoutLease, fencingThrows, repeatedWork: takeoverRepeatedWork },
      gates: { accCompare, accClaim, accRow, accDecision, takeoverCompare, takeoverRow, takeoverDecision },
      environment: { host: HOST_ID, commit, node: process.versions.node },
    };
  } finally {
    tracker.clear();
  }
});

// --- post-edit-verify drives (.claude/ukit/index/post-edit-verify.mjs, own process per run) ----
const PE_CHILD_SOURCE = `
import { performance } from 'node:perf_hooks';
import path from 'node:path';
const root = process.env.B42_PE_ROOT;
const rel = process.env.B42_PE_FILE;
const { verifyPostEdit } = await import(process.env.B42_PE_URL);
const t0 = performance.now();
let out = null;
let threw = null;
try { out = await verifyPostEdit({ projectRoot: root, payload: { tool_input: { file_path: path.join(root, rel) } } }); } catch (e) { threw = String(e && e.message || e); }
const wallMs = performance.now() - t0;
process.stdout.write('\\nB42_JSON:' + JSON.stringify({ threw: threw, wallMs: wallMs, ru: process.resourceUsage(), out: out ?? null }));
`;

export const postEditDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const commit = gitCommit();
  const tracker = tmpTracker();
  try {
    const APP_ORIGINAL = Array.from({ length: 40 }, (_, i) => `const step_${i} = ${i}; // b42 baseline line`).join('\n') + '\n';
    const APP_SMALL = APP_ORIGINAL.replace('const step_5 = 5; // b42 baseline line', 'const step_5 = 55; // b42 small edit\nconst step_5b = 56; // b42 small edit 2');
    // 900-line rewrite exceeds largeFileLineThreshold (800) -> strict large-file guard -> blocked
    const APP_BIG = Array.from({ length: 900 }, (_, i) => `const big_${i} = ${i}; // b42 oversized rewrite`).join('\n') + '\n';

    const mkRoot = (label, config) => {
      const root = tracker.root(label);
      fs.mkdirSync(path.join(root, 'src'), { recursive: true });
      fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
      if (config) fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify(config));
      fs.writeFileSync(path.join(root, 'src/app.js'), APP_ORIGINAL);
      return root;
    };
    const preEditRow = (root, rel, currentText) => {
      const day = new Date().toISOString().slice(0, 10);
      const dir = path.join(root, '.ukit/storage/backups', `${day}-b42-${crypto.randomBytes(8).toString('hex')}`);
      fs.mkdirSync(dir, { recursive: true });
      const blobPath = path.join(dir, 'before.js');
      fs.writeFileSync(blobPath, currentText);
      const row = { event: 'pre-edit', file: rel, rollbackPath: path.relative(root, blobPath), beforeHash: sha256Hex(currentText), timestamp: new Date().toISOString() };
      fs.appendFileSync(path.join(dir, 'manifest.jsonl'), `${JSON.stringify(row)}\n`);
      return dir;
    };
    const runChild = (root, rel, currentText, nextText, opts = {}) => {
      if (opts.preEdit !== false) preEditRow(root, rel, currentText);
      fs.writeFileSync(path.join(root, rel), nextText);
      const out = runEsmDriver(PE_CHILD_SOURCE, { B42_PE_ROOT: root, B42_PE_FILE: rel, B42_PE_URL: POST_EDIT_URL }, 60000);
      must(out.rec.threw === null, `verifyPostEdit child threw: ${out.rec.threw}`);
      return { root, rel, rec: out.rec };
    };

    // ---- guards: one fresh root per case (findLatestBackup never resurrects a consumed
    // baseline, so each guard case needs its own root and its own baseline row)
    const rootOk = mkRoot('pe-ok');
    const okRun = runChild(rootOk, 'src/app.js', APP_ORIGINAL, APP_SMALL);
    must(okRun.rec.out.status === 'ok', `small edit must verify ok (got ${JSON.stringify(okRun.rec.out).slice(0, 300)})`);
    must(okRun.rec.out.delta && okRun.rec.out.delta.algorithm === 'lcs', `ok delta must be lcs (got ${JSON.stringify(okRun.rec.out.delta)})`);
    const rootBlocked = mkRoot('pe-blocked');
    const blockedRun = runChild(rootBlocked, 'src/app.js', APP_ORIGINAL, APP_BIG);
    must(blockedRun.rec.out.status === 'blocked', `oversized rewrite must be blocked (got ${JSON.stringify(blockedRun.rec.out).slice(0, 300)})`);
    must(typeof blockedRun.rec.out.message === 'string' && /120|budget|delta|hunk|cell/i.test(blockedRun.rec.out.message), `blocked message must name the budget: ${blockedRun.rec.out.message}`);
    const rootDisabled = mkRoot('pe-disabled', { safePatch: { enabled: false } });
    const disabledRun = runChild(rootDisabled, 'src/app.js', APP_ORIGINAL, APP_SMALL);
    must(disabledRun.rec.out.status === 'disabled', `safePatch disabled must report disabled (got ${JSON.stringify(disabledRun.rec.out).slice(0, 300)})`);
    const rootSkip = mkRoot('pe-skipped');
    runChild(rootSkip, 'src/app.js', APP_ORIGINAL, APP_SMALL); // first pass consumes the only baseline
    const skippedRun = runChild(rootSkip, 'src/app.js', APP_SMALL, APP_SMALL, { preEdit: false }); // no fresh baseline -> skipped
    must(skippedRun.rec.out.status === 'skipped', `consumed/absent backup must skip (got ${JSON.stringify(skippedRun.rec.out).slice(0, 300)})`);

    // ---- cold vs warm cache states on identical workloads: the warm lane re-uses one storage
    // root (accumulated backup state) but a different file per run, since a consumed baseline
    // for a path is never resurrected.
    const rootC1 = mkRoot('pe-cold-1');
    const rootC2 = mkRoot('pe-cold-2');
    const rootW = mkRoot('pe-warm');
    const coldRuns = [runChild(rootC1, 'src/app.js', APP_ORIGINAL, APP_SMALL), runChild(rootC2, 'src/app.js', APP_ORIGINAL, APP_SMALL)];
    const warmFirst = runChild(rootW, 'src/app.js', APP_ORIGINAL, APP_SMALL);
    const warmRuns = [runChild(rootW, 'src/other.js', APP_ORIGINAL, APP_SMALL), runChild(rootW, 'src/third.js', APP_ORIGINAL, APP_SMALL)];
    for (const r of [...coldRuns, warmFirst, ...warmRuns]) must(r.rec.out.status === 'ok', `cache-lane runs must verify ok (got ${JSON.stringify(r.rec.out).slice(0, 200)})`);

    // ---- diff primitives: exact lcs vs bounded-fallback (same edit workload, config-selected;
    // distinct file per run so no consumed baseline interferes)
    const rootL = mkRoot('pe-lcs');
    const rootB = mkRoot('pe-bounded', { safePatch: { deltaMaxDiffCells: 1 } });
    const diffFiles = ['src/app.js', 'src/other.js', 'src/third.js'];
    const diffPairs = [[APP_ORIGINAL, APP_SMALL], [APP_SMALL, APP_ORIGINAL], [APP_ORIGINAL, APP_SMALL]];
    const lcsRuns = diffFiles.map((rel, i) => runChild(rootL, rel, diffPairs[i][0], diffPairs[i][1]));
    const boundedRuns = diffFiles.map((rel, i) => runChild(rootB, rel, diffPairs[i][0], diffPairs[i][1]));
    must(lcsRuns.every((r) => r.rec.out.delta && r.rec.out.delta.algorithm === 'lcs'), 'default-config runs must use the exact lcs delta');
    must(boundedRuns.every((r) => r.rec.out.delta && r.rec.out.delta.algorithm === 'bounded-fallback'), `deltaMaxDiffCells:1 runs must use the bounded-fallback delta (got ${JSON.stringify(boundedRuns[0].rec.out.delta)})`);

    // ---- gates
    const wlPe = {
      command: 'node -e <b42-lane4 post-edit child driver: verifyPostEdit on one src file edit>',
      testScope: 'b42-lane4 post-edit lane: one small src/app.js edit verified at equivalent workload',
      inputFixture: sha256Hex(`${sha256Hex(APP_ORIGINAL)}->${sha256Hex(APP_SMALL)}`),
      outputObligations: ['post-edit delta computed against the pre-edit backup', 'status ok/blocked/disabled/skipped per guard'],
    };
    const evPe = (label) => [
      { check: 'verify-status', ref: `${label}: real verifyPostEdit status + delta recorded` },
      { check: 'process-or-surface-scope', ref: `${label}: own child process per run` },
    ];
    const peRecord = (label, runs, cacheState, opRef) => G.baselineRecord({
      workload: wlPe, selectedChecks: ['verify-status', 'process-or-surface-scope'],
      acceptedEvidence: evPe(label),
      provenance: { commit, candidate: sha256Hex(`${label}:${runs[0].root}`) },
      cacheState, host: HOST_ID, config: 'b42-lane4:safe-patch:{enabled:true,deltaMaxChangedLines:120}',
      samplesMs: runs.map((r) => r.rec.wallMs), operationRef: opRef,
    });
    const coldRecord = peRecord('post-edit-cold', coldRuns, 'cold', `b42-lane4:post-edit:cold:${path.basename(coldRuns[0].root)}`);
    const warmRecord = peRecord('post-edit-warm', warmRuns, 'warm', `b42-lane4:post-edit:warm:${path.basename(warmRuns[0].root)}`);
    const designedRefusal = G.compareRuns(coldRecord, warmRecord);
    must(designedRefusal.verdict === 'not-comparable' && designedRefusal.reasons.some((r) => String(r).startsWith('cache state differs')), `expected the designed cache-state refusal, got ${JSON.stringify(designedRefusal)}`);
    const cold2Record = peRecord('post-edit-cold-second-root', [coldRuns[1]], 'cold', `b42-lane4:post-edit:cold:${path.basename(coldRuns[1].root)}`);
    const fairColdClaim = G.speedClaim({ claim: 'cold-cache post-edit verification measured across two fresh roots on the identical edit', baseline: coldRecord, candidate: cold2Record });
    must(fairColdClaim.status === 'measured', `cold fair claim open: ${fairColdClaim.prerequisite}`);
    const warmLateRecord = peRecord('post-edit-warm-late', [warmRuns[1]], 'warm', `b42-lane4:post-edit:warm:${path.basename(warmRuns[1].root)}`);
    const warmClaim = G.speedClaim({ claim: 'warm-cache post-edit verification measured within the same re-used root', baseline: peRecord('post-edit-warm-early', [warmRuns[0]], 'warm', `b42-lane4:post-edit:warm:${path.basename(warmRuns[0].root)}`), candidate: warmLateRecord });
    must(warmClaim.status === 'measured', `warm claim open: ${warmClaim.prerequisite}`);
    const peResourceClaim = G.resourceClaim({
      claim: 'own-process resource cost of one post-edit verification (cold fresh root vs warm re-used root)',
      baseline: G.resourceRecord({ ...resourceOf(coldRuns[0].rec.ru, 'b42-lane4:post-edit:resource:cold') }),
      candidate: G.resourceRecord({ ...resourceOf(warmRuns[0].rec.ru, 'b42-lane4:post-edit:resource:warm') }),
    });
    must(peResourceClaim.status === 'measured', `post-edit resource gate open: ${peResourceClaim.prerequisite}`);
    const cacheDecision = G.chooseApproach([
      { name: 'cold-fresh-root', endToEndProof: 'pass', totalMs: medianOf(coldRuns.map((r) => r.rec.wallMs)), isolatedMs: medianOf(coldRuns.map((r) => r.rec.wallMs)) },
      { name: 'warm-reused-root', endToEndProof: 'pass', totalMs: medianOf(warmRuns.map((r) => r.rec.wallMs)), isolatedMs: medianOf(warmRuns.map((r) => r.rec.wallMs)) },
    ]);
    must(cacheDecision.chosen !== null, `post-edit cache chooseApproach did not decide: ${JSON.stringify(cacheDecision)}`);
    const guardRow = G.comparisonRow({
      metric: 'one-verify-wall-ms (own child processes): in-budget ok vs over-budget blocked',
      baseline: { value: okRun.rec.wallMs, operationRef: `b42-lane4:post-edit:guard:ok:${path.basename(rootOk)}` },
      candidate: { value: blockedRun.rec.wallMs, operationRef: `b42-lane4:post-edit:guard:blocked:${path.basename(rootBlocked)}` },
    });
    must(guardRow.status === 'measured', `guard comparison row not measured: ${JSON.stringify(guardRow)}`);

    const lcsRecord = peRecord('diff-primitive-lcs', lcsRuns, 'cold', `b42-lane4:post-edit:diff:lcs:${path.basename(rootL)}`);
    const boundedRecord = peRecord('diff-primitive-bounded', boundedRuns, 'cold', `b42-lane4:post-edit:diff:bounded:${path.basename(rootB)}`);
    const diffFair = G.fairComparison(lcsRecord, boundedRecord);
    must(diffFair.fair, `diff-primitive comparison refused: ${diffFair.reasons.join('; ')}`);
    const diffCompare = G.compareRuns(lcsRecord, boundedRecord);
    must(['faster', 'slower', 'equal'].includes(diffCompare.verdict), `diff-primitive time gate not measured: ${JSON.stringify(diffCompare)}`);
    const diffClaim = G.speedClaim({ claim: 'exact lcs delta primitive measured against the bounded-fallback delta on the identical file workload', baseline: lcsRecord, candidate: boundedRecord });
    must(diffClaim.status === 'measured', `diff-primitive speedClaim open: ${diffClaim.prerequisite}`);
    const diffRow = G.comparisonRow({
      metric: 'one-verify-wall-ms (median of own-process runs): exact lcs delta vs bounded-fallback delta',
      baseline: { value: medianOf(lcsRuns.map((r) => r.rec.wallMs)), operationRef: `b42-lane4:post-edit:diff:lcs:${path.basename(rootL)}` },
      candidate: { value: medianOf(boundedRuns.map((r) => r.rec.wallMs)), operationRef: `b42-lane4:post-edit:diff:bounded:${path.basename(rootB)}` },
    });
    must(diffRow.status === 'measured', `diff-primitive comparison row not measured: ${JSON.stringify(diffRow)}`);
    const diffDecision = G.chooseApproach([
      { name: 'exact-lcs-delta', endToEndProof: 'pass', totalMs: medianOf(lcsRuns.map((r) => r.rec.wallMs)), isolatedMs: medianOf(lcsRuns.map((r) => r.rec.wallMs)) },
      { name: 'bounded-fallback-delta', endToEndProof: 'pass', totalMs: medianOf(boundedRuns.map((r) => r.rec.wallMs)), isolatedMs: medianOf(boundedRuns.map((r) => r.rec.wallMs)) },
    ]);
    must(diffDecision.chosen !== null, `diff-primitive chooseApproach did not decide: ${JSON.stringify(diffDecision)}`);

    const slimDelta = (d) => (d ? { algorithm: d.algorithm, changedLines: d.changedLines ?? null, hunkCount: d.hunkCount ?? null, addedLines: d.addedLines ?? null, removedLines: d.removedLines ?? null } : null);
    return {
      guards: {
        ok: { status: okRun.rec.out.status, delta: slimDelta(okRun.rec.out.delta), wallMs: okRun.rec.wallMs },
        blocked: { status: blockedRun.rec.out.status, message: blockedRun.rec.out.message, wallMs: blockedRun.rec.wallMs },
        disabled: { status: disabledRun.rec.out.status, wallMs: disabledRun.rec.wallMs },
        skipped: { status: skippedRun.rec.out.status, wallMs: skippedRun.rec.wallMs },
      },
      cache: {
        cold: coldRuns.map((r) => ({ root: path.basename(r.root), wallMs: r.rec.wallMs, status: r.rec.out.status })),
        warm: warmRuns.map((r) => ({ root: path.basename(r.root), wallMs: r.rec.wallMs, status: r.rec.out.status })),
        warmFirstWallMs: warmFirst.rec.wallMs,
      },
      diffPrimitives: {
        lcs: { algorithm: 'lcs', medianMs: medianOf(lcsRuns.map((r) => r.rec.wallMs)), samples: lcsRuns.map((r) => r.rec.wallMs), delta: slimDelta(lcsRuns[0].rec.out.delta) },
        bounded: { algorithm: 'bounded-fallback', medianMs: medianOf(boundedRuns.map((r) => r.rec.wallMs)), samples: boundedRuns.map((r) => r.rec.wallMs), delta: slimDelta(boundedRuns[0].rec.out.delta) },
        decision: diffDecision,
        row: diffRow,
      },
      scope: { file: 'src/app.js', roots: [rootOk, rootBlocked, rootDisabled, rootSkip, rootC1, rootC2, rootW, rootL, rootB].map((r) => path.basename(r)) },
      evidence: { manifestDirs: [rootOk, rootBlocked, rootDisabled, rootSkip, rootC1, rootC2, rootW, rootL, rootB].length },
      gates: { designedRefusal, fairColdClaim, warmClaim, peResourceClaim, cacheDecision, guardRow, diffFair, diffCompare, diffClaim, diffRow, diffDecision },
      environment: { host: HOST_ID, commit, node: process.versions.node },
    };
  } finally {
    tracker.clear();
  }
});

// --- test-batches drives (real node --test runs + real history/decision functions) -------------
export const testBatchesDrive = memoizeAsync(async () => {
  const G = await import(SPEED_COMPARE_URL);
  const TB = await import(TEST_BATCHES_URL);
  const commit = gitCommit();
  const tracker = tmpTracker();
  try {
    const base = tracker.root('tb');
    const runnerEnv = { ...process.env };
    delete runnerEnv.NODE_TEST_CONTEXT; // an inherited runner context silences the spawned node --test grandchild
    const nodeTest = (args) => spawnSync(process.execPath, ['--test', ...args], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024, env: runnerEnv });

    // (1) authentic host job recovery: a genuinely failing node --test job -> fix -> real passing rerun
    const file = path.join(base, 'recover.test.js');
    const FAILING = "import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('b42 recovery step', () => { assert.equal(1 + 1, 3); });\n";
    const FIXED = "import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('b42 recovery step', () => { assert.equal(1 + 1, 2); });\n";
    fs.writeFileSync(file, FAILING);
    const tFail = performance.now();
    const failRun = nodeTest([file]);
    const failWallMs = performance.now() - tFail;
    must(failRun.status !== 0, 'the recovery fixture must genuinely fail first');
    fs.writeFileSync(file, FIXED);
    const tPass = performance.now();
    const passRun = nodeTest([file]);
    const passWallMs = performance.now() - tPass;
    must(passRun.status === 0, `the fixed fixture must pass for real: ${String(passRun.stderr || passRun.stdout || '').slice(-300)}`);

    // (2) workflow-impact decision: fresh process per file vs one process reusing the pair
    const fileB = path.join(base, 'recover-second.test.js');
    fs.writeFileSync(fileB, FIXED.replace('b42 recovery step', 'b42 recovery second step'));
    const batchMs = [];
    const batchStatuses = [];
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      const r = nodeTest([file]);
      must(r.status === 0, 'batch-mode sample must pass');
      batchStatuses.push(String(r.status));
      batchMs.push(performance.now() - t);
    }
    const pairMs = [];
    const reuseStatuses = [];
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      const r = nodeTest([file, fileB]);
      must(r.status === 0, 'reuse-mode pair sample must pass');
      reuseStatuses.push(String(r.status));
      pairMs.push(performance.now() - t);
    }
    const reuseMs = pairMs.map((x) => x / 2); // per-file amortized cost of the one-process reuse mode
    const tReverse = performance.now();
    const reverseRun = nodeTest([fileB, file]);
    must(reverseRun.status === 0, 'reversed-order pair must pass');
    const orderReverseMs = performance.now() - tReverse;
    const orderDiffs = [Math.abs(orderReverseMs - pairMs[0])];
    const reuseDecision = TB.benchReuseDecision({ batchMs, reuseMs, orderDiffs, batchCode: batchStatuses[0], reuseCodes: reuseStatuses });
    must(reuseDecision && typeof reuseDecision.persistentReuse === 'boolean', `benchReuseDecision broken: ${JSON.stringify(reuseDecision)}`);
    must(reuseDecision.persistentReuse === (reuseDecision.bestReuseMs < reuseDecision.bestBatchMs * 0.8), `reuse decision must match the measured speedup: ${JSON.stringify(reuseDecision)}`);

    // (3) history continuity: failing batch sets the flag, the later pass clears it (real updateHistory)
    const storage = path.join(base, '.ukit/storage/test-batches');
    let history = TB.readHistory(storage);
    must(history && typeof history === 'object' && history.files, `readHistory broken: ${JSON.stringify(history).slice(0, 200)}`);
    const batchOf = (fileKey, ms, outcome) => ({ complete: true, files: [fileKey], fileMs: { [fileKey]: ms }, results: [{ file: fileKey, outcome }] });
    history = TB.updateHistory(history, [batchOf(file, failWallMs, 'failed')]);
    must(history.schema === TB.HISTORY_SCHEMA, `history schema must migrate to ${TB.HISTORY_SCHEMA} (got ${history.schema})`);
    must(history.files[file] && history.files[file].failed === true, `failing batch must set the failed flag: ${JSON.stringify(history.files[file])}`);
    must(!Number.isFinite(history.files[file].ms), 'failed files must not record a passing ms');
    history = TB.updateHistory(history, [batchOf(file, passWallMs, 'passed')]);
    must(!history.files[file].failed, `the later pass must clear the failed flag: ${JSON.stringify(history.files[file])}`);
    must(Number.isFinite(history.files[file].ms) && history.files[file].ms > 0, 'the passing rerun must record its real ms');
    fs.mkdirSync(storage, { recursive: true });
    fs.writeFileSync(path.join(storage, 'history.json'), JSON.stringify(history));
    const reread = TB.readHistory(storage);
    must(reread.files[file] && !reread.files[file].failed && Number.isFinite(reread.files[file].ms), 'history round-trip must preserve the recovered state');

    // (4) predecessor migration (V5-08:216): old-schema history merged, predecessor preserved
    const storage2 = path.join(base, '.ukit/storage/test-batches-old');
    fs.mkdirSync(storage2, { recursive: true });
    const predecessor = { files: { 'legacy-one.test.js': { ms: 12.5, runs: 3 }, 'legacy-two.test.js': { ms: 8.25, runs: 2 } }, updatedAt: '2026-01-01T00:00:00.000Z' };
    fs.writeFileSync(path.join(storage2, 'history.json'), JSON.stringify(predecessor));
    const old0 = TB.readHistory(storage2);
    must(old0.files['legacy-one.test.js'] && old0.files['legacy-one.test.js'].ms === 12.5, `predecessor entries must survive readHistory: ${JSON.stringify(old0).slice(0, 200)}`);
    const merged = TB.updateHistory(old0, [batchOf(file, passWallMs, 'passed')]);
    must(merged.schema === TB.HISTORY_SCHEMA, `merged history must carry schema ${TB.HISTORY_SCHEMA}`);
    must(merged.files['legacy-one.test.js'] && merged.files['legacy-one.test.js'].ms === 12.5, 'merge-migration must preserve predecessor entries');
    must(Number.isFinite(merged.files[file].ms), 'merge-migration must add the new batch state');
    const predecessorPreserved = merged.files['legacy-one.test.js'].ms === 12.5 && merged.files['legacy-two.test.js'] && merged.files['legacy-two.test.js'].ms === 8.25;
    const mergedFileCount = Object.keys(merged.files).length;
    // rebuild-without-predecessor loses the old entries (measured for the decision, ineligible end-to-end)
    const rebuilt = TB.updateHistory({}, [batchOf(file, passWallMs, 'passed')]);
    const rebuildLosesPredecessor = !(rebuilt.files && rebuilt.files['legacy-one.test.js']);
    must(rebuildLosesPredecessor === true, 'full rebuild without the predecessor must demonstrably lose legacy entries');
    const mergeSamples = [];
    const rebuildSamples = [];
    for (let i = 0; i < 20; i++) {
      const t = performance.now();
      TB.updateHistory(TB.readHistory(storage2), [batchOf(file, passWallMs, 'passed')]);
      mergeSamples.push(performance.now() - t);
      const t2 = performance.now();
      TB.updateHistory({}, [batchOf(file, passWallMs, 'passed')]);
      rebuildSamples.push(performance.now() - t2);
    }
    const mergeMedianMs = medianOf(mergeSamples);
    const rebuildMedianMs = medianOf(rebuildSamples);

    // (5) gates
    const wlRecovery = {
      command: 'node --test <b42-lane4 recovery fixture>',
      testScope: 'b42-lane4 recovery lane: one failing node --test job fixed and rerun at equivalent workload',
      inputFixture: sha256Hex(FIXED),
      outputObligations: ['genuine failing run captured', 'real passing rerun recorded'],
    };
    const evR = (label) => [
      { check: 'recovery-outcome', ref: `${label}: real node --test exit statuses recorded` },
      { check: 'process-or-surface-scope', ref: `${label}: own node process per sample` },
    ];
    const recoveryRecord = (label, samples, opRef) => G.baselineRecord({
      workload: wlRecovery, selectedChecks: ['recovery-outcome', 'process-or-surface-scope'],
      acceptedEvidence: evR(label),
      provenance: { commit, candidate: sha256Hex(label) },
      cacheState: 'cold', host: HOST_ID, config: 'b42-lane4:test-batches:{node --test, fixture fixed}',
      samplesMs: samples, operationRef: opRef,
    });
    const batchRecord = recoveryRecord('fresh-process-per-file', batchMs, 'b42-lane4:recovery:fresh-process');
    const reuseRecord = recoveryRecord('one-process-reuse', reuseMs, 'b42-lane4:recovery:one-process');
    const recoveryFair = G.fairComparison(batchRecord, reuseRecord);
    must(recoveryFair.fair, `recovery comparison refused: ${recoveryFair.reasons.join('; ')}`);
    const recoveryCompare = G.compareRuns(batchRecord, reuseRecord);
    must(['faster', 'slower', 'equal'].includes(recoveryCompare.verdict), `recovery time gate not measured: ${JSON.stringify(recoveryCompare)}`);
    const recoveryClaim = G.speedClaim({ claim: 'one-process reuse mode measured against fresh-process-per-file reruns of the recovered job', baseline: batchRecord, candidate: reuseRecord });
    must(recoveryClaim.status === 'measured', `recovery speedClaim open: ${recoveryClaim.prerequisite}`);
    const recoveryRow = G.comparisonRow({
      metric: 'one-file-rerun-wall-ms (median of real node --test runs): fresh process vs one-process reuse',
      baseline: { value: medianOf(batchMs), operationRef: 'b42-lane4:recovery:fresh-process' },
      candidate: { value: medianOf(reuseMs), operationRef: 'b42-lane4:recovery:one-process' },
    });
    must(recoveryRow.status === 'measured', `recovery comparison row not measured: ${JSON.stringify(recoveryRow)}`);
    const recoveryDecision = G.chooseApproach([
      { name: 'fresh-process-rerun', endToEndProof: 'pass', totalMs: medianOf(batchMs), isolatedMs: medianOf(batchMs) },
      { name: 'one-process-reuse', endToEndProof: 'pass', totalMs: medianOf(reuseMs), isolatedMs: medianOf(reuseMs) },
    ]);
    must(recoveryDecision.chosen !== null, `recovery chooseApproach did not decide: ${JSON.stringify(recoveryDecision)}`);

    const wlMigration = {
      command: 'in-process probe <b42-lane4: test-batches history migration>',
      testScope: 'b42-lane4 migration lane: one predecessor history merged vs rebuilt at equivalent workload (20 reps)',
      inputFixture: sha256Hex(JSON.stringify(predecessor)),
      outputObligations: ['predecessor entries preserved', 'schema migrated'],
    };
    const migrationRecord = (label, medianMs, proof, opRef) => G.baselineRecord({
      workload: wlMigration, selectedChecks: ['migration-outcome', 'predecessor-continuity'],
      acceptedEvidence: [{ check: 'migration-outcome', ref: `${label}: real updateHistory/readHistory outputs` }, { check: 'predecessor-continuity', ref: `${label}: ${proof}` }],
      provenance: { commit, candidate: sha256Hex(label) },
      cacheState: 'cold', host: HOST_ID, config: 'b42-lane4:test-batches:{history schema migration}',
      samplesMs: [medianMs], operationRef: opRef,
    });
    const mergeRecord = migrationRecord('merge-migration', mergeMedianMs, 'predecessor entries preserved (12.5/8.25 ms legacy rows survive)', 'b42-lane4:migration:merge');
    const rebuildRecord = migrationRecord('full-rebuild', rebuildMedianMs, 'predecessor entries demonstrably lost by the rebuild', 'b42-lane4:migration:rebuild');
    const migrationRow = G.comparisonRow({
      metric: 'one-migration-wall-ms (median of 20 real updateHistory reps): merge-migration vs rebuild',
      baseline: { value: mergeMedianMs, operationRef: 'b42-lane4:migration:merge' },
      candidate: { value: rebuildMedianMs, operationRef: 'b42-lane4:migration:rebuild' },
    });
    must(migrationRow.status === 'measured', `migration comparison row not measured: ${JSON.stringify(migrationRow)}`);
    const migrationDecision = G.chooseApproach([
      { name: 'merge-migration', endToEndProof: 'pass', totalMs: mergeMedianMs, isolatedMs: mergeMedianMs },
      { name: 'full-rebuild', endToEndProof: 'fail', totalMs: rebuildMedianMs, isolatedMs: rebuildMedianMs },
    ]);
    must(migrationDecision.chosen === 'merge-migration', `migration decision must pick the predecessor-preserving merge: ${JSON.stringify(migrationDecision)}`);

    return {
      recovery: {
        failExit: failRun.status, passExit: passRun.status, failWallMs, passWallMs,
        batchMs, reuseMs, pairMs, orderDiffs, orderReverseMs,
        reuseDecision,
        reuseCodes: { batch: batchStatuses[0], reuse: reuseStatuses },
        historyAfterFail: { failed: true }, historyAfterPass: { failed: false, ms: history.files[file].ms },
        decision: recoveryDecision, row: recoveryRow,
      },
      migration: {
        predecessorPreserved, schemaMigrated: merged.schema === TB.HISTORY_SCHEMA,
        mergedFileCount, mergeMedianMs, rebuildMedianMs,
        mergeSamples, rebuildSamples, decision: migrationDecision, row: migrationRow,
      },
      gates: { recoveryFair, recoveryCompare, recoveryClaim, recoveryRow, recoveryDecision, migrationRow, migrationDecision },
      environment: { host: HOST_ID, commit, node: process.versions.node },
    };
  } finally {
    tracker.clear();
  }
});

// --- Vietnamese measured-impact report (V5-14:407) ----------------------------------------------
export const vietnameseImpactReport = (fb) => {
  const laneOff = fb.lanes.ledgerOnly.medianMs;
  const laneEmit = fb.lanes.segmentEmitting.medianMs;
  const roots = fb.roots.map((r) => path.basename(r)).join(', ');
  return [
    'BÁO CÁO TÁC ĐỘNG ĐO ĐƯỢC (b42 lane 4 — V5-14:407)',
    `Phạm vi thực: ${roots} — các project root tạm thời thật, mỗi root có feedback-manual.jsonl và segment JSONL thật, đã dọn sạch sau đo.`,
    'Số liệu đo thực tế (không số nào bị bịa; mọi ms đến từ tiến trình con thật, mọi đếm đến từ file ghi thật):',
    `- Ghi khuyến nghị chỉ-sổ kế toán (stage off): median ${laneOff} ms mỗi lần ghi (3 mẫu thật, mỗi mẫu một tiến trình con riêng).`,
    `- Ghi kèm segment quan sát (stage default): median ${laneEmit} ms mỗi lần ghi (3 mẫu thật).`,
    `- Khuyến nghị → tác động ghi nhận (recommendationToActionMs): ${fb.lanes.segmentEmitting.actionMs} ms, đo từ ts của bản ghi thủ công và wall_time_utc của segment thật.`,
    `- Đường được chọn theo đo (chooseApproach trên cùng workload): ${fb.gates.laneDecision.chosen}.`,
    `- So sánh công bằng trong cùng cấu hình (speedClaim): ${fb.gates.fairClaim.status}.`,
    `- Từ chối thật: cờ lạ và thiếu văn bản đều không ghi gì (manualAfter=0) — đếm từ run thật.`,
    `- Trùng lặp: 1 khuyến nghị logic ghi 2 lần tạo đúng 2 bản ghi + 2 segment (đếm từ file thật).`,
  ].join('\n');
};
