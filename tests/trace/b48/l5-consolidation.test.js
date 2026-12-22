// @test-size large
// V5-13: one real consolidation of shipped code. Until 5.2.39 the reviewer command carried its own copy of the advisor's
// file-name filter; the copies had drifted apart and a build .npmrc reached the reviewer. The installed package is run
// here as it ships and with that old copy put back; the two published packages around the change are in the evidence file.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO, commitAll, mkBase, packPrefix, project, readJson, ukit } from './l5-installed.js';
import { ADVISOR, REVIEW, activate, advise, crosswalk, crosswalkGaps, review, reviewerHost, seed, touch, usageProblems } from './l5-sol-filter.mjs';

const EV = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-path-filter.json'));
const PLAIN = ['src/app.js', 'docs/guide.md', 'src/fresh.js'];
const SENSITIVE = ['.env', 'ci/build.npmrc', 'certs/site.pem', 'deploy/id_rsa', 'ops/team.npmrc'];
const IMPORT = /, sensitivePath \} from '\.\/sol-advisor\.mjs';/;
let base; let prefix; let env; let clean; let now; let old; const run = {};

const copy = (name) => { const to = path.join(base, name); fs.cpSync(clean, to, { recursive: true, verbatimSymlinks: true }); return to; };
const edit = (root, rel, fn) => { const f = path.join(root, rel); const a = fs.readFileSync(f, 'utf8'); const b = fn(a); if (a === b) throw new Error(`no change in ${rel}`); fs.writeFileSync(f, b); };
const both = (root, name) => ({ review: review(root, env, path.join(base, 'out', name, 'review')), advise: advise(root, env, path.join(base, 'out', name, 'advise')) });

beforeAll(() => {
  base = mkBase('filter');
  prefix = packPrefix(base);
  env = { ...prefix.env, ...reviewerHost(base) };
  clean = project(base, 'clean', seed(), prefix);
  commitAll(clean); touch(clean); activate(clean, env);
  now = copy('now');
  old = copy('old');
  edit(old, REVIEW, (s) => s.replace(IMPORT, " } from './sol-advisor.mjs';").replace('// ---------- bundle ----------\n', (m) => m + EV.removedSource));
  run.now = both(now, 'now'); run.old = both(old, 'old');
}, 400_000);
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); });

