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
  ['sed that prints although -i stands after the script', ['sed -n p secrets.json -i', 'sed -n p -- secrets.json -i', 'sed -n p credentials.json -i', 'F=secrets.json; sed -n p "$F" -i']],
  ['sed -i whose script copies, reads, runs or is unclear', ["sed -i 'w copy.txt' secrets.json", "sed -i 's/a/b/w copy.txt' secrets.json", "sed -i 'p;W copy.txt' secrets.json", "sed -i 'r secrets.json' notes.txt secrets.json", "sed -i '1e date' secrets.json", "sed -i -e 'w copy.txt' secrets.json", 'sed -i p secrets.json -e "w copy.txt"', 'sed -i -f a.sed secrets.json', 'sed -i "$S" secrets.json', "sed -i p 'w copy.txt' secrets.json", "sed -i 's/[/]/g;s/w copy/x/g' secrets.json"]],
  ['sed -i that leaves a second copy', ['sed -i.bak s/a/b/ secrets.json', 'sed -i .bak s/a/b/ secrets.json', 'sed --in-place=.bak s/a/b/ secrets.json', 'sed -i p p secrets.json']],
];

const EVERYDAY = [
  ['a variable that is only tested, sourced or written', ['F=.env; [ -f "$F" ] && echo "có $F"', 'F=.env; source "$F"', 'F=.env; cp .env.example "$F"', 'F=.env; F=README.md; cat $F', 'F="tài liệu/ghi chú.md"; cat "$F"', 'MSG="fix: không cat .env nữa"; git commit -m "$MSG"']],
  ['text that names a read but runs nothing', ['echo "chạy: cat .env để xem"', 'echo "cat .env" | wc -c', 'ls # cat .env', "cat > docs/a.md <<'EOF'\nChạy `cat .env` để xem, don't share\nEOF", "git commit -F - <<'EOF'\nfix: cat .env by hand; it's private\nEOF"]],
  ['a script that reads nothing secret', ["bash <<'EOF'\nset -e\nnpm ci\nnpm test\nEOF", 'echo "ls -la" | bash', 'source <(kubectl completion zsh)', "cat <<'EOF' | node -\nconsole.log('cat .env')\nEOF", "find . -name node_modules -prune -o -name '.env*' -print"]],
  ['an in-place edit, which prints nothing', ['sed -i s/a/b/ src/app.js', 'sed -i s/a/b/ .env', 'sed -i s/a/b/ secrets.json', "sed -i '' s/a/b/ secrets.json", 'sed -i.bak s/a/b/ src/app.js', "sed -i '' 's|^PORT=.*|PORT=3000|' .env", "sed -n -i '/^#/d' .env", 'F=.env; sed -i.bak s/a/b/ "$F"', 'F=.env; sed -i \'\' -e "s|^PORT=.*|PORT=$P|" "$F"']],
  ['find -exec on the other side of -o', ["find . -name .env -o -name '*.js' -exec cat {} +"]],
  ['ordinary groups, pipes and line breaks', ['(cd app && npm install)', '{ echo a; echo b; } > out.txt', "find . -name '*.md' | xargs wc -l", 'docker run \\\n  --env-file .env \\\n  app', 'dd if=/dev/zero of=/tmp/a bs=1m count=1']],
];

describe('secret guard: the same read in another shape', () => {
  it.each(READS)('refuses %s', async (_name, commands) => { expect(await answeredWrongly(commands, true)).toEqual([]); });
  it.each(EVERYDAY)('allows %s', async (_name, commands) => { expect(await answeredWrongly(commands, false)).toEqual([]); });
  // Every level meets the bodies inside it again. Measured against 2000 substitutions side by side, 400 nested ones cost
  // about 7 times as much when each body is read once, over 80 times when every level reads them anew.
  it('reads deeply nested substitutions once', async () => {
    const best = async (command, runs) => {
      let ms = Infinity;
      for (let i = 0; i < runs; i += 1) {
        const start = performance.now();
        await refused(command);
        ms = Math.min(ms, performance.now() - start);
      }
      return ms;
    };
    const flat = await best(`echo ${Array.from({ length: 2000 }, (_, i) => `"$(ls d${i})"`).join(' ')}`, 4);
    const nested = await best(`echo ${'"$('.repeat(400)}ls${')"'.repeat(400)}`, 2);
    expect(nested / Math.max(flat, 1)).toBeLessThan(25);
  }, 60000);
});
