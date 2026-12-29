// stop-failure-rescue.mjs - StopFailure chain step (detect + record only, always code 0, fail-open).
// Classifies the failure, appends a redacted event to .ukit/storage/rescue/events.jsonl (rotates at
// 1 MiB) and advances the recovery state machine. Never writes prompt text or touches transcripts.
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;
const NONE = { code: 0, stdout: '', stderr: '' };
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const RESCUE_DIR = path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'rescue');
export const EVENTS_MAX_BYTES = 1024 * 1024;

const load = (name) => import(pathToFileURL(path.join(RESCUE_DIR, name)).href);

export async function appendEvent(root, event) {
  const dir = path.join(root, '.ukit', 'storage', 'rescue');
  const file = path.join(dir, 'events.jsonl');
  await fsp.mkdir(dir, { recursive: true });
  try {
    const st = await fsp.stat(file);
    if (st.size >= EVENTS_MAX_BYTES) await fsp.rename(file, `${file}.1`);
  } catch { /* no file yet */ }
  await fsp.appendFile(file, `${JSON.stringify(event)}\n`);
}

async function handle(ctx) {
  const root = ctx.projectRoot || process.cwd();
  const p = ctx.payload || {};
  const cf = await load('classify-failure.mjs');
  const rs = await load('recovery-state.mjs');
  const input = { error: p.error, error_details: p.error_details, message: p.last_assistant_message ?? p.message, usage: p.usage };
  const c = cf.classifyFailure(input);
  const fp = cf.fingerprint(input);
  // eventId: stable for an identical payload within the same session+minute -> duplicate hook events dedupe.
  const sid = String(p.session_id || ctx.sessionId || '').slice(0, 64);
  const eventId = crypto.createHash('sha1').update(`${sid}|${fp}|${p.turn_id ?? ''}|${Math.floor(Date.now() / 60000)}`).digest('hex').slice(0, 24);
  const missionId = p.mission_id || undefined;

  const cur = await rs.readState({ root, missionId });
  let outcome;
  if (c.action === 'block') {
    outcome = await rs.transition({ root, missionId, from: cur.state, to: 'BLOCKED', eventId, reason: c.name, fingerprint: fp, failure: true });
  } else if (c.action === 'none') {
    outcome = { ok: true, applied: false };
  } else if (cur.state === 'COMPACT_FAILED') {
    outcome = await rs.recordFailure({ root, missionId, fingerprint: fp, eventId });
    if (outcome.ok && outcome.applied && !outcome.open && c.action !== 'wait') {
      outcome = await rs.transition({ root, missionId, from: 'COMPACT_FAILED', to: 'RECOVERING', eventId: `${eventId}:r`, reason: c.name, fingerprint: fp });
    }
  } else if (cur.state === 'HEALTHY' || cur.state === 'PRESSURE' || cur.state === 'CHECKPOINTED' || cur.state === 'COMPACTING' || cur.state === 'RECOVERING' || cur.state === 'ROLLOVER_PENDING') {
    outcome = await rs.transition({ root, missionId, from: cur.state, to: 'COMPACT_FAILED', eventId, reason: c.name, fingerprint: fp, failure: true });
  } else {
    outcome = { ok: true, applied: false };
  }

  const redacted = cf.redact(`${typeof p.error_details === 'string' ? p.error_details : ''}`).slice(0, 200);
  await appendEvent(root, {
    ts: new Date().toISOString(), type: 'STOP_FAILURE', eventId, error: String(p.error || '').slice(0, 40),
    cls: c.cls, name: c.name, action: c.action, retryable: c.retryable, flags: c.flags, fingerprint: fp,
    byteRatio: Number(c.byteRatio.toFixed(3)), detail: redacted, transition: outcome?.ok ? (outcome.state || null) : outcome?.code || null,
  });

  try {
    const ev = outcome?.ok && outcome.applied ? { COMPACT_FAILED: 'COMPACT_FAILED', RECOVERING: 'RECOVERY_STARTED' }[outcome.state] : null;
    if (ev) await (await load('rollover.mjs')).emitRescueEvent(root, ev, { eventId, cls: c.cls, name: c.name });
  } catch { /* event is best-effort */ }

  // WP-R3: rollover/reconstruct-class failures also persist an offline restoration bundle (fail-open).
  let rolloverNotice = '';
  if (c.action === 'rollover' || c.action === 'reconstruct') {
    try {
      const rc = await load('reconstruct.mjs');
      const bd = await load('bundle.mjs');
      const recon = await rc.reconstructMission({ projectRoot: root, transcriptPath: p.transcript_path, sessionId: sid || undefined });
      const bundle = bd.buildBundle(recon, { maxChars: 6000 });
      const w = await bd.writeBundle(root, bundle);
      await appendEvent(root, { ts: new Date().toISOString(), type: 'RESCUE_BUNDLE_WRITTEN', eventId, sha256: bundle.sha256.slice(0, 16), chars: bundle.text.length, reconcile: bundle.reconcile, file: path.basename(w.bundlePath) });
      let ro = null;
      try { ro = await load('rollover.mjs'); await ro.emitRescueEvent(root, 'OFFLINE_CONTEXT_REBUILT', { eventId, sha256: bundle.sha256.slice(0, 16), chars: bundle.text.length, reconcile: bundle.reconcile }); } catch { /* event is best-effort */ }
      if (ro && c.action === 'rollover') {
        let config = {};
        try { config = JSON.parse((await fsp.readFile(path.join(root, '.ukit', 'storage', 'config.json'), 'utf8')).replace(/^\uFEFF/, '')); } catch { /* defaults */ }
        const lease = await (await load('lease.mjs')).readLease(root).catch(() => null);
        const state = await rs.readState({ root, missionId });
        const r = await ro.maybeRollover({ projectRoot: root, config, state, lease, autonomy: config?.autonomy?.level, failure: c, fingerprint: fp, ownerStop: recon.ownerStop === true });
        rolloverNotice = typeof r?.notice === 'string' ? r.notice.split('\n')[0] : '';
      }
    } catch { /* bundle is best-effort */ }
  }

  const rollover = c.action === 'rollover';
  const stderr = rollover
    ? `UKit rescue: context overflow detected (class ${c.cls}: ${c.name}). Your work is preserved; run \`ukit rescue\` or start a fresh session and UKit will reconstruct state on start.\n${rolloverNotice ? `${rolloverNotice}\n` : ''}`
    : '';
  return { code: 0, stdout: '', stderr };
}

export async function runHook(ctx = {}) {
  try {
    const deadlineMs = Number(ctx.deadlineMs || process.env.HOOK_DEADLINE_MS) || 2000;
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(NONE), Math.max(100, deadlineMs - 100)); timer.unref?.(); });
    return await Promise.race([handle(ctx), timeout]).finally(() => clearTimeout(timer));
  } catch {
    return NONE;
  }
}
