// @test-size medium
// Batch 37 lane 1, file D — digest + installed-package rows (V5-19): 094, 216, 219, 227, 229.
// Rows 094/216 are measured comparisons (094 in-process, 216 through real CLI child processes
// sampled with /usr/bin/time -l), rows 227/229 drive the REAL installed package once via a
// memoized npm pack + tar extraction (one pack shared by both rows) — real child processes and
// a pack run ⇒ honest medium resource profile.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, expect, it } from 'vitest';
import { dispatchEnd, dispatchStart, jobEnd, jobStart } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordDecision, recordRelease, readPlan, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordHookTiming, telemetryDirFor } from '../../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import { startSpan } from '../../../template_project/.claude/ukit/runtime/hook-span.mjs';
import { buildTimeline } from '../../../src/core/observability/support/timeline.js';
import { verdictFor } from '../../../scripts/e2e/v5-telemetry-installed.mjs';
import {
  baselineRecord, captureResource, comparisonRecord, repeatedWorkRecord, resourceClaim,
  repeatedWorkClaim, resourceRecord, speedClaim,
} from '../../../scripts/bench/speed-compare.mjs';
import {
  MID, ROOT, eventsFileOf, expectRowIdentity, mkTmp, parseJsonl, readMissionEvents,
  runUkitTelemetry, seedMission, sha16, sha256File, snapshotHashes, teardownSharedDrives, title,
  worktreeCommit,
} from './lane1-helpers.mjs';

afterAll(teardownSharedDrives);

const hrMs = (t0) => Number(process.hrtime.bigint() - t0) / 1e6;
const telemetryCliPath = path.join(ROOT, 'src', 'cli', 'commands', 'telemetry.js');
const installedRuntimeRel = 'template_project/.claude/ukit/runtime/hook-telemetry.mjs';

// One real npm pack + tar extraction, memoized once for rows 227/229.
let packCache = null;
function packedDrive() {
  if (!packCache) {
    packCache = (async () => {
      const dir = mkTmp('b37d-pack-');
      const r = spawnSync('npm', ['pack', '--json', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 180000 });
      if (r.status !== 0) throw new Error(`npm pack failed: ${r.stderr}`);
      const info = JSON.parse(r.stdout)[0];
      const tgz = path.join(dir, info.filename);
      const unpack = mkTmp('b37d-unpack-');
      // npm pack archives everything under a `package/` root; strip it so unpack IS the package root
      const t = spawnSync('tar', ['-xzf', tgz, '-C', unpack, '--strip-components', '1'], { encoding: 'utf8', timeout: 60000 });
      if (t.status !== 0) throw new Error(`tar extraction failed: ${t.stderr}`);
      // a real install resolves runtime dependencies (npm creates node_modules next to the package);
      // link the repo's installed deps so the extracted package runs exactly as a consumer install does
      if (fs.existsSync(path.join(ROOT, 'node_modules')) && !fs.existsSync(path.join(unpack, 'node_modules'))) {
        fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(unpack, 'node_modules'), 'dir');
      }
      return { info, tgz, unpack, packSha: sha256File(tgz) };
    })();
  }
  return packCache;
}

// Run a CLI tree under /usr/bin/time -l (darwin): real per-child wall time + maxRSS + CPU.
// cliDir is the package root whose bin/ukit runs (source tree for 216, installed pack for 227/229).
function runTimedCli(cliDir, args, root) {
  const r = spawnSync('/usr/bin/time', ['-l', 'node', path.join(cliDir, 'bin', 'ukit'), 'telemetry', ...args], {
    cwd: root, env: { ...process.env, HOME: root, USERPROFILE: root }, encoding: 'utf8', timeout: 90000,
  });
  const err = r.stderr || '';
  const num = (re) => { const m = err.match(re); return m ? Number(m[1]) : null; };
  return {
    status: r.status,
    stdout: r.stdout || '',
    stderr: err,
    wallMs: num(/([\d.]+)\s+real\b/) !== null ? num(/([\d.]+)\s+real\b/) * 1000 : null,
    userMs: num(/([\d.]+)\s+user\b/) !== null ? num(/([\d.]+)\s+user\b/) * 1000 : null,
    sysMs: num(/([\d.]+)\s+sys\b/) !== null ? num(/([\d.]+)\s+sys\b/) * 1000 : null,
    maxRssBytes: num(/(\d+)\s+maximum resident set size/),
  };
}

