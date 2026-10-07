// TASK-C97-005 matched measurement harness (task-owned evidence artifact;
// reproducible by the reviewer). Run from the repository root:
//   node docs/AI_HANDOFF/benchmark/c97-005-measure.mjs <baselineRuntimeDir> <fixedRuntimeDir>
// where <baselineRuntimeDir> holds the PRE-fix handoff-intent.mjs (e.g.
//   mkdir -p /tmp/c97-005-baseline && git show 78ae0ca6:template_project/.claude/ukit/runtime/handoff-intent.mjs > /tmp/c97-005-baseline/handoff-intent.mjs
// ) and <fixedRuntimeDir> is template_project/.claude/ukit/runtime.
//
// Measured command: the REAL handoff-model-guard.sh PreToolUse hook subprocess on the
// create→torn-handoff-implement transition fixture (Claude Code transcript carrying a
// complete create tag then a mid-record-truncated implement record; Edit on a
// deny-exec-surface source path). This hook consumes the shared scanner directly
// (create-scope gate), and the fix flips its verdict: baseline falls through to the
// OLDER create intent and blocks the source write (exit 2); the fixed scanner reports
// the incomplete newest record as unknown, so the gate degrades to an announced
// advisory (exit 0) instead of acting on a stale intent. One unrecorded warmup per
// side, then five recorded samples: elapsed ms around spawnSync, stdout/stderr UTF-8
// byte counts. No live host smoke is performed or claimed.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [baselineDir, fixedDir] = process.argv.slice(2);
if (!baselineDir || !fixedDir) {
  console.error('usage: node docs/AI_HANDOFF/benchmark/c97-005-measure.mjs <baselineRuntimeDir> <fixedRuntimeDir>');
  process.exit(64);
}
const TEMPLATE_HOOKS = path.resolve('template_project/.claude/hooks');
const TEMPLATE_RUNTIME = path.resolve('template_project/.claude/ukit/runtime');

const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'c97-005-measure-')));
try {
  fs.mkdirSync(path.join(sandbox, '.claude', 'hooks'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.claude', 'ukit', 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, 'src'), { recursive: true });
  fs.writeFileSync(path.join(sandbox, 'src', 'x.js'), 'const a = 1;\n', 'utf8');
  // The guard hook is identical on both sides; only handoff-intent.mjs varies.
  fs.copyFileSync(path.join(TEMPLATE_HOOKS, 'handoff-model-guard.sh'), path.join(sandbox, '.claude', 'hooks', 'handoff-model-guard.sh'));
  for (const name of ['hook-input.sh', 'hook-telemetry.sh']) {
    fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), path.join(sandbox, '.claude', 'ukit', 'runtime', name));
  }
  const create = JSON.stringify({ type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-create</command-name>\n<command-args></command-args>' } });
  // The REAL append shape of a record cut mid-write: valid JSON prefix, no closing
  // brace, no trailing newline. Still carries the marker the prefilter looks for.
  const tornImplement = '{"type":"user","message":{"role":"user","content":"<command-name>/ukit:handoff-implement</command-name>"';
  const transcriptPath = path.join(sandbox, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, `${create}\n${tornImplement}`, 'utf8');
  const payload = JSON.stringify({
    session_id: 's1',
    transcript_path: transcriptPath,
    tool_name: 'Edit',
    tool_input: { file_path: path.join(sandbox, 'src', 'x.js'), old_string: 'a', new_string: 'b' },
  });

  function sample(variantRuntimeDir) {
    fs.copyFileSync(path.join(variantRuntimeDir, 'handoff-intent.mjs'), path.join(sandbox, '.claude', 'ukit', 'runtime', 'handoff-intent.mjs'));
    const t0 = Date.now();
    const res = spawnSync('bash', [path.join(sandbox, '.claude', 'hooks', 'handoff-model-guard.sh')], {
      cwd: sandbox,
      env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
      input: payload,
      encoding: 'utf8',
      timeout: 60_000,
      killSignal: 'SIGKILL',
    });
    const elapsedMs = Date.now() - t0;
    const status = Number.isFinite(res.status) ? res.status : 1;
    return {
      exit: status,
      elapsedMs,
      stdoutBytes: Buffer.byteLength(res.stdout ?? '', 'utf8'),
      stderrBytes: Buffer.byteLength(res.stderr ?? '', 'utf8'),
    };
  }

  const out = { fixture: 'create→torn-handoff-implement transcript, Edit on deny-exec-surface src path, real handoff-model-guard.sh subprocess' };
  for (const [label, dir] of [['before', baselineDir], ['after', fixedDir]]) {
    sample(dir); // warmup, not recorded
    out[label] = Array.from({ length: 5 }, () => sample(dir));
  }
  out.env = {
    node: process.version,
    platform: `${os.type()} ${os.release()} ${os.arch()}`,
  };
  console.log(JSON.stringify(out, null, 2));
} finally {
  fs.rmSync(sandbox, { recursive: true, force: true });
}
