// rollover.mjs - hard session rollover planner/executor (WP-R4). Consumes ONLY latest.json/bundlePath
// written by bundle.mjs. planRollover decides; executeRollover performs (spawn is injected so tests never
// start claude). Once per epoch via an exclusive-create marker; never during owner STOP / open breaker.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn as nodeSpawn } from 'node:child_process';
import { breakerStatus, readState, transition } from './recovery-state.mjs';
import { redact } from './classify-failure.mjs';

export const BOOTSTRAP_PROMPT = 'Resume the UKit mission from the restore bundle above. Do not repeat denied operations; do not push/publish; verify git state first.';
export const DEFAULT_MAX_TURNS = 40;
export const EVENT_TYPES = Object.freeze([
  'CONTEXT_PRESSURE_DETECTED', 'CHECKPOINT_SAVED', 'COMPACT_STARTED', 'COMPACT_SUCCEEDED', 'COMPACT_FAILED',
  'RECOVERY_STARTED', 'OFFLINE_CONTEXT_REBUILT', 'SESSION_ROLLOVER_STARTED', 'SESSION_ROLLOVER_SUCCEEDED',
  'SESSION_RESTORED', 'MISSION_CONTINUED', 'RECOVERY_BLOCKED', 'MISSION_COMPLETED_VERIFIED',
]);

const rescueDir = (root) => path.join(root, '.ukit', 'storage', 'rescue');
const epochMarker = (root, epoch) => path.join(rescueDir(root), `rollover-epoch-${epoch}.json`);

/** Append a redacted rescue event (same events.jsonl the StopFailure hook uses). Fail-open. */
export async function emitRescueEvent(root, type, payload = {}) {
  try {
    const dir = rescueDir(root);
    await fsp.mkdir(dir, { recursive: true });
    const safe = {};
    for (const [k, v] of Object.entries(payload)) safe[k] = typeof v === 'string' ? redact(v).slice(0, 200) : v;
    await fsp.appendFile(path.join(dir, 'events.jsonl'), `${JSON.stringify({ ts: new Date().toISOString(), type, ...safe })}\n`);
    return true;
  } catch { return false; }
}

export async function readLatestBundle(root) {
  try {
    const latest = JSON.parse(await fsp.readFile(path.join(rescueDir(root), 'latest.json'), 'utf8'));
    if (!latest?.bundlePath) return null;
    const p = path.isAbsolute(latest.bundlePath) ? latest.bundlePath : path.join(root, latest.bundlePath);
    return { ...latest, bundlePath: p };
  } catch { return null; }
}

/** 'auto' => on only for free-run / vibecode / unattended. */
export function rolloverEnabled({ config = {}, autonomy } = {}) {
  const mode = config?.rescue?.autoRollover ?? 'auto';
  if (mode === 'on' || mode === true) return true;
  if (mode === 'off' || mode === false) return false;
  const level = typeof autonomy === 'string' ? autonomy : autonomy?.level ?? config?.autonomy?.level;
  return level === 'free-run' || level === 'vibecode' || config?.orchestration?.permissionMode === 'unattended';
}

const noticeFor = (uuid, bundlePath, spawned) => (spawned
  ? `UKit rescue: continue in a fresh session with: claude --resume ${uuid}`
  : `UKit rescue: start a fresh session with: claude --session-id ${uuid}${bundlePath ? ` (restore bundle: ${bundlePath})` : ''}`);

/**
 * planRollover({projectRoot, config, state, lease, autonomy, failure?, fingerprint?, ownerStop?, now?, uuid?})
 * -> {action:'spawn'|'notice'|'none', argv, sessionId, reason, notice?, bundlePath?, epoch?, command?}
 * `failure` = classifyFailure() result (falls back to state.failure).
 */
export async function planRollover({ projectRoot, config = {}, state = {}, lease = null, autonomy, failure, fingerprint, ownerStop = false, now = Date.now(), uuid } = {}) {
  const none = (reason, extra = {}) => ({ action: 'none', argv: null, sessionId: null, reason, ...extra });
  const st = state || {};
  if (ownerStop || st.state === 'PAUSED_OWNER_STOP') return none('owner-stop');
  if (st.state === 'BLOCKED') return none('blocked');
  const f = failure || st.failure || null;
  if (f?.action === 'block') return none('blocked', { blocked: true });
  if (!f || f.action !== 'rollover') return none('class-not-rollover-eligible');

  const fps = fingerprint ? [fingerprint] : Object.keys(st.breaker || {});
  if (fps.some((fp) => breakerStatus(st, fp, now).open)) return none('breaker-open');

  const sessionId = uuid || crypto.randomUUID();
  const bundle = projectRoot ? await readLatestBundle(projectRoot) : null;
  const notice = (spawned) => noticeFor(sessionId, bundle?.bundlePath, spawned);
  if (!rolloverEnabled({ config, autonomy })) return { action: 'notice', argv: null, sessionId, reason: 'auto-rollover-off', notice: notice(false), bundlePath: bundle?.bundlePath || null };
  if (!lease || !(lease.expiresAt > now)) return { action: 'notice', argv: null, sessionId, reason: 'lease-not-held', notice: notice(false), bundlePath: bundle?.bundlePath || null };
  if (!bundle) return { action: 'notice', argv: null, sessionId, reason: 'no-bundle', notice: notice(false), bundlePath: null };
  try { await fsp.access(epochMarker(projectRoot, lease.epoch)); return none('already-rolled-over-this-epoch', { epoch: lease.epoch }); } catch { /* not yet */ }

  let text;
  try { text = await fsp.readFile(bundle.bundlePath, 'utf8'); } catch { return { action: 'notice', argv: null, sessionId, reason: 'bundle-unreadable', notice: notice(false), bundlePath: bundle.bundlePath }; }
  const maxTurns = Number.isInteger(config?.rescue?.maxTurns) && config.rescue.maxTurns > 0 ? config.rescue.maxTurns : DEFAULT_MAX_TURNS;
  const argv = ['claude', '-p', '--session-id', sessionId, '--append-system-prompt', text, '--max-turns', String(maxTurns), '--output-format', 'stream-json', '--verbose', BOOTSTRAP_PROMPT];
  return { action: 'spawn', argv, sessionId, reason: 'rollover-eligible', notice: notice(true), bundlePath: bundle.bundlePath, epoch: lease.epoch, fingerprint };
}