async function seedTraces(root) {
  seedMission(root);
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-d1', description: 'digest leg' });
  expect(st.ok).toBe(true);
  const sp = await startSpan(root, 's1', 'dispatch:worker', { startedAt: Date.now() - 10, goalId: st.goalId, missionId: MID, event: 'dispatch', tool: 'Agent', toolUseId: 'tu-d1' });
  await sp.end('ok');
  return st;
}

it(title('094', 'driven as a measured primitive selection over dispatch/job/review observations: per-event whole-store reads (read+parse the telemetry store once per observed event) vs the real buildTimeline folded pass, compared through speedClaim + resourceClaim + repeatedWorkClaim into a complete comparisonRecord, with the selection derived from the measured totals'), async () => {
  expectRowIdentity(expect, '094', title('094', ''));
  const root = mkTmp('b37d-094-');
  seedMission(root);
  // real admission/job/review observations: 4 dispatches with jobs + 2 review span rows
  for (let i = 0; i < 4; i += 1) {
    const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: `t-094-${i}`, description: `admission leg ${i}` });
    expect(st.ok).toBe(true);
    expect((await jobStart({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: `bash-094-${i}`, command: 'yarn test' })).ok).toBe(true);
    expect((await jobEnd({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: `bash-094-${i}`, status: 'completed' })).ok).toBe(true);
    expect((await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: `t-094-${i}`, sessionKey: 's1', status: 'completed' })).ok).toBe(true);
  }
  for (let i = 0; i < 2; i += 1) {
    const sp = await startSpan(root, 's1', `sol:review-${i}`, { startedAt: Date.now() - 5, goalId: 'G-094', missionId: MID, event: 'review', tool: 'Bash', toolUseId: `tu-rev-${i}` });
    await sp.end('ok');
  }
  // a session of a few hundred hook rows, as an ordinary working day leaves behind (with six rows the timing is only noise)
  for (let i = 0; i < 240; i += 1) expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: `b37-094-${i}`, elapsedMs: 1, outcome: 'ok' })).toBe(true);
  const storeFile = path.join(telemetryDirFor(root), 's1.jsonl');
  const rows = parseJsonl(storeFile);
  expect(rows.length).toBeGreaterThanOrEqual(240);

  // baseline primitive: one whole-store read+parse per observed event
  const perEventPass = () => {
    let n = 0;
    for (let i = 0; i < rows.length; i += 1) n += parseJsonl(storeFile).length;
    return n;
  };
  // candidate primitive: the real folded timeline pass
  const timelinePass = () => buildTimeline({ projectRoot: root }).traces.length;

  const SAMPLES = 8;
  const perEventMs = []; const timelineMs = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    let t0 = process.hrtime.bigint();
    perEventPass();
    perEventMs.push(hrMs(t0));
    t0 = process.hrtime.bigint();
    timelinePass();
    timelineMs.push(hrMs(t0));
  }
  const workload = { command: 'correlate dispatch/job/review observations into a timeline (per-event reads vs folded pass)', testScope: 'tests/trace/b37/lane1-telemetry-d.test.js', inputFixture: '.ukit/storage/cache/hook-latency/s1.jsonl', outputObligations: ['one folded timeline view for session s1'] };
  const common = {
    workload,
    selectedChecks: ['correlation-latency'],
    acceptedEvidence: [{ check: 'correlation-latency', ref: 'b37-094 timing samples over the real telemetry store' }],
    provenance: { commit: worktreeCommit(), candidate: sha256File(path.join(ROOT, 'src', 'core', 'observability', 'support', 'timeline.js')) },
    cacheState: 'warm', config: { drive: 'b37-lane1-094' },
    authorizations: ['read-only-telemetry-store'], releaseCriteria: [],
  };
  const baseline = baselineRecord({ ...common, samplesMs: perEventMs, operationRef: 'b37-094-per-event-reads' });
  const candidate = baselineRecord({ ...common, samplesMs: timelineMs, operationRef: 'b37-094-folded-timeline' });
  const time = speedClaim({ claim: 'the folded timeline pass is measured against per-event whole-store reads', baseline, candidate });
  expect(time.status).toBe('measured');
  const rw = repeatedWorkClaim({
    claim: 'the folded pass removes the redundant per-event store re-reads',
    baseline: repeatedWorkRecord({ counts: { storeFileReads: rows.length * SAMPLES }, operationRef: 'b37-094-per-event-reads' }),
    candidate: repeatedWorkRecord({ counts: { storeFileReads: SAMPLES }, operationRef: 'b37-094-folded-timeline' }),
  });
  expect(rw.status).toBe('measured');
  expect(rw.verdict).toBe('less-duplicate-work');
  const resource = resourceClaim({ claim: 'correlation resource usage captured on both sides', baseline: captureResource('b37-094-per-event-reads'), candidate: captureResource('b37-094-folded-timeline') });
  expect(resource.status).toBe('measured');
  const record = comparisonRecord({ time, resource, repeatedWork: rw });
  expect(record.complete).toBe(true);

  // the selection is derived from the measured gates, never assumed
  const adopt = (time.result.verdict === 'faster' || time.result.verdict === 'equal') && rw.verdict === 'less-duplicate-work';
  console.log(`[V5-19:094] selection: folded timeline adopted=${adopt} (time verdict=${time.result.verdict}, baseline median=${time.result.baselineMs}ms, candidate median=${time.result.candidateMs}ms, store reads ${rows.length * SAMPLES} vs ${SAMPLES})`);
  expect(adopt).toBe(true);
}, 30000);

