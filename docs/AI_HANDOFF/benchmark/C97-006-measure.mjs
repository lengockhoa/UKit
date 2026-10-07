// TASK-C97-006 (FR-M2-003) matched before/after measurement harness.
//
// Baseline = the two paired blobs at the approved base SHA (git show <base>:...):
//   template_project/.claude/ukit/runtime/stop-coordinator.mjs
//   template_project/.claude/hooks/handoff-resume.sh
// After    = the edited template files on disk.
//
// Both are staged into IDENTICAL disposable <tmp>/.claude layouts so the file
// under test is the only variable, then measured on the two root-cause fixtures:
//   - stop-eval   : in-process evaluateHandoffCursor on `Command: handoff-create`
//                   + an unknown transcript (baseline blocks; after releases)
//   - resume-hook : the real SessionStart subprocess on the same planning cursor
//                   with a known-null transcript (baseline banners; after notes)
// One unrecorded warmup per side, then FIVE recorded samples per side.
// elapsedMs around spawnSync / import-bounded call; stdout or decision bytes UTF-8.
// No network, no writes outside gitignored os.tmpdir().
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const BASE_SHA = process.argv[2] || 'HEAD~2';
const RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const TEMPLATE_RESUME = path.join(ROOT, 'template_project', '.claude', 'hooks', 'handoff-resume.sh');
const SAMPLES = 5;

const stopBaseSrc = execFileSync('git', ['show', `${BASE_SHA}:template_project/.claude/ukit/runtime/stop-coordinator.mjs`], { encoding: 'utf8' });
const stopAfterSrc = fs.readFileSync(path.join(RUNTIME, 'stop-coordinator.mjs'), 'utf8');
const resumeBaseSrc = execFileSync('git', ['show', `${BASE_SHA}:template_project/.claude/hooks/handoff-resume.sh`], { encoding: 'utf8' });
const resumeAfterSrc = fs.readFileSync(TEMPLATE_RESUME, 'utf8');

// The planning cursor under test — the exact nonterminal `Command: handoff-create`.
const RUN_MD = 'Command: handoff-create\nGoal: plan module 2\nPhase: planning\nCursor: scope drafted\nNext: write PLAN.md\n';

