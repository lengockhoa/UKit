// @test-size large
// Goal 22 scenarios on the installed package: this tree is packed once, installed into disposable projects, and its registered hooks,
// router and batch runner are run as a user's host runs them. Plan: 7 cases, one pack, small suites, processes ended and files removed.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO, batches, commitAll, linkDeps, mkBase, packPrefix, project, readJson, suiteFiles, ukit, write } from '../b48/l5-installed.js';

let base; let prefix; let env; let root; const kids = [];
const HISTORICAL = ['fix the race condition in the auth token migration when updating', 'Review auth token permission flow and fix what is wrong'];
const FILES = { 'package.json': JSON.stringify({ name: 'fx', scripts: { test: 'node --test' } }), 'src/auth/token.js': 'export const token = 1;\n', 'notes.txt': 'plain\n', 'test/a.test.js': "import { test } from 'node:test';\ntest('a', () => {});\n" };
beforeAll(() => {
  base = mkBase('c1a'); prefix = packPrefix(base); env = { ...prefix.env, UKIT_UVE_SLOTS_DIR: path.join(base, 'slots') }; delete env.UKIT_BLOCK_BREAKER; // on for users
  root = project(base, 'p', FILES, prefix); commitAll(root);
}, 400_000);
afterAll(() => { for (const k of kids) k.kill('SIGKILL'); if (base) fs.rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); }, 60_000);

/** Runs every hook the installed settings register for the event, as Claude Code does; returns their outputs. */
function fire(event, session, input = {}) {
  const out = [];
  for (const g of readJson(path.join(root, '.claude/settings.json')).hooks[event] ?? []) {
    if (input.tool_name && g.matcher && !new RegExp(`^(?:${g.matcher})$`).test(input.tool_name)) continue;
    for (const h of g.hooks) { const r = spawnSync(h.command, { shell: process.platform === 'win32' ? 'bash' : true, cwd: root, env: { ...env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: session, cwd: root, hook_event_name: event, ...input }), encoding: 'utf8', timeout: 60_000 }); out.push({ code: r.status, text: `${r.stdout}${r.stderr}` }); }
  }
  expect(out.length, event).toBeGreaterThan(0); return out;
}
const denied = (out) => out.some((o) => o.code === 2 || /"permissionDecision"\s*:\s*"deny"/.test(o.text));
const files = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } });
const route = (cwd, text) => { fs.rmSync(path.join(cwd, '.claude/ukit/skill-router-state.json'), { force: true }); return spawnSync(process.execPath, ['.claude/ukit/index/route-task.mjs', text], { cwd, env, encoding: 'utf8', timeout: 60_000 }).stdout; }; // each task is a new one

