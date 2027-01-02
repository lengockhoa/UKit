// Which session ids an owner STOP check must cover. ownerStopGovernsStart matches a STOP by session id only, so a session whose id
// could not be verified (no host session env var) would never see the STOP addressed to the real session. For such a session the
// check is widened to every session the project has route state for: any active owner STOP in the project governs (fail closed).
import fs from 'node:fs';
import path from 'node:path';

const MAX_FILES = 200;
const idsOf = (doc) => [doc?.sessionId, doc?.session_id, doc?.ownerControl?.sessionId, doc?.ownerControl?.session_id].filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim());

/** Session ids that have route state in this project (per-session sidecars + the shared single-slot file). Never throws. */
export function projectSessionIds(projectRoot) {
  const out = new Set();
  const read = (f) => { try { const doc = JSON.parse(fs.readFileSync(f, 'utf8')); for (const id of idsOf(doc)) out.add(id); } catch { /* unreadable: no id to add */ } };
  try {
    const dir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state');
    for (const n of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).slice(0, MAX_FILES)) read(path.join(dir, n));
  } catch { /* no route state */ }
  read(path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json'));
  return [...out];
}

/** ids to check: the session's own, plus every project session when `verified === false`. */
export const stopScopeIds = (projectRoot, ids, verified) => {
  const own = ids.filter(Boolean);
  return verified === false ? [...new Set([...own, ...projectSessionIds(projectRoot)])] : own;
};