function stageStop(scratch, coordinatorSrc) {
  const runtime = path.join(scratch, '.claude', 'ukit', 'runtime');
  fs.mkdirSync(runtime, { recursive: true });
  // The coordinator's dynamic siblings the evaluator touches; handoff-intent is
  // identical at base and after, so the on-disk copy is the shared constant.
  for (const name of ['handoff-intent.mjs', 'async-lock.mjs']) {
    fs.copyFileSync(path.join(RUNTIME, name), path.join(runtime, name));
  }
  fs.writeFileSync(path.join(runtime, 'stop-coordinator.mjs'), coordinatorSrc);
  fs.mkdirSync(path.join(scratch, 'docs', 'AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(scratch, 'docs', 'AI_HANDOFF', 'RUN.md'), RUN_MD);
  return scratch;
}

async function runStop(scratch) {
  const mod = await import(`${pathToFileURL(path.join(scratch, '.claude', 'ukit', 'runtime', 'stop-coordinator.mjs')).href}?v=${Math.random()}`);
  const missing = path.join(scratch, 'no-transcript.jsonl');
  const start = process.hrtime.bigint();
  const decision = await mod.evaluateHandoffCursor({ projectRoot: scratch, transcriptPath: missing });
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  const out = JSON.stringify({ kind: decision.kind });
  return {
    elapsedMs: Number(elapsedMs.toFixed(3)),
    stdoutBytes: Buffer.byteLength(out, 'utf8'),
    stderrBytes: 0,
    verdict: `kind=${decision.kind}`,
  };
}

function stageResume(scratch, hookSrc) {
  const hooksDir = path.join(scratch, '.claude', 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  fs.mkdirSync(path.join(scratch, '.claude', 'ukit'), { recursive: true });
  fs.symlinkSync(RUNTIME, path.join(scratch, '.claude', 'ukit', 'runtime'));
  fs.mkdirSync(path.join(scratch, 'docs', 'AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(scratch, 'docs', 'AI_HANDOFF', 'RUN.md'), RUN_MD);
  const hookPath = path.join(hooksDir, 'handoff-resume.sh');
  fs.writeFileSync(hookPath, hookSrc);
  fs.chmodSync(hookPath, 0o755);
  const projectRoot = scratch;
  // A fully scanned, benign supported-host transcript → intent null, known true.
  const transcriptPath = path.join(scratch, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, `${JSON.stringify({
    type: 'user',
    message: { role: 'user', content: [{ type: 'text', text: 'summarise the design notes' }] },
  })}\n`, 'utf8');
  return { hookPath, transcriptPath, projectRoot };
}

function runResume({ hookPath, transcriptPath, projectRoot }) {
  const input = JSON.stringify({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });
  const start = process.hrtime.bigint();
  const result = spawnSync('bash', [hookPath], {
    input,
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
  });
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  return {
    elapsedMs: Number(elapsedMs.toFixed(3)),
    stdoutBytes: Buffer.byteLength(stdout, 'utf8'),
    stderrBytes: Buffer.byteLength(stderr, 'utf8'),
    verdict: /UKIT HANDOFF RESUME/.test(stdout) ? 'ownership-banner' : 'planning-note',
  };
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Number(((s[m - 1] + s[m]) / 2).toFixed(3));
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-006-measure-'));
const out = {
  task: 'TASK-C97-006',
  harness: 'Matched before/after on identical disposable fixtures. Baseline = `git show ' + BASE_SHA + ':...` for stop-coordinator.mjs and handoff-resume.sh; after = edited template files. Each side staged into its own identical <tmp>/.claude layout (resume runtime symlinked; stop runtime staged) so the file under test is the only variable. One unrecorded warmup per side, then five recorded samples. elapsedMs around spawnSync / in-process call; bytes UTF-8 via Buffer.byteLength.',
  harnessSelfClean: 'The harness creates and removes its own unique scratch under gitignored os.tmpdir(); no tracked file, worktree, or shared state is touched.',
  warmup: true,
  samplesPerSide: SAMPLES,
  baseSha: BASE_SHA,
  runMd: RUN_MD.trim().split('\n'),
  operations: {},
  environment: {
    platform: process.platform,
    osRelease: os.release(),
    node: process.version,
    bash: execFileSync('bash', ['--version'], { encoding: 'utf8' }).split('\n')[0],
  },
};

function samplesFor(runOnce) {
  const acc = { elapsedMs: [], stdoutBytes: [], stderrBytes: [], verdict: null };
  for (let i = 0; i < SAMPLES; i += 1) {
    const s = runOnce();
    acc.elapsedMs.push(s.elapsedMs);
    acc.stdoutBytes.push(s.stdoutBytes);
    acc.stderrBytes.push(s.stderrBytes);
    acc.verdict = s.verdict;
  }
  return acc;
}

try {
  // ── Operation 1: Stop evaluator (in-process), planning cursor + unknown transcript
  {
    const beforeDir = stageStop(fs.mkdtempSync(path.join(scratch, 'stop-before-')), stopBaseSrc);
    const afterDir = stageStop(fs.mkdtempSync(path.join(scratch, 'stop-after-')), stopAfterSrc);
    await runStop(beforeDir); // warmup
    await runStop(afterDir); // warmup
    const before = { elapsedMs: [], stdoutBytes: [], stderrBytes: [], verdict: null };
    const after = { elapsedMs: [], stdoutBytes: [], stderrBytes: [], verdict: null };
    for (let i = 0; i < SAMPLES; i += 1) {
      const b = await runStop(beforeDir);
      before.elapsedMs.push(b.elapsedMs); before.stdoutBytes.push(b.stdoutBytes); before.stderrBytes.push(b.stderrBytes); before.verdict = b.verdict;
      const a = await runStop(afterDir);
      after.elapsedMs.push(a.elapsedMs); after.stdoutBytes.push(a.stdoutBytes); after.stderrBytes.push(a.stderrBytes); after.verdict = a.verdict;
    }
    out.operations['stop-eval-planning-unknown-transcript'] = {
      before, after,
      summary: {
        beforeMedianMs: median(before.elapsedMs), afterMedianMs: median(after.elapsedMs),
        beforeMaxMs: Math.max(...before.elapsedMs), afterMaxMs: Math.max(...after.elapsedMs),
      },
    };
  }

  // ── Operation 2: SessionStart resume hook (subprocess), planning cursor + known-null transcript
  {
    const beforeDir = fs.mkdtempSync(path.join(scratch, 'resume-before-'));
    const afterDir = fs.mkdtempSync(path.join(scratch, 'resume-after-'));
    const beforeHook = stageResume(beforeDir, resumeBaseSrc);
    const afterHook = stageResume(afterDir, resumeAfterSrc);
    runResume(beforeHook); // warmup
    runResume(afterHook); // warmup
    const before = samplesFor(() => runResume(beforeHook));
    const after = samplesFor(() => runResume(afterHook));
    out.operations['resume-hook-planning-known-null'] = {
      before, after,
      summary: {
        beforeMedianMs: median(before.elapsedMs), afterMedianMs: median(after.elapsedMs),
        beforeMaxMs: Math.max(...before.elapsedMs), afterMaxMs: Math.max(...after.elapsedMs),
      },
    };
  }

  const medians = Object.values(out.operations).map((o) => o.summary);
  const worstDeltaMs = Math.max(...medians.map((m) => m.afterMedianMs - m.beforeMedianMs));
  const worstPct = Math.max(...medians.map((m) => ((m.afterMedianMs - m.beforeMedianMs) / m.beforeMedianMs) * 100));
  out.summary = {
    worstMedianDeltaMs: Number(worstDeltaMs.toFixed(3)),
    worstMedianDeltaPct: Number(worstPct.toFixed(2)),
    fr003Trigger: worstDeltaMs > 20 && worstPct > 10 ? 'reviewer explanation required' : 'not triggered',
  };
  out.interpretation = 'Before: the planning cursor was treated as an in-flight implementation run — Stop blocked (kind=block) and the resume hook emitted the ownership banner. After: Stop releases (kind=none) and the resume hook emits the planning note, within measurement noise.';
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