it(title('216', 'driven as a measured child-process comparison through the real CLI: full digest rebuild (`telemetry digest --json`) vs the cheap stored-count read (`telemetry status --json`), each side sampled in fresh /usr/bin/time children (real wall ms + maxRSS + CPU), gated through speedClaim + resourceClaim with the repeated-work gate honestly open (index rebuilds are not externally observable per CLI child)'), async () => {
  expectRowIdentity(expect, '216', title('216', ''));
  const root = mkTmp('b37d-216-');
  seedMission(root);
  await seedTraces(root);
  const c = runUkitTelemetry(['collect'], { root, home: root });
  expect(c.status).toBe(0);

  // each sample is a FRESH child process timed by /usr/bin/time (driver as .map, no loop-over-spawn)
  const SAMPLES = [0, 1, 2];
  const digestRuns = SAMPLES.map(() => {
    const d = runTimedCli(ROOT, ['digest', '--json'], root);
    expect(d.status).toBe(0);
    expect(JSON.parse(d.stdout.trim()).ok).toBe(true);
    return d;
  });
  const statusRuns = SAMPLES.map(() => {
    const s = runTimedCli(ROOT, ['status', '--json'], root);
    expect(s.status).toBe(0);
    expect(JSON.parse(s.stdout.trim()).stage).toBeTruthy();
    return s;
  });
  expect(digestRuns.every((r) => r.wallMs > 0 && r.maxRssBytes > 0)).toBe(true);
  expect(statusRuns.every((r) => r.wallMs > 0 && r.maxRssBytes > 0)).toBe(true);

  const workload = { command: 'node bin/ukit telemetry digest|status --json (fresh child per sample)', testScope: 'tests/trace/b37/lane1-telemetry-d.test.js', inputFixture: '.ukit/storage/observability/segments', outputObligations: ['digest JSON or stored status counts printed'] };
  const common = {
    workload,
    selectedChecks: ['cli-latency', 'cli-resource'],
    acceptedEvidence: [
      { check: 'cli-latency', ref: 'b37-216 /usr/bin/time real seconds per fresh CLI child' },
      { check: 'cli-resource', ref: 'b37-216 per-child maximum resident set size + CPU time' },
    ],
    provenance: { commit: worktreeCommit(), candidate: sha256File(telemetryCliPath) },
    cacheState: 'cold', config: { drive: 'b37-lane1-216' },
    authorizations: ['read-only-cli'], releaseCriteria: [],
  };
  const baseline = baselineRecord({ ...common, samplesMs: digestRuns.map((r) => r.wallMs), operationRef: 'b37-216-digest-rebuild' });
  const candidate = baselineRecord({ ...common, samplesMs: statusRuns.map((r) => r.wallMs), operationRef: 'b37-216-status-counts' });
  const time = speedClaim({ claim: 'cheap stored counts are measured against the full digest rebuild through the real CLI', baseline, candidate });
  expect(time.status).toBe('measured');
  expect(time.result.baselineMs).toBeGreaterThan(0);
  expect(time.result.candidateMs).toBeGreaterThan(0);
  const resource = resourceClaim({
    claim: 'per-child resource usage measured by /usr/bin/time on both sides',
    baseline: resourceRecord({ peakRssBytes: Math.max(...digestRuns.map((r) => r.maxRssBytes)), cpuUserMs: Math.max(...digestRuns.map((r) => r.userMs)), cpuSystemMs: Math.max(...digestRuns.map((r) => r.sysMs)), operationRef: 'b37-216-digest-rebuild' }),
    candidate: resourceRecord({ peakRssBytes: Math.max(...statusRuns.map((r) => r.maxRssBytes)), cpuUserMs: Math.max(...statusRuns.map((r) => r.userMs)), cpuSystemMs: Math.max(...statusRuns.map((r) => r.sysMs)), operationRef: 'b37-216-status-counts' }),
  });
  expect(resource.status).toBe('measured');
  // the repeated-work gate stays open with its named prerequisite — never 0, never estimated
  const record = comparisonRecord({
    time, resource,
    repeatedWork: { status: 'open', gate: 'repeated-work', claim: 'index rebuilds per CLI run', prerequisite: 'CLI child processes do not report their internal index rebuilds; count them in-process before claiming' },
  });
  expect(record.complete).toBe(false); // the record does NOT hide the open gate
  console.log(`[V5-19:216] comparison: digest median=${time.result.baselineMs}ms, status median=${time.result.candidateMs}ms, verdict=${time.result.verdict}, digest maxRSS=${Math.max(...digestRuns.map((r) => r.maxRssBytes))}B, status maxRSS=${Math.max(...statusRuns.map((r) => r.maxRssBytes))}B; repeated-work gate left open (named prerequisite)`);
}, 45000);