describe('one file-name filter instead of two', { timeout: 200_000 }, () => {
  it('V5-13:281 V5-13:294 the reviewer and the advisor command both withhold every sensitive name and send every ordinary file', () => {
    for (const c of ['review', 'advise']) {
      expect(run.now[c], c).toMatchObject({ exit: 0, requests: 1 });
      expect(run.now[c].sent, c).toEqual(PLAIN);
      expect(run.now[c].named.sort(), c).toEqual([...SENSITIVE].sort());
    }
  });

  it('V5-13:257 V5-13:286 the shipped commands run only the kept filter; with the old copy back the reviewer runs its own and leaks', () => {
    for (const c of ['review', 'advise']) { expect(run.now[c].calls[REVIEW], c).toBe(0); expect(run.now[c].calls[ADVISOR], c).toBeGreaterThan(0); }
    expect(run.old.review.calls[REVIEW]).toBeGreaterThan(0);
    // The reviewer asks the same questions, plus two (old and new name) about the .npmrc the old copy let into the patch.
    expect(run.old.review.calls[REVIEW] + run.old.review.calls[ADVISOR]).toBe(run.now.review.calls[ADVISOR] + 2);
    expect(run.old.review.sent).toEqual(expect.arrayContaining(['ci/build.npmrc', 'ops/team.npmrc']));
    expect(run.old.advise.calls).toEqual(run.now.advise.calls);
    expect(run.old.advise.sent).toEqual(run.now.advise.sent);
    // The same before and after, observed on the published packages.
    const { before, after } = EV;
    expect([before.package.version, after.package.version]).toEqual(['5.2.39', EV.change.firstReleasedIn]);
    expect(before.runs.review.calls[REVIEW]).toBeGreaterThan(0);
    expect(after.runs.review.calls[REVIEW]).toBe(0);
    expect(before.runs.review.sent.filter((f) => !after.runs.review.sent.includes(f))).toEqual(['ci/build.npmrc', 'ops/team.npmrc']);
    expect(before.runs.advise).toEqual(after.runs.advise);
  });

  it('V5-13:261 V5-13:276 name copies agree or differ by input, the content scan answers another question, from real outputs', async () => {
    const at = (rel) => import(pathToFileURL(path.join(now, rel)).href);
    const kept = (await at(ADVISOR)).sensitivePath;
    const { scanText } = await at('.claude/ukit/runtime/sensitive-value-scanner.mjs');
    fs.writeFileSync(path.join(base, 'old-copy.mjs'), `import path from 'node:path';\nexport ${EV.removedSource}`);
    const former = (await import(pathToFileURL(path.join(base, 'old-copy.mjs')).href)).sensitivePath;
    const leaked = `token = "${['gh', 'p_'].join('')}${'aB3dE6gH9k'.repeat(4).slice(0, 36)}"\n`;
    const inputs = [['.env', 'plain'], ['a/server.key', 'plain'], ['a/id_ed25519', 'plain'], ['credentials.json', 'plain'], ['src/app.js', 'plain'], ['README.md', 'plain'], ['ci/build.npmrc', 'plain'], ['src/config.js', leaked]];
    const out = (fn) => inputs.map(([p, t]) => Boolean(fn(p, t)));
    const [k, f, scan] = [out(kept), out(former), out((_, t) => scanText(t).hasSecret)];
    expect(inputs.filter((_, i) => k[i] !== f[i]).map((x) => x[0])).toEqual(['ci/build.npmrc']);
    expect(k.slice(0, 7)).toEqual([true, true, true, true, false, false, true]);
    expect(scan).toEqual([false, false, false, false, false, false, false, true]);
    expect(k[7]).toBe(false);
    // Which package, host, inputs and exit code the recorded comparison belongs to.
    for (const r of [EV.before, EV.after]) { expect(usageProblems(r)).toEqual([]); expect([r.runs.review.exit, r.runs.advise.exit]).toEqual([0, 0]); }
    expect(EV.before.package.sha256).not.toBe(EV.after.package.sha256);
  });

  it('V5-13:241 V5-13:247 V5-13:256 owners and callers before the change are complete, and a missing one is noticed', () => {
    const { crosswalk: cw, runs } = EV.before;
    expect(cw.owners.map((o) => o.script)).toEqual(['sol-advisor.mjs', 'sol-review.mjs']);
    expect(new Set(cw.callers.map((c) => c.script))).toEqual(new Set(['sol-advisor.mjs', 'sol-review.mjs']));
    expect(crosswalkGaps(cw, runs)).toEqual([]);
    for (const o of cw.owners) {
      expect(crosswalkGaps({ ...cw, owners: cw.owners.filter((x) => x !== o) }, runs)).toEqual([`${o.script} ran a filter with no recorded owner`]);
      expect(crosswalkGaps({ ...cw, callers: cw.callers.filter((c) => c.script !== o.script) }, runs)).toHaveLength(1);
      expect(EV.provingTestsBefore.some((t) => t.covers.startsWith(o.script))).toBe(true);
    }
    // The same reader on the project installed here: one owner, the same two callers.
    const cur = crosswalk(path.join(now, '.claude/ukit/runtime'));
    expect(cur.owners.map((o) => o.script)).toEqual(['sol-advisor.mjs']);
    expect(crosswalkGaps(cur, run.now)).toEqual([]);
    expect(crosswalkGaps(cur, run.old)).toEqual(['sol-review.mjs ran a filter with no recorded owner']);
    expect(crosswalkGaps(crosswalk(path.join(old, '.claude/ukit/runtime')), run.old)).toEqual([]);
  });

  it('V5-13:253 V5-13:258 use before the change is a finished run of a named package; a plan or a log line is refused', () => {
    expect(usageProblems(EV.before)).toEqual([]);
    expect(EV.before.package.sha256).toBe('cbd032ccd75601038c9b7b3511bd8d3ca886762daa9d6c4042cd86780070cfa8');
    expect(EV.before.host).toMatchObject({ platform: 'darwin', arch: 'arm64' });
    const { runs, ...rest } = EV.before;
    expect(usageProblems({ ...rest, plan: 'sol-review final will be run' })).toEqual(['review: no terminal result', 'advise: no terminal result']);
    expect(usageProblems({ ...rest, runs: { review: { exit: 0, log: 'review done', requests: 0, calls: {} }, advise: runs.advise } })).toEqual(['review: nothing observed running']);
    expect(usageProblems({ ...EV.before, package: { version: '5.2.39' } })).toEqual(['no package digest']);
    // What this run observed passes the same reader.
    expect(usageProblems({ ...rest, runs: run.now })).toEqual([]);
  });

  it('V5-13:052 each of the three edits of the change is needed: without any one of them the reviewer command does not start', () => {
    expect(EV.change).toMatchObject({ linesAdded: 3, linesRemoved: 10, runtimeFilesAdded: [], runtimeFilesRemoved: [] });
    expect(EV.change.productFiles).toHaveLength(2);
    const status = (root) => spawnSync(process.execPath, [path.join(root, REVIEW), 'status', '--session', 'l5-session'], { cwd: root, env: { ...env, CLAUDE_CODE_SESSION_ID: 'l5-session' }, encoding: 'utf8', timeout: 60_000 });
    expect(status(now).status).toBe(0);
    const noExport = copy('no-export'); edit(noExport, ADVISOR, (s) => s.replace('export function sensitivePath(', 'function sensitivePath('));
    expect(status(noExport).stderr).toMatch(/does not provide an export named 'sensitivePath'/);
    const keptCopy = copy('kept-copy'); edit(keptCopy, REVIEW, (s) => s.replace('// ---------- bundle ----------\n', (m) => m + EV.removedSource));
    expect(status(keptCopy).stderr).toMatch(/'sensitivePath' has already been declared/);
    const noImport = copy('no-import'); edit(noImport, REVIEW, (s) => s.replace(IMPORT, " } from './sol-advisor.mjs';"));
    expect(review(noImport, env, path.join(base, 'out/no-import'))).toMatchObject({ exit: 3, requests: 0 });
  });

  it('V5-13:082 a separate filter module would work as well; the shipped scripts use the existing owner and add no file', () => {
    const extra = copy('extra-module');
    const source = fs.readFileSync(path.join(now, ADVISOR), 'utf8').match(/^export function sensitivePath[\s\S]*?^\}\n/m)[0];
    fs.writeFileSync(path.join(extra, '.claude/ukit/runtime/path-filter.mjs'), `import path from 'node:path';\n${source}`);
    edit(extra, REVIEW, (s) => s.replace(IMPORT, " } from './sol-advisor.mjs';\nimport { sensitivePath } from './path-filter.mjs';"));
    edit(extra, ADVISOR, (s) => s.replace(source, "import { sensitivePath } from './path-filter.mjs';\n"));
    const alt = both(extra, 'extra');
    for (const c of ['review', 'advise']) expect(alt[c].sent, c).toEqual(run.now[c].sent);
    expect(fs.readFileSync(path.join(now, REVIEW), 'utf8')).toMatch(IMPORT);
    expect(crosswalk(path.join(now, '.claude/ukit/runtime')).owners).toHaveLength(1);
    expect(EV.change.runtimeFilesAdded).toEqual([]);
  });

  it('V5-13:297 a changed filter reaches both commands; a broken one stops them, not the hooks, the index or the task state', () => {
    const wider = copy('wider'); edit(wider, ADVISOR, (s) => s.replace('  if (/^\\.env/i.test(b)) return true;', "  if (/^\\.env/i.test(b) || b === 'guide.md') return true;"));
    const w = both(wider, 'wider');
    for (const c of ['review', 'advise']) expect(w[c].sent, c).toEqual(PLAIN.filter((f) => f !== 'docs/guide.md'));
    const broken = copy('broken'); edit(broken, ADVISOR, (s) => s.replace('export function sensitivePath(rel) {', 'export function sensitivePath(rel) { throw new Error("filter broken");'));
    const task = path.join(broken, '.ukit/storage/sol-review/l5-session.json'); const goal = () => { const s = readJson(task); return s.tasks[s.activeTaskId].goal; };
    const before = goal();
    const b = both(broken, 'broken');
    for (const c of ['review', 'advise']) { expect(b[c].exit, c).toBe(3); expect(b[c].requests, c).toBe(0); }
    expect(goal()).toBe(before);
    const hooks = readJson(path.join(broken, '.claude/settings.json')).hooks;
    const prompt = spawnSync('sh', ['-c', hooks.UserPromptSubmit[0].hooks[0].command], { cwd: broken, env: { ...env, CLAUDE_PROJECT_DIR: broken }, input: JSON.stringify({ session_id: 'other', cwd: broken, hook_event_name: 'UserPromptSubmit', prompt: 'fix the bug in src/app.js' }), encoding: 'utf8', timeout: 60_000 });
    expect(prompt.status).toBe(0); expect(prompt.stdout).toMatch(/ukit/i);
    expect(spawnSync(process.execPath, [path.join(broken, '.claude/ukit/index/build-index.mjs')], { cwd: broken, env, encoding: 'utf8', timeout: 60_000 }).status).toBe(0);
    const q = spawnSync(process.execPath, [path.join(broken, '.claude/ukit/index/query-index.mjs'), 'app.js'], { cwd: broken, env, encoding: 'utf8', timeout: 60_000 });
    expect(q.stdout).toContain('src/app.js');
    expect(ukit(prefix, broken, ['status']).status).toBe(0);
  });
});
