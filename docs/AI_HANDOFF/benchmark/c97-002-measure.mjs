// C97-002 FR-003 matched measurement harness (task-owned evidence artifact;
// reproducible by the reviewer). Run from the repository root:
//   node docs/AI_HANDOFF/benchmark/c97-002-measure.mjs <baselineRuntimeDir> <fixedRuntimeDir>
// where <baselineRuntimeDir> is a directory holding the pre-fix runtime tree
// (containing hook-chain-runner.mjs + its imports) and <fixedRuntimeDir> is
// template_project/.claude/ukit/runtime.
// Identical fixture chain before (baseline runtime snapshot) vs after (edited
// template runtime): emit-verdict exit-1 guard + unrun fail-closed gate.
// One unrecorded warmup each, then five samples: elapsed ms around spawnSync,
// stdout/stderr UTF-8 byte counts.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [baselineDir, fixedDir] = process.argv.slice(2);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c97-measure-'));
const write = (name, body) => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  return p;
};
const guard = write('stale-spec-guard.sh', "printf '%s\\n' 'U-CAUSE-C97-002 stale anchor unique-9f31' >&2\nexit 1");
const gate = write('context-hardcap-gate.sh', 'exit 0');
const args = ['--emit-verdict', '{}', `${guard}:8`, `${gate}:8`];

function sample(runnerDir) {
  const t0 = Date.now();
  const res = spawnSync('node', [path.join(runnerDir, 'hook-chain-runner.mjs'), ...args], {
    input: '{}',
    encoding: 'utf8',
    timeout: 90000,
  });
  const elapsedMs = Date.now() - t0;
  if (res.status !== 2) throw new Error(`unexpected exit ${res.status} for ${runnerDir}`);
  return {
    elapsedMs,
    stdoutBytes: Buffer.byteLength(res.stdout, 'utf8'),
    stderrBytes: Buffer.byteLength(res.stderr, 'utf8'),
  };
}

const out = {};
for (const [label, runnerDir] of [['before', baselineDir], ['after', fixedDir]]) {
  sample(runnerDir); // warmup, not recorded
  out[label] = Array.from({ length: 5 }, () => sample(runnerDir));
}
out.env = {
  node: process.version,
  platform: `${os.type()} ${os.release()} ${os.arch()}`,
};
console.log(JSON.stringify(out, null, 2));
