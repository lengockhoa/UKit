import { describe, expect, it } from 'vitest';
import { compressToolOutput } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const many = (count, make) => Array.from({ length: count }, (_, i) => make(i));
const name = (i) => `zz_broken_${i}_end`;
const summarize = (command, failing, { count = 8, stream = 'stdout', head = [], tail = [] } = {}) => compressToolOutput({
  command,
  [stream]: [...many(200, (i) => `ok ${i} - fine ${i}`), ...head, ...many(count, (i) => failing(name(i), i)), ...tail].join('\n'),
}).summary;

describe('failing test names survive compression', () => {
  it.each([
    ['node tap', 'npm test', (n, i) => `    not ok ${300 + i} - ${n}`],
    ['node spec', 'node --test', (n) => `✖ ${n} (0.2ms)`],
    ['jest', 'npx jest', (n) => `  ● Suite › ${n}\n\n    expect(received).toBe(expected)`, ['Tests:       8 failed, 8 total']],
    ['vitest', 'npx vitest run', (n) => ` FAIL  tests/b.test.js > suite > ${n}`],
    ['cargo', 'cargo test', (n) => `test m::${n} ... FAILED`],
    ['go', 'go test ./...', (n) => `--- FAIL: ${n} (0.00s)`],
    ['pytest', 'pytest', (n) => `FAILED tests/test_x.py::${n} - assert 1 == 0`],
    ['unittest', 'python -m unittest', (n) => `FAIL: ${n} (t.T.${n})`],
    ['mocha', 'npx mocha', (n, i) => `    ${i + 1}) ${n}`, ['  8 failing']],
    ['dotnet', 'dotnet test', (n) => `  Failed Ns.Tests.${n} [2 ms]`],
    ['gradle', './gradlew test', (n) => `ATest > ${n}() FAILED`, ['8 tests completed, 8 failed']],
    ['maven', 'mvn test', (n) => `[ERROR] a.CTest.${n}  Time elapsed: 0.01 s  <<< FAILURE!`],
    ['phpunit', 'vendor/bin/phpunit', (n, i) => `${i + 1}) Tests\\FooTest::${n}`, ['There were 8 failures:']],
    ['rspec', 'bundle exec rspec', (n, i) => `rspec ./spec/a_spec.rb:${i} # Thing ${n}`],
  ])('%s', (_runner, command, failing, tail) => {
    for (const stream of ['stdout', 'stderr']) {
      const summary = summarize(command, failing, { stream, tail });
      expect(many(8, name).filter((n) => !summary.includes(n))).toEqual([]);
    }
  });

  it('says how many names it left out', () => {
    const summary = summarize('npm test', (n, i) => `not ok ${300 + i} - ${n}`, { count: 150 });
    const kept = many(150, name).filter((n) => summary.includes(n)).length;
    expect(kept + Number(/\+(\d+) more failed tests/.exec(summary)[1])).toBe(150);
    expect(summary.length).toBeLessThan(5000);
  });

  it('counts a failure printed twice once', () => {
    const summary = summarize('bundle exec rspec', (n, i) => `  ${i + 1}) Thing ${n}`, {
      count: 60,
      head: ['Failures:'],
      tail: ['60 examples, 60 failures', ...many(60, (i) => `rspec ./spec/a_spec.rb:${i} # Thing ${name(i)}`)],
    });
    const kept = many(60, name).filter((n) => summary.includes(n)).length;
    expect(kept + Number(/\+(\d+) more failed tests/.exec(summary)?.[1] ?? 0)).toBe(60);
  });

  it.each([
    ['a systemd unit list', 'systemctl status', (n) => `● ${n}.service - worker`],
    ['the next build legend', 'next build', (n) => `●  (SSG)      prerendered ${n}`],
    ['a numbered list under Failures:', './report.sh', (n, i) => `${i + 1}) ${n}`, ['Failures:']],
    ['a failed deploy step', './deploy.sh', (n, i) => `host${i} > step ${n} FAILED`],
  ])('names no failed test for %s', (_what, command, line, head) => {
    expect(summarize(command, line, { count: 60, head })).not.toContain('Failed test:');
  });

  it('keeps pytest parameter ids that hold spaces apart', () => {
    const summary = summarize('pytest', (n, i) => `FAILED tests/test_x.py::test_p[a b ${i}] - assert`, { count: 60 });
    expect(summary).toContain('test_p[a b 0]');
    expect(summary).toContain('test_p[a b 1]');
  });

  it('names every one of 30 pytest parameter ids that hold spaces', () => {
    const summary = summarize('pytest', (n, i) => `FAILED tests/test_x.py::test_p[a b ${i}] - assert`, { count: 30 });
    expect(many(30, (i) => `test_p[a b ${i}]`).filter((id) => !summary.includes(id))).toEqual([]);
  });

  it('reads a 200 KB line of brackets in linear time', () => {
    const started = Date.now();
    compressToolOutput({ command: './t', stdout: `Failed x${' ['.repeat(100000)}\n` });
    expect(Date.now() - started).toBeLessThan(10000);
  });

  it('does not call an ordinary numbered list failed tests', () => {
    const summary = summarize('yarn build', (n, i) => `${i + 1}) ${n}`);
    expect(summary).not.toContain('Failed test:');
  });
});
