// reconstruct.mjs - deterministic offline mission reconstruction (WP-R3). No model calls, read-only.
// reconstructMission({projectRoot, transcriptPath?, sessionId?, expected?, now}) -> recon object.
// Sources: transcript (streamed with readline, bounded memory), mission journal, TodoWrite/TaskCreate/
// TaskUpdate inputs, execution-ledger receipts, git, owner STOP + denied operations.
// Item classes: VERIFIED (receipt/commit/passing-test evidence), RECOVERED_FROM_SOURCE (verbatim prompt or
// git), INFERRED_UNVERIFIED (assistant text, summaries, todo "completed" without receipt), UNKNOWN, BLOCKED.
// Assistant claims and todo statuses NEVER become VERIFIED. Transcripts are never written.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { execFile } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { TOKEN_PATTERNS } from '../sensitive-value-scanner.mjs';

export const CLASSES = Object.freeze(['VERIFIED', 'RECOVERED_FROM_SOURCE', 'INFERRED_UNVERIFIED', 'UNKNOWN', 'BLOCKED']);
export const PROMPT_KEEP_TAIL = 60;
export const PROMPT_TEXT_MAX = 2000;
export const MAX_LINE_CHARS = 4 * 1024 * 1024;
const GIT_TIMEOUT_MS = 1500;
const LEDGER_MAX_BYTES = 8 * 1024 * 1024;
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

// Keyword may follow a _/- prefix (DB_PASSWORD) and may be a quoted JSON key; lookbehind avoids lazy-prefix backtracking.
const ASSIGN_RE = /(?<![A-Za-z0-9])((?:pass(?:word|wd)?|secret|api[_-]?key|access[_-]?token|auth[_-]?token|token)["']?\s*[:=]\s*)(["']?)([^\s"']{6,})\2/gi;

export function redact(text) {
  try {
    if (typeof text !== 'string' || !text) return '';
    let out = text;
    for (const { label, re } of TOKEN_PATTERNS) {
      const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
      out = out.replace(rx, `[REDACTED:${label}]`);
    }
    return out.replace(ASSIGN_RE, (_m, pre) => `${pre}[REDACTED:credential assignment]`);
  } catch { return '[REDACTION-FAILED]'; }
}

