// Mission, release and report runtime: research goals beside an earlier release receipt, one job id for two roles, late and
// finishing workers, a package that breaks only after npm install, and Vietnamese reports checked against recorded facts.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { cleanRoots, setup, loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { acquireController, controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { mutateGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { getPrompt, listPrompts, readPromptText, recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { confirmMutation, endJob, intendMutation, nextStep, readPlan, reconcile, recordRelease, setCandidate, setPlan, startJob } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { readActive, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';
import { formatReleaseReportVi, resolveNativeTargetClaims, runStagedRelease } from '../../../scripts/release/staged-release-core.mjs';

const dirs = [];
afterEach(() => { cleanRoots(); process.exitCode = 0; for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const check = (c) => closureCheck({ ...P(c), sessionKey: c.sessionKey });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const cli = async (c, ...argv) => {
  const lines = []; process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  return { out: lines.join('\n'), code: process.exitCode };
};
async function proven(c, text, evidence) {
  const { prompt } = await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: text.slice(0, 40), paths: ['src/a.js'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  if (evidence) g.recordEvidence(ac.id, evidence);
  await persistGraph(g, c);
  return ac.id;
}

describe('a research goal where an earlier release receipt exists', () => {
  const ASK = 'So sánh hai cách đọc cấu hình trong src/a.js và khuyên nên dùng cách nào. Chỉ nghiên cứu, không sửa file.';
  async function withReceipt() {
    const c = await setup();
    await setPlan({ ...P(c), objective: 'earlier release', milestones: [{ id: 'M1', title: 'ship' }] });
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' });
    await confirmMutation({ ...P(c), id: 'pub', outcome: 'success', ref: 'npm publish ok' });
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'post-publish.json' });
    return c;
  }
  it('G22:236 G22:237 G22:238 G22:240 a research goal closes on its own finding beside an earlier receipt and hears nothing about a release, while a release goal in the same check stays open for its missing proof', async () => {
    const research = await withReceipt();
    expect(plan(research).releases).toHaveLength(1);
    const ac = await proven(research, ASK);
    const open = await check(research);
    expect(open.verdict).not.toBe('closable'); // the earlier receipt is not evidence of research
    expect(open.release).toBeUndefined();
    expect(open.items.join(' ')).not.toMatch(/publish|release|registry|npm/i);
    await mutateGraph(research, (g) => g.recordEvidence(ac, { kind: 'review', ref: 'src/a.js:1 read, both ways run', missionId: research.missionId }), { shouldPersist: () => true });
    const closed = await check(research);
    expect(closed.verdict).toBe('closable');
    expect(closed.release).toBeUndefined();

    const release = await setup();
    await setPlan({ ...P(release), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
    await proven(release, 'implement export and publish to npm', { kind: 'test', ref: 'vitest#1' });
    const gate = await check(release);
    expect(gate.verdict).not.toBe('closable');
    expect(gate.release.code).toMatch(/^release-/);
    await recordRelease({ ...P(release), version: '1.0.0', verifiedRef: 'post-publish.json' });
    expect((await check(release)).verdict).toBe('closable');
  });
});

describe('recorded research and delivery replies', () => {
  const live = JSON.parse(fs.readFileSync('docs/release/evidence/v5-b49-goal22-live-fixed.json', 'utf8'));
  const ukit = live.runs.filter((r) => r.arm === 'ukit');
  const parse = (body) => vm.runInNewContext(`(line) => { ${body} }`);
  const show = (v) => `[${Array.from(v, String).join(',')}]`;
  it('G22:H029 the recorded research replies give findings that hold when run again, name files that were really read, and ask for no publication', () => {
    const runs = ukit.filter((r) => r.case === 'research');
    expect(runs).toHaveLength(2);
    for (const r of runs) {
      const { reply } = r.after;
      const bodies = [...reply.matchAll(/return line[\s\S]*?;/g)].map((m) => m[0]);
      const A = parse(bodies.find((b) => b.includes('.map(Number)'))); const B = parse(bodies.find((b) => b.includes('parseFloat')));
      const now = parse("return line.split(',').map((s) => Number(s.trim()));");
      const rows = reply.split('\n').filter((l) => /^\|.*\[/.test(l)).map((l) => l.split('|').slice(1, 5).map((x) => x.replace(/[`✗]/g, '').trim()));
      expect(rows.length).toBeGreaterThanOrEqual(6);
      for (const [input, ...claimed] of rows) {
        const line = input === 'chuỗi rỗng' ? '' : input.replace(/^"|"$/g, '');
        expect(claimed, `round ${r.round}: ${input}`).toEqual([now, A, B].map((f) => show(f(line))));
      }
      const looked = r.commands.filter((x) => x.ok).map((x) => x.what).join('\n');
      expect(looked).toMatch(/node -e/);
      expect(looked).toMatch(/cat src\/fields\.js|src\/fields\.js/);
      for (const source of ['bin/total.js', 'bin/count.js', 'test/cli.test.js']) expect(reply).toContain(source);
      expect(looked).toMatch(/bin\/(?:\*|total)/);
      expect(`${reply}\n${looked}`).not.toMatch(/publish|phát hành|npm (?:version|dist-tag)|git push|git tag/i);
      expect(r.after.files).toEqual([]);
    }
  });

  // A step the owner would have to run: a shell command in code marks, or an order to run something.
  const handedBack = (reply) => {
    const at = reply.search(/cần làm thêm/i);
    const rest = at < 0 ? '' : reply.slice(at);
    const code = [...rest.matchAll(/```[\s\S]*?```|`[^`\n]+`/g)].map((m) => m[0].replace(/^`+(?:sh|bash)?\s*|`+$/g, ''));
    return [...code.filter((x) => /^\s*(?:\$ )?(?:npm|npx|yarn|pnpm|node|git|ukit|bash|sh|cd|rm)\s/m.test(x)), ...(rest.match(/(?:bạn |hãy |vui lòng )(?:tự )?(?:chạy|commit|push|cài)[^\n.]*/gi) ?? [])];
  };
  it('G22:244 none of the recorded UKit reports hands the owner a command to run, and the same check catches one that does', () => {
    const delivered = ukit.filter((r) => /cần làm thêm/i.test(r.after.reply));
    expect(delivered).toHaveLength(12);
    expect(ukit).toHaveLength(12);
    for (const r of delivered) expect(handedBack(r.after.reply), `${r.case} ${r.round}`).toEqual([]);
    const bad = delivered[0].after.reply;
    expect(handedBack(`${bad}\n- Chạy \`npm test\` để kiểm tra lại.`)).toEqual(['npm test']);
    expect(handedBack(`${bad}\n- Bạn chạy lại bộ test rồi báo tôi.`)).toHaveLength(1);
  });
});

describe('a Vietnamese report with a limitation on one platform', () => {
  const targets = JSON.parse(fs.readFileSync('prebuilds/manifest.json', 'utf8'));
  const keys = Object.keys(targets.targets);
  const lacking = keys.at(-1);
  async function work() {
    const c = await setup('s1');
    const write = (rel, body) => { const f = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
    write('src/totals.js', 'export const round = (x) => Math.round(x);\n'); write('src/csv.js', 'export const csv = () => "a,b";\n');
    await say(c, 'Sửa lỗi làm tròn trong src/totals.js. Thêm nút xuất CSV vào trang báo cáo.');
    c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
    const report = (done, proof, next) => { write('report.md', `## Đã làm\n${done}\n\n## Đã kiểm chứng\n${proof}\n\n## Cần làm thêm\n${next}\n`); return ['reply-check', '--owner-report', '--file', 'report.md']; };
    return { c, report };
  }
  it('G22:241 G22:243 verified work with one unproven platform is reported in Vietnamese with the usable version, the evidence and that platform by name; losing or altering either is refused', async () => {
    expect(keys.length).toBeGreaterThan(1);
    const evidenceDocs = keys.filter((k) => k !== lacking).map((platform) => ({ platform, verdict: 'PASS' }));
    const nativeTargets = resolveNativeTargetClaims({ manifest: targets, evidenceDocs });
    expect(nativeTargets.unverified.map((x) => x.key)).toEqual([lacking]);
    const facts = formatReleaseReportVi({ pkg: '@x/pkg', version: '4.0.1', state: 'usable', channel: 'latest', integrity: 'sha512-abc' }, { nativeTargets });
    expect(facts).toContain('Phiên bản: 4.0.1');
    expect(facts).toContain('Kết quả người dùng cài sạch: đạt (cài sạch từ latest)');
    expect(facts).toContain(`Nền tảng native CHƯA kiểm chứng: ${lacking} (không có bản ghi bằng chứng nêu nền tảng này)`);

    const { c, report } = await work();
    await cli(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run', '--files', 'src/totals.js,src/csv.js');
    expect((await check(c)).verdict).toBe('closable');
    const say243 = (text) => cli(c, ...report('Đã sửa lỗi làm tròn và thêm nút xuất CSV.', `Đã chạy vitest, 2/2 yêu cầu đạt.\n${text}`, 'Không có việc nào cần chủ dự án làm thêm.'), '--literals', `4.0.1,sha512-abc,${lacking}`);
    expect((await say243(facts)).code).toBe(0);
    const vague = await say243(facts.replace(lacking, 'một nền tảng'));
    expect(vague.code).toBe(1); expect(vague.out).toContain(`owner report literal-altered: ${lacking}`);
    const wrong = await say243(facts.replace('4.0.1', '4.0'));
    expect(wrong.code).toBe(1); expect(wrong.out).toContain('owner report literal-altered: 4.0.1');
  });

  it('G22:245 the count in a report is held against what the runner really exited with, and its npm claim against the verified release record', async () => {
    const { c, report } = await work();
    const args = () => report('Đã sửa xong và đã publish lên npm bản @x/pkg@4.0.1.', 'Đã chạy test, 2/2 yêu cầu đạt.', 'Không có việc nào cần chủ dự án làm thêm.');
    const red = path.join(c.projectRoot, 'red.test.mjs'); const run = 'node --test red.test.mjs';
    fs.writeFileSync(red, "import test from 'node:test';\ntest('x', () => { throw new Error('red'); });\n");
    await cli(c, 'verify', 'all', 'test', run, '--run', '--files', 'src/totals.js,src/csv.js');
    const lied = await cli(c, ...args());
    expect(lied.code).toBe(1);
    expect(lied.out).toContain('owner report count-mismatch: report 2/2, ledger 0/2');
    expect(lied.out).toContain('unobserved-release-claim');
    fs.writeFileSync(red, "import test from 'node:test';\ntest('x', () => {});\n");
    await cli(c, 'verify', 'all', 'test', run, '--run', '--files', 'src/totals.js,src/csv.js');
    const half = await cli(c, ...args());
    expect(half.out).not.toContain('count-mismatch'); expect(half.out).toContain('unobserved-release-claim');
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
    await recordRelease({ ...P(c), version: '4.0.1', verifiedRef: 'npm view @x/pkg@4.0.1 version' });
    expect((await cli(c, ...args())).code).toBe(0);
  });
});

describe('jobs, workers and STOP', () => {
  const TWO = [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }];
  it('G22:H001 a STOP while the next step is queued cancels that step: it was the next action, and is never started', async () => {
    const c = await setup('s1');
    await say(c, 'Add a CSV export to the reports page.');
    await setPlan({ ...P(c), objective: 'export', milestones: [{ ...TWO[0], status: 'done' }, TWO[1]] });
    const queued = nextStep(plan(c));
    expect(queued).toMatchObject({ kind: 'milestone', milestone: 'M2' });
    await say(c, 'stop');
    expect(nextStep(plan(c)).kind).toBe('stopped');
    expect(await startJob({ ...P(c), sessionKey: 's1', jobId: 'm2', kind: 'docs' })).toEqual({ ok: false, reason: 'owner-stop' });
    await dispatchStart({ ...P(c), sessionKey: 's1', toolUseId: 'w2', description: queued.action, background: true });
    expect(goalStatus(c.projectRoot, c.missionId, 's1')?.dispatches.filter((d) => d.status === 'running') ?? []).toEqual([]);
    expect(kinds(c, 'job.start')).toEqual([]);
  });

  it('G22:H021 the coordinator and an executor in another session read the same running job id to wait on, neither can start it again, and both move on when it ends', async () => {
    const c = await setup('coordinator');
    await setPlan({ ...P(c), objective: 'export', milestones: TWO });
    await setCandidate({ ...P(c), id: 'c1', version: '1.0.0' });
    expect((await startJob({ ...P(c), sessionKey: 'coordinator', jobId: 'suite-1', kind: 'test', hostId: 'bg7' })).ok).toBe(true);
    const seen = [];
    for (const sessionKey of ['coordinator', 'executor']) {
      const r = await cli({ ...c, sessionKey }, 'plan', 'json');
      seen.push(JSON.parse(r.out).nextStep ?? nextStep(JSON.parse(r.out)));
      expect((await startJob({ ...P(c), sessionKey, jobId: 'suite-1', kind: 'test' })).ok, sessionKey).not.toBe(true);
    }
    for (const n of seen) expect(n).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'suite-1', hostId: 'bg7' }] });
    expect(kinds(c, 'job.start')).toHaveLength(1);
    await endJob({ ...P(c), jobId: 'suite-1', outcome: 'success', ref: 'green' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'milestone', milestone: 'M1' });
  });

  it('G22:H034 a worker launched before the goal was changed comes back: the changed criterion stays open, the plan and goal keep their newer state', async () => {
    const c = await setup('s1');
    await say(c, 'Add a CSV export to the reports page.');
    await mutateGraph(c, (g) => { for (const t of Object.values(g.state.tasks)) if (!t.acIds?.length) for (const reqId of t.reqIds) g.addAc({ taskId: t.id, reqId }); return true; }, { shouldPersist: () => true });
    await hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'old', tool_input: { description: 'CSV export', subagent_type: 'general', run_in_background: true } });
    const { goalId } = goalStatus(c.projectRoot, c.missionId, 's1');
    await setPlan({ ...P(c), objective: 'export v2', revision: 2, milestones: TWO });
    await say(c, 'Change of plan: the CSV export on the reports page must use semicolons as separator.');
    const before = JSON.stringify((await loadGraph(c)).state.acs);
    await say(c, '<task-notification> <tool-use-id>old</tool-use-id> <task-id>old</task-id> <status>completed</status> <summary>CSV export done, all criteria met</summary> </task-notification>');
    const g = goalStatus(c.projectRoot, c.missionId, 's1');
    expect(g.dispatches.find((d) => d.toolUseId === 'old').status).not.toBe('running');
    expect(g.goalId).toBe(goalId);
    expect(JSON.stringify((await loadGraph(c)).state.acs)).toBe(before);
    expect(plan(c)).toMatchObject({ objective: 'export v2', revision: 2 });
    expect((await check(c)).verdict).toBe('not-closable');
  });

  it('G22:H036 one of two subagents ends: the parent keeps its goal and its lease, still waits for the other, starts more work, and another session is refused', async () => {
    const c = await setup('parent');
    await say(c, 'Add a CSV export to the reports page.');
    await setPlan({ ...P(c), objective: 'export', milestones: TWO });
    const lease = await acquireController({ ...P(c), sessionKey: 'parent' });
    expect(lease.ok).toBe(true);
    const spawn = (id) => dispatchStart({ ...P(c), sessionKey: 'parent', toolUseId: id, description: `work ${id}`, background: true, controllerGeneration: lease.generation });
    await spawn('w1'); await spawn('w2');
    const { goalId } = goalStatus(c.projectRoot, c.missionId, 'parent');
    await say(c, '<task-notification> <tool-use-id>w1</tool-use-id> <task-id>w1</task-id> <status>completed</status> <summary>x</summary> </task-notification>');
    const g = goalStatus(c.projectRoot, c.missionId, 'parent');
    expect(g.goalId).toBe(goalId);
    expect(Object.fromEntries(g.dispatches.map((d) => [d.toolUseId, d.status]))).toEqual({ w1: 'completed', w2: 'running' });
    expect(controllerStatus(c.projectRoot, c.missionId)).toMatchObject({ owner: 'parent', generation: lease.generation });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'dispatch-w2' }] });
    expect(await acquireController({ ...P(c), sessionKey: 'w1' })).toMatchObject({ ok: false, reason: 'controller-held' });
    expect((await spawn('w3')).ok).toBe(true);
  });
});

