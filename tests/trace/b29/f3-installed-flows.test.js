// @test-size app-heavy
// b29 lane F3 installed-consumer flows: the packed npm artifact installs into a clean project and the
// ORDINARY INSTALLED PATH (the artifact's own CLI driving the installed runtime) extracts requirements
// (V5-01:290), produces and reuses the English representation under the once-per-source policy with the
// English fast path intact (V5-01:336), records late dispatch results and observed effects including the
// foreign-session end refusal (V5-09:290), keeps a legitimate custom dispatcher cap and ownership
// protections effective along goal handoff through the normal dispatcher (V5-01:150), carries new owner
// steering to the active mission and lets a standing STOP refuse new dispatches (V5-20:359), and the CB
// caller resolution + artifact version evidence is real (V5-20:348).
// Cases: 6
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const sha256Hex = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

const dirs = [];
const mkTmp = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); dirs.push(d); return d; };

let base; let proj; let artifact; let vPack; let CLI; let metaPath; let savedEnv;
const cfgFile = () => path.join(proj, '.ukit', 'storage', 'config.json');
const runCli = (args, { session = 'codex' } = {}) => {
  const full = ['mission', ...(session ? ['--session', session] : []), ...args];
  try {
    const out = execFileSync('node', [CLI, ...full], { cwd: proj, encoding: 'utf8', timeout: 60000, env: { ...process.env, HOME: path.join(base, 'home') } });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
};
const missionId = () => readJson(path.join(proj, '.ukit', 'storage', 'mission', 'active.json')).activeMissionId;
const promptRows = (mid) => fs.readFileSync(path.join(proj, '.ukit', 'storage', 'mission', mid, 'journal.jsonl'), 'utf8')
  .trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((p) => p?.promptId);
const promptIds = (mid) => promptRows(mid).map((p) => p.promptId).sort();
const MASTER = [
  '# Master: trình xuất báo cáo',
  '',
  'Xây dựng trình xuất báo cáo cho dashboard quản trị.',
  'Yêu cầu 1: bảng báo cáo phải xuất được file PDF với đúng cấu trúc cột đã duyệt.',
  'Yêu cầu 2: mỗi lần xuất phải ghi một dòng nhật ký vào file logs/export.log.',
  'Câu hỏi: báo cáo có cần bản tiếng Anh không?',
  '',
].join('\n');

beforeAll(async () => {
  savedEnv = Object.fromEntries(['HOME', 'USERPROFILE'].map((k) => [k, process.env[k]]));
  base = mkTmp('ukit-b29f3-inst-');
  fs.mkdirSync(path.join(base, 'home'));
  Object.assign(process.env, { HOME: path.join(base, 'home'), USERPROFILE: path.join(base, 'home') });
  proj = path.join(base, 'proj');
  fs.mkdirSync(proj);
  execFileSync('git', ['init', '-q'], { cwd: proj });

  // the REAL npm artifact of this worktree, packed and extracted like a consumer would
  artifact = path.join(base, 'artifact');
  fs.mkdirSync(artifact);
  const packOut = execFileSync('npm', ['pack', '--json', '--pack-destination', artifact], { cwd: REPO, encoding: 'utf8', timeout: 120000 });
  const packed = JSON.parse(packOut.slice(packOut.indexOf('[')));
  vPack = packed[0].version;
  execFileSync('tar', ['-xzf', path.join(artifact, packed[0].filename), '-C', artifact]);
  // a consumer installs dependencies with the package; emulate the installed tree's node_modules
  fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(artifact, 'package', 'node_modules'), 'dir');

  // ordinary install pipeline: the artifact's templates land in the project (installed runtime governs)
  metaPath = path.join(proj, '.claude', 'ukit', '.ukit', 'install.json');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await runInstallPipeline({
      packageVersion: vPack,
      pathConfig: {
        projectRoot: proj,
        templatesRoot: path.join(artifact, 'package', 'template_project'),
        manifestPath: path.join(artifact, 'package', 'manifests', 'platform.full.yaml'),
        userManifestPath: path.join(artifact, 'package', 'manifests', 'platform.user.yaml'),
        packageRoot: path.join(artifact, 'package'),
        installMetaPath: metaPath,
        backupRoot: path.join(proj, '.claude', 'ukit', '.ukit', 'backups'),
      },
      dryRun: false,
      homeDir: path.join(base, 'home'),
    });
  } finally { log.mockRestore(); warn.mockRestore(); }
  CLI = path.join(artifact, 'package', 'bin', 'ukit');
  fs.mkdirSync(path.join(proj, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(cfgFile(), JSON.stringify({ mission: { enabled: true } }));
}, 300000);
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv ?? {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true });
});

