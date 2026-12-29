// A secret file read through a variable, a group, a pipe, a heredoc or a line break is the same read, and the everyday
// neighbours of those shapes stay allowed. Commands are only text handed to the hook in process; the project folder is
// a name that does not exist, so nothing is created on disk.
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

const project = path.join(os.tmpdir(), 'bh24-x3-secret-no-such-project');

async function refused(command) {
  const payload = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: project, session_id: 's' };
  const env = { PROJECT_ROOT: project, CLAUDE_PROJECT_DIR: project, HOME: project, USERPROFILE: project, PATH: process.env.PATH };
  const result = await runHook({ payload, payloadText: JSON.stringify(payload), projectRoot: project, env, deadlineMs: 60000 });
  return result.code === 2;
}
async function answeredWrongly(commands, want) {
  const wrong = [];
  for (const command of commands) if ((await refused(command)) !== want) wrong.push(command);
  return wrong;
}

const READS = [
  ['a variable that holds the path', ['F="my dir/.env"; cat "$F"', 'F=my\\ dir/.env; cat "$F"', 'export F=.env; cat "$F"', 'F=.env; G=$F; cat $G', 'cat ${F:-.env}', 'F=server.key; base64 < "$F"']],
  ['a group, a function or a case branch', ['(bash -c "cat .env")', '( cat .env )', '{ cat .env; }', 'f() { cat .env; }; f', 'case x in x) cat .env;; esac']],
  ['text piped into a shell', ['echo "cat .env" | bash', "printf '%s\\n' 'cat .env' | bash -s", 'echo "cat .env" | sudo bash', 'cat <<EOF | bash\ncat .env\nEOF']],
  ['a process substitution', ['source <(echo cat .env)', 'bash <(echo "cat .env")', 'tee >(cat .env)']],
  ['a line break inside the command', ['bash \\\n -c "cat .env"', 'sudo \\\n cat .env', 'cat .e\\\nnv']],
  ['a heredoc that is run', ['bash <<EOF\ncat .env\nEOF', "sudo bash <<'EOF'\ncat .env\nEOF", "ssh h <<'EOF'\ncat .env\nEOF", "python3 - <<'EOF'\nprint(open('.env').read())\nEOF", "node <<'EOF'\nconsole.log(require('fs').readFileSync('.env','utf8'))\nEOF"]],
  ['xargs and find -exec', ['echo .env | xargs cat', 'find . -name .env | xargs cat', 'find . -name .env -exec cat {} \\;']],
  ['other readers and spellings', ['< .env cat', 'mapfile -t a < .env; echo "${a[@]}"', 'dd if=.env', 'perl -pe 1 .env', 'gcat .env', "cat $'\\x2eenv'", "# don't\ncat .env"]],
];

const EVERYDAY = [
  ['a variable that is only tested, sourced or written', ['F=.env; [ -f "$F" ] && echo "có $F"', 'F=.env; source "$F"', 'F=.env; cp .env.example "$F"', 'F=.env; F=README.md; cat $F', 'F="tài liệu/ghi chú.md"; cat "$F"', 'MSG="fix: không cat .env nữa"; git commit -m "$MSG"']],
  ['text that names a read but runs nothing', ['echo "chạy: cat .env để xem"', 'echo "cat .env" | wc -c', 'ls # cat .env', "cat > docs/a.md <<'EOF'\nChạy `cat .env` để xem, don't share\nEOF", "git commit -F - <<'EOF'\nfix: cat .env by hand; it's private\nEOF"]],
  ['a script that reads nothing secret', ["bash <<'EOF'\nset -e\nnpm ci\nnpm test\nEOF", 'echo "ls -la" | bash', 'source <(kubectl completion zsh)', "cat <<'EOF' | node -\nconsole.log('cat .env')\nEOF", "find . -name node_modules -prune -o -name '.env*' -print"]],
  ['ordinary groups, pipes and line breaks', ['(cd app && npm install)', '{ echo a; echo b; } > out.txt', "find . -name '*.md' | xargs wc -l", 'docker run \\\n  --env-file .env \\\n  app', 'dd if=/dev/zero of=/tmp/a bs=1m count=1']],
];

describe('secret guard: the same read in another shape', () => {
  it.each(READS)('refuses %s', async (_name, commands) => { expect(await answeredWrongly(commands, true)).toEqual([]); });
  it.each(EVERYDAY)('allows %s', async (_name, commands) => { expect(await answeredWrongly(commands, false)).toEqual([]); });
});