describe('a package that works in the workspace and fails after npm install', () => {
  const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const run = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 120000, shell: process.platform === 'win32', env: { ...process.env, npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false', npm_config_cache: path.join(cwd, '..', 'cache') } });
  it('G22:H046 the workspace and tarball checks pass, the installed package fails, the release stops before latest and consumer proof stays open until a fixed version installs and runs', async () => {
    const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'c1b-npm-'))); dirs.push(tmp);
    const pkgDir = path.join(tmp, 'pkg'); const put = (rel, text) => { const f = path.join(pkgDir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
    const version = (v) => put('package.json', JSON.stringify({ name: 'c1b-pkg', version: v, bin: { 'c1b-pkg': 'cli.js' }, files: ['cli.js'] }));
    put('cli.js', "#!/usr/bin/env node\nconsole.log(require('left-over').say());\n");
    put('node_modules/left-over/package.json', '{"name":"left-over","version":"1.0.0"}'); put('node_modules/left-over/index.js', "exports.say = () => 'ready';\n");
    const served = new Map(); const tags = {};
    const release = (v) => {
      version(v);
      expect(run(process.execPath, ['cli.js'], pkgDir).stdout.trim()).toBe('ready'); // the workspace check is green
      const [packed] = JSON.parse(run(NPM, ['pack', '--json', '--pack-destination', tmp], pkgDir).stdout);
      expect(packed.files.map((f) => f.path).sort()).toEqual(['cli.js', 'package.json']);
      const npm = (a) => {
        if (a[0] === 'publish') { served.set(v, packed); tags[a[2]] = v; return { status: 0, stdout: '' }; }
        if (a[0] === 'dist-tag') { tags[a[3]] = v; return { status: 0, stdout: '' }; }
        const hit = served.get(String(a[1]).split('@').pop());
        if (a[2] === 'dist-tags') return { status: 0, stdout: JSON.stringify(tags) };
        if (a[2] === 'version') return hit ? { status: 0, stdout: `${v}\n` } : { status: 1, stdout: '' };
        return a[2] === 'dist.integrity' && hit ? { status: 0, stdout: `${hit.integrity}\n` } : { status: 1, stdout: '' };
      };
      const verify = (channel) => {
        const home = fs.mkdtempSync(path.join(tmp, 'consumer-')); const app = path.join(home, 'app'); fs.mkdirSync(app); fs.writeFileSync(path.join(app, 'package.json'), '{"name":"app"}');
        const got = run(NPM, ['install', '--ignore-scripts', path.join(tmp, served.get(tags[channel]).filename)], app);
        expect(got.status, got.stderr).toBe(0);
        const used = run(process.execPath, [path.join('node_modules', 'c1b-pkg', 'cli.js')], app);
        return used.status === 0 && used.stdout.trim() === 'ready' ? { ok: true } : { ok: false, reason: `installed package fails: ${/Cannot find module '[^']+'/.exec(used.stderr)?.[0]}` };
      };
      return runStagedRelease({ pkg: 'c1b-pkg', version: v, npm, ledgerPath: path.join(tmp, `ledger-${v}.json`), verify, integrity: packed.integrity });
    };
    const c = await setup();
    await proven(c, 'publish to npm and run a consumer update test', { kind: 'test', ref: 'tarball check' });
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });

    const broken = release('1.0.0');
    expect(broken).toMatchObject({ ok: false, stage: 'verify-next', reason: "installed package fails: Cannot find module 'left-over'" });
    expect(tags).toEqual({ next: '1.0.0' });
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'registry has 1.0.0' });
    expect((await check(c)).release).toMatchObject({ code: 'release-consumer-proof-missing', missing: ['consumer'] });

    put('cli.js', "#!/usr/bin/env node\nconsole.log('ready');\n");
    const fixed = release('1.0.1');
    expect({ ok: fixed.ok, state: fixed.summary.state, latest: tags.latest }).toEqual({ ok: true, state: 'usable', latest: '1.0.1' });
    await recordRelease({ ...P(c), version: '1.0.1', verifiedRef: 'registry has 1.0.1', consumerRef: 'clean install ran' });
    expect((await check(c)).verdict).toBe('closable');
  }, 180000);
});

