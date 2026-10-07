#!/usr/bin/env node
/**
 * C97-012-measure.mjs — matched before/after latency + output-byte harness.
 *
 * Measures the two hot paths TASK-C97-012 changes:
 *   1. `extract-image.mjs --detect --mark-pending --json` on a SECOND sweep over
 *      the same unread image (the repeat-marker path).
 *   2. `vision-router.sh` on a SECOND prompt naming that same unread image
 *      (the re-hint path).
 *
 * BASELINE is the real pre-fix file from `git show <baseSha>:<path>`; the AFTER
 * side is the working-tree file. Identical disposable <tmp> fixtures on both
 * sides; one unrecorded warmup then five recorded samples per side. stdout/stderr
 * byte counts are UTF-8 via Buffer.byteLength. Nothing tracked or shared is
 * touched; the scratch root is removed in a finally block.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

const BASE_SHA = process.env.C97_012_BASE_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
const EXTRACTOR_REL = 'template_project/.claude/ukit/index/extract-image.mjs';
const HOOK_REL = 'template_project/.claude/hooks/vision-router.sh';
const FIXTURE_EMPTY = path.join(repoRoot, 'tests/handoff/cycle4/fixtures/transcript-empty.jsonl');

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const SAMPLES = 5;

function baseFile(rel) {
  return execFileSync('git', ['show', `${BASE_SHA}:${rel}`], { cwd: repoRoot, encoding: 'utf8' });
}

function bytes(s) {
  return Buffer.byteLength(s ?? '', 'utf8');
}

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** One disposable project root staged with the given extractor + hook body. */
function stageRoot(scratch, label, extractorBody, hookBody) {
  const root = path.join(scratch, label);
  const indexDir = path.join(root, '.claude', 'ukit', 'index');
  const hooksDir = path.join(root, '.claude', 'hooks');
  fs.mkdirSync(indexDir, { recursive: true });
  fs.mkdirSync(hooksDir, { recursive: true });
  const extractorPath = path.join(indexDir, 'extract-image.mjs');
  const hookPath = path.join(hooksDir, 'vision-router.sh');
  fs.writeFileSync(extractorPath, extractorBody);
  fs.writeFileSync(hookPath, hookBody);
  fs.chmodSync(hookPath, 0o755);
  // A tiny disposable image referenced by prompt/--ref (never read back).
  const imgPath = path.join(root, 'shot.png');
  fs.writeFileSync(imgPath, PNG_BYTES);
  const outDir = path.join(root, '.ukit', 'storage', 'cache', 'vision');
  return { root, extractorPath, hookPath, imgPath, outDir, sessionId: 'bench' };
}

function sampleExtractor(stage) {
  const args = [
    stage.extractorPath,
    '--session', FIXTURE_EMPTY,
    '--out', stage.outDir,
    '--session-id', stage.sessionId,
    '--detect', '--mark-pending', '--json',
    '--ref', stage.imgPath,
  ];
  const t0 = process.hrtime.bigint();
  const res = spawnSync(process.execPath, args, { encoding: 'utf8', cwd: stage.root });
  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
  return { elapsedMs, stdoutBytes: bytes(res.stdout), stderrBytes: bytes(res.stderr), status: res.status };
}

function sampleHook(stage) {
  const payload = JSON.stringify({
    prompt: `xem giúp ${stage.imgPath}`,
    transcript_path: FIXTURE_EMPTY,
    session_id: stage.sessionId,
  });
  const t0 = process.hrtime.bigint();
  const res = spawnSync('bash', [stage.hookPath], {
    cwd: stage.root,
    input: payload,
    encoding: 'utf8',
    timeout: 15000,
    env: { ...process.env, CLAUDE_PROJECT_DIR: stage.root, ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' },
  });
  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
  return { elapsedMs, stdoutBytes: bytes(res.stdout), stderrBytes: bytes(res.stderr), status: res.status };
}

/** Prime the second-sweep state (one unrecorded first sweep), then record. */
function runSide(scratch, label, extractorBody, hookBody, sampler, extraWarmups = 2) {
  const stage = stageRoot(scratch, label, extractorBody, hookBody);
  for (let i = 0; i < extraWarmups; i += 1) sampler(stage); // first sweep(s) + warmup
  const samples = [];
  for (let i = 0; i < SAMPLES; i += 1) samples.push(sampler(stage));
  return samples;
}

function summarize(samples) {
  return {
    elapsedMs: samples.map((s) => Number(s.elapsedMs.toFixed(3))),
    stdoutBytes: samples.map((s) => s.stdoutBytes),
    stderrBytes: samples.map((s) => s.stderrBytes),
  };
}

function main() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-012-measure-'));
  try {
    const baseExtractor = baseFile(EXTRACTOR_REL);
    const baseHook = baseFile(HOOK_REL);
    const afterExtractor = fs.readFileSync(path.join(repoRoot, EXTRACTOR_REL), 'utf8');
    const afterHook = fs.readFileSync(path.join(repoRoot, HOOK_REL), 'utf8');

    const operations = {};

    // Op 1: repeat-sweep extractor.
    {
      const before = runSide(scratch, 'ex-before', baseExtractor, baseHook, sampleExtractor);
      const after = runSide(scratch, 'ex-after', afterExtractor, afterHook, sampleExtractor);
      operations['extractor-repeat-sweep-unread'] = {
        fixture: 'second --detect --mark-pending sweep over the same unread tiny image ref',
        before: summarize(before),
        after: summarize(after),
        beforeMedianMs: Number(median(before.map((s) => s.elapsedMs)).toFixed(3)),
        afterMedianMs: Number(median(after.map((s) => s.elapsedMs)).toFixed(3)),
      };
    }

    // Op 2: repeat-prompt hook (re-hint path).
    {
      const before = runSide(scratch, 'hk-before', baseExtractor, baseHook, sampleHook);
      const after = runSide(scratch, 'hk-after', afterExtractor, afterHook, sampleHook);
      operations['hook-repeat-prompt-unread'] = {
        fixture: 'second UserPromptSubmit naming the same unread image',
        before: summarize(before),
        after: summarize(after),
        beforeMedianMs: Number(median(before.map((s) => s.elapsedMs)).toFixed(3)),
        afterMedianMs: Number(median(after.map((s) => s.elapsedMs)).toFixed(3)),
      };
    }

    let worstDeltaMs = 0;
    let worstDeltaPct = 0;
    for (const op of Object.values(operations)) {
      const dMs = op.afterMedianMs - op.beforeMedianMs;
      const dPct = op.beforeMedianMs > 0 ? (dMs / op.beforeMedianMs) * 100 : 0;
      op.medianDeltaMs = Number(dMs.toFixed(3));
      op.medianDeltaPct = Number(dPct.toFixed(1));
      if (dMs > worstDeltaMs) worstDeltaMs = dMs;
      if (dPct > worstDeltaPct) worstDeltaPct = dPct;
    }

    const out = {
      baseSha: BASE_SHA,
      samplesPerSide: SAMPLES,
      warmup: true,
      environment: {
        platform: process.platform,
        osRelease: os.release(),
        node: process.version,
      },
      operations,
      summary: {
        worstMedianDeltaMs: Number(worstDeltaMs.toFixed(3)),
        worstMedianDeltaPct: Number(worstDeltaPct.toFixed(1)),
        flag: worstDeltaPct > 10 && worstDeltaMs > 20
          ? 'FLAGGED: median growth >10% AND >20ms — reviewer explanation required'
          : 'not triggered (>10% AND >20ms median growth not met; no reviewer explanation required)',
      },
    };
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  } finally {
    try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

main();
