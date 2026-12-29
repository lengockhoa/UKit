// A quote or a << in a shell comment starts nothing: it must neither hide the write on the next line nor block a read.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOOK = path.resolve(import.meta.dirname, '../../template_project/.claude/hooks/handoff-model-guard.sh');
let dir;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'x4-guard-')));
  for (const d of ['docs', 'src', '.ukit/storage']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const user = (content) => JSON.stringify({ type: 'user', sessionId: 's1', message: { role: 'user', content } });
  fs.writeFileSync(path.join(dir, 't.jsonl'), `${user('<command-name>/ukit:handoff-create</command-name>')}\n${user('look')}\n`);
});
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const guard = (command) => {
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, CLAUDE_PROJECT_DIR: dir, UKIT_HOOK_DEADLINE_MS: '30000' };
  delete env.UKIT_TIER_OVERRIDE;
  const input = JSON.stringify({ session_id: 's1', transcript_path: path.join(dir, 't.jsonl'), cwd: dir, tool_name: 'Bash', tool_input: { command } });
  return spawnSync('bash', [HOOK], { cwd: dir, env, encoding: 'utf8', input }).status;
};

it.each([
  'node -p 1 # see <<E\ntouch src/x\n',
  "python3 -V # don't\necho 1 > src/x\necho 'done'",
  'python3 x.py # <<EOF\necho 1 > src/x\nEOF',
  "python3 - <<EOF # don't\nprint(1)\nEOF\necho 1 > src/x",
  'node -p 1 \\# <<E\n1\nE\necho 1 > src/x',
  'node -p 1 a#b; echo 1 > src/x',
  // a # that is not a comment: read as one, the quotes after it pair up wrongly and hide the write
  'x=${l%% #*}; echo "\nnode a.js" > f; echo "done"',
  'l="a #b"; v=${l%% #*}; echo "run:\npython3 x.py" >> f && echo "ok"',
  'v=${a:-${b# #}}; echo "\nnode a.js" > f; echo "done"',
  'v=${l// #/ }; echo "\nnode a.js" > f; echo "done"',
  'v="${a:-"x # y"}"; echo "\nnode a.js" > f; echo "done"',
  'v=$(echo ${l%% #*}); echo "\nnode a.js" > f; echo "done"',
  "v=$'a\\' # b'; echo \"\nnode a.js\" > f; echo \"done\"",
  // an array subscript that is still open
  'a[b[0] # ]=1 & echo "\nnode a.js" > f; echo "done"',
  'a[\n # ]=1 & echo "\nnode a.js" > f; echo "done"',
  'a[b[0] + 1 # ]=1 & echo "\nnode a.js" > f; echo "done"',
  'x[a[0]\t#]=1 & echo "\nnode a.js" > f; echo "done"',
  'a\\\n[ # ]=1 & echo "\nnode a.js" > f; echo "done"',
  'x=$\\\n[ 1 # ] | cat; echo "\nnode a.js" > f; echo "done"',
  '$\\\n{ # } & echo "\nnode a.js" > f; echo "done"',
  'a[${b[0]} # ]+=1 & echo "\nnode a.js" > f; echo "done"',
  // both kinds in one command
  '# it\'s\nv=${l%% #*}; echo "\nnode a.js" > f; echo "done"',
  'v="${l%% #*}"; # "\necho "\nnode a.js" > f; # "\necho done',
])('blocks the write after a comment: %j', (command) => {
  expect(guard(command)).toBe(2);
});

it.each([
  "# don't stop\nnode -e 'console.log(3 > 2)'",
  "# it's here\npython3 - <<'EOF'\nprint(3 > 2)\nEOF",
  "python3 - <<'EOF' # don't\nprint(3 > 2)\nEOF",
  "ls # a <<E note\nnode -p '3 > 2'",
  'echo "a # b"; node -p "3 > 2"',
  'echo $#; node -p "3 > 2"',
  'v=${l%% #*}; node -p "3 > 2"',
  '# it\'s\nif (( ${#a} )); then ls; fi # it\'s ok\nnode -p "3 > 2"',
  'if [[ ${#a[@]} == 1 ]]; then { ls; }; fi # it\'s ok\nnode -p "3 > 2"',
  'if [ "$a" = b ]; then\n# it\'s ok\nnode -p "3 > 2"; fi',
])('lets a read with a comment run: %j', (command) => {
  expect(guard(command)).toBe(0);
});
