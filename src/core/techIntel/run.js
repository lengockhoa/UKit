// run.js — the single entrypoint. Order: policy -> authorize -> owner STOP -> admission -> cache
// -> knowledge/gate -> provider -> lock -> spawn. Every failure returns degrade(); never throws.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runHookProcess, signalProcessTree, GROUP_KILL_SUPPORTED, KILL_GRACE_MS } from '../../../template_project/.claude/ukit/runtime/hook-process.mjs';
import { withAsyncLock } from '../../../template_project/.claude/ukit/runtime/async-lock.mjs';
import { ownerStopGovernsStart } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { admitTarget } from './admission.js';
import { authorizeTarget } from './authorize.js';
import { degrade } from './degrade.js';
import { decideTechIntel } from './decide.js';
import { buildEnvelope, diffNormalized, newEvidenceId } from './evidence.js';
import { createRun, updateRun, processIdentity } from './lifecycle.js';
import { findKnowledge, markStale } from './knowledge.js';
import { checkOperation, buildReaArgs, effectiveParams } from './policy.js';
import { REA_VERSION, WATCHDOG_PATH, REA_ENTRY, buildChildEnv, resolveRea, readProfile } from './provider.js';
import { cacheKey, evictResults, freeDiskBytes, listEnvelopes, readResult, techPaths, writeEnvelope, writeResult, MIN_FREE_BYTES } from './store.js';

export const DEFAULT_CONFIG = Object.freeze({ enabled: true, timeoutMs: 120_000, maxHeapMb: 768, maxOutputBytes: 8 * 1024 * 1024, cache: {} });
const skip = (code, details) => degrade(code, details);

function classify(res, stderr) {
  if (res.spawnFailed) return ['spawn-error', res.errorCode ?? ''];
  if (res.failureKind === 'deadline') return ['timeout', ''];
  if (res.failureKind === 'overflow') return ['budget-exceeded', 'output exceeded maxOutputBytes'];
  if (res.failureKind === 'signal') return ['oom-or-killed', `signal ${res.signal}`];
  if (/target_unavailable|unsupported/i.test(stderr)) return ['target-unsupported', ''];
  if (/heap|out of memory/i.test(stderr)) return ['oom-or-killed', 'heap limit'];
  return ['spawn-error', `exit ${res.code}`];
}

async function spawnRea({ provider, args, tmpDir, config, stopCheck, signal, onChild, tickMs }) {
  let child = null;
  let cancelled = null;
  const spawnImpl = (cmd, a, opts) => {
    const c = nodeSpawn(cmd, a, opts);
    child = c; onChild?.(c);
    return c;
  };
  const cancel = (why) => {
    if (cancelled || !child?.pid) return;
    cancelled = why;
    signalProcessTree(child.pid, 'SIGTERM');
    setTimeout(() => signalProcessTree(child.pid, 'SIGKILL'), KILL_GRACE_MS).unref?.();
  };
  const tick = setInterval(async () => {
    if (signal?.aborted) cancel('cancelled');
    else if (await stopCheck().catch(() => false)) cancel('cancelled-by-stop');
  }, tickMs);
  const onSig = () => cancel('cancelled');
  const sigs = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const s of sigs) process.on(s, onSig);
  signal?.addEventListener?.('abort', onSig, { once: true });
  try {
    const res = await runHookProcess({
      command: process.execPath,
      args: ['--require', WATCHDOG_PATH, path.join(provider.root, REA_ENTRY), ...args],
      cwd: provider.root, deadlineMs: config.timeoutMs, maxBuffer: config.maxOutputBytes,
      env: buildChildEnv({ tmpDir }), spawnImpl,
    });
    return { res, cancelled };
  } finally {
    clearInterval(tick);
    for (const s of sigs) process.off(s, onSig);
  }
}
import { spawn as nodeSpawn } from 'node:child_process';

/**
 * runTechIntel({projectRoot, op, target, targets, question, gap, gapKind, config, homeDir, sessionId,
 *   taskId, signal, forceStatic, tickMs, nodeVersion})
 * -> {status:'completed', evidenceId, envelope, cacheHit} | {status:'skipped', code, warning, fix}
 *  | {status:'decision', decision}
 */
