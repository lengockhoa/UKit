// stop-reminder.mjs — one-shot "uiux verify was not run" reminder for the Stop path (fail-open, bounded).
// Signals: UI files changed in git (route-catalog uiux `file` regex = single source of truth), uiux skill installed,
// no .ukit/storage/uiux/evidence/<run>/evidence.json newer than the latest UI change. Once per task (marker keyed by taskInstanceId).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const EXCLUDE = /^(?:\.ukit|\.claude|\.cache|\.codex|\.omp|node_modules|docs\/memory)(?:\/|$)/;
const safe = (s) => String(s).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 120);

function taskKey(root, sessionId) {
  if (!sessionId) return { key: null, ts: 0 };
  try {
    const file = path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${safe(sessionId)}.json`);
    const st = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (String(st.session_id ?? st.sessionId ?? '') === String(sessionId) && typeof st.taskInstanceId === 'string' && st.taskInstanceId) {
      let ts = Number(st.ts) || 0;
      if (!ts) { try { ts = fs.statSync(file).mtimeMs; } catch { /* keep 0 */ } } // no ts: route-state write time bounds the task start
      return { key: st.taskInstanceId.slice(0, 120), ts };
    }
  } catch { /* fall back to session id */ }
  return { key: `session:${safe(sessionId)}`, ts: 0 };
}

function latestEvidenceMs(root) {
  let best = 0;
  const dir = path.join(root, '.ukit', 'storage', 'uiux', 'evidence');
  try {
    for (const d of fs.readdirSync(dir)) {
      try { best = Math.max(best, fs.statSync(path.join(dir, d, 'evidence.json')).mtimeMs); } catch { /* skip */ }
    }
  } catch { /* none */ }
  return best;
}

/**
 * @returns {Promise<string>} advisory/reason text, or '' (silent). Never throws.
 */
export async function uiuxStopReminder({ projectRoot, payload = {}, budgetMs = 700 } = {}) {
  try {
    if (!projectRoot || process.env.UKIT_UIUX_STOP_REMINDER === '0') return '';
    if (!fs.existsSync(path.join(projectRoot, '.claude', 'skills', 'uiux', 'SKILL.md'))) return '';
    const sessionId = payload.session_id || payload.sessionId;
    const { key, ts: taskStart } = taskKey(projectRoot, sessionId);
    if (!key) return '';
    const markerFile = path.join(projectRoot, '.ukit', 'storage', 'cache', 'uiux-stop-reminder.json');
    let marker = {};
    try { marker = JSON.parse(fs.readFileSync(markerFile, 'utf8')) || {}; } catch { /* first run */ }
    if (marker[key]) return '';

    // -z: names are never quoted or octal-escaped. Paths are repo-root relative, so strip the project's prefix.
    const git = (args) => spawnSync('git', args, { cwd: projectRoot, encoding: 'utf8', timeout: budgetMs, maxBuffer: 4 << 20 });
    const g = git(['status', '--porcelain', '-z', '--untracked-files=all', '--', '.']);
    if (g.error || g.status !== 0 || !g.stdout) return '';
    const { ROUTE_CATALOG } = await import(new URL('../index/route-catalog.mjs', import.meta.url).href);
    const re = ROUTE_CATALOG.find((r) => r.id === 'uiux')?.signals?.find((s) => s.type === 'file')?.regex;
    if (!re) return '';

    const top = git(['rev-parse', '--show-prefix']);
    if (top.error || top.status !== 0) return '';
    const prefix = top.stdout.replace(/\r?\n$/, '');
    const changed = [];
    let latest = 0;
    const entries = g.stdout.split('\0');
    for (let i = 0; i < entries.length; i++) {
      const line = entries[i];
      if (line.length < 4) continue;
      if (/[RC]/.test(line.slice(0, 2))) i++; // the next field is the old name of a rename/copy
      if (line[0] === 'D' || line[1] === 'D') continue;
      const f = line.slice(3).slice(prefix.length);
      if (EXCLUDE.test(f) || !re.test(f)) continue;
      let m; try { m = fs.statSync(path.join(projectRoot, f)).mtimeMs; } catch { continue; }
      if (taskStart && m < taskStart) continue; // dirty before this task started
      changed.push(f); latest = Math.max(latest, m);
    }
    if (!changed.length || latestEvidenceMs(projectRoot) >= latest) return '';

    try {
      fs.mkdirSync(path.dirname(markerFile), { recursive: true });
      const keep = Object.fromEntries(Object.entries(marker).slice(-50));
      keep[key] = Date.now();
      fs.writeFileSync(markerFile, JSON.stringify(keep));
    } catch { return ''; } // cannot guarantee once-only => stay silent
    const names = changed.slice(0, 3).join(', ') + (changed.length > 3 ? ', ...' : '');
    return `UI files changed (${names}) but \`uiux.mjs verify\` has not run: run it against the running page, or name the concrete reason it cannot run in your final reply.`;
  } catch { return ''; }
}
