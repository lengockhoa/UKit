#!/usr/bin/env node
// Time compressHookPayload end-to-end on large generated outputs.
//   node scripts/native/bench-output.mjs [--runs N] [--sizes 1,5,20]
// Each case runs in a fresh child with a fresh temp project root (no prompt-cache or
// history hits). Peak RSS is the child's high-water mark (resourceUsage().maxRSS).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };

export function genOutput(kind, bytes) {
  const out = []; let n = 0; let i = 0;
  const push = (s) => { out.push(s); n += s.length + 1; };
  while (n < bytes) {
    i += 1;
    if (kind === 'vitest') {
      if (i % 40 === 0) { push(` FAIL  tests/unit/mod${i % 97}.test.js > suite ${i} > case`); push(`AssertionError: expected ${i} to be ${i + 1}`); push(` ❯ src/lib/mod${i % 97}.js:${i % 300}:12`); }
      else if (i % 7 === 0) push(`stdout | tests/unit/mod${i % 97}.test.js > case ${i}`);
      else push(` ✓ tests/unit/mod${i % 97}.test.js > suite ${i % 50} > case ${i} ${i % 13}ms`);
    } else if (kind === 'diff') {
      if (i % 60 === 0) { push(`diff --git a/src/f${i}.js b/src/f${i}.js`); push(`@@ -${i},7 +${i},8 @@ function x${i}()`); }
      else push(`${i % 3 === 0 ? '+' : i % 3 === 1 ? '-' : ' '}  const value${i} = compute(${i}, 'item-${i % 11}');`);
    } else if (i % 500 === 0) push(`warning: unused variable v${i} in src/mod${i % 31}.rs`);
    else if (i % 5000 === 0) push(`error[E0308]: mismatched types at src/main.rs:${i % 900}:5`);
    else push(`  Compiling crate-${i % 40} v0.1.${i % 7}  [=====>      ] progress: ${i % 100}%`);
  }
  return `${out.join('\n')}\n`;
}

// Commands chosen so isVerbatimOutputCommand does not pass the output through raw.
export const KINDS = { vitest: 'yarn vitest run', diff: 'yarn lint', build: 'cargo build' };

if (args[0] === '--child') {
  const [, kind, mb] = args;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bench-out-'));
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  const text = genOutput(kind, Number(mb) * 1024 * 1024);
  const { compressHookPayload } = await import(pathToFileURL(path.join(repo, 'template_project/.claude/ukit/runtime/output-compression.mjs')).href);
  const payload = { tool_name: 'Bash', tool_input: { command: KINDS[kind] }, tool_response: { stdout: text, stderr: '', exit_code: 1 } };
  const t = performance.now();
  const res = await compressHookPayload(payload, { projectRoot: root });
  const ms = performance.now() - t;
  const rss = process.resourceUsage().maxRSS / 1024;
  fs.rmSync(root, { recursive: true, force: true });
  process.stdout.write(JSON.stringify({ ms, rssMb: rss, outLen: res.length }));
  process.exit(0);
}

const runs = Number(opt('--runs', 3));
const sizes = String(opt('--sizes', '1,5,20')).split(',').map(Number);
console.log(`host: ${process.platform}-${process.arch} node ${process.version} cpus=${os.cpus().length}`);
console.log('| case | MB | median ms | peak RSS MB |\n|---|---|---|---|');
for (const kind of Object.keys(KINDS)) for (const mb of sizes) {
  const ms = []; let rss = 0;
  for (let r = 0; r < runs; r += 1) {
    const p = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--child', kind, String(mb)], { encoding: 'utf8', maxBuffer: 1 << 24, timeout: 300000 });
    try { const j = JSON.parse(p.stdout); ms.push(j.ms); rss = Math.max(rss, j.rssMb); } catch { console.error(p.stderr.slice(0, 300)); }
  }
  ms.sort((a, b) => a - b);
  console.log(`| ${kind} | ${mb} | ${ms.length ? ms[Math.floor(ms.length / 2)].toFixed(0) : 'ERR'} | ${rss.toFixed(0)} |`);
}
