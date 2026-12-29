// What counts as a run of reads and commands (40 cases, unit), as the compaction report counts it.
import { describe, expect, it } from 'vitest';
import { callKind, createRun, HELPER_REPLY, RUN_REQUESTS, RUN_TOKENS } from '../../template_project/.claude/ukit/runtime/read-runs.mjs';

describe('what a call does to a run', () => {
  it.each([
    ['Read', { file_path: 'src/a.js' }, 'read'],
    ['Grep', { pattern: 'x' }, 'read'],
    ['Bash', { command: 'grep -n "a > b" src/*.js | head' }, 'read'],
    ['Bash', { command: 'git stash list 2>/dev/null && git -C a branch -a' }, 'read'],
    ['Bash', { command: 'git log --oneline -5 && git diff HEAD~1' }, 'read'],
    ['Bash', { command: "rg 'git commit' docs" }, 'read'],
    ['Bash', { command: 'for f in a b; do sed -n 1,20p "$f"; done' }, 'read'],
    ['exec_command', '{"cmd":"cat src/a.js"}', 'read'],
    ['shell', { command: ['bash', '-lc', 'ls src'] }, 'read'],
    ['Edit', { file_path: 'src/a.js' }, 'end'],
    ['apply_patch', '*** Begin Patch', 'end'],
    ['Agent', { prompt: 'x' }, 'end'],
    ['task', {}, 'end'],
    ['Bash', { command: "sed -i '' s/a/b/ src/a.js" }, 'end'],
    ['Bash', { command: 'git add -A && git commit -m x' }, 'end'],
    ['Bash', { command: 'cat <<EOF > src/a.js\nx\nEOF' }, 'end'],
    ['Bash', { command: "python3 -c \"open('a.txt', 'w').write('x')\"" }, 'end'],
    ['Bash', { command: "find . -name '*.js' -exec sed -i s/a/b/ {} +" }, 'end'],
    ['Bash', { command: 'find . -name x -delete' }, 'end'],
    ['Bash', { command: 'bash -c "sed -i s/a/b/ f"' }, 'end'],
    ['Bash', { command: 'npx eslint --fix src' }, 'end'],
    ['Bash', { command: 'gofmt -w a.go' }, 'end'],
    ['Bash', { command: 'echo x > $OUT' }, 'end'],
    ['Bash', { command: 'git log -1 && git tag v1' }, 'end'],
    ['Bash', { command: 'git branch -D x' }, 'end'],
    ['Bash', { command: 'node check.mjs > /tmp/out.txt' }, 'end'],
    ['Bash', { command: 'npm test 2>&1 | tail -20' }, 'skip'],
    ['Bash', { command: 'cd a && cargo build' }, 'skip'],
    ['Bash', { command: 'sleep 30; tail -3 run.log' }, 'skip'],
    ['Bash', { command: 'gh run view 12' }, 'skip'],
    ['Bash', { command: 'npm test', run_in_background: true }, 'skip'],
    ['Read', { file_path: '/tmp/x/tasks/abc.output' }, 'skip'],
    ['TodoWrite', {}, 'skip'],
    [undefined, null, 'skip'],
  ])('%s %j: %s', (name, input, kind) => expect(callKind(name, input)).toBe(kind));
});

it('commands that write under a reading or testing name end a run', () => {
  const kinds = (list) => list.map((command) => callKind('Bash', { command }));
  expect(new Set(kinds([
    'npm run lint:fix', 'yarn check:write', 'pnpm test:update', 'npm run build:format', 'npx vitest run -u', 'yarn test --updateSnapshot',
    "sed -n '/x/w out.txt' a", "sed 's/a/b/gw out.txt' a", "sed -n '1,5 w out.txt' a", "awk -i inplace '{print}' a",
  ]))).toEqual(new Set(['end']));
  expect(kinds(['npm run lint:js', "sed -n '/how we/p' a", "awk '{print $1}' a | sort -u", 'git -C wt diff'])).toEqual(['skip', 'read', 'read', 'read']);
});
it('a long row of options is read once', () => {
  const start = performance.now();
  for (const option of ['-a1 ', '-C a ', '-C ']) callKind('Bash', { command: `git ${option.repeat(1_900)}x` });
  expect(performance.now() - start).toBeLessThan(1_000);
});

describe('what a subagent would have kept out', () => {
  const run = (count, tokens, request = (i) => i) => {
    const one = createRun();
    for (let i = 0; i < count; i += 1) one.add(request(i), tokens);
    return one;
  };

  it('everything but its reply, from 8 requests and 8,000 tokens on', () => {
    expect(run(RUN_REQUESTS, RUN_TOKENS / 8).end()).toBe(RUN_TOKENS - HELPER_REPLY);
    expect(run(RUN_REQUESTS - 1, 2_000).end()).toBe(0);
  });
  it('nothing for tiny results', () => {
    expect(run(20, 200).end()).toBe(0);
  });
  it('several calls of one request count once', () => {
    expect(run(20, 5_000, () => 'same').end()).toBe(0);
  });
  it('the end starts over', () => {
    const one = run(10, 2_000);
    expect(one.end()).toBe(20_000 - HELPER_REPLY);
    expect(one.end()).toBe(0);
  });
});
