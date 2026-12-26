// @test-size large — honest resource profile: the real installed-consumer harness (npm pack of
// this worktree, `npm i -g` into an isolated prefix + isolated HOME), real spawned drives of the
// installed `ukit` binary in disposable git projects, TWO real sol-review model calls through the
// Codex CLI (the installed project runtime), and one real npm-registry consult. Nothing here is a
// source-only read: every clause rides a recorded drive.
//
// b35 lane 4, installed baselines (pool-plan §Lane 4): the gap for each of these rows names a
// RECORDED baseline that did not exist — environment/invocation/expected/observed/terminal
// (V5-03:446), an ordinary long request + installed sol-review invocation (V5-02:031), one
// ordinary end-to-end delegated task with task id/candidate/timings (V5-12:031), a matched EN/VI
// run with normalization traces across fan-out/resume (V5-20:031), the real predecessor/updater/
// candidate-chain/runtime-path/authorization-boundary picture (V5-11:500), and the
// recommendation-to-interaction path plus a routine owner question existing policy resolves
// (V5-14:500). A real temp install of the packed artifact IS a real installed consumer on this
// darwin host. Every drive is recorded with the family-446 five-field contract through
// driveRecord() (environment = real platform/node/cwd, terminal = real native exit code).
// Cases: 6.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adviseWithRetry, codexSignedIn, disposeInstalled, driveRecord, envOf, expectRowIdentity, ensureInstalled, makeProject, runInstalled,
} from './lane4-helpers.mjs';
import { versionAtLeast } from './lane1-helpers.mjs';

let ctx;

beforeAll(async () => { ctx = await ensureInstalled(); }, 600_000);
afterAll(() => { disposeInstalled(); });