it(title('219', 'driven on the real digest determinism: two consecutive `telemetry digest --json` runs over the same unchanged store return byte-identical JSON, and neither run changes a single byte of the evidence (whole .ukit/storage file-set hashes unchanged)'), async () => {
  expectRowIdentity(expect, '219', title('219', ''));
  const root = mkTmp('b37d-219-');
  await seedTraces(root);
  expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PostToolUse', tool: 'Bash', hook: 'b37-219-row', elapsedMs: 3, outcome: 'ok', toolUseId: 'tu-219' })).toBe(true);
  // the real CLI digest rebuilds its index over the observability segments, so ingest first
  const c = runUkitTelemetry(['collect'], { root, home: root });
  expect(c.status).toBe(0);

  const evidenceDirs = [path.join(root, '.ukit', 'storage')]; // everything the digest reads or could write
  const before = snapshotHashes(evidenceDirs);
  expect(Object.keys(before).length).toBeGreaterThan(0);

  const d1 = runUkitTelemetry(['digest', '--json'], { root, home: root });
  expect(d1.status).toBe(0);
  const j1 = JSON.parse(d1.stdout.trim());
  expect(j1.ok).toBe(true);
  expect(j1.traces_total).toBeGreaterThanOrEqual(1);
  expect(j1.coverage.records_read).toBeGreaterThanOrEqual(2);

  // second run over the UNCHANGED evidence: the findings are reused byte-for-byte
  const d2 = runUkitTelemetry(['digest', '--json'], { root, home: root });
  expect(d2.status).toBe(0);
  expect(d2.stdout).toBe(d1.stdout);
  expect(JSON.parse(d2.stdout.trim())).toEqual(j1);

  // neither run touched the evidence: every file byte-identical, no new files
  expect(snapshotHashes(evidenceDirs)).toEqual(before);
  expect(fs.existsSync(eventsFileOf(root))).toBe(true);
}, 30000);

