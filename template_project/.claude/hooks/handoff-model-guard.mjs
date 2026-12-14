// handoff-model-guard.mjs — in-proc chain step for the PreToolUse handoff model-tier guard (v4 M6).
// Applies the SAME fast-path predicate as handoff-model-guard.sh (marker ERE strings below are copied
// verbatim from the .sh; tests/hooks/handoffModelGuardModuleStep.test.js asserts each appears there) and exits
// 0 without bash/node spawns when the guard provably has nothing to say. Anything else — including an
// oversized payload — runs the full .sh unchanged and returns its exact code/stdout/stderr.
// Fail-closed: an unspawnable/killed .sh returns code 2 (what the runner gives a killed fail-closed .sh).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { resolveHookCommand } from '../ukit/runtime/hook-process.mjs';
import { fileURLToPath } from 'node:url';

export const hookFailClosed = true;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAX_BYTES = 2097152;
const IN_MB = 33554432;
export const MARKERS = {
  anyTool: '"tool_name"[[:space:]]*:[[:space:]]*"(Edit|Write|MultiEdit|NotebookEdit|Bash|Agent|Task)"',
  transcript: '"transcript_path"[[:space:]]*:[[:space:]]*"[^"]*"',
  session: '"session_id"[[:space:]]*:[[:space:]]*"[A-Za-z0-9_-]+"',
  agent: '"(agent_id|agent_type)"[[:space:]]*:',
  delegate: '"tool_name"[[:space:]]*:[[:space:]]*"(Agent|Task)"',
  taskId: 'TASK-([Cc][0-9]+-)?[0-9]+',
  subtask: '[ukit-subtask ',
  editTool: '"tool_name"[[:space:]]*:[[:space:]]*"(Edit|Write|MultiEdit)"',
  runPhase: '^Phase:[[:space:]]*I[1-4]\\b',
  final: 'AI_HANDOFF|git[[:space:]]+push',
};
const RE = Object.fromEntries(Object.entries(MARKERS).filter(([k]) => k !== 'subtask').map(([k, v]) => [k, new RegExp(v.replace(/\[\[:space:\]\]/g, '\\s'), k === 'runPhase' ? 'm' : '')]));

const rd = async (p) => { try { return await fs.promises.readFile(p); } catch { return null; } };

async function createScope(text, root) {
  const anyTool = RE.anyTool.test(text);
  let tp = '';
  if (anyTool) {
    const m = text.match(new RegExp(MARKERS.transcript.replace(/\[\[:space:\]\]/g, '\\s')));
    tp = m ? m[0].replace(/^"transcript_path"\s*:\s*"/, '').replace(/"$/, '') : '';
    if (tp.includes('\\')) return true;
    if (tp) {
      try {
        const st = await fs.promises.stat(tp);
        if (st.isFile()) {
          if (st.size > IN_MB) return true;
          const buf = await rd(tp);
          if (buf && buf.includes('handoff-create')) return true;
          if (buf && buf.subarray(0, 8192).includes('"parentSession"')) return true;
        }
      } catch { /* unreadable: scope path skipped, as in the .sh */ }
    }
  }
  if (anyTool) {
    const sid = text.match(RE.session)?.[0].replace(/^"session_id"\s*:\s*"/, '').replace(/"$/, '');
    if (sid) {
      const mk = await rd(path.join(root, '.ukit/storage/cache/handoff-phase', `${sid}.json`));
      if (mk && mk.includes('"phase":"create"')) {
        let readable = false;
        if (tp) { try { await fs.promises.access(tp, fs.constants.R_OK); readable = true; } catch { /* no */ } }
        if (!tp || !readable || RE.agent.test(text)) return true;
      }
    }
  }
  return false;
}

export async function needsFullCheck(text, root) {
  if (Buffer.byteLength(text) > MAX_BYTES) return true;
  if (await createScope(text, root)) return true;
  if (RE.delegate.test(text) && (RE.taskId.test(text) || text.includes(MARKERS.subtask))) return true;
  if (RE.editTool.test(text)) {
    const run = await rd(path.join(root, 'docs/AI_HANDOFF/RUN.md'));
    if (run && RE.runPhase.test(run.toString('utf8'))) return true;
  }
  return RE.final.test(text);
}

function blocked(why) {
  return { code: 2, stdout: '', stderr: `BLOCKED (handoff model-tier guard): could not run the guard (${why}); failing closed.\n` };
}

export async function runHook(ctx = {}) {
  const text = typeof ctx.payloadText === 'string' ? ctx.payloadText : JSON.stringify(ctx.payload ?? {});
  const root = ctx.env?.CLAUDE_PROJECT_DIR || ctx.projectRoot || process.cwd();
  try { if (!(await needsFullCheck(text, root))) return { code: 0, stdout: '', stderr: '' }; } catch { /* predicate failure: run the full check */ }
  const sh = path.join(HERE, 'handoff-model-guard.sh');
  return new Promise((resolve) => {
    let done = false;
    const out = []; const err = [];
    let child; let timer;
    const fin = (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const deadlineMs = Number.isFinite(ctx.deadlineMs) && ctx.deadlineMs > 0 ? ctx.deadlineMs : 8000;
    timer = setTimeout(() => { try { child?.kill('SIGKILL'); } catch { /* gone */ } fin(blocked('deadline exceeded')); }, deadlineMs);
    timer.unref?.();
    try {
      const env = { ...process.env, ...ctx.env, CLAUDE_PROJECT_DIR: root };
      const { command, args } = resolveHookCommand(sh, { env });
      if (!command) return fin(blocked('Git Bash not found; set UKIT_BASH_BIN to the absolute path of bash.exe'));
      child = spawn(command, args, { cwd: root, env, stdio: ['pipe', 'pipe', 'pipe'], signal: ctx.signal, windowsHide: true });
    } catch (e) { return fin(blocked(e.message)); }
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.stdin.on('error', () => {});
    child.on('error', (e) => fin(blocked(e.code === 'ABORT_ERR' ? 'deadline exceeded' : e.message)));
    child.on('close', (code, sig) => fin(sig ? blocked(`killed by ${sig}`) : { code: code ?? 2, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }));
    child.stdin.end(text);
  });
}