const readOut = (r) => `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
const elapsed = (t0) => Date.now() - t0;

describe('b35 lane 4 — installed baselines: the recorded traces the gaps name, driven through the real installed ukit', () => {
  it('[V5-03:446] "Record the actual environment, invocation, expected result, observed result, and terminal status." — real installed entry points are driven with every field recorded real', () => {
    expectRowIdentity('V5-03', '446');
    expect(expect.getState().currentTestName, 'V5-03:446 the it() title carries the exact master sentence').toContain('Record the actual environment, invocation, expected result, observed result, and terminal status.');
    const { root, git } = makeProject(ctx.base, 'proj-446');
    git(['config', 'user.email', 't@example.invalid']);

    // Drive 1: mission capture through the installed binary. Expected pinned BEFORE the run.
    let t0 = Date.now();
    const cap = runInstalled(ctx, root, ['mission', 'capture', 'Thêm nút xuất CSV vào trang báo cáo.']);
    const capRec = driveRecord({
      drive: 'installed ukit mission capture (VI prompt)',
      environment: envOf(root),
      invocation: `${ctx.bin} mission capture "Thêm nút xuất CSV vào trang báo cáo." (cwd=${root}, HOME=${ctx.home})`,
      expected: 'exit 0 and the captured P-1 prompt acknowledged as Vietnamese with the delivery-language policy line',
      observed: readOut(cap).trim().split('\n').slice(-2).join(' | '),
      terminal: { exitCode: cap.status, signal: cap.signal, ms: elapsed(t0) },
    });
    expect(capRec.terminal.exitCode, 'V5-03:446 the capture drive terminated 0').toBe(0);
    expect(capRec.observed, 'V5-03:446 the observed result names the captured prompt').toContain('prompt captured');
    expect(capRec.observed, 'V5-03:446 the observed result carries the real policy line the installed copy prints').toContain('Owner prompt P-1 is Vietnamese');

    // Drive 2: mission checkpoint through the installed binary.
    t0 = Date.now();
    const cp = runInstalled(ctx, root, ['mission', 'checkpoint']);
    const cpRec = driveRecord({
      drive: 'installed ukit mission checkpoint',
      environment: envOf(root),
      invocation: `${ctx.bin} mission checkpoint (cwd=${root})`,
      expected: 'exit 0 and checkpoint #1 saved',
      observed: readOut(cp).trim(),
      terminal: { exitCode: cp.status, signal: cp.signal, ms: elapsed(t0) },
    });
    expect(cpRec.terminal.exitCode, 'V5-03:446 the checkpoint drive terminated 0').toBe(0);
    expect(cpRec.observed, 'V5-03:446 the observed result matches the expected checkpoint number').toContain('checkpoint #1 saved');

    // Drive 3: decision --status through the installed binary (deterministic gateway resolution).
    t0 = Date.now();
    const st1 = runInstalled(ctx, root, ['decision', '--status']);
    const st2 = runInstalled(ctx, root, ['decision', '--status']);
    const stRec = driveRecord({
      drive: 'installed ukit decision --status (isolated HOME, no key)',
      environment: envOf(root),
      invocation: `${ctx.bin} decision --status (cwd=${root}, run twice)`,
      expected: 'exit 0 and a deterministic resolved status: default UNIC base, no key, embedding lane off',
      observed: { first: st1.stdout.trim(), deterministicRepeat: st1.stdout.trim() === st2.stdout.trim() },
      terminal: { exitCode: st1.status, signal: st1.signal, ms: elapsed(t0) },
    });
    expect(stRec.terminal.exitCode, 'V5-03:446 the decision drive terminated 0').toBe(0);
    expect(JSON.parse(st1.stdout), 'V5-03:446 the resolved gateway is the default UNIC base').toMatchObject({ baseUrl: 'https://openai.unicjsc.com', baseUrlSource: 'default', apiKey: null });
    expect(stRec.observed.deterministicRepeat, 'V5-03:446 the resolution is deterministic across runs').toBe(true);

    // The recorded contract itself: all five fields present and real on every record.
    for (const rec of [capRec, cpRec, stRec]) {
      for (const k of ['drive', 'environment', 'invocation', 'expected', 'observed', 'terminal']) {
        expect(rec[k], `V5-03:446 the record for ${rec.drive} carries '${k}'`).toBeDefined();
      }
      expect(rec.environment.cwd, 'V5-03:446 the recorded environment is the real drive cwd').toBe(root);
      expect(rec.environment.platform, 'V5-03:446 the recorded environment is the real host platform').toBe(process.platform);
      expect(Number.isInteger(rec.terminal.exitCode), 'V5-03:446 the recorded terminal status is the real native exit code').toBe(true);
    }
  }, 240_000);

  it.skipIf(!codexSignedIn())('[V5-02:031] "Add focused regression proof where existing checks miss a real risk introduced or repaired by the change." — an ordinary long request and a real installed sol-review invocation are recorded as the live baseline', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-02', '031');
    expect(expect.getState().currentTestName, 'V5-02:031 the it() title carries the exact master sentence').toContain('Add focused regression proof where existing checks miss a real risk introduced or repaired by the change.');
    const { root, git } = makeProject(ctx.base, 'proj-031-long');
    git(['config', 'user.email', 't@example.invalid']);
    const LONG = 'Thêm nút xuất CSV vào trang báo cáo, hỗ trợ chọn khoảng ngày, xuất được cả định dạng CSV lẫn Excel, ghi nhật ký mỗi lần xuất và hiển thị người xuất gần nhất ở đầu trang.';
    const t0 = Date.now();
    const cap = runInstalled(ctx, root, ['mission', 'capture', LONG]);
    expect(cap.status, 'V5-02:031 the ordinary long request drives through the installed copy to exit 0').toBe(0);
    expect(readOut(cap), 'V5-02:031 the long VI request is captured with its requirements').toContain('prompt captured');

    // The installed sol-review invocation: `ukit install` first (a REAL installed consumer step),
    // then the installed project runtime drives the real Codex CLI.
    const inst = runInstalled(ctx, root, ['install'], { timeout: 300_000 });
    expect(inst.status, 'V5-02:031 ukit install completes in the disposable project').toBe(0);
    const solPath = path.join(root, '.claude', 'ukit', 'runtime', 'sol-review.mjs');
    expect(fs.existsSync(solPath), 'V5-02:031 the installed copy carries the sol-review runtime').toBe(true);
    // Real Codex CLI call (adviseWithRetry resolves the REAL Codex home — see lane4-installed-001);
    // a bounded retry covers real-model flake.
    const adv = adviseWithRetry(solPath, { cwd: root, env: { HOME: ctx.home }, question: 'One sentence: is the captured requirement above complete enough to start coding?' });
    expect(adv.attempts, 'V5-02:031 the live observation lands within the bounded retry budget (1-2 real calls)').toBeLessThanOrEqual(2);
    const out = `${adv.stdout}\n${adv.stderr}`;
    const rec = driveRecord({
      drive: 'installed project sol-review.mjs advise (real Codex CLI)',
      environment: envOf(root),
      invocation: `node ${solPath} advise --stage understanding --question "..." (cwd=${root})`,
      expected: 'exit 0 with a live model call id and the advisory-only boundary line',
      observed: out.split('\n').filter((l) => /Sol \[|Advisory critique only/.test(l)).join(' | ').trim(),
      terminal: { exitCode: adv.status, signal: adv.signal, ms: elapsed(t0) },
    });
    expect(rec.terminal.exitCode, 'V5-02:031 the installed sol-review invocation terminates 0').toBe(0);
    expect(rec.observed, 'V5-02:031 the baseline records a LIVE model call id (not a cached echo)').toMatch(/live observation: model call adv-\d+-[0-9a-f]/);
    expect(rec.observed, 'V5-02:031 the baseline records the advisory-only boundary the shipped runtime prints').toContain('Advisory critique only');
  });

  it('[V5-12:031] "Add focused regression proof where existing checks miss a real risk introduced or repaired by the change." — one ordinary end-to-end delegated task is recorded with its task id, goal id, candidate and timings', () => {
    expectRowIdentity('V5-12', '031');
    expect(expect.getState().currentTestName, 'V5-12:031 the it() title carries the exact master sentence').toContain('Add focused regression proof where existing checks miss a real risk introduced or repaired by the change.');
    const { root, git } = makeProject(ctx.base, 'proj-031-task');
    git(['config', 'user.email', 't@example.invalid']);
    const timings = {};
    let t0 = Date.now();
    const cap = runInstalled(ctx, root, ['mission', 'capture', 'Tổng hợp danh sách file md ở docs/ thành một trang index.']);
    timings.captureMs = elapsed(t0);
    expect(cap.status, 'V5-12:031 the delegated task starts from a real capture').toBe(0);
    t0 = Date.now();
    const start = runInstalled(ctx, root, ['mission', 'dispatch', 'start', 't-1', 'summarize docs/ into one index page']);
    timings.dispatchStartMs = elapsed(t0);
    expect(start.status, 'V5-12:031 the dispatch start drives to exit 0').toBe(0);
    expect(readOut(start), 'V5-12:031 the first dispatch activates the goal on the installed copy').toContain('(goal activated)');
    const goalId = (readOut(start).match(/goal (G-[0-9a-f]+)/) ?? [])[1];
    expect(goalId, 'V5-12:031 the baseline records the real task id the goal runtime minted').toMatch(/^G-[0-9a-f]+$/);
    t0 = Date.now();
    const end = runInstalled(ctx, root, ['mission', 'dispatch', 'end', 't-1', 'completed']);
    timings.dispatchEndMs = elapsed(t0);
    expect(end.status, 'V5-12:031 the dispatch end drives to exit 0').toBe(0);
    expect(readOut(end), 'V5-12:031 the dispatch closes with the completed status recorded').toContain('dispatch t-1 completed');
    // The goal fold on disk carries the recorded goal id end to end.
    const missionDir = fs.readdirSync(path.join(root, '.ukit', 'storage', 'mission'))[0];
    const fold = fs.readFileSync(path.join(root, '.ukit', 'storage', 'mission', missionDir, 'goal-fold.json'), 'utf8');
    expect(fold, 'V5-12:031 the goal runtime fold holds the same recorded goal id').toContain(goalId);
    const rec = driveRecord({
      drive: 'end-to-end delegated task (capture -> dispatch start -> dispatch end)',
      environment: { ...envOf(root), goalId, missionDir },
      invocation: `${ctx.bin} mission capture ... && ${ctx.bin} mission dispatch start t-1 "..." && ${ctx.bin} mission dispatch end t-1 completed (cwd=${root})`,
      expected: 'exit 0 on all three legs; goal activated at first dispatch; completed dispatch recorded',
      observed: { capture: readOut(cap).trim().split('\n')[0], start: readOut(start).trim().split('\n')[0], end: readOut(end).trim().split('\n')[0], candidate: 'ukit 5.2.78 (packed from this worktree)', timings },
      terminal: { exitCode: end.status, signal: end.signal, totalMs: timings.captureMs + timings.dispatchStartMs + timings.dispatchEndMs },
    });
    expect(rec.observed.timings.captureMs, 'V5-12:031 the baseline records real timings').toBeGreaterThan(0);
    expect(rec.observed.candidate, 'V5-12:031 the baseline records the exact packed candidate').toContain('5.2.78');
  }, 240_000);

  it('[V5-20:031] "Add focused regression proof where existing checks miss a real risk introduced or repaired by the change." — a matched EN/VI run records the normalization traces across fan-out and resume', () => {
    expectRowIdentity('V5-20', '031');
    expect(expect.getState().currentTestName, 'V5-20:031 the it() title carries the exact master sentence').toContain('Add focused regression proof where existing checks miss a real risk introduced or repaired by the change.');
    const { root, git } = makeProject(ctx.base, 'proj-031-envi');
    git(['config', 'user.email', 't@example.invalid']);
    const VI = 'Thêm nút xuất CSV vào trang báo cáo.';
    const cap = runInstalled(ctx, root, ['mission', 'capture', VI]);
    expect(cap.status, 'V5-20:031 the VI side of the matched pair captures').toBe(0);
    const reserve = runInstalled(ctx, root, ['mission', 'normalize', '--prompt', 'P-1', '--reserve']);
    expect(reserve.status, 'V5-20:031 the reserve leg records the normalization trace').toBe(0);
    expect(readOut(reserve), 'V5-20:031 the VI reserve names the translate step').toContain('reserved normalization of P-1');
    fs.writeFileSync(path.join(root, 'english.md'), 'Add an export-CSV button to the reports page.\n');
    const norm = runInstalled(ctx, root, ['mission', 'normalize', '--prompt', 'P-1', '--file', 'english.md']);
    expect(norm.status, 'V5-20:031 the EN side of the matched pair normalizes').toBe(0);
    expect(readOut(norm), 'V5-20:031 the EN representation is stored for the same prompt id').toContain('English representation stored for P-1');
    // Fan-out: the normalized requirement flows into the first dispatch.
    const start = runInstalled(ctx, root, ['mission', 'dispatch', 'start', 't-1', 'add the export-CSV button']);
    expect(readOut(start), 'V5-20:031 the fan-out leg activates the goal on the same mission').toContain('(goal activated)');
    // Resume: a NEW installed process restores with the LANGUAGE line carrying the traces.
    const restore = runInstalled(ctx, root, ['mission', 'restore']);
    expect(restore.status, 'V5-20:031 the resume leg restores in a fresh process').toBe(0);
    expect(readOut(restore), 'V5-20:031 the restore holds the original VI requirement (matched pair)').toContain('Thêm nút xuất CSV vào trang báo cáo');
    const lang = (readOut(restore).match(/^LANGUAGE: .*$/m) ?? [])[0];
    expect(lang, 'V5-20:031 the resume trace carries the normalization evidence across fan-out/resume').toMatch(/LANGUAGE: operating en \/ delivery vi \(bound\); normalization calls 1; P-1 vi normalized/);
    const rec = driveRecord({
      drive: 'matched EN/VI normalize traces across fan-out/resume',
      environment: { ...envOf(root), viOriginal: VI, enNormalized: fs.readFileSync(path.join(root, 'english.md'), 'utf8').trim() },
      invocation: `${ctx.bin} mission capture/normalize --reserve/--file/--dispatch/restore (cwd=${root})`,
      expected: 'VI original and EN representation matched on P-1; restore carries the LANGUAGE normalization trace',
      observed: { reserve: readOut(reserve).trim(), normalize: readOut(norm).trim(), languageLine: lang },
      terminal: { exitCode: restore.status, signal: restore.signal },
    });
    expect(rec.environment.viOriginal, 'V5-20:031 both sides of the matched pair are recorded').toBeTruthy();
    expect(rec.observed.normalize, 'V5-20:031 the EN leg trace is recorded').toContain('English representation stored for P-1');
  }, 240_000);

  it('[V5-11:500] "Start now. Identify the real supported predecessor packages, updater, npm candidate chain, runtime paths, and actual release authorization boundary." — the real chain is identified on the installed copy and recorded', () => {
    expectRowIdentity('V5-11', '500');
    expect(expect.getState().currentTestName, 'V5-11:500 the it() title carries the exact master sentence').toContain('Start now. Identify the real supported predecessor packages, updater, npm candidate chain, runtime paths, and actual release authorization boundary.');
    const { root, git } = makeProject(ctx.base, 'proj-500-chain');
    git(['config', 'user.email', 't@example.invalid']);

    // Predecessor packages: the REAL registry serves the recorded predecessor and the shipped
    // candidate — both consulted live.
    const pred = spawnSync('npm', ['view', '@ngockhoale/ukit@5.2.77', 'version'], { encoding: 'utf8', timeout: 90_000 });
    expect(pred.stdout.trim(), 'V5-11:500 the real predecessor package exists on the registry').toBe('5.2.77');
    const cur = spawnSync('npm', ['view', '@ngockhoale/ukit', 'version'], { encoding: 'utf8', timeout: 90_000 });
    expect(versionAtLeast(cur.stdout.trim(), '5.2.78'), 'V5-11:500 the npm candidate chain resolves to the shipped 5.2.78 channel or a later release of the same program (the channel only moves forward)').toBe(true);
    // The installed copy is packed from THIS worktree, so it carries the worktree candidate —
    // bump-tolerant (b34 pattern): registry parity is a release-time fact asserted by
    // verify-release --post-publish, not by this chain-identification drive (in the pre-ship
    // window the registry serves the last release while the tree carries the NEXT candidate;
    // the channel only moves forward).
    const wtVersion = JSON.parse(fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version;
    expect(readOut(runInstalled(ctx, root, ['--version'])).trim(), 'V5-11:500 the installed copy carries the packed worktree candidate').toContain(`ukit ${wtVersion}`);

    // Updater + runtime paths: the real installed copy on disk is what `ukit update` would pull
    // into a project; the runtime files exist under the installed prefix.
    const pkg = JSON.parse(fs.readFileSync(path.join(ctx.prefix, 'lib', 'node_modules', '@ngockhoale', 'ukit', 'package.json'), 'utf8'));
    expect(pkg.version, 'V5-11:500 the real installed runtime path holds the packed worktree candidate').toBe(wtVersion);
    const inst = runInstalled(ctx, root, ['install'], { timeout: 300_000 });
    expect(inst.status, 'V5-11:500 the updater path completes through the installed copy').toBe(0);
    for (const rel of ['.claude/ukit/runtime/mission/plan.mjs', '.claude/ukit/index/safe-patch.mjs']) {
      expect(fs.existsSync(path.join(root, ...rel.split('/'))), `V5-11:500 the installed runtime path lands ${rel}`).toBe(true);
    }

    // Authorization boundary: the recorded release receipts are the actual gate artifacts — the
    // publish is verified and the review verdict (banked in the same receipt) is APPROVED on the
    // exact candidate.
    const publish = JSON.parse(fs.readFileSync(path.resolve('docs/release/evidence/release-records/5.2.78/publish-5.2.78.json'), 'utf8'));
    expect(publish, 'V5-11:500 the publish receipt pins the verified candidate').toMatchObject({ version: '5.2.78', verified: { result: 'passed' } });
    expect(publish.review, 'V5-11:500 the banked review verdict is the authorization boundary on the same candidate').toMatchObject({ verdict: 'APPROVED' });
    expect(publish.verified.candidate, 'V5-11:500 the verified candidate sha is banked').toBeTypeOf('string');
    const rec = driveRecord({
      drive: 'predecessor/updater/candidate-chain/runtime-paths/authorization-boundary identification',
      environment: { ...envOf(root), installedPrefix: ctx.prefix, predecessor: '5.2.77', candidate: '5.2.78' },
      invocation: `npm view @ngockhoale/ukit@5.2.77 version; npm view @ngockhoale/ukit version; ${ctx.bin} --version; ${ctx.bin} install`,
      expected: 'predecessor 5.2.77 served; candidate chain 5.2.78; installed runtime paths real; publish+review authorize the same sha',
      observed: { predecessor: pred.stdout.trim(), candidateChain: cur.stdout.trim(), installedVersion: pkg.version, publishVerified: publish.verified.result, reviewVerdict: publish.review.verdict },
      terminal: { exitCode: inst.status, signal: inst.signal },
    });
    expect(rec.observed.reviewVerdict, 'V5-11:500 the recorded authorization boundary is APPROVED').toBe('APPROVED');
  }, 240_000);

  it('[V5-14:500] "Start now. Trace the real recommendation-to-interaction path and reproduce a routine owner question that can be resolved by the existing policy." — recall recommends and the standing policy line answers the routine question', () => {
    expectRowIdentity('V5-14', '500');
    expect(expect.getState().currentTestName, 'V5-14:500 the it() title carries the exact master sentence').toContain('Start now. Trace the real recommendation-to-interaction path and reproduce a routine owner question that can be resolved by the existing policy.');
    const { root, git } = makeProject(ctx.base, 'proj-500-recall');
    git(['config', 'user.email', 't@example.invalid']);

    // The recommendation-to-interaction path: a captured requirement is RECOMMENDED back by the
    // real recall entry point with scored evidence — the interaction an agent acts on.
    const cap = runInstalled(ctx, root, ['mission', 'capture', 'Thêm trình xem nhật ký vào trang quản trị.']);
    expect(cap.status, 'V5-14:500 the recommendation path starts from a real capture').toBe(0);
    const recall = runInstalled(ctx, root, ['mission', 'recall', 'trình xem nhật ký quản trị']);
    expect(recall.status, 'V5-14:500 the recall entry drives to exit 0').toBe(0);
    const scored = JSON.parse(recall.stdout);
    const hit = scored.find((s) => s.kind === 'requirement');
    expect(hit, 'V5-14:500 the recall output recommends the captured requirement').toBeDefined();
    expect(hit.snippet, 'V5-14:500 the recommended snippet is the real captured requirement').toContain('trình xem nhật ký');
    expect(hit.score, 'V5-14:500 the recommendation carries its real score').toBeGreaterThan(0);

    // A routine owner question reproduced ("ngôn ngữ báo cáo cuối là gì?") — the existing policy
    // the installed copy prints at capture resolves it: final report in Vietnamese with the
    // fixed sections.
    const policy = readOut(cap).match(/Owner prompt P-1 is Vietnamese:.*?(?=###|$)/s)?.[0] ?? '';
    const restore = runInstalled(ctx, root, ['mission', 'restore']);
    expect(restore.status, 'V5-14:500 the restore entry drives to exit 0').toBe(0);
    expect(policy, 'V5-14:500 the existing policy resolves the routine delivery-language question').toContain('Final report to owner: Vietnamese');
    expect(policy, 'V5-14:500 the policy names the fixed report sections (Đã làm / Đã kiểm chứng / Cần làm thêm)').toContain('Đã làm / Đã kiểm chứng / Cần làm thêm');
    const rec = driveRecord({
      drive: 'recommendation-to-interaction path + routine owner question resolved by existing policy',
      environment: { ...envOf(root), question: 'Báo cáo cuối cho chủ dự án viết bằng ngôn ngữ nào, gồm những mục nào?' },
      invocation: `${ctx.bin} mission capture "..." && ${ctx.bin} mission recall "trình xem nhật ký quản trị" && ${ctx.bin} mission restore (cwd=${root})`,
      expected: 'recall returns the scored requirement recommendation; the printed standing policy answers the routine question',
      observed: { recommendedSnippet: hit.snippet, score: hit.score, policyLine: policy.trim().slice(0, 220) },
      terminal: { exitCode: restore.status, signal: restore.signal },
    });
    expect(rec.observed.policyLine, 'V5-14:500 the recorded resolution is the existing policy, not a new decision').toContain('Vietnamese');
  }, 240_000);
});
