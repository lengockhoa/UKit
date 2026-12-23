// b48 lane 5: what testing UKit's own Rust workspace costs, step by step.
//   node l5-cargo-cost.mjs <copy of native/ with UKit installed> <empty target dir>
// setup (metadata), cold compile, warm compile, the tests alone, and the installed UKit batch runner over the same workspace. Every
// step reports wall time, peak memory (/usr/bin/time, children included) and the compiler processes it really started.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const [root, target] = process.argv.slice(2); const log = path.join(target, 'rustc.log'); const mac = process.platform === 'darwin';
fs.mkdirSync(target, { recursive: true });
const wrapper = path.join(target, 'count.sh'); fs.writeFileSync(wrapper, `#!/bin/sh\necho x >> "${log}"\nexec "$@"\n`, { mode: 0o755 });
const env = { ...process.env, CARGO_TARGET_DIR: path.join(target, 'out'), CARGO_NET_OFFLINE: 'true', RUSTC_WRAPPER: wrapper, CLAUDE_PROJECT_DIR: root };
const steps = {};
const step = (name, cmd, args) => {
  fs.writeFileSync(log, ''); const t = performance.now();
  const r = spawnSync('/usr/bin/time', [mac ? '-l' : '-v', cmd, ...args], { cwd: root, env, encoding: 'utf8', maxBuffer: 1e9 });
  const text = `${r.stdout}\n${r.stderr}`; const rss = Number((mac ? /(\d+)\s+maximum resident/ : /Maximum resident.*: (\d+)/).exec(r.stderr)?.[1]) / (mac ? 1048576 : 1024);
  steps[name] = { command: [path.basename(cmd), ...args.map((a) => path.relative(root, path.resolve(root, a)).startsWith('.claude') ? path.relative(root, path.resolve(root, a)) : a)].join(' '), exitCode: r.status, wallMs: Math.round(performance.now() - t), peakMb: Math.round(rss), rustc: fs.readFileSync(log, 'utf8').split('\n').length - 1, passed: [...text.matchAll(/test result: ok\. (\d+) passed/g)].reduce((n, m) => n + Number(m[1]), 0) };
  return text;
};
step('setup', 'cargo', ['metadata', '--offline', '--locked', '--format-version', '1']);
step('compileCold', 'cargo', ['test', '--workspace', '--locked', '--no-run']);
step('compileWarm', 'cargo', ['test', '--workspace', '--locked', '--no-run']);
step('tests', 'cargo', ['test', '--workspace', '--locked']);
const runner = step('batchRunner', process.execPath, [path.join(root, '.claude/ukit/index/test-batches.mjs'), 'run', '--json']);
const json = (() => { try { return JSON.parse(runner.slice(runner.indexOf('{'), runner.lastIndexOf('}') + 1)); } catch { return null; } })();
const s = json?.summary ?? json; if (s) steps.batchRunner.summary = { verdict: s.verdict, durationMs: s.durationMs, maxBatchRssMb: s.maxBatchRssMb };
console.log(JSON.stringify({ rustc: spawnSync('rustc', ['--version'], { encoding: 'utf8' }).stdout.trim(), steps, fullColdMs: steps.setup.wallMs + steps.compileCold.wallMs + steps.tests.wallMs }));
process.exit(Object.values(steps).every((x) => x.exitCode === 0) ? 0 : 1);
