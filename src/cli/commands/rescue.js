import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

// `ukit rescue [status|rebuild|resume|reset-breaker]` - also the Codex path (no hooks there).
const PKG_RESCUE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../template_project/.claude/ukit/runtime/rescue');

async function load(projectRoot, name) {
  for (const dir of [path.join(projectRoot, '.claude', 'ukit', 'runtime', 'rescue'), PKG_RESCUE]) {
    try {
      await fsp.access(path.join(dir, name));
      return await import(pathToFileURL(path.join(dir, name)).href);
    } catch { /* try next */ }
  }
  return null;
}

async function readJson(file) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return null; }
}

export function printRescueHelp() {
  console.log('Usage: ukit rescue [status|rebuild|resume|reset-breaker]');
  console.log('  status         recovery state, breaker, lease, latest restore bundle');
  console.log('  rebuild        rebuild the restore bundle offline (no model call)');
  console.log('  resume         print the command to continue in a fresh session');
  console.log('  reset-breaker  clear the circuit breaker (owner action)');
}

export async function runRescue({ projectRoot = process.cwd(), argv = [], log = console.log } = {}) {
  const sub = (argv[0] ?? 'status').toLowerCase();
  const rescueDir = path.join(projectRoot, '.ukit', 'storage', 'rescue');
  if ([sub, ...argv.slice(1)].some((arg) => ['help', '--help', '-h'].includes(arg))) { printRescueHelp(); return; }
  // No subcommand takes options: running one anyway would turn `reset-breaker --dry-run` into a real reset.
  if (argv.length > 1) {
    log(`[UKit] Unknown argument(s): ${argv.slice(1).join(' ')}`);
    printRescueHelp();
    process.exitCode = 1;
    return;
  }

  const rs = await load(projectRoot, 'recovery-state.mjs');
  const latest = await readJson(path.join(rescueDir, 'latest.json'));

  if (sub === 'status') {
    const st = rs ? await rs.readState({ root: projectRoot }) : null;
    const lease = await readJson(path.join(rescueDir, 'lease.json'));
    const now = Date.now();
    log(`[UKit] rescue state: ${st?.state ?? 'unknown'}${st?.reason ? ` (${st.reason})` : ''}`);
    const open = rs && st ? Object.keys(st.breaker || {}).filter((fp) => rs.breakerStatus(st, fp, now).open) : [];
    log(`[UKit] rescue breaker: ${open.length ? `OPEN (${open.length} fingerprint(s))` : 'closed'}`);
    log(`[UKit] rescue lease: ${lease ? `epoch ${lease.epoch}, holder ${String(lease.holderSessionId).slice(0, 12)}, ${lease.expiresAt > now ? 'live' : 'expired'}` : 'none'}`);
    log(`[UKit] rescue bundle: ${latest?.bundlePath ?? 'none'}`);
    return;
  }

  if (sub === 'rebuild') {
    const [rc, bd] = await Promise.all([load(projectRoot, 'reconstruct.mjs'), load(projectRoot, 'bundle.mjs')]);
    if (!rc || !bd) { log('[UKit] rescue rebuild unavailable: reconstruct/bundle runtime not installed (run `ukit install`).'); process.exitCode = 1; return; }
    const reconFn = rc.reconstruct || rc.default;
    if (typeof reconFn !== 'function' || typeof bd.buildBundle !== 'function' || typeof bd.writeBundle !== 'function') {
      log('[UKit] rescue rebuild unavailable: runtime API mismatch.'); process.exitCode = 1; return;
    }
    const recon = await reconFn({ root: projectRoot, projectRoot });
    const bundle = bd.buildBundle(recon, {});
    await bd.writeBundle(projectRoot, bundle);
    const after = await readJson(path.join(rescueDir, 'latest.json'));
    log(`[UKit] rescue bundle rebuilt: ${after?.bundlePath ?? '(see .ukit/storage/rescue)'}`);
    return;
  }

  if (sub === 'resume') {
    const uuid = latest?.sessionId || null;
    if (uuid) log(`claude --resume ${uuid}`);
    else log(`claude --session-id ${(await import('node:crypto')).randomUUID()}${latest?.bundlePath ? `  (restore bundle: ${latest.bundlePath})` : ''}`);
    return;
  }

  if (sub === 'reset-breaker') {
    const file = rs ? rs.stateFile(projectRoot) : null;
    const st = file ? await readJson(file) : null;
    if (!st) { log('[UKit] rescue breaker: nothing to reset.'); return; }
    await fsp.writeFile(file, JSON.stringify({ ...st, breaker: {} }));
    log('[UKit] rescue breaker reset.');
    return;
  }

  printRescueHelp();
  process.exitCode = 1;
}
