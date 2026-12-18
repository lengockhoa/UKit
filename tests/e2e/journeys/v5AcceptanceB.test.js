// V5 acceptance B (5.2.2): V5-07 Sol unavailable, V5-13 dead-code strict, V5-15 sibling-worktree refusal, V5-16 native handshake,
// V5-17 memory learn->recall, V5-18 index after edit, V5-19 telemetry trace, V5-20 language policy.
// Real bin/ukit + INSTALLED hooks/scripts in a clone of one golden install. Never calls the real Codex CLI or any network.
import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { cloneSandbox, installGolden, disposeGolden, cleanupAll, ukit, runInstalledHook, runNode, ROOT, TIMEOUT } from './_harness.js';

let golden;
beforeAll(() => { golden = installGolden('claude'); }, TIMEOUT);
afterAll(() => disposeGolden(golden));
afterEach(cleanupAll);

const SID = 'v5b-session';
const hook = (s, event, matcher, payload) => runInstalledHook(s, event, matcher, { session_id: SID, ...payload });

describe('V5-07 Sol via Codex (no CLI)', () => {
  it('advise with no codex on PATH reports unavailable, exits 3, and is not approval', () => {
    const s = cloneSandbox(golden);
    const empty = path.join(s.base, 'emptybin');
    fs.mkdirSync(empty);
    const r = runNode(s, ['.claude/ukit/runtime/sol-review.mjs', 'advise', '--stage', 'planning', '--question', 'is this plan ok?', '--json'], { env: { PATH: empty } });
    expect(r.status).toBe(3);
    const out = JSON.parse(r.stdout.trim().split('\n').pop());
    expect(out).toMatchObject({ status: 'unavailable', unavailableReason: 'no-cli' });
    expect(out.status).not.toBe('done');
    expect(JSON.stringify(out)).not.toMatch(/approved|ĐỒNG Ý/i);
  }, TIMEOUT);
});

describe('V5-13 Lean Code', () => {
  it('dead-code:strict is clean on this checkout', () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/dev/dead-code-check.mjs'), '--strict'], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT });
    expect(r.status, `${r.stdout}${r.stderr}`.slice(-600)).toBe(0);
  }, TIMEOUT);
});

describe('V5-15 worktree binding (installed PreToolUse Edit|Write)', () => {
  it('a bound task may write its own worktree; a sibling worktree write is refused', () => {
    const s = cloneSandbox(golden);
    const P = s.project;
    const git = (...a) => execFileSync('git', a, { cwd: P, stdio: 'pipe' });
    git('init', '-q'); git('config', 'user.email', 'e2e@example.com'); git('config', 'user.name', 'e2e');
    fs.writeFileSync(path.join(P, 'app.js'), 'export const a = 1;\n');
    git('add', 'app.js'); git('commit', '-qm', 'init');
    const A = `${P}-A`; const B = `${P}-B`;
    git('worktree', 'add', '-q', '-b', 'wa', A); git('worktree', 'add', '-q', '-b', 'wb', B);
    try {
      fs.mkdirSync(path.join(P, 'docs/AI_HANDOFF'), { recursive: true });
      fs.writeFileSync(path.join(P, 'docs/AI_HANDOFF/RUN.md'), 'Phase: implement\nCycle: 1\n');
      const alloc = path.join(P, '.ukit/storage/runs/worktree-allocations');
      fs.mkdirSync(alloc, { recursive: true });
      fs.writeFileSync(path.join(alloc, '1-TASK-1.json'), JSON.stringify({ relativePath: path.relative(P, A) }));
      const write = (dir) => hook(s, 'PreToolUse', 'Edit|Write', { tool_name: 'Write', tool_input: { file_path: path.join(dir, 'n.js'), content: 'x' } });
      const own = write(A);
      expect(own.status).toBe(0);
      const sibling = write(B);
      expect(sibling.status).not.toBe(0);
      expect(sibling.stdout + sibling.stderr).toMatch(/escapes project root/);
    } finally {
      fs.rmSync(A, { recursive: true, force: true });
      fs.rmSync(B, { recursive: true, force: true });
    }
  }, TIMEOUT * 2);
});