describe('b29 F3: the installed npm artifact drives the ordinary mission flows', () => {
  it('[V5-01:290] requirement extraction through the installed path: a captured VI master yields requirement records and the verbatim original is readable', () => {
    const masterFile = path.join(proj, 'master.md'); // master files live inside the project root
    fs.writeFileSync(masterFile, MASTER);
    const cap = runCli(['capture', '--master', masterFile]);
    expect(cap.code).toBe(0);
    expect(cap.out).toContain('prompt captured');
    const mid = missionId();
    expect(mid).toBeTruthy();
    const ids = promptIds(mid);
    expect(ids.length).toBeGreaterThanOrEqual(1);
    const status = runCli(['status']);
    expect(status.code).toBe(0);
    const m = status.out.match(/(\d+) requirement\(s\)/);
    expect(m).toBeTruthy();
    expect(Number(m[1])).toBeGreaterThanOrEqual(2); // the two Yêu cầu segments were extracted as requirements
    const raw = runCli(['raw', ids[0]]);
    expect(raw.code).toBe(0);
    expect(raw.out).toContain('Yêu cầu 1'); // the journaled original is readable through the installed CLI
    expect(raw.out).toContain('logs/export.log');
  });

  it('[V5-01:336] english representation through the installed path: reserve -> store once -> reuse, byte-unchanged stored result, English fast path refused', () => {
    const mid = missionId();
    const masterFile = path.join(proj, 'master2.md');
    fs.writeFileSync(masterFile, `${MASTER}\nPhần hai: xuất báo cáo theo tuần và theo tháng với bộ lọc theo phòng ban.\n`);
    expect(runCli(['capture', '--master', masterFile]).code).toBe(0);
    const ids = promptIds(mid);
    const pid = ids[ids.length - 1];
    const first = runCli(['normalize', '--prompt', pid, '--reserve']);
    expect(first.out).toContain(`reserved normalization of ${pid}`); // the election names the real prompt
    // a second role sees the live reservation and does not translate again
    const second = runCli(['normalize', '--prompt', pid, '--reserve'], { session: 'other-role' });
    expect(second.out).toContain('being produced by another worker');
    const englishFile = path.join(proj, 'english.md');
    fs.writeFileSync(englishFile, 'Working note: build the report exporter; PDF export per approved columns; each export appends a line to logs/export.log.');
    const stored = runCli(['normalize', '--prompt', pid, '--file', 'english.md']);
    expect(stored.out).toContain(`English representation stored for ${pid}`);
    const normDir = path.join(proj, '.ukit', 'storage', 'mission', mid, 'normalized');
    const normFile = path.join(normDir, `${fs.readdirSync(normDir).find((f) => f.endsWith('.json') && !f.includes('intent'))}`);
    const bytes = fs.readFileSync(normFile, 'utf8');
    const again = runCli(['normalize', '--prompt', pid, '--file', 'english.md']);
    expect(again.out).toContain('already stored'); // the once-per-source policy: no second production
    expect(fs.readFileSync(normFile, 'utf8')).toBe(bytes); // the stored result is byte-unchanged
    const reuse = runCli(['normalize', '--prompt', pid]);
    expect(reuse.out).toContain('Working note'); // a later role reads the stored English representation
    // English fast path: an English prompt is refused normalization entirely
    expect(runCli(['capture', 'Add pagination to the audit table and keep the filters stable']).code).toBe(0);
    const ids2 = promptIds(mid);
    const enPid = ids2[ids2.length - 1];
    expect(enPid).not.toBe(pid);
    const enRes = runCli(['normalize', '--prompt', enPid, '--file', 'english.md']);
    expect(enRes.code).toBe(1);
    expect(enRes.out).toContain('is English');
    expect(enRes.out).toContain('0 normalization calls');
  });

  it('[V5-20:348] CB caller resolution and artifact version are real before the reuse counts as installed-consumer evidence', () => {
    // the CLI that answered is the packed artifact copy at the packed version
    expect(readJson(path.join(artifact, 'package', 'package.json')).version).toBe(vPack);
    expect(readJson(metaPath).version).toBe(vPack); // the install came from the same artifact
    // the installed runtime copy governs (load() prefers the project copy over the package copy)
    const instLang = path.join(proj, '.claude', 'ukit', 'runtime', 'mission', 'language.mjs');
    expect(fs.existsSync(instLang)).toBe(true);
    expect(sha256Hex(instLang)).toBe(sha256Hex(path.join(artifact, 'package', 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'language.mjs')));
    // the stored record resolves the real caller: source sha of the journaled prompt, producer naming the calling session
    const mid = missionId();
    const normDir = path.join(proj, '.ukit', 'storage', 'mission', mid, 'normalized');
    const rec = readJson(path.join(normDir, fs.readdirSync(normDir).find((f) => f.endsWith('.json') && !f.includes('intent'))));
    expect(rec.sourceSha256).toHaveLength(64);
    // caller resolution: the record's source sha is the text sha of the journaled prompt it was produced from
    const promptRow = promptRows(mid).find((p) => p.textSha256 === rec.sourceSha256);
    expect(promptRow).toBeTruthy();
    expect(promptRow.promptId).toMatch(/^P-\d+$/);
    expect(typeof rec.english).toBe('string');
    expect(rec.english.length).toBeGreaterThan(0);
    expect(String(rec.producer)).toContain('codex-'); // producer binds the CLI caller (session-pid), not a synthetic name
  });

  it('[V5-09:290] late results through the installed path: a dispatch start/end pair is recorded with its observed effect; a foreign session cannot end it', () => {
    const start = runCli(['dispatch', 'start', 'd1', 'Prepare the exporter notes for review']);
    expect(start.code).toBe(0);
    expect(start.out).toMatch(/dispatch d1 on goal/);
    // ownership: only the owning session may end the dispatch (late result protection)
    const foreign = runCli(['dispatch', 'end', 'd1', 'completed'], { session: 'other-role' });
    expect(foreign.code).toBe(1);
    expect(foreign.out).toContain('foreign-dispatch');
    const end = runCli(['dispatch', 'end', 'd1', 'completed']);
    expect(end.code).toBe(0);
    expect(end.out).toContain('completed');
    const status = runCli(['status']);
    expect(status.out).toContain('mission complete'); // the goal line renders from recorded state
  });

  it('[V5-01:150] custom settings stay effective along goal handoff through the normal dispatcher; restoring the default lifts the custom cap', () => {
    fs.writeFileSync(cfgFile(), JSON.stringify({ mission: { enabled: true }, orchestration: { maxConcurrentSubagents: 1 } }));
    const a = runCli(['dispatch', 'start', 'c1', 'Draft the exporter summary section']);
    expect(a.code).toBe(0);
    const b = runCli(['dispatch', 'start', 'c2', 'Draft the exporter appendix section']);
    expect(b.code).toBe(1); // the legitimate custom cap governed the normal dispatcher
    expect(b.out).toMatch(/REFUSED|cap 1/);
    expect(runCli(['dispatch', 'end', 'c1', 'completed']).code).toBe(0);
    fs.writeFileSync(cfgFile(), JSON.stringify({ mission: { enabled: true } })); // restore default settings
    const c = runCli(['dispatch', 'start', 'c3', 'Draft the exporter changelog section']);
    expect(c.code).toBe(0); // the default cap admits a second concurrent dispatch again
    expect(runCli(['dispatch', 'end', 'c3', 'completed']).code).toBe(0);
  });

  it('[V5-20:359] new owner steering reaches the active mission through the installed path, and a standing owner STOP refuses new dispatches', () => {
    const steer = runCli(['capture', 'Bổ sung yêu cầu: bảng báo cáo phải ký số trước khi gửi cho khách hàng']);
    expect(steer.code).toBe(0);
    expect(steer.out).toContain('prompt captured');
    const ids = promptIds(missionId());
    const raw = runCli(['raw', ids[ids.length - 1]]);
    expect(raw.out).toContain('ký số'); // the steering was journaled verbatim on the active mission
    const stop = runCli(['capture', 'DỪNG LẠI']); // a bare STOP phrase classifies as an owner STOP
    expect(stop.code).toBe(0);
    const refused = runCli(['dispatch', 'start', 'd9', 'Start another exporter task']);
    expect(refused.code).toBe(1);
    expect(refused.out).toContain('REFUSED'); // the standing STOP refuses new dispatches (ownership protection)
    expect(refused.out).toMatch(/owner|STOP|stop/i);
  });
});