async function advance(root, missionId, from, path_, eventBase, fingerprint) {
  let cur = from;
  for (const to of path_) {
    const r = await transition({ root, missionId, from: cur, to, eventId: `${eventBase}:${to}`, reason: 'rollover', fingerprint });
    if (!r.ok) return { ok: false, at: cur, code: r.code };
    cur = to;
  }
  return { ok: true, state: cur };
}

/**
 * executeRollover(plan, {spawn, projectRoot, missionId?}) -> {spawned, pid?, notice, reason}
 * Spawns detached + unref'd with output redirected to rollover-<uuid>.jsonl; claims the epoch first (wx).
 */
export async function executeRollover(plan, { spawn = nodeSpawn, projectRoot, missionId } = {}) {
  const root = projectRoot || plan?.projectRoot;
  if (!plan || !root) return { spawned: false, reason: 'invalid-plan' };
  if (plan.action === 'none') {
    if (plan.blocked || plan.reason === 'blocked') await emitRescueEvent(root, 'RECOVERY_BLOCKED', { reason: plan.reason });
    return { spawned: false, reason: plan.reason, notice: plan.notice || null };
  }
  if (plan.action === 'notice') return { spawned: false, reason: plan.reason, notice: plan.notice };

  // Exclusive epoch claim: a second caller for the same epoch cannot spawn.
  try {
    await fsp.mkdir(rescueDir(root), { recursive: true });
    await fsp.writeFile(epochMarker(root, plan.epoch), JSON.stringify({ sessionId: plan.sessionId, at: Date.now() }), { flag: 'wx' });
  } catch (error) {
    if (error?.code === 'EEXIST') return { spawned: false, reason: 'already-rolled-over-this-epoch', notice: plan.notice };
    return { spawned: false, reason: 'epoch-claim-failed', notice: plan.notice };
  }

  const [cmd, ...args] = plan.argv;
  let fd = null;
  try {
    fd = fs.openSync(path.join(rescueDir(root), `rollover-${plan.sessionId}.jsonl`), 'a');
    const cur = await readState({ root, missionId });
    const steps = { RECOVERING: ['RECONSTRUCTED', 'ROLLOVER_PENDING'], RECONSTRUCTED: ['ROLLOVER_PENDING'] }[cur.state] || [];
    await advance(root, missionId, cur.state, steps, `rollover:${plan.sessionId}`, plan.fingerprint);
    await emitRescueEvent(root, 'SESSION_ROLLOVER_STARTED', { sessionId: plan.sessionId, epoch: plan.epoch });
    const child = spawn(cmd, args, { cwd: root, detached: true, stdio: ['ignore', fd, fd] });
    child?.on?.('error', () => {});
    child?.unref?.();
    const after = await readState({ root, missionId });
    if (after.state === 'ROLLOVER_PENDING') await advance(root, missionId, 'ROLLOVER_PENDING', ['ROLLED_OVER'], `rollover:${plan.sessionId}`, plan.fingerprint);
    await emitRescueEvent(root, 'SESSION_ROLLOVER_SUCCEEDED', { sessionId: plan.sessionId, epoch: plan.epoch, pid: child?.pid ?? null });
    return { spawned: true, pid: child?.pid ?? null, sessionId: plan.sessionId, reason: plan.reason, notice: plan.notice };
  } catch (error) {
    await emitRescueEvent(root, 'RECOVERY_BLOCKED', { reason: `spawn-failed:${error?.code || 'error'}` });
    return { spawned: false, reason: 'spawn-failed', notice: noticeFor(plan.sessionId, plan.bundlePath, false) };
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* already closed */ } }
  }
}

/** One-call helper for hooks (R3 stop-failure-rescue): plan + execute; never throws. */
export async function maybeRollover(input, opts = {}) {
  try {
    const plan = await planRollover(input);
    const result = await executeRollover(plan, { projectRoot: input.projectRoot, ...opts });
    return { plan, ...result };
  } catch { return { plan: null, spawned: false, reason: 'error' }; }
}
