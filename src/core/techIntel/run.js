// run.js — the single entrypoint. Order: policy -> authorize -> owner STOP -> admission -> lock ->
// cache -> no-new-evidence guard -> knowledge/gate -> leanRecon -> TOCTOU re-digest -> envelope.
// Every failure returns degrade(); never throws.
import fs from 'node:fs/promises';
import os from 'node:os';

import { withAsyncLock } from '../../../template_project/.claude/ukit/runtime/async-lock.mjs';
import { ownerStopGovernsStart } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { admitTarget } from './admission.js';
import { authorizeTarget } from './authorize.js';
import { degrade } from './degrade.js';
import { decideTechIntel } from './decide.js';
import { buildEnvelope, diffInventory, newEvidenceId } from './evidence.js';
import { createRun, updateRun, processIdentity } from './lifecycle.js';
import { findKnowledge, markStale } from './knowledge.js';
import { LEAN_VERSION, leanRecon } from './lean.js';
import { checkOperation, effectiveParams } from './policy.js';
import { cacheKey, evictResults, freeDiskBytes, listEnvelopes, readResult, techPaths, writeEnvelope, writeResult, MIN_FREE_BYTES } from './store.js';

export const DEFAULT_CONFIG = Object.freeze({ enabled: true, timeoutMs: 20_000, maxOutputBytes: 6144, cache: {} });
const skip = (code, details) => degrade(code, details);

/** True when `real` still resolves to itself (no symlink swapped in) and keeps its admitted kind. */
export async function stillSamePath(real, kind) {
  try {
    const st = await fs.lstat(real);
    if (st.isSymbolicLink()) return false;
    if ((await fs.realpath(real)) !== real) return false;
    return kind === 'directory' ? st.isDirectory() : st.isFile();
  } catch { return false; }
}

/**
 * runTechIntel({projectRoot, op:'recon'|'compare', target, targets, finds, question, gap, gapKind,
 *   config, homeDir, sessionId, taskId, signal, forceStatic, force, toolRunner, platform})
 * -> {status:'completed', evidenceId, envelope, cacheHit} | {status:'skipped', code, warning, fix}
 *  | {status:'decision', decision} | {status:'no-new-evidence', evidenceId, info}
 */
