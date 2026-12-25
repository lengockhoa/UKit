// In-process skill-router: runs the router decision logic (hooks/skill-router.sh delegates to
// ukit/runtime/skill-router-core.mjs) without a bash + node spawn per prompt. Bulk cases use this;
// keep at least one real-spawn `{ boundary: true }` sample per file for the shell boundary.
// Calls in one process must be awaited in sequence per project root (they share the root's state files).
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CORE = path.resolve('template_project/.claude/ukit/runtime/skill-router-core.mjs');
let corePromise;

export async function routeInProcess(payload, { root, home, env = {} } = {}) {
  corePromise ??= import(pathToFileURL(CORE).href);
  const { runSkillRouter } = await corePromise;
  return runSkillRouter({
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    // The hook gives up without a route after 3 s; these cases judge the route, not the speed of a busy machine. A deadline case sets its own.
    env: { ...process.env, UKIT_HOOK_DEADLINE_MS: '60000', ...(home ? { HOME: home } : {}), CLAUDE_PROJECT_DIR: root, ...env },
    projectRoot: root,
    stateFile: path.join(root, '.claude', 'ukit', 'skill-router-state.json'),
    hookDir: path.resolve('template_project/.claude/hooks'),
  });
}
