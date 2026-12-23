// V5-02 native Goal adapter (#082 #083 #086 #092 #102 #282 #284 #287).
// Reads the host's own Goal state; it never sets, changes or clears a native goal (only the owner does: Claude `/goal`
// or the set_goal approval dialog, Codex `/goal` or thread/goal/set). UKit task state stays the authority (#084/#087/#285):
// a native "met"/cleared goal is an input, never mission closure.
//
// Observed host surfaces (verified live 2026-12-15, see docs/release/v5-02-native-goal.md):
//   claude 2.1.332  transcript records: attachment {type:'goal_status', met, sentinel?, condition, reason?} and
//                   system/local_command {commandRun:{command:'goal', args}} "Goal set: …" / "Goal cleared: …".
//   codex 0.172.0   app-server JSON-RPC thread/goal/get|set|clear (experimentalApi), readable from another process.
//   omp 18.20.0     `--goal` is interactive-only and leaves no session record: state is not observable.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { listPrompts, getPrompt, readPromptText } from './journal.mjs';
import { detectLanguage, getNormalized } from './language.mjs';
import { appendEvent, readActive, readScopeRef } from './store.mjs';

export const NATIVE_GOAL_ADAPTER_VERSION = 1;
// Max condition length both hosts accept (Claude `/goal` y5n, Codex "goal objective must be at most 4000 characters").
export const NATIVE_GOAL_MAX_CONDITION = 4000;
export const NATIVE_HOSTS = Object.freeze({
  claude: { observe: 'transcript:goal_status', operations: ['/goal <condition>', '/goal', '/goal clear', 'set_goal (owner approval)'], maxCondition: NATIVE_GOAL_MAX_CONDITION },
  codex: { observe: 'app-server:thread/goal/get', operations: ['thread/goal/get', 'thread/goal/set', 'thread/goal/clear', '/goal'], maxCondition: NATIVE_GOAL_MAX_CONDITION },
  omp: { observe: null, operations: ['--goal=<value> (interactive terminal only)'], maxCondition: null },
});
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const STATUSES = new Set(['active', 'met', 'cleared', 'none', 'unknown', 'unavailable', 'unobservable', 'paused', 'blocked']);

// One transcript line → a goal fact, or null. Only TOP-LEVEL records count: request blobs and tool output also contain
// goal text, so a raw substring match is never trusted.
function goalFact(line) {
  if (!line.includes('goal')) return null;
  let o; try { o = JSON.parse(line); } catch { return null; }
  if (!o || typeof o !== 'object' || o.isSidechain === true) return null;
  const at = typeof o.timestamp === 'string' ? o.timestamp : null;
  const meta = { observedAt: at, ...(o.version ? { version: clip(o.version, 40) } : {}), ...(o.entrypoint ? { entrypoint: clip(o.entrypoint, 40) } : {}) };
  if (o.type === 'attachment' && o.attachment?.type === 'goal_status') {
    const a = o.attachment;
    const condition = clip(a.condition, 600);
    // met:true + sentinel is the record `/goal clear` writes; met:true alone is the host evaluator judging it met.
    const status = a.met === true ? (a.sentinel === true ? 'cleared' : 'met') : 'active';
    return { status, condition, met: a.met === true, ...(a.reason ? { reason: clip(a.reason, 300) } : {}), ...meta };
  }
  if (o.type === 'system' && o.subtype === 'local_command' && o.commandRun?.command === 'goal') {
    // Anchored at the start of the host output: the condition text itself may contain "Goal cleared" etc.
    const text = String(o.content ?? '').replace(/<\/?local-command-stdout>/g, '').trimStart();
    const set = text.match(/^Goal set: ([\s\S]*)/);
    if (set) return { status: 'active', condition: clip(set[1], 600), met: false, ...meta };
    const cleared = text.match(/^Goal cleared[^:]*:?([\s\S]*)/);
    if (cleared) return { status: 'cleared', condition: clip(cleared[1], 600), met: false, ...meta };
    if (/^No goal set/.test(text)) return { status: 'none', condition: '', met: false, ...meta };
    const act = text.match(/^Goal active: ([\s\S]*)/);
    if (act) return { status: 'active', condition: clip(act[1], 600), met: false, ...meta };
  }
  return null;
}