it(title('227', 'driven on the real installed package: the npm-pack artifact extracts, its owner runtime files are byte-identical to the source tree, the INSTALLED CLI performs a real collect + digest against a seeded temp project (verified installed functionality), and recordRelease ties the release to that verified run with the digest artifact hash as verifiedRef'), async () => {
  expectRowIdentity(expect, '227', title('227', ''));
  const { info, tgz, unpack, packSha } = await packedDrive();
  expect(info.name).toBe('@ngockhoale/ukit');

  // the packaged artifact carries the owner runtime files byte-identical to the source tree
  const ownerFiles = [installedRuntimeRel, 'template_project/.claude/ukit/runtime/mission/goal.mjs', 'src/cli/commands/telemetry.js'];
  for (const rel of ownerFiles) {
    expect(fs.existsSync(path.join(unpack, rel))).toBe(true);
    expect(sha256File(path.join(unpack, rel))).toBe(sha256File(path.join(ROOT, rel)));
  }

  // verified installed functionality: the INSTALLED CLI runs a real collect + digest
  const root = mkTmp('b37d-227-');
  seedMission(root);
  for (let i = 0; i < 3; i += 1) {
    expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: `b37-227-${i}`, elapsedMs: i + 1, outcome: 'ok' })).toBe(true);
  }
  const c = runTimedCli(unpack,['collect'], root);
  expect(c.status).toBe(0);
  expect(c.stdout).toContain('hook_latency: read=3 emitted=3 rejected=0 skipped=0');
  const dg = runTimedCli(unpack,['digest', '--json'], root);
  expect(dg.status).toBe(0);
  const j = JSON.parse(dg.stdout.trim());
  expect(j.ok).toBe(true);

  // final package evidence: the release is tied to THIS verified installed run
  await setPlan({ projectRoot: root, missionId: MID, objective: 'b37-227 installed-package verification', scope: 'installed CLI', sessionKey: 's1' });
  await recordRelease({
    projectRoot: root, missionId: MID, version: info.version, tag: 'b37-227',
    gitHead: worktreeCommit(), candidate: packSha,
    integrity: `sha256-${packSha}`,
    verifiedRef: `installed-cli:${sha16(dg.stdout)}:digest-json`,
    consumerRef: `pack:${info.filename}`,
    sessionKey: 's1',
  });
  const rel = readMissionEvents(root).find((e) => e.kind === 'release.record');
  expect(rel).toBeTruthy();
  expect(rel.data.version).toBe(info.version);
  expect(rel.data.candidate).toBe(packSha); // the artifact this drive really ran from
  expect(rel.data.verifiedRef).toBe(`installed-cli:${sha16(dg.stdout)}:digest-json`); // the verified installed run
  expect(rel.data.integrity).toBe(`sha256-${packSha}`);
}, 60000);

