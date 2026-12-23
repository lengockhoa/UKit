// V5-10: how many tests a runner says it really executed. An exit code of 0 with every test filtered out or skipped
// proves nothing, so a run that reports zero executed tests is never evidence. Pure; `null` = the output has no
// summary this module knows, which stays undecided (a build, a linter, an unknown runner).
const TAIL = 64 * 1024;
const num = (s, re) => [...s.matchAll(re)].reduce((n, m) => n + Number(m[1]), 0);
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
  // runners told to succeed without a match
  [/^(?:No test files found|No tests found|No tests executed)\b.*$/gm, () => 0],
];

/** @returns {number|null} executed tests summed over every summary in the output; null when there is no known summary. */
export function executedTests(output) {
  const text = String(output ?? '').slice(-TAIL).replace(/\x1b\[[0-9;]*m/g, '').replace(/\r\n?/g, '\n');
  let seen = false; let total = 0;
  for (const [re, count] of RULES) for (const m of text.matchAll(re)) { seen = true; total += count(m); }
  return seen ? total : null;
}

/** Test files UKit's own runner answered from stored evidence instead of running them; 0 when the output does not say. */
export function reusedTests(output) {
  const m = [...String(output ?? '').matchAll(/^Valid reusable evidence: (\d+)\s*$/gm)].at(-1);
  return m ? Number(m[1]) : 0;
}