// Claude Code: latest native goal fact from the session transcript. Scans BACKWARD in chunks (most recent record first,
// usually in the first chunk) up to maxBytes; a turn with large tool output can push the last goal_status record far
// from the end. Returns 'none' only when the WHOLE file was scanned and held no goal record; a bounded scan that found
// nothing is 'unknown' (#095).
export function readClaudeNativeGoal(transcriptPath, { maxBytes = 8 * 1024 * 1024, chunkBytes = 262144 } = {}) {
  const base = { host: 'claude', source: 'transcript', adapterVersion: NATIVE_GOAL_ADAPTER_VERSION };
  if (!transcriptPath || typeof transcriptPath !== 'string') return { ...base, status: 'unknown', reason: 'no-transcript-path' };
  let fd = null;
  try {
    fd = fs.openSync(transcriptPath, 'r');
    const size = fs.fstatSync(fd).size;
    const floor = Math.max(0, size - Math.max(4096, maxBytes));
    let pos = size; let carry = Buffer.alloc(0);
    while (pos > floor) {
      const len = Math.min(Math.max(4096, chunkBytes), pos - floor);
      pos -= len;
      const chunk = Buffer.alloc(len);
      fs.readSync(fd, chunk, 0, len, pos);
      let buf = Buffer.concat([chunk, carry]);
      // Bytes before the first newline may continue an earlier line: carry them (as bytes, so a split UTF-8
      // character is never decoded) unless this chunk starts the file.
      if (pos > 0) { const nl = buf.indexOf(10); if (nl < 0) { carry = buf; continue; } carry = buf.subarray(0, nl); buf = buf.subarray(nl + 1); } else carry = Buffer.alloc(0);
      const lines = buf.toString('utf8').split('\n');
      for (let i = lines.length - 1; i >= 0; i--) {
        const f = goalFact(lines[i]);
        if (f) return { ...base, ...f };
      }
    }
    const whole = floor === 0;
    return { ...base, status: whole ? 'none' : 'unknown', ...(whole ? {} : { reason: 'no-goal-record-in-scanned-tail' }) };
  } catch (e) {
    return { ...base, status: 'unknown', reason: e?.code === 'ENOENT' ? 'transcript-missing' : 'transcript-unreadable' };
  } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* closed */ } }
}

