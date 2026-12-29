// Stacked launchers, versioned and nested publishers, a plain forced save in an editor, and code that names a call only
// in a string. Commands are text handed to the readers in process; nothing is executed.
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';
import { commandEffects } from '../../template_project/.claude/ukit/runtime/mission/effect-ban.mjs';

const effects = (command) => commandEffects(command).sort().join();
const project = path.join(os.tmpdir(), 'bh24-x4-second-no-such-project');
async function answeredWrongly(commands, want) {
  const wrong = [];
  for (const command of commands) {
    const payload = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: project, session_id: 's' };
    const env = { PROJECT_ROOT: project, CLAUDE_PROJECT_DIR: project, HOME: project, USERPROFILE: project, PATH: process.env.PATH };
    const result = await runHook({ payload, payloadText: JSON.stringify(payload), projectRoot: project, env, deadlineMs: 60000 });
    if ((result.code === 2) !== want) wrong.push(command);
  }
  return wrong;
}

describe('commandEffects: launchers', () => {
  it('reads a command with thousands of launchers instead of failing on it', () => {
    expect(effects(`git push origin main; ${'uvx '.repeat(4000)}`)).toBe('push');
    expect(effects(`${'uvx '.repeat(4000)}twine upload x`)).toBe('publish');
  });
  it('takes a command it cannot read to the end for any effect', () => {
    expect(effects(`${'yarn exec '.repeat(2000)}ls`)).toBe('commit,publish,push,tag');
  });
  it('reads a very long switch in linear time', () => {
    const started = performance.now();
    expect(effects(`git cherry-pick -${'n'.repeat(100000)}! a`)).toBe('commit');
    expect(performance.now() - started).toBeLessThan(2000);
  });
  it.each(['npx lerna@8 publish', 'npx npm@latest publish', 'yarn exec npm publish', 'npm exec npm publish', 'npm exec -c "npm publish"'])('%s publishes', (command) => {
    expect(effects(command)).toBe('publish');
  });
  it.each(['npx lerna@8 run build', 'npm exec npm publish --dry-run', 'yarn exec npm view x', 'npm exec vitest run', 'npm install -g npm@latest'])('%s does not', (command) => {
    expect(effects(command)).toBe('');
  });
});

describe('secret guard: second round', () => {
  it('allows a forced save, refuses one that shows the file', async () => {
    expect(await answeredWrongly(['vim -es -c "%s/A=.*/A=1/" -c "w!" -c "q" .env', 'vim +w! +q .env', 'vim -c "w! copy.txt" README.md'], false)).toEqual([]);
    expect(await answeredWrongly(['vim -c "w !cat" -c q .env', 'vim -c "w! /dev/stdout" -c q .env'], true)).toEqual([]);
  });
  it('allows code that only prints the text of a call', async () => {
    expect(await answeredWrongly([`python3 -c "print('os.system(\\"cat .env\\")')"`, `node -e "console.log('execSync(\\"cat .env\\")')"`], false)).toEqual([]);
  });
  it('refuses the other spellings of a subprocess', async () => {
    expect(await answeredWrongly([
      `python3 -c "import subprocess; print(subprocess.check_output(args=['cat', '.env']))"`,
      `python3 -c "import subprocess as s; print(s.check_output(['cat', '.env']))"`,
      `python3 -c "from subprocess import *; print(check_output('cat .env', shell=True))"`,
      `bun -e "console.log(Bun.spawnSync(['cat', '.env']).stdout.toString())"`,
    ], true)).toEqual([]);
    expect(await answeredWrongly([`python3 -c "import subprocess as s; s.run(['git', 'status'])"`, `bun -e "Bun.spawnSync(['ls'])"`], false)).toEqual([]);
  });
});
