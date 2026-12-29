// A secret file reaches the output, the clipboard or the terminal through tools that are not `cat`: an input redirect,
// a copy to /dev/stdout, an editor told to print, openssl. The everyday use of the same tools stays allowed. Commands
// are only text handed to the hook in process; the project folder is a name that does not exist.
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

const project = path.join(os.tmpdir(), 'bh24-x4-secret-no-such-project');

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

const READS = [
  ['an input redirect with no reader named', ['exec < .env; cat', 'exec 3< .env; cat <&3', '{ cat; } < .env', '< .env']],
  ['a copy to the output', ['cp .env /dev/stdout', 'sudo cp .env /dev/stdout', 'install .env /dev/stdout', 'cp ./app/.env.local /proc/self/fd/1']],
  ['an editor told to print', ['vim -c :p .env', 'vim -es "+%p" +q .env', 'ex -sc "%p|q" .env', 'vim -c "w !cat" -c q .env', 'vi -e -s -c "g/KEY/p" -c q .env']],
  ['the clipboard', ['pbcopy < .env', 'xclip -selection clipboard < .env', 'wl-copy < .env', 'clip.exe < .env']],
  ['openssl', ['openssl base64 -in .env', 'openssl enc -base64 -in .env', 'openssl rsa -in server.key', 'openssl pkcs12 -in x.p12 -nodes', 'openssl rsa -in server.key -out /dev/stdout']],
];
const ORDINARY = [
  ['an input redirect', ['exec < input.txt; cat', 'exec node server.js', 'exec > log.txt 2>&1', 'set -a; . ./.env; set +a; exec node app.js']],
  ['a copy', ['cp README.md /dev/stdout', 'cp .env.example /dev/stdout', 'install -m 600 .env /etc/app/.env']],
  ['an editor', ['vim .env', 'vim +10 .env', 'vim -c "set paste" .env', 'vim -es -c "%s/A=.*/A=1/" -c "wq" .env', 'vim -c :p README.md']],
  ['the clipboard', ['pbcopy < notes.txt', 'pbcopy < ~/.ssh/id_ed25519.pub', 'git diff | pbcopy']],
  ['openssl', ['openssl rsa -in server.key -pubout', 'openssl rsa -in server.key -check -noout', 'openssl enc -aes-256-cbc -pbkdf2 -in .env -out .env.enc', 'openssl x509 -in cert.pem -noout -text', 'openssl req -new -key server.key -out x.csr', 'openssl pkcs12 -in x.p12 -nokeys']],
];

describe('secret reads through other tools', () => {
  it.each(READS)('refuses %s', async (_name, commands) => {
    expect(await answeredWrongly(commands, true)).toEqual([]);
  });
  it.each(ORDINARY)('allows the everyday use of %s', async (_name, commands) => {
    expect(await answeredWrongly(commands, false)).toEqual([]);
  });
});
