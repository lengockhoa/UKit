// V5-10: how many tests a runner says it really executed. An exit code of 0 with every test filtered out or skipped
// proves nothing, so a run that reports zero executed tests is never evidence. Pure; `null` = the output has no
// summary this module knows, which stays undecided (a build, a linter, an unknown runner).
const TAIL = 64 * 1024;
const num = (s, re) => [...s.matchAll(re)].reduce((n, m) => n + Number(m[1]), 0);
const NOT_RUN = /(\d+) (?:pending|skipped|excluded|skips)\b/g;
const EXECUTED = /(\d+) (?:passed|failed|errors?|xfailed|xpassed)\b/g;
const RULES = [
  // vitest and jest: "Tests  2 passed | 1 skipped (3)", "Tests: 1 skipped, 2 passed, 3 total"
  [/^\s*Tests:?\s+(?=.*(?:\(\d+\)|\d+ total)\s*$)(.*)$/gm, (m) => num(m[1], EXECUTED)],
  // node --test, both reporters: "# pass 3" / "ℹ fail 0"
  [/^(?:#|ℹ) (?:pass|fail) (\d+)\s*$/gm, (m) => Number(m[1])],
  // pytest: "== 2 passed, 1 deselected in 0.01s ==", "no tests ran in 0.01s"
  [/^(?:=+ )?((?:\d+ [a-z]+(?:, )?)+|no tests ran) in [\d.]+s\b.*$/gm, (m) => num(m[1], EXECUTED)],
  // cargo: "test result: ok. 0 passed; 0 failed; ..."
  [/^test result: \w+\. (\d+ passed; \d+ failed);.*$/gm, (m) => num(m[1], EXECUTED)],
  // mocha: "  4 passing (12ms)"
  [/^\s*(\d+) (?:passing|failing)\b.*$/gm, (m) => Number(m[1])],
  // unittest: "Ran 0 tests in 0.000s"
  [/^Ran (\d+) tests? in [\d.]+s$/gm, (m) => Number(m[1])],
  // go: a package line without a note ran something; "[no tests to run]" / "[no test files]" did not
  [/^(?:ok|\?)\s+\S+\s+(?:[\d.]+s|\(cached\)|\[no test files\]).*$/gm, (m) => (/\[no test/.test(m[0]) ? 0 : 1)],
  // pest / artisan test: "Tests:    3 passed (5 assertions)"
  [/^\s*Tests:\s+(.*?)\s*\(\d+ assertions\)\s*$/gm, (m) => num(m[1], EXECUTED)],
  // deno: "ok | 3 passed | 0 failed"
  [/^(?:ok|FAILED) \| (\d+) passed(?: \([^)]*\))? \| (\d+) failed\b.*$/gm, (m) => Number(m[1]) + Number(m[2])],
  // nextest "3 tests run: 3 passed", mix "3 tests, 0 failures", rspec "3 examples, 0 failures", rails "3 runs, 5 assertions"
  [/(?:^|\] )\s*(\d+) tests? run: \d+ passed/gm, (m) => Number(m[1])],
  [/^(\d+) (?:tests?|examples?), \d+ failures?\b.*$/gm, (m) => Math.max(0, m[1] - num(m[0], NOT_RUN))],
  [/^(\d+) runs, \d+ assertions, \d+ failures\b.*$/gm, (m) => Math.max(0, m[1] - num(m[0], NOT_RUN))],
  // dotnet: "Passed!  - Failed:     0, Passed:     3, Skipped:     0, ..."
  [/^(?:Passed|Failed)!\s+-\s+Failed:\s+(\d+), Passed:\s+(\d+),.*$/gm, (m) => Number(m[1]) + Number(m[2])],
  // maven surefire, ctest, phpunit, swift, karma, playwright
  [/Tests run: (\d+), Failures: \d+, Errors: \d+, Skipped: (\d+)/g, (m) => Math.max(0, m[1] - m[2])],
  // ctest counts its disabled and skipped tests in the total and lists them after it
  [/^\d+% tests passed, \d+ tests failed out of (\d+)\s*$/gm, (m) => {
    const idle = m.input.match(/^\s*\d+ - .*\((?:Disabled|Skipped|Not Run)\)\s*$/gm)?.length ?? 0;
    return idle >= Number(m[1]) && !/^\s*\d+\/\d+ Test\s+#.*\bPassed\b/m.test(m.input) ? 0 : Number(m[1]);
  }],
  [/^OK \((\d+) tests?, \d+ assertions?\)\s*$/gm, (m) => Number(m[1])],
  [/^\s*(?:Executed (\d+) tests?, with(?: (\d+) tests? skipped)?|.{0,3}Test run with (\d+) tests? )/gm, (m) => Math.max(0, Number(m[1] ?? m[3]) - Number(m[2] ?? 0))],
  [/\bExecuted (\d+) of \d+\b/g, (m) => Number(m[1])],
  [/^\s*(\d+) passed \([\d.]+m?s\)\s*$/gm, (m) => Number(m[1])],
  // runners told to succeed without a match
  [/^(?:No test files found|No tests found|No tests executed)\b.*$/gm, () => 0],
];

/** @returns {number|null} executed tests summed over every summary in the output; null when there is no known summary. */
export function executedTests(output) {
  const text = String(output ?? '').slice(-TAIL).replace(/\x1b\[[0-9;]*m/g, '').replace(/\r\n?/g, '\n');
  let seen = false; let total = 0;
  for (const [re, count] of RULES) for (const m of text.matchAll(re)) { seen = true; total += count(m); }
  // unittest's skip line takes away from unittest's own "Ran N" only, never from another runner's count
  const skipped = num(text, /^(?:OK|FAILED) \([^)\n]*\bskipped=(\d+)[^)\n]*\)$/gm);
  if (skipped) { seen = true; total -= Math.min(skipped, num(text, /^Ran (\d+) tests? in [\d.]+s$/gm)); }
  return seen ? total : null;
}

/** Test files UKit's own runner answered from stored evidence instead of running them; 0 when the output does not say. */
export function reusedTests(output) {
  const m = [...String(output ?? '').matchAll(/^Valid reusable evidence: (\d+)\s*$/gm)].at(-1);
  return m ? Number(m[1]) : 0;
}
