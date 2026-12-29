// What counts as a run of reads and commands (40 cases, unit). The compaction report and the advice share it.
import { describe, expect, it } from 'vitest';
import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';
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

describe('when a run is worth a subagent', () => {
  const add = (run, count, tokens, from = 0) => Array.from({ length: count }, (_, i) => run.add(from + i, tokens));

  it('once, at the 8th request', () => {
    expect(add(createRun(), 20, 2_000).flatMap((v, i) => (v ? [i + 1] : []))).toEqual([RUN_REQUESTS]);
  });
  it('later when the size comes later, never for tiny results', () => {
    expect(add(createRun(), 20, RUN_TOKENS / 10).indexOf(true)).toBe(9);
    expect(add(createRun(), 20, 200)).not.toContain(true);
  });
  it('several calls of one request count once', () => {
    const run = createRun();
    expect(Array.from({ length: 20 }, () => run.add('same', 5_000))).not.toContain(true);
  });
  it('a muted call counts but is never the one', () => {
    const run = createRun();
    add(run, 7, 2_000);
    expect(run.add('failed', 2_000, true)).toBe(false);
    expect(run.add('next', 0)).toBe(true);
  });
  it('the end gives what a subagent would have kept out and starts over', () => {
    const run = createRun();
    add(run, 10, 2_000);
    expect(run.end()).toBe(20_000 - HELPER_REPLY);
    expect(add(run, 7, 2_000)).not.toContain(true);
    expect(run.end()).toBe(0);
    expect(add(run, 8, 2_000)[7]).toBe(true);
  });
});

it('ships the delegation advice on; only true or false is accepted', () => {
  expect(buildDefaultRuntimeConfig().tokenPipeline.delegationAdvice).toBe(true);
  const check = (delegationAdvice) => validateRuntimeConfig(buildDefaultRuntimeConfig({ tokenPipeline: { delegationAdvice } }));
  expect(check(false).valid).toBe(true);
  expect(check('no').valid).toBe(false);
});
