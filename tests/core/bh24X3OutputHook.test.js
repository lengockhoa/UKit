import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compressHookPayload } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const many = (count, make) => Array.from({ length: count }, (_, i) => make(i));
const store = (root, name) => path.join(root, '.ukit', 'storage', name);

describe('what the hook hands to the host', () => {
  let root;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-x3-hook-'));
    await fs.mkdir(store(root, 'cache'), { recursive: true });
  });
  afterEach(async () => fs.rm(root, { recursive: true, force: true }));

  const run = (harness, command, lines) => compressHookPayload({
    ukit_harness: harness, session_id: 's', tool_name: 'Bash', tool_input: { command }, tool_response: { stdout: lines.join('\n'), stderr: '' },
  }, { projectRoot: root });
  const containers = many(400, (i) => `service-${i} running port ${8000 + i}`);

  it('omp keeps the raw output when no log could be written', async () => {
    await fs.writeFile(store(root, 'cache/tee'), 'not a directory');
    expect(await run('omp', 'docker ps', containers)).toBe('');
  });

  it.each(['omp', 'claude-code'])('%s: a cut list says that it is cut', async (harness) => {
    expect(await run(harness, 'docker ps', containers)).toMatch(/Tee log: \S+\.log \(whole output; above is only a part\)/);
  });

  it.each(['omp', 'claude-code'])('%s: an output as short as its summary is left alone', async (harness) => {
    const errors = many(33, (i) => `src/mod-${i}/index.ts(${i + 1},5): error TS2322: Type 'nnnnnnnnnnnn${i}' is not assignable.`);
    expect(await run(harness, 'npx tsc --noEmit', [...errors, 'Found 33 errors.'])).toBe('');
  });

  const listing = [...many(200, (i) => `src/a${i}.js:${i}: TODO tidy ${i}`), '200 todos listed'];
  const warnings = [...many(300, (i) => `tests/test_${i}.py ....  [ ${i % 100}%]`),
    ...many(60, (i) => `tests/test_${i}.py::test_a\n  /usr/lib/python3/site-packages/x.py:${i}: DeprecationWarning: old api ${i}`),
    '=== 1200 passed, 60 warnings in 1.02s ==='];
  it.each([
    ['node scripts/todo.mjs', listing, '200 todos listed'],
    ['pytest', warnings, '1200 passed'],
  ])('a passing run is not filled with its own rows: %s', async (command, lines, end) => {
    // Claude Code sends no exit code; a failed command arrives as another event.
    const out = await compressHookPayload({
      ukit_harness: 'claude-code', session_id: 's', hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command },
      tool_response: { stdout: lines.join('\n'), stderr: '', interrupted: false },
    }, { projectRoot: root });
    expect(out).toContain(end);
    expect(out).not.toMatch(/more (?:error lines|findings)/);
    expect(out.length).toBeLessThan(2300);
  });

  it('a finding stays when nothing says that the run passed', async () => {
    const out = await run('codex', 'go vet ./...', [...many(200, (i) => `checked package number ${i}`), 'cmd/main.go:12:3: undefined: foo', ...many(60, (i) => `skipped file number ${i}`)]);
    expect(out).toContain('main.go:12:3: undefined: foo');
  });

  // The exit code is the one of `wait`, not of the check.
  it.each([
    ['go vet ./... & wait', true],
    ['go vet ./...&wait', true],
    ['cd api && go vet ./... 2>&1', false],
    ['go vet ./... &> /dev/stdout', false],
  ])('exit 0 of `%s` leaves the finding in: %s', async (command, kept) => {
    const lines = [...many(200, (i) => `checked package number ${i}`), 'cmd/main.go:12:3: undefined: foo', ...many(60, (i) => `skipped file number ${i}`)];
    const out = await compressHookPayload({
      ukit_harness: 'claude-code', session_id: 's', hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command },
      tool_response: { stdout: lines.join('\n'), stderr: '', interrupted: false },
    }, { projectRoot: root });
    expect(out).not.toBe('');
    expect(out.includes('main.go:12:3: undefined: foo')).toBe(kept);
  });

  it.each([true, false])('charges a repeated output again (promptCache %s)', async (promptCache) => {
    await fs.writeFile(store(root, 'config.json'), JSON.stringify({ compact: { enabled: true }, tokenPipeline: { outputCompression: true, promptCache } }));
    const estimate = async () => JSON.parse(await fs.readFile(store(root, 'cache/compact-pressure.json'), 'utf8')).sessions.s.sessionTokens;
    await run('claude-code', 'npm test', containers);
    const once = await estimate();
    await run('claude-code', 'npm test', containers);
    expect(await estimate()).toBe(once * 2);
  });
});