export async function runTechIntel(opts) {
  const { projectRoot, op = 'js-app', question = '', gap = '', gapKind = 'plan', homeDir = os.homedir(), sessionId = process.env.CLAUDE_SESSION_ID || 'manual', taskId = process.env.UKIT_TASK_ID || 'manual', signal, forceStatic = false, tickMs = 1000, nodeVersion = process.versions.node } = opts;
  const config = { ...DEFAULT_CONFIG, ...(opts.config ?? {}) };
  let runRec = null;
  let tmpDir = null;
  try {
    if (config.enabled === false) return skip('disabled');
    const pol = checkOperation(op, opts.depth ?? 'standard');
    if (!pol.ok) return skip(pol.code);
    const targetArgs = op === 'compare' ? (opts.targets ?? []) : [opts.target];
    if (op === 'compare' && targetArgs.length !== 2) return skip('denied:bad-argument', 'compare needs exactly two targets');

    const auths = [];
    for (const t of targetArgs) {
      const a = await authorizeTarget({ projectRoot, target: t, homeDir });
      if (!a.ok) return skip(a.code, t);
      auths.push(a);
    }
    const stopCheck = () => ownerStopGovernsStart(projectRoot, [sessionId]);
    if (await stopCheck().catch(() => false)) return skip('stop-active');
    if (!GROUP_KILL_SUPPORTED) return skip('host-unsupported');

    const admits = [];
    for (const a of auths) {
      const ad = await admitTarget(a.real);
      if (!ad.ok) return skip(ad.code, ad.detail ?? '');
      admits.push(ad);
    }
    if (op === 'artifact' && admits[0].kind !== 'file') return skip('target-unsupported', 'inspect-artifact takes files only');
    if (op === 'js-app' && admits[0].kind === 'file') return skip('target-unsupported', 'analyze takes a directory or .asar');

    const { profileId } = await readProfile();
    const params = effectiveParams(config);
    const key = cacheKey({ inputDigests: admits.map((a) => a.digest), op, params, reaVersion: REA_VERSION, profileId });
    const normQ = String(question ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (normQ && !opts.force) {
      const prior = (await listEnvelopes(projectRoot)).find((e) => e.resultKey === key && String(e.question ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === normQ);
      if (prior) return { status: 'no-new-evidence', evidenceId: prior.evidenceId, info: `same question + same target digest already analyzed; reuse evidence ${prior.evidenceId} (use --force to re-run)` };
    }
    const cached = await readResult(projectRoot, key);
    const relPath = auths[0].rel;
    const know = await findKnowledge(projectRoot, { relPath, digest: admits[0].digest, profileId });
    if (know.stale.length) await markStale(projectRoot, know.stale, { homeDir });
    const decision = decideTechIntel({ question, target: relPath, gap, gapKind, knowledgeHit: know.hit, cacheHit: Boolean(cached), targetBytes: admits[0].bytes, config, forceStatic, targetKind: admits[0].kind });
    if (decision.action === 'none' || decision.action === 'source-first' || decision.action === 'use-knowledge' || decision.action === 'skip:low-value') return { status: 'decision', decision, knowledge: know.record?.id ?? null };

    const paths = techPaths(projectRoot);
    const target = (i) => ({ relPath: auths[i].rel, digest: admits[i].digest, kind: admits[i].kind });
    const providerInfo = (extra = {}) => ({ id: 'rea', reaVersion: REA_VERSION, profileId, op, effectiveParams: params, ...extra });
    const base = { evidenceId: newEvidenceId(), taskId, sessionId, question, gap, provider: providerInfo(), resultKey: key };

    if (cached) {
      runRec = await createRun(projectRoot, { sessionId, taskId, state: 'running', op, cacheHit: true });
      const envelope = buildEnvelope({ ...base, runId: runRec.runId, target: target(0), result: cached.result, cacheHit: true, hypotheses: opts.hypotheses });
      await writeEnvelope(projectRoot, envelope);
      await updateRun(projectRoot, runRec.runId, { state: 'completed', evidenceId: envelope.evidenceId });
      return { status: 'completed', evidenceId: envelope.evidenceId, envelope, cacheHit: true };
    }

    const provider = await resolveRea({ homeDir, nodeVersion });
    if (!provider.ok) return skip(provider.code, provider.detail);
    if ((await freeDiskBytes(paths.root)) < MIN_FREE_BYTES) return skip('low-disk');

    const locked = await withAsyncLock(paths.jobLock, { signal, deadlineMs: opts.lockWaitMs ?? 1200, staleMs: config.timeoutMs + 60_000 }, async () => {
      await fs.mkdir(paths.tmp, { recursive: true, mode: 0o700 });
      runRec = await createRun(projectRoot, { sessionId, taskId, op, providerRoot: provider.root, launcherStart: processIdentity(process.pid)?.start ?? null });
      tmpDir = await fs.mkdtemp(path.join(paths.tmp, 'run-'));
      await fs.chmod(tmpDir, 0o700);
      const results = [];
      for (let i = 0; i < auths.length; i += 1) {
        const built = buildReaArgs(op === 'compare' ? 'js-app' : op, auths[i].real, config);
        if (!built.ok) return skip(built.code);
        const { res, cancelled } = await spawnRea({
          provider, args: built.args, tmpDir, config, stopCheck, signal, tickMs,
          onChild: (c) => { updateRun(projectRoot, runRec.runId, { pgid: c.pid, childStart: processIdentity(c.pid)?.start ?? null }).catch(() => {}); },
        });
        if (cancelled) { await updateRun(projectRoot, runRec.runId, { state: cancelled }); return cancelled === 'cancelled-by-stop' ? skip('stop-active') : skip('cancelled'); }
        if (res.code !== 0 || res.failureKind !== 'none') {
          const [code, detail] = classify(res, res.stderr);
          await updateRun(projectRoot, runRec.runId, { state: code === 'timeout' ? 'timeout' : 'failed', code });
          return skip(code, detail);
        }
        let json;
        try { json = JSON.parse(res.stdout); } catch { await updateRun(projectRoot, runRec.runId, { state: 'failed', code: 'bad-output' }); return skip('bad-output'); }
        if (!json?.normalized_result) { await updateRun(projectRoot, runRec.runId, { state: 'failed', code: 'bad-output' }); return skip('bad-output', 'no normalized_result'); }
        results.push(json);
      }
      // TOCTOU: re-hash after the run
      for (let i = 0; i < auths.length; i += 1) {
        const again = await admitTarget(auths[i].real);
        if (!again.ok || again.digest !== admits[i].digest) { await updateRun(projectRoot, runRec.runId, { state: 'failed', code: 'target-changed' }); return skip('target-changed'); }
      }
      let combined = results[0];
      let hypotheses = opts.hypotheses ?? [];
      let diff = null;
      if (op === 'compare') { diff = diffNormalized(results[0], results[1]); combined = { ...results[0], compare: { digestB: admits[1].digest } }; }
      await writeResult(projectRoot, key, combined);
      const envelope = buildEnvelope({ ...base, runId: runRec.runId, target: target(0), result: combined, hypotheses, resources: { elapsedMs: Date.now() - Date.parse(runRec.startedAt) } });
      if (diff) { envelope.observations.push(...diff.observations); envelope.target.compareWith = target(1); }
      await writeEnvelope(projectRoot, envelope);
      await evictResults(projectRoot, config.cache).catch(() => {});
      await updateRun(projectRoot, runRec.runId, { state: 'completed', evidenceId: envelope.evidenceId });
      return { status: 'completed', evidenceId: envelope.evidenceId, envelope, cacheHit: false };
    });
    if (!locked.ok) return skip(locked.reason === 'aborted' ? 'cancelled' : 'busy');
    return locked.value;
  } catch (e) {
    if (runRec) await updateRun(projectRoot, runRec.runId, { state: 'failed', code: 'spawn-error' }).catch(() => {});
    return skip('spawn-error', e?.code ?? e?.message ?? 'unexpected');
  } finally {
    if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