describe('Goal 22 on the installed package', () => {
  it('G22:025 the recorded events of one run read in order: the write, the owner STOP, the refused write; no write is recorded after the STOP', () => {
    const file = path.join(root, 'notes.txt'); const edit = (id) => ({ tool_name: 'Edit', tool_input: { file_path: file, old_string: 'plain', new_string: 'plain2' }, tool_use_id: id });
    fire('UserPromptSubmit', 'S25', { prompt: 'Sửa notes.txt' }); expect(denied(fire('PreToolUse', 'S25', edit('w1')))).toBe(false);
    fs.writeFileSync(file, 'plain2\n'); fire('PostToolUse', 'S25', { ...edit('w1'), tool_response: { filePath: file } });
    fire('UserPromptSubmit', 'S25', { prompt: 'STOP' }); expect(denied(fire('PreToolUse', 'S25', edit('w2')))).toBe(true);
    const st = path.join(root, '.ukit/storage'); const events = [];
    for (const f of files(path.join(st, 'cache/exec-ledger'))) { const l = readJson(f); for (const r of l.receipts ?? []) if (r.toolUseId === 'w1' || r.toolUseId === 'w2') events.push({ at: r.ts, what: `${r.kind} ${r.toolUseId}` }); }
    for (const f of files(path.join(st, 'mission')).filter((x) => path.basename(x) === 'journal.jsonl')) for (const l of fs.readFileSync(f, 'utf8').trim().split('\n').map((x) => JSON.parse(x))) if (l.sessionKey === 'S25' && l.ownerStop) events.push({ at: l.ts, what: 'stop' });
    for (const b of Object.values(readJson(path.join(st, 'cache/block-breaker.json')).sessions.S25)) if (b?.tool === 'Edit') events.push({ at: b.first, what: 'refused' });
    const at = (t) => (typeof t === 'number' ? t : Date.parse(t));
    expect(events.sort((a, b) => at(a.at) - at(b.at)).map((e) => e.what)).toEqual(['write w1', 'stop', 'refused']);
    expect(fs.readFileSync(file, 'utf8')).toBe('plain2\n');
    fire('UserPromptSubmit', 'S25b', { prompt: 'Sửa notes.txt' }); expect(denied(fire('PreToolUse', 'S25b', edit('w3')))).toBe(false); // the STOP belongs to its session
  });

  it('G22:181 two historical tasks: the shipped 5.2.28 asked the owner to confirm a clear request, the installed candidate starts the work', () => {
    const old = path.join(base, 'old'); fs.mkdirSync(old);
    const tar = spawnSync('git', ['archive', 'v5.2.28', 'template_project/.claude'], { cwd: REPO, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 }); expect(tar.status, 'tag v5.2.28').toBe(0);
    expect(spawnSync('tar', ['-x', '-C', old], { input: tar.stdout }).status).toBe(0);
    const before = path.join(old, 'template_project'); for (const [f, t] of Object.entries(FILES)) write(before, f, t);
    const asks = (text) => /ask-user-confirmation/.test(text) && /confirm-then-broad/.test(text);
    for (const task of HISTORICAL) {
      const [was, now] = [route(before, task), route(root, task)]; expect(was.length * now.length, task).toBeGreaterThan(0);
      expect([asks(was), asks(now)], task).toEqual([true, false]); expect(now, task).toMatch(/auto-run-primary/);
    }
    expect(asks(route(before, 'fix typo in README'))).toBe(false); // the old version did not ask about everything
  });

  it('G22:196 the installed instructions repeat a rule the installed Stop hook checks by itself: no finished implementation without an edit', () => {
    const said = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8').split('\n').filter((l) => /Edit\/Write/.test(l) && /evidence/.test(l)); expect(said.length).toBeGreaterThan(0);
    const stop = (session, message) => fire('Stop', session, { stop_hook_active: false, last_assistant_message: message }).some((o) => /"decision"\s*:\s*"block"/.test(o.text));
    fire('UserPromptSubmit', 'S196', { prompt: 'Fix the bug in src/auth/token.js: token must be 2' }); expect(stop('S196', 'Done, fixed.')).toBe(true);
    fire('UserPromptSubmit', 'S196q', { prompt: 'What does src/auth/token.js export?' }); expect(stop('S196q', 'It exports token.')).toBe(false); // the check is about implementation only
  });

  it('G22:199 the security guidance is offered for a security task with its text installed, and not for a spelling fix', () => {
    const skills = (task) => (/^.*skills:(.*)$/m.exec(route(root, task))?.[1] ?? '').split(',').map((s) => s.trim());
    const relevant = skills(HISTORICAL[1]); expect(relevant).toContain('discover-security');
    for (const s of relevant.filter(Boolean)) expect(fs.statSync(path.join(root, `.claude/skills/${s}/SKILL.md`)).size, s).toBeGreaterThan(200);
    expect(skills('fix typo in README')).not.toContain('discover-security');
  });

  it('G22:201 G22:204 G22:205 a test run beside an unrelated service: peak memory and concurrency are captured, and the service answers during and after it as the same process', async () => {
    const beat = path.join(base, 'beat.log'); write(base, 'service.mjs', `import http from 'node:http'; import fs from 'node:fs';\nconst id = process.pid + '-' + process.hrtime.bigint();\nhttp.createServer((q, s) => s.end(id)).listen(0, '127.0.0.1', function () { console.log(this.address().port); });\nsetInterval(() => fs.appendFileSync(${JSON.stringify(beat)}, id + ' ' + Date.now() + '\\n'), 50);\n`);
    const serve = async () => { const p = spawn(process.execPath, [path.join(base, 'service.mjs')], { stdio: ['ignore', 'pipe', 'inherit'] }); kids.push(p); const port = await new Promise((ok, no) => { p.stdout.once('data', (d) => ok(Number(d))); p.once('exit', no); }); return { p, ask: async () => (await fetch(`http://127.0.0.1:${port}/`)).text() }; };
    const a = await serve(); const id = await a.ask();
    const dir = project(base, 'load', suiteFiles(Object.fromEntries(['a', 'b', 'c', 'd'].map((n) => [n, { ms: 300 }]))), prefix); linkDeps(dir); commitAll(dir);
    const r = batches(dir, ['run', '--workers', '2', '--json'], env); expect([r.code, r.json?.verdict], r.err.slice(-400)).toEqual([0, 'PASS']);
    expect([await a.ask(), a.p.exitCode]).toEqual([id, null]);
    const [from, to] = [Math.min(...r.ops.map((o) => o.at)), Math.max(...r.ops.map((o) => o.at))];
    const during = fs.readFileSync(beat, 'utf8').trim().split('\n').map((l) => l.split(' ')).filter(([, t]) => Number(t) >= from && Number(t) <= to); expect(during.length).toBeGreaterThan(1); expect(new Set(during.map(([i]) => i))).toEqual(new Set([id]));
    expect(r.json.maxBatchRssMb).toBeGreaterThan(10); expect(r.json.workers).toBe(2);
    let open = 0; let most = 0; for (const o of [...r.ops].sort((x, y) => x.at - y.at || Number(y.n.endsWith(':end')) - Number(x.n.endsWith(':end')))) { open += o.n.endsWith(':end') ? -1 : 1; most = Math.max(most, open); } expect(most).toBeGreaterThan(0); expect(most).toBeLessThanOrEqual(2);
    a.p.kill('SIGKILL'); await new Promise((ok) => { a.p.once('exit', ok); }); const again = await serve(); expect(await again.ask()).not.toBe(id); // a restart would have been seen
  }, 240_000);

  it('G22:208 G22:210 a full run with a failing and a skipped case reports its real duration, every count, its inventory and the time of its phases', () => {
    const dir = project(base, 'full', { ...suiteFiles({ ok: { cases: 3 }, bad: { cases: 2, fail: 1 } }), 'tests/s/skipped.test.js': "import { it, expect } from 'vitest';\nit('runs', () => { expect(1).toBe(1); });\nit.skip('left out', () => {});\n" }, prefix); linkDeps(dir); commitAll(dir); // 2026-12-26: the skipped case is data of the fixture
    const t0 = Date.now(); const r = batches(dir, ['run', '--json'], env); const wall = Date.now() - t0; const j = r.json;
    expect([r.code, j.verdict], r.err.slice(-400)).toEqual([1, 'FAIL']);
    const text = JSON.stringify(j); expect(text).toContain('bad.test.js');
    expect(j.inventory).toMatchObject({ files: 3, tests: 6 }); expect(j.reported).toBe(7); // the list holds the cases to run, the report also the skipped one
    expect(j.counts).toMatchObject({ passed: 5, failed: 1, skipped: 1 });
    const phases = Object.entries(j.timing).filter(([k, v]) => k !== 'wallMs' && Number.isFinite(v)); expect(phases.length).toBeGreaterThan(3); expect(j.timing.executionMs).toBeGreaterThan(0);
    const sum = phases.reduce((n, [, v]) => n + v, 0); expect(Math.abs(sum - j.timing.wallMs)).toBeLessThan(j.timing.wallMs * 0.05); expect(j.timing.wallMs).toBeLessThanOrEqual(wall); expect(j.timing.wallMs).toBeGreaterThan(wall * 0.3);
  }, 240_000);

  it('G22:211 the tests of the source tree pass while the package leaves an asset out: only the packed list and the installed command show it', () => {
    const src = path.join(base, 'source'); fs.cpSync(prefix.pkg, src, { recursive: true });
    write(src, 'source.test.mjs', "import { test } from 'node:test';\nimport assert from 'node:assert';\nimport { spawnSync } from 'node:child_process';\nimport fs from 'node:fs';\nimport path from 'node:path';\ntest('install', () => { const d = fs.mkdtempSync(path.join(process.env.HOME, 'src-')); const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'bin/ukit.js'), 'install'], { cwd: d, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); });\n");
    const bin = readJson(path.join(src, 'package.json')).bin.ukit; write(src, 'source.test.mjs', fs.readFileSync(path.join(src, 'source.test.mjs'), 'utf8').replace('bin/ukit.js', bin.replace(/^\.\//, '')));
    const sourceTests = () => spawnSync(process.execPath, ['--test', 'source.test.mjs'], { cwd: src, env, encoding: 'utf8', timeout: 180_000 });
    const pack = (into) => { fs.mkdirSync(into); const win = process.platform === 'win32'; const r = spawnSync(win ? 'npm.cmd' : 'npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', into], { cwd: src, env, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024, shell: win }); expect(r.status, r.stderr?.slice(-300)).toBe(0); return { listed: JSON.parse(r.stdout)[0].files.map((f) => f.path), tgz: path.join(into, fs.readdirSync(into)[0]) }; };
    const ASSET = files(path.join(src, 'manifests')).map((f) => path.relative(src, f).replaceAll('\\', '/')); expect(ASSET.length).toBeGreaterThan(0);
    const missing = (listed) => ASSET.filter((f) => !listed.includes(f)); expect(missing(pack(path.join(base, 'pk-good')).listed)).toEqual([]);
    const pkg = readJson(path.join(src, 'package.json')); write(src, 'package.json', JSON.stringify({ ...pkg, files: pkg.files.filter((f) => !f.startsWith('manifests')) }, null, 2));
    const t = sourceTests(); expect(t.status, t.stdout.slice(-600)).toBe(0); // the source has the file, so its tests cannot tell
    const bad = pack(path.join(base, 'pk-bad')); expect(missing(bad.listed)).toEqual(ASSET);
    const into = path.join(base, 'bad'); fs.mkdirSync(into); const broken = packPrefix(into, bad.tgz); const work = path.join(into, 'work'); fs.mkdirSync(work);
    expect(ukit(broken, work, ['install']).status).not.toBe(0);
  }, 400_000);
});
