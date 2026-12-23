// omp runs the router inside its own process. When the hook deadline fires there, the run must end quietly:
// an unhandled rejection would reach the host process.
import { it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { cloneTree } from '../helpers/fastFixture.js';

const CORE = path.resolve('template_project/.claude/ukit/runtime/skill-router-core.mjs');
const DRIVER = `
  let rejected = 0; process.on('unhandledRejection', () => { rejected += 1; });
  const [core, root, hooks] = process.argv.slice(1);
  const { runSkillRouter } = await import(core);
  const run = (ms) => runSkillRouter({ projectRoot: root, stateFile: root + '/.claude/ukit/skill-router-state.json', hookDir: hooks,
    env: { ...process.env, HOME: root, UKIT_HOOK_DEADLINE_MS: ms },
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's', cwd: root, prompt: 'Implement the parser fix in src/parser.js and verify it.' }) });
  const cut = await run('20');
  await new Promise((r) => setTimeout(r, 500));
  const whole = await run('60000');
  console.log(JSON.stringify({ rejected, cut, whole: { exitCode: whole.exitCode, text: whole.stdout.length } }));`;

it('a router call cut by its deadline ends without an unhandled rejection, and the next call still routes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-router-deadline-'));
  try {
    cloneTree(path.resolve('template_project/.claude'), path.join(root, '.claude'));
    execFileSync('git', ['init', '-q'], { cwd: root, timeout: 20_000 });
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', DRIVER, '--', pathToFileURL(CORE).href, root, path.join(root, '.claude/hooks')], { encoding: 'utf8', timeout: 60_000 });
    const out = JSON.parse(r.stdout);
    expect(out.rejected).toBe(0);
    expect(out.cut).toMatchObject({ exitCode: 0, stdout: '' });
    expect(out.whole.exitCode).toBe(0);
    expect(out.whole.text).toBeGreaterThan(100);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}, 90_000);
