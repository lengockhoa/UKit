// CI-only (not packaged): read a vitest JSON report, print every skipped test, and fail if a
// Windows-critical test was skipped/missing on its native OS. No silent skips.
//   node .github/ci/assert-native-ran.mjs <report.json>
import fs from 'node:fs';

const report = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const tests = report.testResults.flatMap((f) =>
  f.assertionResults.map((a) => ({ file: f.name, title: a.fullName, status: a.status })),
);
const skipped = tests.filter((t) => t.status !== 'passed');
console.log(`[native-ran] ${tests.length} tests, ${tests.length - skipped.length} passed, ${skipped.length} skipped/other`);
for (const t of skipped) console.log(`  ${t.status}: ${t.title}`);

let bad = (report.numFailedTests || 0) > 0;
const required = [];
if (process.platform === 'win32') {
  required.push('[NATIVE win32] support resolution follows USERPROFILE');
  required.push('resolveHookCommand');
}
for (const r of required) {
  const hit = tests.filter((t) => t.title.includes(r));
  if (!hit.length || hit.some((t) => t.status !== 'passed')) {
    console.error(`[native-ran] REQUIRED native test missing or not passed on ${process.platform}: ${r}`);
    bad = true;
  }
}
process.exit(bad ? 1 : 0);
