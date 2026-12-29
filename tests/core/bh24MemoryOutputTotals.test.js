import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compressHookPayload, compressToolOutput } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const many = (make) => Array.from({ length: 200 }, (_, i) => make(i));

describe('run totals survive compression', () => {
  it.each([
    ['pytest -q', many((i) => `${'.'.repeat(60)} [ ${i % 100}%]`), '200 passed, 2 skipped in 1.23s'],
    ['python -m unittest', [...many((i) => `test_case_${i} (tests.T) ... ok`), 'Ran 200 tests in 0.1s', ''], 'OK'],
    ['go test ./...', many((i) => `--- PASS: TestX${i} (0.00s)`), 'ok  \texample.com/pkg\t0.5s'],
    ['yarn build', many((i) => `compiled chunk ${i} in module graph`), 'Found 3 errors in 2 files.'],
    ['npm test', many((i) => `✔ does thing number ${i} (0.1ms)`), 'ℹ pass 200'],
    ['npx jest', many((i) => `PASS src/a${i}.test.js`), 'Tests:       900 passed, 900 total'],
    ['yarn jest', many((i) => `PASS src/a${i}.test.js`), 'Test Suites: 200 passed, 200 total'],
    ['npx vitest run', many((i) => ` ✓ tests/a${i}.test.js (3 tests) 5ms`), 'Tests  600 passed (600)'],
    ['dotnet test', many((i) => `  Passed Ns.Tests.Case${i} [1 ms]`), 'Passed!  - Failed:     0, Passed:   200, Total:   200'],
    ['dotnet test --logger console', many((i) => `  Passed Ns.Tests.Case${i} [1 ms]`), 'Total tests: 208'],
    ['./gradlew test', many((i) => `ATest > case${i}() PASSED`), 'BUILD SUCCESSFUL in 12s'],
    ['mvn test', many((i) => `[INFO] Tests run: 1, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 0.01 s - in a.C${i}Test`), '[INFO] Tests run: 200, Failures: 0, Errors: 0, Skipped: 0'],
    ['vendor/bin/phpunit', many((i) => ` ✔ Case number ${i}`), 'FAILURES!'],
    ['bundle exec rspec', many((i) => `  does thing ${i}`), '200 examples, 0 failures'],
  ])('%s keeps its total line', (command, lines, total) => {
    const { summary } = compressToolOutput({ command, stdout: `${[...lines, total].join('\n')}\n` });
    expect(summary.replace(/\s+/g, ' ')).toContain(`- ${total.replace(/\s+/g, ' ')}`);
  });
});

describe('run totals on stderr survive compression', () => {
  it.each([
    ['npx jest', many((i) => `PASS src/a${i}.test.js`), 'Tests:       900 passed, 900 total'],
    ['python -m unittest -v', many((i) => `test_case_${i} (tests.T) ... ok`), 'OK'],
  ])('%s keeps its total line', (command, lines, total) => {
    const { summary } = compressToolOutput({ command, stderr: `${[...lines, total].join('\n')}\n` });
    expect(summary.replace(/\s+/g, ' ')).toContain(`- stderr: ${total.replace(/\s+/g, ' ')}`);
  });
});

describe('patch output', () => {
  it.each(['gh pr diff 12', 'git stash show -p'])('%s is passed through', async (command) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-diff-'));
    const stdout = `diff --git a/src/a.js b/src/a.js\n${many((i) => `-const v${i} = ${i};\n+const v${i} = ${i + 1};`).join('\n')}`;
    try {
      await expect(compressHookPayload({ tool_input: { command }, tool_response: { stdout, stderr: '' } }, { projectRoot: root }))
        .resolves.toBe('');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe('reused summaries', () => {
  it('never point at the log of an earlier, different output', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-tee-'));
    const run = async (state) => {
      const lines = Array.from({ length: 300 }, (_, i) => `service-${String(i).padStart(3, '0')}   image:latest   running`);
      lines[150] = `service-150   image:latest   ${state}`;
      const out = await compressHookPayload({ tool_input: { command: 'docker compose ps' }, tool_response: { stdout: lines.join('\n'), stderr: '' } }, { projectRoot: root });
      const log = /\.ukit\/storage\/cache\/tee\/[^\s"\\)]+/.exec(out)[0];
      return path.join(root, log);
    };
    try {
      const logs = { running: await run('running'), crashed: await run('crashed') };
      // read after both runs: the later one must not have touched the log the earlier message cites
      for (const [state, other] of [['running', 'crashed'], ['crashed', 'running']]) {
        const text = await fs.readFile(logs[state], 'utf8');
        expect(text).toContain(`service-150   image:latest   ${state}`);
        expect(text).not.toContain(`service-150   image:latest   ${other}`);
      }
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
