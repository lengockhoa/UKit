// Which line of a command's output reports a failure. One owner for the failed-test names of the
// compressed summary (output-compression.mjs) and the error lines a cut hides (bash-result-bound.mjs).
const ANSI_RE = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g;
const MAX_TESTED_CHARACTERS = 2000;

// A NUL is never text: UTF-16 output (a PowerShell 5 log, wsl.exe) has one after every character,
// and no error, path or count could be read in it.
export const stripAnsi = (value) => String(value ?? '').replaceAll('\0', '').replace(ANSI_RE, '');

// One failing test per line, as each runner writes it; group 1 is the test's name.
export const FAILED_TEST_PATTERNS = [
  /^not ok \d+ (?:- )?(?!.*# (?:TODO|SKIP)\b)(.+)$/i, // TAP (node --test)
  /^✖ (.+?) \([\d.]+m?s\)$/, // node --test spec
  /^[✕×✗] (.+?)(?: \(?[\d.]+ ?m?s\)?)?$/, // jest, vitest
  /^FAIL\s+\S+ > (.+)$/, // vitest
  /^test (\S+) \.\.\. FAILED$/, // cargo
  /^--- FAIL: (\S+)/, // go
  // pytest; a parameter id in brackets may hold spaces.
  /^FAILED ([^\s[]+::[^\s[]+(?:\[.*?\](?= - |$))?)/,
  /^(?:FAIL|ERROR): (\S+ \(\S+\))/, // unittest
  // No `[` inside the duration: every ` [` of a long line would rescan the rest of it.
  /^Failed (\S.*?) \[[^[\]]*\d ?m?s\]$/, // dotnet test
  /^\[ERROR\]\s+(\S+(?: \S+)?)\s+Time elapsed: .*<<< (?:FAILURE|ERROR)!/, // maven
  /^rspec \S+ # (.+)$/,
];
// Shapes that ordinary output shares (a status bullet, a numbered list, `a > b FAILED`) name a
// test only when the output also carries what their runner prints around them.
const GATED_FAILED_TEST_PATTERNS = [
  // jest; `●` also marks systemd units and the `next build` legend.
  { gate: /^(?:Test Suites:|Tests:|FAIL\s+\S+\.\w)/, pattern: /^● (?!Console$)(.+)$/ },
  // mocha, phpunit, rspec, jasmine: only a run that totals its failures.
  { gate: /^(?:\d+ failing\b|There (?:was|were) \d+ (?:failure|error)|\d+ (?:examples?|specs?), [1-9]\d* failures?\b)/, pattern: /^\d+\) (.+)$/ },
  { gate: /^\d+ tests? completed, \d+ failed/, pattern: /^(\S+ > .+?) FAILED$/ }, // gradle
];

export function failedTestPatterns(texts) {
  return [
    ...FAILED_TEST_PATTERNS,
    ...GATED_FAILED_TEST_PATTERNS.filter(({ gate }) => texts.some((text) => gate.test(text))).map(({ pattern }) => pattern),
  ];
}

const PASSED_RE = /^(?:[✓✔√]|ok \d|PASS\b|--- PASS|=== )/;
// Ordinary code says "error" all the time (`error: result.error,`), so every shape is anchored or
// carries what a tool prints around the word.
const FAILURE_PATTERNS = [
  // ERROR: …, [ERROR] …, 10:00:01 ERROR …, `… FAILED`; not a constant and not "FAILED: 0"
  /(?:^|[\s[|])(?:ERROR|FATAL|CRITICAL|PANIC|SEVERE|FAIL(?:ED|URES?)?)(?=$|[\s:\]!])(?!\s*=|:\s*(?:$|0\b))/,
  // error: …, error[E0308]: …, fatal: …, failed in …; an object key ends in a comma or bracket
  /^(?:\S+:\s+)?(?:error|fatal|panic|critical|failed|failure)(?:\[\w+\])?(?::\s+\S|\s+(?:in|to|at|while|when|during)\s).*[^,;{([]$/i,
  /^(?:(?:Uncaught|Caused by:|Exception in thread "[^"]*") )*[\w.$]*(?:Error|Exception)(?: \[\w+\])?: \S(?!.*[,;]$)/,
  /: (?:fatal )?error(?: [A-Z]+\d+)?: |\berror [A-Z]{1,6}\d{2,}\b/, // compilers
  /^(?:npm|yarn|pnpm) (?:error|ERR!)|\b(?:ELIFECYCLE|ERR_PNPM_\w+)\b/,
  /^thread '.*' panicked at|^Traceback \(|\bSegmentation fault\b|^(?:Bus error|Abort trap|Illegal instruction|Killed)(?::|$)/,
  /\*\*\* .*\bError \d+/, // make
  /^E {2,}\S/, // pytest
  /^[✗✘✖✕×] ?\S/,
  /(?:^|[\s|(])[1-9]\d* (?:failed|failing|failures?|errors?)\b|\b(?:Failures|Errors|Failed): [1-9]/,
  /^not ok\b(?!.*# (?:TODO|SKIP)\b)/,
  /^\d+\) \S.*:$/, // mocha, without the total that would open its gate
  /^(?:\w+ )?(?:build|compilation|command|job|run|tests?) failed\b/i,
];

// The test for one output: some shapes count only when the output carries their runner's total.
export function failureLineTest(lines) {
  const patterns = [...failedTestPatterns(lines.map((line) => stripAnsi(line).trim())), ...FAILURE_PATTERNS];
  return (line) => {
    const text = stripAnsi(line.slice(0, MAX_TESTED_CHARACTERS)).replace(/^stderr:\s*/, '').trim();
    return text !== '' && !PASSED_RE.test(text) && patterns.some((pattern) => pattern.test(text));
  };
}
