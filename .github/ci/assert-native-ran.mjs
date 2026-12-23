// CI-only (not packaged): read a vitest JSON report, print every skipped test, and fail if a
// Windows-critical test was skipped/missing on its native OS. No silent skips.
//   node .github/ci/assert-native-ran.mjs <report.json>
import fs from 'node:fs';
import os from 'node:os';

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
// v4 M6: the shipped prebuild for this host must pass hash/grep/strip parity against the JS reference
// (every runner OS has a prebuild: macos arm64, ubuntu x64 glibc, windows x64).
required.push('native hash parity with JS hashFileContent');
required.push('native grep parity with the JS content-lane probe');
required.push('native strip parity with stripCommentsStringAware');
// Impact op (protocol v2): the shipped prebuild must run the real impact op on every OS, win32 included (no blanket skip).
required.push('cold state is uncertain (conservative); after a committed checkpoint the op proves unaffected tests');
required.push('8 concurrent writers: generation advances only by committed writers');
required.push('v2 ok result echoes requestId/candidateId/projectId');
// The native program runs the batches itself; the end of its caller must end every process (process group / job object).
required.push('a program gets its arguments as they are, without a shell');
required.push('when the calling process is killed, the native program ends every process');
required.push('a passing test that leaves processes behind passes, and they are gone before the run ends');
required.push('batches run side by side only when the project allows it');
// What was observed on this system about the program that starts and ends the test processes.
console.log(`[UVE:691] ${process.platform}-${process.arch}, ${os.version()} ${os.release()}, node ${process.version}, commit ${process.env.GITHUB_SHA ?? 'unknown'}`);
for (const t of tests.filter((x) => /l1-native-execut(or|e-op)\.test\.js$/.test(x.file))) console.log(`[UVE:691] ${t.status}: ${t.title}`);
for (const r of required) {
  const hit = tests.filter((t) => t.title.includes(r));
  if (!hit.length || hit.some((t) => t.status !== 'passed')) {
    console.error(`[native-ran] REQUIRED native test missing or not passed on ${process.platform}: ${r}`);
    bad = true;
  }
}
process.exit(bad ? 1 : 0);