export async function runTechIntel(opts) {
  const { projectRoot, op = 'recon', question = '', gap = '', gapKind = 'plan', homeDir = os.homedir(), sessionId = process.env.CLAUDE_SESSION_ID || 'manual', taskId = process.env.UKIT_TASK_ID || 'manual', signal, forceStatic = false } = opts;
  const finds = (opts.finds ?? []).map(String);
  const config = { ...DEFAULT_CONFIG, ...(opts.config ?? {}) };
  let runRec = null;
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

    // A target that holds the project also holds this run's own records; counting them would
    // change the digest during the run and report every such run as target-changed.
    const exclude = techPaths(await fs.realpath(projectRoot).catch(() => projectRoot)).root;
    const admits = [];
    for (const a of auths) {
      const ad = await admitTarget(a.real, { exclude });
      if (!ad.ok) return skip(ad.code, ad.detail ?? '');
      admits.push(ad);
    }

    const params = effectiveParams(config, finds);
    const key = cacheKey({ inputDigests: admits.map((a) => a.digest), op, params, providerVersion: LEAN_VERSION });
    const normQ = String(question ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (normQ && !opts.force) {
      const prior = (await listEnvelopes(projectRoot)).find((e) => !e.partial && e.resultKey === key && String(e.question ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === normQ);
      if (prior) return { status: 'no-new-evidence', evidenceId: prior.evidenceId, info: `same question + same target digest already analyzed; reuse evidence ${prior.evidenceId} (use --force to re-run)` };
    }
    const stored = await readResult(projectRoot, key);
    const cached = opts.force ? null : stored; // --force re-reads the target
    const relPath = auths[0].rel;
    const know = await findKnowledge(projectRoot, { relPath, digest: admits[0].digest });
    if (know.stale.length) await markStale(projectRoot, know.stale, { homeDir });
    const decision = decideTechIntel({ question, target: relPath, gap, gapKind, knowledgeHit: know.hit, cacheHit: Boolean(stored), targetBytes: admits[0].bytes, config, forceStatic, targetKind: admits[0].kind });
    if (['none', 'source-first', 'use-knowledge', 'skip:low-value'].includes(decision.action)) return { status: 'decision', decision, knowledge: know.record?.id ?? null };

    const target = (i) => ({ relPath: auths[i].rel, digest: admits[i].digest, kind: admits[i].kind });
    const base = { evidenceId: newEvidenceId(), taskId, sessionId, question, gap, provider: { id: 'lean', version: LEAN_VERSION, op, effectiveParams: params }, resultKey: key };

    if (cached) {
      runRec = await createRun(projectRoot, { sessionId, taskId, state: 'running', op, cacheHit: true, launcherPid: process.pid });
      const envelope = buildEnvelope({ ...base, runId: runRec.runId, target: target(0), result: cached.result, cacheHit: true, hypotheses: opts.hypotheses });
      if (op === 'compare' && cached.result.diffObservations) { envelope.observations.push(...cached.result.diffObservations); envelope.target.compareWith = target(1); }
      await writeEnvelope(projectRoot, envelope);
      await updateRun(projectRoot, runRec.runId, { state: 'completed', evidenceId: envelope.evidenceId });
      return { status: 'completed', evidenceId: envelope.evidenceId, envelope, cacheHit: true };
    }

    const paths = techPaths(projectRoot);
    if ((await freeDiskBytes(paths.root)) < MIN_FREE_BYTES) return skip('low-disk');

    const locked = await withAsyncLock(paths.jobLock, { signal, deadlineMs: opts.lockWaitMs ?? 1200, staleMs: config.timeoutMs + 60_000 }, async () => {
      runRec = await createRun(projectRoot, { sessionId, taskId, op, launcherStart: processIdentity(process.pid)?.start ?? null });
      const results = [];
      for (let i = 0; i < auths.length; i += 1) {
        if (signal?.aborted) { await updateRun(projectRoot, runRec.runId, { state: 'cancelled' }); return skip('cancelled'); }
        if (!(await stillSamePath(auths[i].real, admits[i].kind === 'directory' ? 'directory' : 'file'))) { await updateRun(projectRoot, runRec.runId, { state: 'failed', code: 'target-changed' }); return skip('target-changed', 'path changed before read'); }
        const r = await leanRecon({ real: auths[i].real, kind: admits[i].kind, finds, maxBytes: config.maxOutputBytes, deadlineMs: config.timeoutMs, stopCheck, toolRunner: opts.toolRunner, platform: opts.platform, trustedDirs: opts.trustedDirs, exclude });
        if (r.aborted) { await updateRun(projectRoot, runRec.runId, { state: 'cancelled-by-stop' }); return skip('stop-active'); }
        results.push(r);
      }
      // TOCTOU: re-hash after the run
      for (let i = 0; i < auths.length; i += 1) {
        const again = await admitTarget(auths[i].real, { exclude });
        if (!again.ok || again.digest !== admits[i].digest) { await updateRun(projectRoot, runRec.runId, { state: 'failed', code: 'target-changed' }); return skip('target-changed'); }
      }
      let combined = results[0];
      let diff = null;
      if (op === 'compare') {
        diff = diffInventory(results[0], results[1]);
        // what could not be read in the second target limits the diff just as much
        const unknowns = [...results[0].unknowns, ...results[1].unknowns.map((u) => `compare target: ${u}`)];
        combined = { ...results[0], unknowns, diffObservations: diff.observations };
      }
      const partial = results.some((r) => r.partial);
      if (!partial) await writeResult(projectRoot, key, combined); // never cache a deadline/read-error partial
      const envelope = buildEnvelope({ ...base, runId: runRec.runId, target: target(0), result: combined, hypotheses: opts.hypotheses, resources: { elapsedMs: Date.now() - Date.parse(runRec.startedAt), bytesRead: results.reduce((s, r) => s + r.bytesRead, 0) } });
      if (diff) { envelope.observations.push(...diff.observations); envelope.target.compareWith = target(1); }
      if (partial) envelope.partial = true; // kept for audit, never answers a later identical question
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
  }
}
