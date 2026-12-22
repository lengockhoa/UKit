// project-important-subagent.mjs — SubagentStart chain step (advisory, always code 0).
//
// SessionStart injects PROJECT_IMPORTANT.md into the MAIN session only: Claude Code
// never runs SessionStart for a subagent, so every worker UKit delegates to
// (bug-debugger, feature-implementer, reviewers, ...) started without the owner's
// mandatory rules. This step hands the same deterministic envelope to each
// subagent through SubagentStart `hookSpecificOutput.additionalContext`.
//
// It also hands over the scoped guidance of the worker's own dispatch (mission/hooks.mjs workerGuidanceStep: bound
// requirements, owner limits, Playbook, proof). Either part may be absent; a fault in one never drops the other.
//
// Same renderer as the SessionStart hook (no duplicated logic): ready/oversized
// states inject the envelope; invalid states inject their frozen warning line so
// the worker knows the owner file is unavailable. Fail-open: any fault emits
// nothing and returns code 0 — a subagent spawn is never blocked here.
// omp/Codex have no subagent context hook; their workers get the AGENTS.md
// OWN-01 pointer instead.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const NONE = { code: 0, stdout: '', stderr: '' };

// Deadline contract: the chain runner passes ctx.deadlineMs; finish (fail-open) before it.
export async function runHook(ctx = {}) {
  const budget = Number.isFinite(ctx.deadlineMs) && ctx.deadlineMs > 0 ? Math.max(1, ctx.deadlineMs - 250) : 7000;
  let timer;
  const expired = new Promise((resolve) => {
    timer = setTimeout(() => resolve(NONE), budget);
    timer.unref?.();
  });
  try {
    return await Promise.race([render(ctx), expired]);
  } finally {
    clearTimeout(timer);
  }
}

async function guidance(projectRoot, payload) {
  try {
    const mod = await import(pathToFileURL(path.join(projectRoot, '.claude', 'ukit', 'runtime', 'mission', 'hooks.mjs')).href);
    return await mod.workerGuidanceStep({ projectRoot, payload });
  } catch {
    return '';
  }
}

async function render(ctx) {
  try {
    const projectRoot = ctx.projectRoot
      || ctx.env?.CLAUDE_PROJECT_DIR
      || ctx.payload?.cwd
      || process.cwd();
    const runtime = path.join(projectRoot, '.claude', 'ukit', 'runtime', 'project-important.mjs');
    const mod = await import(pathToFileURL(runtime).href);
    const inspection = await mod.renderProjectImportantForProject(projectRoot);
    const text = [typeof inspection?.rendered === 'string' ? inspection.rendered : '', await guidance(projectRoot, ctx.payload)].filter(Boolean).join('\n');
    if (!text) return NONE;
    return {
      code: 0,
      stdout: JSON.stringify({
        hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: text },
      }),
      stderr: '',
    };
  } catch {
    return NONE;
  }
}
