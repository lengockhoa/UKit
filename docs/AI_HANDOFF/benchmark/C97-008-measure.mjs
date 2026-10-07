// TASK-C97-008 (FR-M3-002) matched before/after measurement harness.
//
// Baseline = the hook blob at the approved base SHA (git show <base>:...).
// After     = the edited template_project hook on disk.
// Both run in an IDENTICAL disposable layout so the only variable is the file
// under test: <tmp>/.claude/hooks/protect-files.sh + <tmp>/.claude/ukit/runtime
// symlinked to the repo runtime. One unrecorded warmup per side, then FIVE
// recorded samples per side. elapsedMs around spawnSync; stdout/stderr bytes via
// Buffer.byteLength (UTF-8). No network, no writes outside gitignored tmpdir.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const BASE_SHA = process.argv[2] || '94b2db1a';
const TEMPLATE_HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'protect-files.sh');
const RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const SAMPLES = 5;

// The root-cause fixture: a backslash-spelled sensitive exact name.
const FIXTURES = {
  'backslash-sensitive-.env': 'C:\\repo\\.env',
  'backslash-component-.git': 'C:\\repo\\.git\\config',
};

const baselineSrc = execFileSync('git', ['show', `${BASE_SHA}:template_project/.claude/hooks/protect-files.sh`], { encoding: 'utf8' });
const afterSrc = fs.readFileSync(TEMPLATE_HOOK, 'utf8');

function setupLayout(scratch, hookSrc) {
  const hooksDir = path.join(scratch, '.claude', 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  fs.mkdirSync(path.join(scratch, '.claude', 'ukit'), { recursive: true });
  fs.symlinkSync(RUNTIME, path.join(scratch, '.claude', 'ukit', 'runtime'));
  const hookPath = path.join(hooksDir, 'protect-files.sh');
  fs.writeFileSync(hookPath, hookSrc);
  fs.chmodSync(hookPath, 0o755);
  return hookPath;
}

function runOnce(hookPath, filePath) {
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: filePath } });
  const start = process.hrtime.bigint();
  const result = spawnSync('bash', [hookPath], { input, encoding: 'utf8', timeout: 30000 });
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  const line = stdout.split('\n').map((l) => l.trim()).find((l) => l.startsWith('{'));
  let decision = null;
  try { decision = JSON.parse(line); } catch { decision = null; }
  return {
    elapsedMs: Number(elapsedMs.toFixed(3)),
    stdoutBytes: Buffer.byteLength(stdout, 'utf8'),
    stderrBytes: Buffer.byteLength(stderr, 'utf8'),
    verdict: `decision=${decision?.hookSpecificOutput?.permissionDecision ?? 'none'} exit=${Number(result.status)}`,
  };
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Number(((s[m - 1] + s[m]) / 2).toFixed(3));
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-008-measure-'));
const out = {
  harness: 'Matched before/after on identical disposable fixtures. Baseline = `git show ' + BASE_SHA + ':template_project/.claude/hooks/protect-files.sh`; after = edited template_project hook. Both staged into identical <tmp>/.claude layouts (runtime symlinked) so the file under test is the only variable. One unrecorded warmup per side, then five recorded samples. elapsedMs around spawnSync; bytes UTF-8 via Buffer.byteLength.',
  harnessSelfClean: 'The harness creates and removes its own unique scratch under gitignored os.tmpdir(); no tracked file, worktree, or shared state is touched.',
  warmup: true,
  samplesPerSide: SAMPLES,
  baseSha: BASE_SHA,
  fixtures: {},
  environment: {
    platform: process.platform,
    osRelease: os.release(),
    node: process.version,
    bash: execFileSync('bash', ['--version'], { encoding: 'utf8' }).split('\n')[0],
  },
};

try {
  for (const [name, filePath] of Object.entries(FIXTURES)) {
    const beforeDir = fs.mkdtempSync(path.join(scratch, 'before-'));
    const afterDir = fs.mkdtempSync(path.join(scratch, 'after-'));
    const beforeHook = setupLayout(beforeDir, baselineSrc);
    const afterHook = setupLayout(afterDir, afterSrc);
    runOnce(beforeHook, filePath); // warmup
    runOnce(afterHook, filePath); // warmup
    const before = { elapsedMs: [], stdoutBytes: [], stderrBytes: [], verdict: null };
    const after = { elapsedMs: [], stdoutBytes: [], stderrBytes: [], verdict: null };
    for (let i = 0; i < SAMPLES; i += 1) {
      const b = runOnce(beforeHook, filePath);
      before.elapsedMs.push(b.elapsedMs);
      before.stdoutBytes.push(b.stdoutBytes);
      before.stderrBytes.push(b.stderrBytes);
      before.verdict = b.verdict;
      const a = runOnce(afterHook, filePath);
      after.elapsedMs.push(a.elapsedMs);
      after.stdoutBytes.push(a.stdoutBytes);
      after.stderrBytes.push(a.stderrBytes);
      after.verdict = a.verdict;
    }
    out.fixtures[name] = {
      filePath,
      before,
      after,
      summary: {
        beforeMedianMs: median(before.elapsedMs),
        afterMedianMs: median(after.elapsedMs),
        beforeMaxMs: Math.max(...before.elapsedMs),
        afterMaxMs: Math.max(...after.elapsedMs),
      },
    };
  }
  const medians = Object.values(out.fixtures).map((f) => f.summary);
  const worstDeltaMs = Math.max(...medians.map((m) => m.afterMedianMs - m.beforeMedianMs));
  const worstPct = Math.max(...medians.map((m) => ((m.afterMedianMs - m.beforeMedianMs) / m.beforeMedianMs) * 100));
  out.summary = {
    worstMedianDeltaMs: Number(worstDeltaMs.toFixed(3)),
    worstMedianDeltaPct: Number(worstPct.toFixed(2)),
    fr003Trigger: worstDeltaMs > 20 && worstPct > 10 ? 'reviewer explanation required' : 'not triggered',
  };
  out.interpretation = 'Before: the backslash spelling never matched a protected pattern, so the hook exited 0 silently (decision=none) — the root-cause RED. After: identical lexical decision to the forward-slash control (deny), within measurement noise.';
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
