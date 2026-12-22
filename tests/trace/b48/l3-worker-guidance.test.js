// V5-06 scoped working guidance: the SubagentStart step hands a worker the guidance of its own dispatch, bounded, and guesses nothing.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, setup } from '../../mission/_wp3-helpers.js';
import { dispatchStep, workerGuidanceStep, WORKER_GUIDANCE_CAP } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
afterEach(cleanRoots);
const PROMPT = 'Fix add() in src/a.js so it returns the sum. Every new comment must start with ZETA-MARK. Do not edit README.md.';
const start = (c, id, type, task) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { subagent_type: type, description: 'work', prompt: `${task ? `[ukit-task ${task}] ` : ''}do the assigned part` } } });
const payload = (c, type) => ({ hook_event_name: 'SubagentStart', session_id: c.sessionKey, agent_type: type });
const guide = (c, type) => workerGuidanceStep({ projectRoot: c.projectRoot, payload: payload(c, type) });
const captured = async (text = PROMPT) => { const c = await setup(); await feed(c, text); return c; };

describe('worker guidance', () => {
  it('V5-06 a worker bound to a task receives that task requirement, the owner limits and the proof it must return', async () => {
    const c = await captured();
    await start(c, 'a1', 'bug-debugger', 'T-1');
    const g = await guide(c, 'bug-debugger');
    expect(g).toContain('task="T-1"');
    expect(g).toContain('Fix add() in src/a.js so it returns the sum');
    expect(g).toMatch(/limits and constraints in force:\n- R-2: Every new comment must start with ZETA-MARK\n- R-3: Do not edit README\.md/);
    expect(g).toContain('return proof: evidence for AC-1');
  });
  it('V5-06 an unbound or ambiguous worker receives the owner limits only, never a guessed task', async () => {
    const c = await captured();
    await start(c, 'u1', 'Explore', null);
    await start(c, 'a1', 'bug-debugger', 'T-1');
    await start(c, 'a2', 'bug-debugger', 'T-2');
    for (const type of ['Explore', 'bug-debugger']) {
      const g = await guide(c, type);
      expect(g).toContain('Do not edit README.md');
      expect(g).not.toMatch(/task="|requirement excerpts/);
    }
  });
  it('V5-06 another session and a prompt without limits add nothing', async () => {
    const c = await captured();
    expect(await workerGuidanceStep({ projectRoot: c.projectRoot, payload: { ...payload(c, 'Explore'), session_id: 'other' } })).toBe('');
    expect(await guide(await captured('Fix add() in src/a.js'), 'Explore')).toBe('');
  });
  it('V5-06 guidance stays bounded for oversized requirements', async () => {
    const c = await captured(Array.from({ length: 12 }, (_, i) => `Do not edit file${i}.md ${'because it is generated '.repeat(30)}.`).join('\n'));
    const g = await guide(c, 'Explore');
    expect(g.length).toBeGreaterThan(200);
    expect(g.length).toBeLessThanOrEqual(WORKER_GUIDANCE_CAP + 30);
    expect(g.endsWith('</ukit-worker-guidance>')).toBe(true);
  });
  it('V5-06 the shipped SubagentStart step delivers owner rules and guidance together, and still delivers the rules when the mission runtime is broken', async () => {
    const c = await captured();
    fs.cpSync(path.join(ROOT, 'template_project/.claude'), path.join(c.projectRoot, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(c.projectRoot, 'PROJECT_IMPORTANT.md'), 'Owner rule: ship to npm.\n');
    const run = () => {
      const code = "import(process.argv[1]).then((m) => m.runHook({ projectRoot: process.argv[2], payload: JSON.parse(process.argv[3]) })).then((r) => process.stdout.write(r.stdout))";
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, path.join(c.projectRoot, '.claude/hooks/project-important-subagent.mjs'), c.projectRoot, JSON.stringify(payload(c, 'Explore'))], { encoding: 'utf8' });
      return JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
    };
    const both = run();
    expect(both).toContain('Owner rule: ship to npm.');
    expect(both).toContain('ZETA-MARK');
    fs.writeFileSync(path.join(c.projectRoot, '.claude/ukit/runtime/mission/hooks.mjs'), 'throw new Error("broken");\n');
    const rulesOnly = run();
    expect(rulesOnly).toContain('Owner rule: ship to npm.');
    expect(rulesOnly).not.toContain('ZETA-MARK');
  });
});
