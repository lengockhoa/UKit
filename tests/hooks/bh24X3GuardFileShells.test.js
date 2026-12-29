// @test-serial
// A protected file written through a shell that is handed its script (`-lc`, a pipe, a heredoc) is the same write.
// Commands are only text; the project folder is a name that does not exist, so nothing is created on disk.
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateFileGuard } from '../../template_project/.claude/hooks/protect-files.mjs';
import { leadingEnd, stripLeading } from '../../template_project/.claude/hooks/delegation-gate.mjs';

const project = path.join(os.tmpdir(), 'bh24-x3-file-no-such-project');
const refused = (command) => Boolean(evaluateFileGuard({ tool_name: 'Bash', tool_input: { command }, cwd: project }, { projectRoot: project }));
const answeredWrongly = (commands, want) => commands.filter((command) => refused(command) !== want);

const WRITES = [
  ['a -c inside a flag cluster', ["bash -lc 'echo A=1 > .env'", "zsh -ic 'cp a.txt .env'", "bash -o pipefail -ec 'mv a.txt .env'", "bash -s -c 'cp a.txt .env'", 'bash \\\n -lc "cp a.txt .env"']],
  ['text piped into a shell', ['echo "cp a.txt .env" | bash', "echo 'mv a.txt .env' | sudo sh", "printf '%s\\n' 'echo A=1 > .env' | bash -s", 'echo cp a.txt .env | sh -x']],
  ['a here-string', ["bash <<< 'cp a.txt .env'"]],
  ['a heredoc that is run', ['bash <<EOF\necho A=1 > .env\nEOF', "sh -s <<-'EOF'\n\tcp a.txt .env\n\tEOF", 'sudo bash <<EOF && echo ok\nmv a.txt .env\nEOF', 'cat <<EOF | bash\ncp a.txt .env\nEOF']],
];

const EVERYDAY = [
  ['text that never reaches a shell', ['echo "cp a.txt .env" | cat', 'echo "cp a.txt .env" || bash', 'echo "cp a.txt .env" | bash scripts/x.sh', 'cat <<EOF > docs/a.md\ncp a.txt .env\nEOF', "git commit -F - <<'EOF'\nfix: mv a.txt .env\nEOF"]],
  ['a heredoc that is input or a document', ["bash scripts/x.sh <<'EOF'\ncp a.txt .env\nEOF", "bash <<'EOF'\ncat > docs/a.md <<'X'\ncp a.txt .env\nX\nEOF", "cat <<'EOF' > docs/a.md\ncp a.txt .env\nEOF\nbash <<'EOF'\nnpm ci\nEOF"]],
  ['a script that writes ordinary files', ["bash -lc 'npm test'", "bash -lc 'cp a.txt b.txt'", 'echo "ls" | bash', "bash <<'EOF'\nset -e\necho xong > docs/ghi-chu.md\nEOF"]],
];

describe('file guard: a script handed to a shell', () => {
  it.each(WRITES)('refuses a write through %s', (_name, commands) => { expect(answeredWrongly(commands, true)).toEqual([]); });
  it.each(EVERYDAY)('allows %s', (_name, commands) => { expect(answeredWrongly(commands, false)).toEqual([]); });
});

describe('file guard: many leading words', () => {
  it('finds the command without copying the word list', () => {
    let copies = 0;
    const words = new Proxy([...Array(500).fill('sudo'), 'A=1', 'cp', 'a', 'b'], {
      get(target, key) {
        if (key === 'slice' || key === 'shift' || key === Symbol.iterator) copies += 1;
        return Reflect.get(target, key);
      },
    });
    expect(leadingEnd(words)).toBe(501);
    expect(copies).toBe(0);
    expect(stripLeading(['sudo', '-u', 'bob', 'tee', 'f'])).toEqual(['tee', 'f']);
  });

  // Eight times the words: about 8 times the work when each word is read once, about 64 times when the list is copied per word.
  it.each([['{ '], ['if ']])('grows with the length of a run of %j, not with its square', (unit) => {
    const best = (count) => Math.min(...[1, 2, 3].map(() => {
      const command = `${unit.repeat(count)}cp a.txt .env`;
      const start = performance.now();
      expect(refused(command)).toBe(true);
      return performance.now() - start;
    }));
    best(4000); // warm up
    expect(best(32000) / Math.max(best(4000), 1)).toBeLessThan(32);
  });
});
