// tmp-clean.mjs - gives each session its own temp folder and deletes it when the work is over (never blocks, code 0).
//   SessionStart  TMPDIR/TMP/TEMP of the session's commands -> its own root; sweep what killed sessions left
//   PreToolUse    remember names a command or Write puts directly in a temp folder
//   Stop          sweep entries nobody uses any more; SessionEnd: everything of this session
// Deadline contract: nothing here waits, so the runner's `deadlineMs` holds; the detached child stops itself after 10 minutes.
// Logic lives in ukit/runtime/tmp-clean.mjs; the deleting runs in a detached child.
import fs from 'node:fs';
import * as tmp from '../ukit/runtime/tmp-clean.mjs';

export const hookFailClosed = false;
const NONE = { code: 0, stdout: '', stderr: '' };

export async function runHook(ctx = {}) {
  try {
    const env = ctx.env || process.env; const p = ctx.payload || {}; const sid = p.session_id; const event = p.hook_event_name;
    const projectRoot = ctx.projectRoot || env.CLAUDE_PROJECT_DIR || process.cwd();
    if (event === 'PreToolUse') {
      const text = p.tool_input?.command ?? p.tool_input?.file_path;
      if (!sid || typeof text !== 'string' || !/te?mp|[\\/]T[\\/]/i.test(text)) return NONE; // most commands: no file system work at all
      if (tmp.resolveConfig(projectRoot).enabled) tmp.recordNamed(sid, tmp.namedTargets(text, env), env);
      return NONE;
    }
    const cfg = tmp.resolveConfig(projectRoot);
    if (!cfg.enabled) return NONE;
    const go = (o) => (ctx.startClean || tmp.startClean)({ projectRoot, env, idleMinutes: cfg.idleMinutes, ...o });
    if (event === 'SessionStart') {
      const root = sid && cfg.sessionTmpdir ? tmp.ensureRoot(sid, env) : null;
      if (root && env.CLAUDE_ENV_FILE) fs.appendFileSync(env.CLAUDE_ENV_FILE, tmp.envFileText(root));
      go({ skip: sid });
    } else if (event === 'SessionEnd') go({ end: sid });
    else if (event === 'Stop') go({ skip: p.background_tasks?.length ? sid : null });
  } catch { /* cleaning must never disturb the work */ }
  return NONE;
}
