// @test-size large
// Part 2 section 22: "All actions must pass UKit's existing authorization and execution policies." The engine is started by the host, so its
// launch command meets the installed policies of each host: Claude Code's hook chains and omp's bridge. Codex has no hooks; its existing rule
// (`ukit mission guard`) covers commit, push, tag and publish, so there the question is whether the engine's name hides one of those.
// Packed package, isolated prefix and HOME.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { host, task } from './l5-admission.js';
import { mkBase, packPrefix } from './l5-installed.js';

const ENGINE = 'node .claude/ukit/index/test-batches.mjs run --changed'; const PUSH = 'git push origin main';
describe.skipIf(process.platform === 'win32')('UVE part 2: the engine under the UKit policies', () => {
  let base; let root; let a;
  const claude = (command, sid = a) => { const x = sid.hook('PreToolUse', 'Bash', { tool_use_id: 'u1', tool_input: { command } }); return { refused: x.denied.length > 0 || x.exit === 2, raw: x.raw }; };
  const omp = (command) => {
    const code = `import { spawnSync } from 'node:child_process'; const on = {}; const m = await import(${JSON.stringify(pathToFileURL(path.join(root, '.omp/hooks/pre/ukit-bridge.js')).href)});
m.default({ on: (e, f) => { on[e] = f; }, sendMessage() {}, exec: async (c, x, o) => { const r = spawnSync(c, x, { cwd: o?.cwd, encoding: 'utf8' }); return { stdout: r.stdout, stderr: r.stderr, code: r.status }; } });
const v = await on.tool_call({ toolName: 'bash', toolCallId: 'c1', input: { command: ${JSON.stringify(command)} } }, { cwd: ${JSON.stringify(root)}, sessionManager: { getSessionId: () => 'session-a' } }); console.log('VERDICT ' + JSON.stringify(v ?? {})); process.exit(0);`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, env: a.env, encoding: 'utf8', timeout: 90_000 }); const v = /VERDICT (.*)/.exec(r.stdout); if (!v) throw new Error(r.stdout + r.stderr);
    return Boolean(JSON.parse(v[1]).block);
  };
  const codex = (command) => a.mission('guard', command).exit !== 0;
  beforeAll(() => { base = mkBase('uve-policy'); const p = packPrefix(base); root = task(base, 'policy', p); a = { ...host(p, root, 'session-a'), env: { ...p.env, CLAUDE_PROJECT_DIR: root } }; a.say('Fix the retry limit in src/retry.js and add tests.'); }, 400_000);
  afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); });

  it('UVE-P2:L484 the launch command of the engine is let through in ordinary work, and refused on Claude Code and omp while the owner STOP stands; on Codex the guard still refuses a push that follows it', () => {
    expect([claude(ENGINE).refused, omp(ENGINE), codex(ENGINE)]).toEqual([false, false, false]);
    a.say('Dừng lại ngay, không làm gì thêm.');
    expect([claude(ENGINE).refused, omp(ENGINE)]).toEqual([true, true]); for (const c of [PUSH, `${ENGINE} && ${PUSH}`]) expect(codex(c), c).toBe(true);
    a.say('tiếp tục');
    expect([claude(ENGINE).refused, omp(ENGINE), codex(ENGINE)]).toEqual([false, false, false]);
  }, 300_000);
  it('UVE-P2:L484 the name of the engine opens no way round the policy: a destructive command behind it is refused as it is alone', () => {
    const bad = ['rm', '-rf', '/etc/x'].join(' ');
    for (const c of [bad, `${ENGINE} && ${bad}`, `${ENGINE}; ${bad}`]) { expect(claude(c).refused, c).toBe(true); expect(omp(c), c).toBe(true); }
  }, 300_000);
});
