// C97-007 measurement harness — matched before/after for the three shell-detection root causes.
//
// Before side = `git show <baseSha>:template_project/.claude/hooks/handoff-model-guard.sh`;
// after side = the current working-tree twin. Both are staged into an identical disposable
// <tmp>/hooks + <tmp>/ukit/runtime layout so the ONLY variable is the shell-detection logic.
// One unrecorded warmup per side, then five recorded samples per side per operation.
// elapsedMs wraps the spawnSync of the real hook; stdout/stderr bytes are UTF-8 Buffer lengths.
// No fixture command is ever executed: each is JSON stdin to the hook, which only classifies it.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const TEMPLATE_HOOK = path.join(ROOT, 'template_project/.claude/hooks/handoff-model-guard.sh');
const TEMPLATE_RUNTIME = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const BASE_SHA = process.argv[2] || '23f0afd2';

const CREATE_ENTRY = {
  type: 'user',
  message: { role: 'user', content: '<command-name>/ukit:handoff-create</command-name>\n<command-args>plan x</command-args>' },
};

function sh(cmd, args) {
  return spawnSync(cmd, args, { encoding: 'utf8' });
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c97-007-measure-'));
const runtimeDir = path.join(root, 'ukit/runtime');
fs.mkdirSync(runtimeDir, { recursive: true });
for (const f of fs.readdirSync(TEMPLATE_RUNTIME)) {
  fs.copyFileSync(path.join(TEMPLATE_RUNTIME, f), path.join(runtimeDir, f));
}
function stageHook(name, content) {
  const hooksDir = path.join(root, name);
  fs.mkdirSync(hooksDir, { recursive: true });
  const file = path.join(hooksDir, 'handoff-model-guard.sh');
  fs.writeFileSync(file, content);
  fs.chmodSync(file, 0o755);
  return file;
}
const beforeSrc = sh('git', ['-C', ROOT, 'show', `${BASE_SHA}:template_project/.claude/hooks/handoff-model-guard.sh`]).stdout;
const afterSrc = fs.readFileSync(TEMPLATE_HOOK, 'utf8');
const BEFORE = stageHook('hooks-before', beforeSrc);
const AFTER = stageHook('hooks-after', afterSrc);

const transcript = path.join(root, 'transcript.jsonl');
fs.writeFileSync(transcript, JSON.stringify(CREATE_ENTRY) + '\n');

function measure(hookPath, command) {
  const payload = JSON.stringify({ session_id: 's1', transcript_path: transcript, tool_name: 'Bash', tool_input: { command } });
  const started = process.hrtime.bigint();
  const r = spawnSync('bash', [hookPath], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    input: Buffer.from(payload, 'utf8'),
    timeout: 20000,
  });
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  const stdout = r.stdout || Buffer.alloc(0);
  const stderr = r.stderr || Buffer.alloc(0);
  const status = Number.isFinite(r.status) ? r.status : 1;
  const verdict = status === 2 && /shell-write/.test(stderr.toString('utf8')) ? 'shell-write-refused' : status === 0 ? 'allowed' : `exit-${status}`;
  return { elapsedMs: Math.round(elapsedMs * 1000) / 1000, stdoutBytes: stdout.length, stderrBytes: stderr.length, verdict };
}

const OPERATIONS = [
  { id: 'destination-boundary-null-redirect-adjacent-operator', command: 'ls 2>/dev/null||true' },
  { id: 'command-position-cp-as-argument', command: 'grep cp docs/a.md' },
  { id: 'writer-coverage-sed-long-in-place', command: 'sed --in-place s/a/b/ f' },
  // review round 1 — false-negative classes (reviewed baseline exits 0; fix must refuse)
  { id: 'r1-shell-body-bash-c', command: 'bash -c "cp src/a src/b"' },
  { id: 'r1-quoted-verb', command: '"cp" src/a src/b' },
  { id: 'r1-wrapper-env-i-option', command: 'env -i cp a b' },
  { id: 'r1-find-exec-writer', command: 'find . -exec mv {} x \\;' },
  { id: 'r1-git-mv', command: 'git mv a b' },
  // review round 2 — over-masking / greedy-wrapper classes (reviewed baseline exits 0 or 2; fix must refuse the writers and allow the read controls)
  { id: 'r2-exec-substitution-separator', command: 'echo "$(echo hello; cp a b)"' },
  { id: 'r2-quoted-assignment-writer', command: 'FOO="a b" mv f g' },
  { id: 'r2-redirection-glued-verb', command: 'cp>/dev/null a b' },
  { id: 'r2-wrapper-read-control', command: 'sudo -n grep cp docs/a.md' },
];

const round = (n) => Math.round(n * 1000) / 1000;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return round(s[Math.floor(s.length / 2)]);
};

const bashVersion = (sh('bash', ['--version']).stdout || '').split('\n')[0].trim();
const out = { baseSha: BASE_SHA, host: { platform: process.platform, node: process.version }, samplesPerSide: 5, warmup: true, environment: { platform: process.platform, osRelease: os.release(), node: process.version, bash: bashVersion }, operations: {} };
for (const op of OPERATIONS) {
  measure(BEFORE, op.command); // warmup (unrecorded)
  measure(AFTER, op.command);
  const before = [];
  const after = [];
  for (let i = 0; i < 5; i += 1) {
    before.push(measure(BEFORE, op.command));
    after.push(measure(AFTER, op.command));
  }
  out.operations[op.id] = {
    fixture: op.command,
    before,
    after,
    beforeMedianMs: median(before.map((s) => s.elapsedMs)),
    afterMedianMs: median(after.map((s) => s.elapsedMs)),
    beforeVerdict: before[0].verdict,
    afterVerdict: after[0].verdict,
  };
}

let worstMs = 0;
let worstPct = 0;
for (const op of Object.values(out.operations)) {
  const d = round(op.afterMedianMs - op.beforeMedianMs);
  const pct = op.beforeMedianMs > 0 ? Math.round((d / op.beforeMedianMs) * 1000) / 10 : 0;
  if (d > worstMs) worstMs = d;
  if (pct > worstPct) worstPct = pct;
}
out.summary = {
  worstMedianDeltaMs: worstMs,
  worstMedianDeltaPct: worstPct,
  fr003Trigger: worstMs > 20 && worstPct > 10 ? 'reviewer explanation required (>10% AND >20ms median growth)' : 'not triggered (>10% AND >20ms median growth not met)',
};

fs.writeFileSync(path.join(HERE, 'C97-007-samples.json'), JSON.stringify(out, null, 2) + '\n');
process.stdout.write(JSON.stringify(out.summary) + '\n');
fs.rmSync(root, { recursive: true, force: true });
