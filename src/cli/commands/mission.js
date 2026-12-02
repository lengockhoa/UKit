import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

// `ukit mission [status|recall <q>|detail <id>|restore|checkpoint|capture "<prompt>"]` - also the Codex path (no hooks).
// Read-only except capture/checkpoint. Output goes through the mission redactor; secrets are never printed.
const PKG_MISSION = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../template_project/.claude/ukit/runtime/mission');
const SESSION_KEY = 'codex';

async function load(projectRoot, name) {
  for (const dir of [path.join(projectRoot, '.claude', 'ukit', 'runtime', 'mission'), PKG_MISSION]) {
    try {
      await fsp.access(path.join(dir, name));
      return await import(pathToFileURL(path.join(dir, name)).href);
    } catch { /* try next */ }
  }
  return null;
}

export function printMissionHelp(log = console.log) {
  log('Usage: ukit mission [status|recall <query>|detail <id>|restore|checkpoint|capture "<prompt>"]');
  log('  status      active mission, requirement/task/AC counts, completion');
  log('  recall <q>  search mission memory (progressive disclosure index)');
  log('  detail <id> show one requirement/task/AC/prompt/decision');
  log('  restore     print the verified restoration text');
  log('  checkpoint  write a semantic checkpoint now');
  log('  capture "<prompt>"  journal a prompt (Codex has no hooks)');
}

export async function runMission({ projectRoot = process.cwd(), argv = [], log = console.log, sessionKey = SESSION_KEY } = {}) {
  const sub = (argv[0] ?? 'status').toLowerCase();
  if (['help', '--help', '-h'].includes(sub)) { printMissionHelp(log); return; }
  const fail = (msg) => { log(`[UKit] mission: ${msg}`); process.exitCode = 1; };
  // An unknown subcommand is a usage error even before any mission exists — a typo such as
  // `ukit mission captur "<prompt>"` used to print "none active" and exit 0, silently dropping the prompt.
  if (!['status', 'recall', 'detail', 'restore', 'checkpoint', 'capture'].includes(sub)) {
    printMissionHelp(log);
    process.exitCode = 1;
    return;
  }
  try {
    const [store, graphMod, redact] = await Promise.all([load(projectRoot, 'store.mjs'), load(projectRoot, 'graph.mjs'), load(projectRoot, 'redact.mjs')]);
    if (!store || !graphMod || !redact) { fail('runtime not installed (run `ukit install`).'); return; }
    const safe = (t) => redact.redactText(String(t ?? '')).text;
    const active = store.readActive(projectRoot);
    const missionId = active?.sessions?.[sessionKey]?.missionId || active?.activeMissionId || null;
    const git = async () => {
      try {
        const { execFileSync } = await import('node:child_process');
        const run = (a) => { try { return execFileSync('git', a, { cwd: projectRoot, encoding: 'utf8', timeout: 700, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
        return { head: run(['rev-parse', 'HEAD']), branch: run(['rev-parse', '--abbrev-ref', 'HEAD']), dirty: false, repoRoot: projectRoot };
      } catch { return {}; }
    };

    if (sub === 'capture') {
      const text = argv.slice(1).join(' ').trim();
      if (!text) { fail('capture needs a prompt: ukit mission capture "<prompt>"'); return; }
      const hooks = await load(projectRoot, 'hooks.mjs');
      if (!hooks) { fail('hooks runtime unavailable.'); return; }
      const drift = await hooks.captureStep({ projectRoot, payload: { prompt: text, session_id: sessionKey, ukit_harness: 'codex' } });
      log('[UKit] mission: prompt captured.');
      if (drift) log(safe(drift));
      return;
    }

    if (!missionId) { log('[UKit] mission: none active (nothing captured yet).'); return; }

    if (sub === 'status') {
      const g = await graphMod.loadGraph({ projectRoot, missionId });
      const s = g.state;
      const c = g.isComplete();
      const driftMod = await load(projectRoot, 'drift.mjs');
      const drift = driftMod ? driftMod.detectDrift(g).filter((f) => f.severity === 'warn') : [];
      log(`[UKit] mission ${missionId}: ${Object.keys(s.reqs).length} requirement(s), ${Object.keys(s.tasks).length} task(s), ${Object.keys(s.acs).length} AC(s)`);
      log(`[UKit] mission complete: ${c.complete ? 'yes (all ACs verified)' : `no (unverified: ${c.missing.slice(0, 5).join(', ')})`}`);
      log(`[UKit] mission ready: ${g.readySet().slice(0, 3).map((t) => `${t.id} ${safe(t.title).slice(0, 60)}`).join('; ') || 'none'}`);
      log(`[UKit] mission drift: ${drift.length ? drift.slice(0, 3).map((f) => `${f.code} ${f.ref}`).join(', ') : 'none'}`);
      return;
    }
    if (sub === 'recall' || sub === 'detail') {
      const arg = argv.slice(1).join(' ').trim();
      if (!arg) { fail(`${sub} needs an argument.`); return; }
      const rc = await load(projectRoot, 'recall.mjs');
      if (!rc) { fail('recall runtime unavailable.'); return; }
      const out = sub === 'recall' ? await rc.recall(arg, { projectRoot, missionId }) : await rc.detail(arg, { projectRoot, missionId });
      log(safe(typeof out === 'string' ? out : JSON.stringify(out, null, 2)));
      return;
    }
    if (sub === 'restore') {
      const [rs, hooks] = await Promise.all([load(projectRoot, 'restore.mjs'), load(projectRoot, 'hooks.mjs')]);
      if (!rs) { fail('restore runtime unavailable.'); return; }
      const out = await store.withMissionLock(projectRoot, missionId, async () => rs.renderRestore({ projectRoot, missionId, sessionKey, git: await git(), maxChars: hooks?.COMBINED_RESTORE_CAP ?? 6000 }), { deadlineMs: 800 }).catch(() => null);
      log(out?.ok && out.value?.text ? safe(out.value.text) : '[UKit] mission: nothing to restore.');
      return;
    }
    if (sub === 'checkpoint') {
      const cp = await load(projectRoot, 'checkpoint.mjs');
      if (!cp) { fail('checkpoint runtime unavailable.'); return; }
      const g = await graphMod.loadGraph({ projectRoot, missionId });
      const r = await store.withMissionLock(projectRoot, missionId, async () => cp.writeCheckpoint({ projectRoot, missionId, trigger: 'manual', git: await git(), graph: g }), { deadlineMs: 800 });
      log(r.ok && r.value ? `[UKit] mission checkpoint #${r.value.seq} saved.` : '[UKit] mission checkpoint skipped (lock busy).');
      return;
    }
    printMissionHelp(log);
    process.exitCode = 1;
  } catch (error) {
    fail(`failed open: ${String(error?.message || error).slice(0, 120)}`);
  }
}