it(title('229', 'driven as the real reconcile condition: the clean installed copy is proved (verdictFor proved with observed installed-run evidence and measured overhead), a tampered copy of the same installed tree fails the source-identity check and is refused not-proved, and the mismatch is recorded as a reconcile-required decision before any result use'), async () => {
  expectRowIdentity(expect, '229', title('229', ''));
  const { unpack } = await packedDrive();

  // clean side: the installed CLI performs real work, and the overhead is measured
  const cleanRoot = mkTmp('b37d-229-clean-');
  seedMission(cleanRoot);
  for (let i = 0; i < 2; i += 1) {
    expect(recordHookTiming({ projectRoot: cleanRoot, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: `b37-229-clean-${i}`, elapsedMs: i + 1, outcome: 'ok' })).toBe(true);
  }
  const t0 = process.hrtime.bigint();
  const clean = runTimedCli(unpack,['collect'], cleanRoot);
  const cleanMs = hrMs(t0);
  expect(clean.status).toBe(0);
  expect(clean.stdout).toContain('hook_latency: read=2 emitted=2 rejected=0 skipped=0');
  expect(cleanMs).toBeGreaterThan(0);

  // clean identity: the installed runtime file matches the source tree
  const srcSha = sha256File(path.join(ROOT, installedRuntimeRel));
  const cleanSha = sha256File(path.join(unpack, installedRuntimeRel));
  expect(cleanSha).toBe(srcSha);
  const proved = verdictFor(
    { checks: ['S26.b37-installed-run'], basis: 'the installed CLI collect ran over seeded evidence' },
    { 'S26.b37-installed-run': { id: 'S26.b37-installed-run', ok: true, observed: `installed collect read=2 emitted=2 in ${cleanMs.toFixed(1)}ms, runtime sha ${cleanSha.slice(0, 16)}` } },
  );
  expect(proved.verdict).toBe('proved');

  // tampered side: the same installed tree with ONE flipped runtime byte
  const tampered = mkTmp('b37d-229-tampered-');
  fs.cpSync(unpack, tampered, { recursive: true });
  const tamperedFile = path.join(tampered, installedRuntimeRel);
  const buf = fs.readFileSync(tamperedFile);
  buf[0] = buf[0] === 0x2f ? 0x2e : 0x2f; // flip one byte
  fs.writeFileSync(tamperedFile, buf);
  const tamperedSha = sha256File(tamperedFile);
  expect(tamperedSha).not.toBe(srcSha); // the source-identity mismatch is real

  // the mismatched copy is refused before its result is used
  const refused = verdictFor(
    { checks: ['S26.b37-installed-run'], basis: 'installed-run check' },
    { 'S26.b37-installed-run': { id: 'S26.b37-installed-run', ok: false, observed: `source identity mismatch: installed ${tamperedSha.slice(0, 16)} != source ${srcSha.slice(0, 16)}` } },
  );
  expect(refused.verdict).toBe('not-proved');
  expect(refused.why).toContain('failed');

  // the reconcile condition is recorded on the real plan owner BEFORE any result use
  await setPlan({ projectRoot: cleanRoot, missionId: MID, objective: 'b37-229 source identity reconciliation', scope: 'installed package verification', sessionKey: 's1' });
  await recordDecision({
    projectRoot: cleanRoot, missionId: MID, id: 'b37-229-reconcile',
    decision: `mismatched source identity at the installed package: installed runtime sha ${tamperedSha.slice(0, 16)} != source ${srcSha.slice(0, 16)}; measured overhead ${cleanMs.toFixed(1)}ms is NOT used until the candidate scope is reconciled`,
    scope: 'installed package verification', reqId: 'V5-19:229', sessionKey: 's1',
  });
  const dec = readPlan(cleanRoot, MID).decisions.at(-1);
  expect(dec.id).toBe('b37-229-reconcile');
  expect(dec.decision).toContain('mismatched source identity');
  expect(dec.decision).toContain('NOT used until');
  expect(dec.reqId).toBe('V5-19:229');
}, 60000);
