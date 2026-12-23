// b48 lane 5: one compiling defect per migrated operation, each put into its own state of a copy of native/ and judged by the
// installed UKit batch runner over the native tests.   node l5-op-defects.mjs <copy of native/ with UKit installed> [op…]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const DEFECTS = {
  discover: ['.map(|e| e.to_ascii_lowercase())', '.map(|e| e.to_ascii_uppercase())'],
  hash: ['.all(|c| matches!(c, Component::Normal(_)))', '.any(|c| matches!(c, Component::Normal(_)))'],
  strip: ["if ch == '*' && next == Some('/') {", "if ch == '*' {"],
  grep: ['let max_bytes = req.max_bytes.min(MAX_BYTES_CEILING);', 'let max_bytes = MAX_BYTES_CEILING;'],
  impact: ['if req.project_id.is_empty()', 'if !req.project_id.is_empty()'],
  schedule: ['self.predicted_mb(&mems) <= self.req.limits.memory_mb', 'self.predicted_mb(&mems) <= f64::MAX'],
  select: ['} else if !req.certain {', '} else if req.names.is_empty() {'],
  judge: ['"error" => 4,', '"error" => 0,'],
  execute: ['Some(false) if req.fail_fast && ', 'Some(false) if !req.fail_fast && '],
  mentions: ["'A'..='Z' => (c.to_ascii_lowercase() as u8, false),", "'A'..='Z' => (c as u8, false),"],
  closure: ['    led.push(led[i]);', '    led.push(f);'],
};
export function runBatches(root) {
  const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/index/test-batches.mjs'), 'run', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 1e9, env: { ...process.env, CLAUDE_PROJECT_DIR: root, CARGO_NET_OFFLINE: 'true' } });
  const json = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'), r.stdout.lastIndexOf('}') + 1));
  return { exitCode: r.status, verdict: json.verdict, passed: json.counts.passed, failed: json.failedIds };
}
export function tryDefect(root, op) {
  const file = path.join(root, `crates/ukit-core/src/${op}.rs`); const text = fs.readFileSync(file, 'utf8'); const [from, to] = DEFECTS[op];
  if (text.split(from).length !== 2) throw new Error(`anchor for ${op}`);
  fs.writeFileSync(file, text.replace(from, () => to));
  try { return { op, ...runBatches(root) }; } finally { fs.writeFileSync(file, text); }
}
if (process.argv[1]?.endsWith('l5-op-defects.mjs')) {
  const [root, ...ops] = process.argv.slice(2); const before = runBatches(root);
  const defects = (ops.length ? ops : Object.keys(DEFECTS)).map((op) => tryDefect(root, op)); const after = runBatches(root);
  console.log(JSON.stringify({ before, defects, after }));
}