describe('V5-16 native prebuild (installed)', () => {
  it('install ships the host prebuild; the installed bridge handshakes protocol v2', () => {
    const s = cloneSandbox(golden);
    const manifest = JSON.parse(fs.readFileSync(path.join(s.project, '.claude/ukit/native/manifest.json'), 'utf8'));
    expect(manifest).toMatchObject({ protocol: 1, source: 'ukit-prebuilds' });
    expect(manifest.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(fs.existsSync(path.join(s.project, '.claude/ukit/native/ukit-native'))).toBe(true);
    const r = runNode(s, ['--input-type=module', '-e', `const n = await import(${JSON.stringify(path.join(s.project, '.claude/ukit/index/lib/native.mjs'))});
      console.log(JSON.stringify(await n.negotiateNativeProtocol({ env: process.env })));`]);
    const h = JSON.parse(r.stdout.trim().split('\n').pop());
    expect(h).toMatchObject({ ok: true, version: 2 });
    expect(h.protocols).toEqual([1, 2]);
    expect(h.capabilities).toEqual(expect.arrayContaining(['discover', 'hash', 'grep', 'impact']));
  }, TIMEOUT);
});

describe('V5-17 memory learn -> recall', () => {
  it('an approved learned rule is recalled by a fresh process', () => {
    const s = cloneSandbox(golden);
    const proposed = ukit(s, ['memory', 'propose', 'Always use streaming CSV writer for exports', '--category', 'style']);
    const id = proposed.out.match(/pc_\w+/)?.[0];
    expect(id).toBeTruthy();
    expect(ukit(s, ['memory', 'approve', id]).status).toBe(0);
    const recalled = ukit(s, ['memory', 'recall', 'streaming CSV writer exports']);
    expect(recalled.status).toBe(0);
    expect(recalled.out).toMatch(/streaming CSV writer/);
  }, TIMEOUT * 3);
});

describe('V5-18 source index after an edit', () => {
  it('refresh + query finds a symbol added after the first index', () => {
    const s = cloneSandbox(golden);
    fs.mkdirSync(path.join(s.project, 'src'), { recursive: true });
    fs.writeFileSync(path.join(s.project, 'src/a.js'), 'export function alphaWidget() { return 1; }\n');
    expect(runNode(s, ['.claude/ukit/index/refresh-index.mjs']).status).toBe(0);
    fs.writeFileSync(path.join(s.project, 'src/b.js'), 'export function zetaGizmoBuilder() { return 2; }\n');
    expect(runNode(s, ['.claude/ukit/index/refresh-index.mjs']).status).toBe(0);
    const q = runNode(s, ['.claude/ukit/index/query-index.mjs', 'zetaGizmoBuilder']);
    expect(q.status).toBe(0);
    expect(q.stdout).toMatch(/src\/b\.js[\s\S]*symbol_exact:zetaGizmoBuilder/);
  }, TIMEOUT * 2);
});

describe('V5-19 telemetry timeline', () => {
  it('one prompt hook chain appears as a single trace in the timeline', () => {
    const s = cloneSandbox(golden);
    expect(hook(s, 'UserPromptSubmit', null, { prompt: 'Please add pagination to the audit table.' }).status).toBe(0);
    const r = ukit(s, ['telemetry', 'timeline', '--session', SID, '--json']);
    expect(r.status).toBe(0);
    const { traces } = JSON.parse(r.stdout);
    expect(traces).toHaveLength(1);
    expect(traces[0].session).toBe(SID);
    expect(traces[0].traceId).toMatch(/^trace-/);
    expect(traces[0].hooks.length).toBeGreaterThanOrEqual(2);
    expect(new Set(traces[0].hooks.map((h) => h.event))).toEqual(new Set(['UserPromptSubmit']));
  }, TIMEOUT * 2);
});

describe('V5-20 language policy (installed hook + CLI)', () => {
  const VI = 'Hãy thêm nút xuất CSV vào trang báo cáo và kiểm tra phân trang cho bảng kiểm toán, nhớ viết thêm kiểm thử.';
  it('a VI master binds delivery vi / operating en and allows exactly one normalization', () => {
    const s = cloneSandbox(golden);
    hook(s, 'UserPromptSubmit', null, { prompt: VI });
    const missionDir = path.join(s.project, '.ukit/storage/mission');
    const mid = fs.readdirSync(missionDir).find((n) => n.startsWith('M-'));
    expect(JSON.parse(fs.readFileSync(path.join(missionDir, mid, 'language.json'), 'utf8'))).toMatchObject({ delivery: 'vi', operating: 'en' });
    expect(fs.readFileSync(path.join(missionDir, mid, 'journal.jsonl'), 'utf8')).toMatch(/"lang":"vi"/);
    fs.writeFileSync(path.join(s.project, 'en.md'), 'Add a CSV export button to the report page and check pagination on the audit table; also write tests.');
    const norm = (...x) => ukit(s, ['mission', 'normalize', '--prompt', 'P-1', '--file', 'en.md', '--session', SID, ...x]);
    expect(norm().out).toMatch(/English representation stored/);
    const second = norm();
    expect(second.status).toBe(1);
    expect(second.out).toMatch(/budget 1/);
  }, TIMEOUT * 3);
});