const SUPERSEDE_RE = /(?<![\p{L}\p{N}_])(instead|no longer|actually|ignore (?:the )?(?:previous|earlier|above)|supersede[sd]?|scrap that|forget (?:that|it)|do not|don't|thay vì|bỏ qua|không cần nữa)(?![\p{L}\p{N}_])/iu;
const SYSTEM_PREFIX_RE = /^(<|Caveat:|\[Request interrupted|\[ukit|This session is being continued|Stop hook feedback|UserPromptSubmit hook|\[Image)/;

function userText(content) {
  let t = '';
  if (typeof content === 'string') t = content;
  else if (Array.isArray(content)) t = content.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
  t = t.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
  if (!t || SYSTEM_PREFIX_RE.test(t)) return '';
  return t;
}

/** Stream the transcript once. Bounded: first prompt + last PROMPT_KEEP_TAIL prompts, capped text. */
export async function scanTranscript(transcriptPath) {
  const out = {
    ok: false, lines: 0, skippedLines: 0, promptCount: 0, prompts: [], todos: [], tasks: new Map(),
    pendingTools: [], lastAssistantText: '', gitBranch: '', cwd: '', sessionId: '',
  };
  if (!transcriptPath) return out;
  let stream;
  try { await fsp.access(transcriptPath, fs.constants.R_OK); } catch { return out; }
  const pending = new Map();
  let lastAssistantLine = '';
  let first = null;
  const tail = [];
  try {
    stream = fs.createReadStream(transcriptPath, { encoding: 'utf8' });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of rl) {
      out.lines += 1;
      if (!line || line.length > MAX_LINE_CHARS) { if (line) out.skippedLines += 1; continue; }
      // Cheap regex pass: tool pairing without parsing (tool_result lines can be huge).
      if (line.includes('"tool_use_id"')) for (const m of line.matchAll(/"tool_use_id":"([^"]+)"/g)) pending.delete(m[1]);
      if (line.includes('"tool_use"')) {
        for (const m of line.matchAll(/"type":"tool_use","id":"([^"]+)","name":"([^"]+)"/g)) {
          pending.set(m[1], m[2]);
          if (pending.size > 64) pending.delete(pending.keys().next().value);
        }
      }
      const isUser = line.includes('"type":"user"');
      const isAssistant = !isUser && line.includes('"type":"assistant"');
      if (isUser && !line.includes('"type":"tool_result"')) {
        let o; try { o = JSON.parse(line); } catch { out.skippedLines += 1; continue; }
        if (o.gitBranch) out.gitBranch = String(o.gitBranch);
        if (o.cwd) out.cwd = String(o.cwd);
        if (o.sessionId) out.sessionId = String(o.sessionId);
        if (o.isMeta || o.isSidechain || o.isCompactSummary) continue;
        const text = userText(o.message?.content);
        if (!text) continue;
        out.promptCount += 1;
        const rec = {
          id: `T${out.promptCount}`, ts: o.timestamp || null,
          text: redact(text.slice(0, PROMPT_TEXT_MAX)), supersedes: SUPERSEDE_RE.test(text.slice(0, PROMPT_TEXT_MAX)),
        };
        if (out.promptCount === 1) first = rec; else { tail.push(rec); if (tail.length > PROMPT_KEEP_TAIL) tail.shift(); }
      } else if (isAssistant) {
        if (/"name":"(?:TodoWrite|TaskCreate|TaskUpdate)"/.test(line)) {
          let o; try { o = JSON.parse(line); } catch { out.skippedLines += 1; continue; }
          for (const b of Array.isArray(o.message?.content) ? o.message.content : []) {
            if (b?.type !== 'tool_use') continue;
            const inp = b.input || {};
            if (b.name === 'TodoWrite' && Array.isArray(inp.todos)) {
              out.todos = inp.todos.slice(0, 100).map((t) => ({ content: redact(String(t?.content ?? t?.subject ?? '').slice(0, 200)), status: String(t?.status || 'pending') }));
            } else if (b.name === 'TaskCreate') {
              const id = String(out.tasks.size + 1);
              if (out.tasks.size < 200) out.tasks.set(id, { content: redact(String(inp.subject || inp.description || '').slice(0, 200)), status: 'pending' });
            } else if (b.name === 'TaskUpdate' && inp.taskId != null) {
              const t = out.tasks.get(String(inp.taskId));
              if (t && inp.status) t.status = String(inp.status);
            }
          }
        } else if (line.includes('"type":"text"') && line.length <= 256 * 1024) {
          lastAssistantLine = line;
        }
      }
    }
    out.ok = true;
  } catch { /* partial scan is still useful */ } finally { try { stream?.destroy(); } catch { /* ignore */ } }
  out.prompts = [first, ...tail].filter(Boolean);
  out.pendingTools = [...pending].map(([id, name]) => ({ id, name }));
  if (lastAssistantLine) {
    try {
      const o = JSON.parse(lastAssistantLine);
      const t = (Array.isArray(o.message?.content) ? o.message.content : []).filter((b) => b?.type === 'text').map((b) => b.text).join(' ');
      out.lastAssistantText = redact(t.replace(/\s+/g, ' ').slice(0, 300));
    } catch { /* ignore */ }
  }
  return out;
}

function git(root, args) {
  return new Promise((resolve) => {
    try {
      execFile('git', args, { cwd: root, timeout: GIT_TIMEOUT_MS, maxBuffer: 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } },
        (err, stdout) => resolve(err ? null : String(stdout)));
    } catch { resolve(null); }
  });
}

export async function readGit(root) {
  const [head, branch, status] = await Promise.all([
    git(root, ['rev-parse', 'HEAD']), git(root, ['rev-parse', '--abbrev-ref', 'HEAD']), git(root, ['status', '--porcelain']),
  ]);
  if (head == null) return { ok: false, head: '', branch: '', dirty: 0, dirtyPaths: [] };
  const lines = (status || '').split('\n').filter(Boolean);
  return {
    ok: true, head: head.trim(), branch: (branch || '').trim(), dirty: lines.length,
    dirtyPaths: lines.slice(0, 10).map((l) => redact(l.slice(3).slice(0, 120))),
  };
}

async function readJsonSafe(file, maxBytes = LEDGER_MAX_BYTES) {
  try {
    const st = await fsp.stat(file);
    if (st.size > maxBytes) return null;
    return JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch { return null; }
}

async function findLedger(root, sessionId) {
  const dir = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger');
  const safe = (s) => String(s).replace(/[^A-Za-z0-9_.-]/g, '_');
  if (sessionId) {
    const j = await readJsonSafe(path.join(dir, `${safe(sessionId)}.json`));
    if (j) return { file: path.join(dir, `${safe(sessionId)}.json`), ledger: j };
  }
  return null;
}

const isPassingVerification = (r) => r && r.success === true
  && (r.kind === 'verification' || r.kind === 'write' || r.kind === 'operation' || r.kind === 'source')
  && (r.kind !== 'verification' || r.exitCode === 0 || r.exitCode === undefined || r.verdict?.kind === 'test-verified' || r.verdict?.kind === 'live-verified');
const MIGRATE_RE = /\bmigrat(?:e|ion|ions)\b/i;

async function readJournal(root) {
  const res = { missionId: null, prompts: [], note: '' };
  try {
    const active = await readJsonSafe(path.join(root, '.ukit', 'storage', 'mission', 'active.json'), 1024 * 1024);
    if (!active) return res;
    res.missionId = active.activeMissionId || null;
    if (!res.missionId) return res;
    const url = pathToFileURL(path.join(MODULE_DIR, '..', 'mission', 'journal.mjs')).href;
    let mod = null;
    try { mod = await import(url); } catch { res.note = 'mission journal module unavailable'; return res; }
    if (typeof mod.listPrompts !== 'function') return res;
    const list = mod.listPrompts(root, res.missionId, { origin: 'user' }) || [];
    res.prompts = list.slice(-PROMPT_KEEP_TAIL).map((p) => ({ id: String(p.promptId), ts: p.ts || null, text: redact(String(p.text || '').slice(0, PROMPT_TEXT_MAX)), supersedes: SUPERSEDE_RE.test(String(p.text || '')) }));
  } catch { res.note = 'mission journal unreadable'; }
  return res;
}

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 200).toLowerCase();

export async function reconstructMission({ projectRoot, transcriptPath, sessionId, expected, now = Date.now() } = {}) {
  const root = projectRoot || process.cwd();
  const notes = [];
  const [tx, jr, gi] = await Promise.all([scanTranscript(transcriptPath), readJournal(root), readGit(root)]);
  if (transcriptPath && !tx.ok) notes.push('transcript unreadable');
  if (tx.skippedLines) notes.push(`${tx.skippedLines} transcript line(s) skipped (corrupt or oversized)`);
  if (jr.note) notes.push(jr.note);
  const sid = sessionId || tx.sessionId || (transcriptPath ? path.basename(String(transcriptPath), '.jsonl') : '');
  const items = [];
  const add = (item) => { items.push({ ...item, id: item.id || `${item.kind}-${items.length + 1}` }); };

  // Prompts: journal wins; transcript prompts not present in the journal are added.
  const jnorm = new Set(jr.prompts.map((p) => norm(p.text)));
  const tnorm = new Set(tx.prompts.map((p) => norm(p.text)));
  const prompts = [...jr.prompts.map((p) => ({ ...p, source: 'journal' })),
    ...tx.prompts.filter((p) => !jnorm.has(norm(p.text))).map((p) => ({ ...p, source: 'transcript' }))];
  prompts.sort((a, b) => (Date.parse(a.ts) || 0) - (Date.parse(b.ts) || 0));
  // Case 9: journaled after the last executed (transcript) prompt, never seen in the transcript.
  let pendingPrompts = [];
  if (tx.ok && tx.prompts.length) {
    const lastT = Math.max(...tx.prompts.map((p) => Date.parse(p.ts) || 0));
    pendingPrompts = jr.prompts.filter((p) => !tnorm.has(norm(p.text)) && (Date.parse(p.ts) || p.ts || 0) > lastT).map((p) => p.id);
  }
  prompts.forEach((p, i) => {
    add({ kind: 'prompt', id: p.id, text: p.text, class: 'RECOVERED_FROM_SOURCE', source: p.source, supersedes: p.supersedes,
      pendingExecution: pendingPrompts.includes(p.id), order: i });
  });
  if (!prompts.length) add({ kind: 'prompt-missing', text: 'No original user prompt recovered; do not invent requirements.', class: 'UNKNOWN', source: 'none' });

  // Todos: always INFERRED_UNVERIFIED regardless of "completed".
  const todoList = tx.todos.length ? tx.todos : [...tx.tasks.values()];
  for (const t of todoList) add({ kind: 'todo', text: t.content, status: t.status, class: 'INFERRED_UNVERIFIED', source: 'transcript-todo' });

  // Ledger receipts.
  const led = await findLedger(root, sid);
  const receipts = Array.isArray(led?.ledger?.receipts) ? led.ledger.receipts.slice(-40) : [];
  for (const r of receipts) {
    const label = redact(String(r.command || r.file || r.toolName || r.kind || '').slice(0, 160));
    const denied = r.status === 'denied' || r.class === 'denied' || r.verdict?.kind === 'blocked';
    if (denied) add({ kind: 'denied', text: label, class: 'BLOCKED', source: 'ledger' });
    else if (isPassingVerification(r)) {
      add({ kind: 'receipt', text: label, receiptKind: r.kind, class: 'VERIFIED', source: 'ledger', migration: MIGRATE_RE.test(String(r.command || '')) });
    } else if (r.success === false) add({ kind: 'failure', text: label, receiptKind: r.kind, class: 'RECOVERED_FROM_SOURCE', source: 'ledger' });
  }
  if (led?.ledger?.blocker) add({ kind: 'blocker', text: redact(typeof led.ledger.blocker === 'string' ? led.ledger.blocker : JSON.stringify(led.ledger.blocker)).slice(0, 200), class: 'BLOCKED', source: 'ledger' });

  // Case 10/11: tool calls (incl. subagents) with no result may have executed.
  for (const t of tx.pendingTools.slice(-8)) {
    const sub = t.name === 'Task' || t.name === 'Agent';
    add({ kind: sub ? 'subagent-active' : 'tool-unresolved', text: `${t.name} call without recorded result; it may have executed`, class: 'UNKNOWN', source: 'transcript' });
  }
  if (tx.lastAssistantText) add({ kind: 'assistant-claim', text: tx.lastAssistantText, class: 'INFERRED_UNVERIFIED', source: 'transcript-assistant' });

  // Git.
  if (gi.ok) {
    add({ kind: 'git', text: `HEAD ${gi.head.slice(0, 12)} on ${gi.branch}`, class: 'RECOVERED_FROM_SOURCE', source: 'git' });
    if (gi.dirty) add({ kind: 'git-dirty', text: `${gi.dirty} uncommitted path(s): ${gi.dirtyPaths.join(', ')}`, class: 'RECOVERED_FROM_SOURCE', source: 'git' });
  } else add({ kind: 'git', text: 'git state unavailable', class: 'UNKNOWN', source: 'git' });

  // Owner STOP (route-state sidecar for the session).
  let ownerStop = false;
  if (sid) {
    const rs = await readJsonSafe(path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${String(sid).replace(/[^A-Za-z0-9_.-]/g, '_')}.json`), 1024 * 1024);
    ownerStop = rs?.ownerControl?.kind === 'stop';
  }
  if (ownerStop) add({ kind: 'owner-stop', text: 'Owner STOP in effect', class: 'RECOVERED_FROM_SOURCE', source: 'route-state' });

  // Identity expectation: explicit > transcript branch/cwd.
  const exp = { branch: expected?.branch || tx.gitBranch || '', head: expected?.head || '', cwd: expected?.cwd || tx.cwd || '' };
  const mismatch = [];
  if (gi.ok && exp.branch && gi.branch && exp.branch !== gi.branch) mismatch.push(`branch ${exp.branch} -> ${gi.branch}`);
  if (gi.ok && exp.head && gi.head && !gi.head.startsWith(exp.head) && !exp.head.startsWith(gi.head)) mismatch.push(`HEAD ${exp.head.slice(0, 12)} -> ${gi.head.slice(0, 12)}`);
  if (exp.cwd && path.resolve(exp.cwd) !== path.resolve(root)) mismatch.push(`cwd ${exp.cwd} -> ${root}`);

  return {
    schema: 1, now, projectRoot: root, sessionId: sid, transcriptPath: transcriptPath || '', missionId: jr.missionId,
    ledgerFile: led?.file || '', git: gi, ownerStop, identityMismatch: mismatch, expected: exp, notes,
    promptCount: tx.promptCount || jr.prompts.length, items,
  };
}

/** Alias consumed by `ukit rescue rebuild`. */
export const reconstruct = reconstructMission;