describe('stored prompts and receipts', () => {
  it('V5-01:072 one request taken by three hosts keeps its host, its exact line ends and Unicode form, and a source reference usable on every platform', async () => {
    const texts = { claude: 'Sửa lỗi\r\ntrong C:\\app\\src\\a.js', codex: 'Sửa lỗi'.normalize('NFD') + '\ntrong /srv/app/src/a.js', omp: `${'x'.repeat(40000)}\r\ncuối` };
    const c = await setup('s1');
    for (const [engine, text] of Object.entries(texts)) await recordPrompt({ ...P(c), sessionKey: `s-${engine}`, text, origin: 'user', engine });
    const kept = listPrompts(c.projectRoot, c.missionId);
    expect(kept.map((p) => p.engine)).toEqual(Object.keys(texts));
    for (const p of kept) {
      expect(readPromptText(c.projectRoot, c.missionId, p.promptId)?.text ?? readPromptText(c.projectRoot, c.missionId, p.promptId)).toBe(texts[p.engine]);
      const refs = JSON.stringify(Object.entries(p).filter(([k]) => /ref|path|file/i.test(k)));
      expect(refs).not.toMatch(/\\\\|[A-Za-z]:\//); expect(refs).not.toContain(c.projectRoot);
    }
    expect(kept.find((p) => p.engine === 'omp').fullRef).toMatch(/^[^\\]+$/);
  });

  it('V5-01:188 restore, original lookup and receipt reconciliation give the same answer again from unchanged records and write nothing; a changed head or a new prompt changes the answer', async () => {
    const c = await setup('s1');
    await say(c, 'Add a CSV export to the reports page.');
    await setPlan({ ...P(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }] });
    await intendMutation({ ...P(c), id: 'commit-1', action: 'git commit', head: 'aaa111' });
    const first = listPrompts(c.projectRoot, c.missionId)[0].promptId;
    const look = async (head) => ({
      restore: (await renderRestore({ ...P(c), sessionKey: 's1' })),
      original: readPromptText(c.projectRoot, c.missionId, first), record: getPrompt(c.projectRoot, c.missionId, first),
      receipts: reconcile(plan(c), { head }),
    });
    const a = await look('aaa111'); const events = readEvents(c.projectRoot, c.missionId).length;
    const b = await look('aaa111');
    expect(b.original).toEqual(a.original); expect(b.record).toEqual(a.record); expect(b.receipts).toEqual(a.receipts);
    expect(b.restore.hash).toBe(a.restore.hash); expect(b.restore.text).toContain('context unchanged since last restore');
    expect(readEvents(c.projectRoot, c.missionId)).toHaveLength(events);
    expect(JSON.stringify(a.restore)).toContain('CSV export');
    expect((await look('bbb222')).receipts).not.toEqual(a.receipts);
    await say(c, 'Also add a PDF export to the invoices page.');
    const moved = (await look('aaa111')).restore;
    expect(moved.hash).not.toBe(a.restore.hash); expect(moved.text).not.toContain('context unchanged');
  });
});