// Codex: ask the installed app-server for the thread's goal (read-only `thread/goal/get`). Bounded by timeoutMs; every
// failure maps to an honest status instead of throwing.
export function readCodexNativeGoal({ threadId, timeoutMs = 3000, codexBin = 'codex', env = process.env, cwd = process.cwd(), spawnImpl = spawn } = {}) {
  const base = { host: 'codex', source: 'app-server', adapterVersion: NATIVE_GOAL_ADAPTER_VERSION, observedAt: new Date().toISOString() };
  if (!threadId || typeof threadId !== 'string') return Promise.resolve({ ...base, status: 'unknown', reason: 'no-thread-id' });
  return new Promise((resolve) => {
    let child; let done = false; let buf = ''; let version = null;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); try { child?.kill('SIGKILL'); } catch { /* gone */ } resolve({ ...base, ...(version ? { version } : {}), ...r }); };
    const timer = setTimeout(() => finish({ status: 'unknown', reason: 'app-server-timeout' }), Math.max(200, timeoutMs));
    try { child = spawnImpl(codexBin, ['app-server'], { env, cwd, stdio: ['pipe', 'pipe', 'ignore'] }); } catch { finish({ status: 'unavailable', reason: 'codex-not-runnable' }); return; }
    child.on('error', () => finish({ status: 'unavailable', reason: 'codex-not-runnable' }));
    child.on('exit', () => finish({ status: 'unknown', reason: 'app-server-exited' }));
    // A server that closes stdin early raises EPIPE on the next write; it must never become an uncaught crash.
    child.stdin?.on?.('error', () => finish({ status: 'unknown', reason: 'app-server-exited' }));
    const send = (m) => { try { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`); } catch { /* finish via exit */ } };
    child.stdout.on('data', (d) => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.id === 1) {
          if (m.error) { finish({ status: 'unavailable', reason: 'initialize-failed' }); return; }
          const ua = String(m.result?.userAgent ?? ''); const v = ua.match(/\/(\d+\.\d+\.\d+)/); if (v) version = v[1];
          send({ method: 'initialized' });
          send({ id: 2, method: 'thread/goal/get', params: { threadId } });
        } else if (m.id === 2) {
          if (m.error) {
            const msg = String(m.error.message ?? '');
            finish(/thread not found/i.test(msg) ? { status: 'unknown', reason: 'thread-not-found' }
              : /method|not found|unknown variant/i.test(msg) ? { status: 'unavailable', reason: 'goal-api-unsupported' } : { status: 'unknown', reason: clip(msg, 120) || 'goal-get-error' });
            return;
          }
          const g = m.result?.goal;
          if (!g) { finish({ status: 'none' }); return; }
          const st = String(g.status ?? '');
          const status = st === 'active' ? 'active' : st === 'complete' ? 'met' : STATUSES.has(st) ? st : 'unknown';
          finish({ status, condition: clip(g.objective, 600), met: st === 'complete', nativeStatus: clip(st, 30), threadId: clip(g.threadId, 80) });
        }
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'ukit-native-goal', version: String(NATIVE_GOAL_ADAPTER_VERSION) }, capabilities: { experimentalApi: true } } });
  });
}

// omp: `--goal` exists but only in an interactive terminal and leaves no record UKit can read.
export function ompNativeGoal() {
  return { host: 'omp', source: 'none', adapterVersion: NATIVE_GOAL_ADAPTER_VERSION, status: 'unobservable', reason: 'omp-goal-interactive-only-no-readable-state' };
}

// Adapter state → the `native` argument goal.mjs#goalSupport takes. Verified = the state was actually READ from the host.
export function toNativeSupport(state) {
  if (!state || typeof state !== 'object') return null;
  const host = NATIVE_HOSTS[state.host];
  const read = ['active', 'met', 'cleared', 'none', 'paused', 'blocked'].includes(state.status);
  return {
    available: Boolean(host?.observe) && state.status !== 'unavailable' && state.status !== 'unobservable',
    verified: read,
    operation: host?.observe || 'none',
    ...(state.version ? { version: state.version } : {}),
    state: { status: STATUSES.has(state.status) ? state.status : 'unknown', ...(state.condition ? { condition: clip(state.condition, 200) } : {}), ...(state.observedAt ? { observedAt: state.observedAt } : {}), ...(state.reason ? { reason: clip(state.reason, 120) } : {}) },
  };
}

// #086/#284: exactly ONE component owns the next action on a stop; every other signal is an input.
//   UKit Stop gate blocks      → 'ukit-stop-gate' (UKit obligations are the authority, #084)
//   else native goal active    → 'host-native-goal' (the host evaluator decides whether to continue)
//   else                       → 'none' (the turn ends; nothing continues it)
// A native met/cleared goal never closes UKit work (#087/#285): it is reported, not obeyed.
export function decideContinuationOwner({ ukitBlocks = false, ukitPolicy = null, native = null } = {}) {
  const ns = native?.status || 'unknown';
  const nativeActive = ns === 'active';
  const owner = ukitBlocks ? 'ukit-stop-gate' : nativeActive ? 'host-native-goal' : 'none';
  const inputs = [`ukit-stop:${ukitBlocks ? `block${ukitPolicy ? `(${clip(ukitPolicy, 40)})` : ''}` : 'release'}`, `native-goal:${ns}`];
  return { owner, inputs, ...(ns === 'met' || ns === 'cleared' ? { nativeMetIsNotClosure: true } : {}) };
}

// Stop hook (Claude): when the session has a native goal record, append which component starts the next action.
// Advisory and bounded: never changes the stop decision; nothing is recorded for sessions that never used `/goal`.
export async function recordStopContinuation({ projectRoot, payload = {}, merged = {}, readImpl = readClaudeNativeGoal } = {}) {
  try {
    if (!projectRoot || payload?.ukit_harness === 'codex' || payload?.ukit_harness === 'omp') return null;
    // Cheap mission lookup first: a session without a mission never pays for the transcript scan.
    const sid = String(payload?.session_id || payload?.sessionId || 'default').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80) || 'default';
    const active = readActive(projectRoot);
    const mid = active?.sessions?.[sid]?.missionId || active?.activeMissionId;
    if (!mid) return null;
    const native = readImpl(payload?.transcript_path ?? payload?.transcriptPath);
    if (!native || native.status === 'none' || native.status === 'unknown') return null;
    const ukitBlocks = merged?.decision === 'block';
    const d = decideContinuationOwner({ ukitBlocks, ukitPolicy: merged?.policyOwner, native });
    const at = native.observedAt || 'na'; const scope = readScopeRef(projectRoot, sid);
    await appendEvent(projectRoot, mid, {
      kind: 'goal.continuation', dedupeKey: `goal.continuation:${sid}:${at}:${d.owner}:${ukitBlocks ? 'b' : 'r'}`, sessionKey: sid, engine: 'claude',
      data: { owner: d.owner, inputs: d.inputs, ...(scope ? { scope } : {}), terminalOutcome: clip(merged?.terminalOutcome, 30), native: { status: native.status, ...(native.condition ? { condition: clip(native.condition, 200) } : {}), observedAt: native.observedAt || null, ...(native.version ? { version: native.version } : {}) }, ...(d.nativeMetIsNotClosure ? { nativeMetIsNotClosure: true } : {}) },
    }, { deadlineMs: 150 });
    return d;
  } catch { return null; }
}

// #083: a compact English condition tied to the original task and its closure predicate. UKit only PROPOSES it; the
// owner authorizes it by setting it (`/goal <condition>` or approving set_goal). A Vietnamese prompt is summarized only
// from its stored English normalization; without one the summary is omitted (no machine guess).
export function buildGoalCondition({ projectRoot, missionId, sessionKey = null, promptId = null, maxSummary = 600 } = {}) {
  const prompts = listPrompts(projectRoot, missionId, { origin: 'user' });
  const p = (promptId && getPrompt(projectRoot, missionId, promptId)) || (sessionKey && prompts.find((x) => x.sessionKey === sessionKey)) || prompts[0] || null;
  let summary = ''; let summarySource = 'none';
  if (p) {
    const { text } = readPromptText(projectRoot, missionId, p);
    const lang = p.lang || detectLanguage(text || '').lang;
    if (lang === 'en' && text) { summary = text; summarySource = 'original'; } else {
      const norm = p.textSha256 ? getNormalized(projectRoot, missionId, p.textSha256) : null;
      if (norm?.english) { summary = norm.english; summarySource = 'stored-normalization'; } else summarySource = 'missing-normalization';
    }
  }
  summary = clip(summary, maxSummary);
  const ref = `UKit mission ${missionId}${p ? ` prompt ${p.promptId}` : ''}`;
  const head = summary ? `${ref}: ${summary}` : `${ref} (original task text not restated: ${summarySource === 'missing-normalization' ? 'no stored English normalization' : 'no user prompt recorded'})`;
  const closure = 'Met only when `ukit mission close-check` reports closable: every required obligation has verified evidence. A turn ending, a finished todo list or a completion claim is not completion. If a real blocker remains, stop and state BLOCKED with the reason.';
  let condition = `${head}. ${closure}`;
  if (condition.length > NATIVE_GOAL_MAX_CONDITION) condition = `${head.slice(0, NATIVE_GOAL_MAX_CONDITION - closure.length - 3)}. ${closure}`;
  return { condition, length: condition.length, maxLength: NATIVE_GOAL_MAX_CONDITION, missionId, promptId: p?.promptId || null, summarySource, authorized: false, setBy: 'owner (/goal <condition> or the set_goal approval); UKit never sets or clears it' };
}
