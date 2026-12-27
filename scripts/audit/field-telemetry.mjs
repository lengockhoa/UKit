#!/usr/bin/env node
/**
 * field-telemetry.mjs — T0 of docs/plans/2026-11-20-field-telemetry-fix-program.md
 *
 * Offline measurement of UKit hook behaviour in Claude Code transcripts
 * (~/.claude/projects/<project>/**.jsonl). Streams every file line by line.
 *
 * Collected (shapes verified against Claude Code 2.1.x transcripts):
 *   - attachment.type "hook_blocking_error" → attachment.blockingError.blockingError
 *   - attachment.type "hook_system_message"  → attachment.content
 *   - top-level / attachment `systemMessage` strings (older shapes)
 *   - tool_result with permissionDecision.source === "hook" (PreToolUse denial;
 *     its "  - <label>" lines are the block labels)
 *   - system/stop_hook_summary → hookInfos[].durationMs + hookErrors[]
 *   - attachment.type "hook_success" durationMs → per-hookName latency
 * The Bash command preceding a PreToolUse block is resolved via toolUseID →
 * the assistant tool_use block with the same id.
 *
 * Usage: node scripts/audit/field-telemetry.mjs [--projects-dir DIR]
 *          [--match SUBSTR]... [--since YYYY-MM-DD[THH:MM]] [--json]
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

// --- normalization / redaction ----------------------------------------------
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const TOOLU_RE = /\btoolu_[A-Za-z0-9]+\b/g;
const HEX_RE = /\b(?=[0-9a-f]*[0-9])(?=[0-9a-f]*[a-f])[0-9a-f]{7,}\b/gi;
const PATH_RE = /(?<![\w.-])(?:~|\$[A-Z_]+|\.{1,2})?(?:\/[^\s"'`:,;()<>\]\[{}]+)+\/?|\b[\w.-]+(?:\/[\w.-]+){2,}\b|\b[\w.-]+(?:\/[\w.-]+)*\/[\w-]+\.[A-Za-z]\w{0,5}\b/g;
// ^ relative paths need >=2 slashes or a file extension, so "dotenv/secret" stays readable.
const NUM_RE = /\b\d+(?:\.\d+)?(?:ms|s|m|h|d|%|x|MB|KB|GB)?\b/g;
// Host background job / agent ids (`b0efx3x02`, `tasks/b9t9a0mz3.output`) after a job-ish word: one class, not one per id.
const JOB_ID_RE = /\b(job|verification|agent|task|tasks\/|task-id>?)(\s*)(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{6,20}\b/gi;

// `--since` accepts YYYY-MM-DD or an ISO datetime (YYYY-MM-DDTHH:MM[:SS][Z]); a zone-less value is UTC.
export const SINCE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?)?$/;
export function sinceToMs(since) {
  if (!since) return 0;
  const iso = since.length === 10 ? `${since}T00:00:00Z` : (since.endsWith('Z') ? since : `${since}Z`);
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}
// True when a transcript timestamp is before the window start (unknown timestamps stay in the window).
export function beforeSince(ts, since) {
  if (!since || typeof ts !== 'string') return false;
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? ms < sinceToMs(since) : false;
}

export function normalizeMessage(text, max = 140) {
  let s = String(text ?? '');
  s = s.replace(/<\/?system-reminder>/g, ' ');
  s = s.replace(UUID_RE, '#').replace(TOOLU_RE, '#');
  s = s.replace(JOB_ID_RE, '$1$2#');
  s = s.replace(PATH_RE, '<p>');
  s = s.replace(HEX_RE, '#');
  s = s.replace(NUM_RE, 'N');
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// Masks values that look like credentials before anything is printed.
export function redact(text) {
  return String(text ?? '')
    .replace(
      /\b([A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD|CREDENTIAL|AUTH)[A-Za-z0-9_]*)(["']?)\s*([=:])\s*(?!(?:Bearer|Basic)\s)("[^"]*"|'[^']*'|[^\s;&|]+)/gi,
      '$1$2$3<redacted>',
    )
    // vendor-formatted keys
    .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}/g, '<redacted-key>')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|glpat-[A-Za-z0-9_-]{10,}|xox[abposr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{12,}|AIza[0-9A-Za-z_-]{20,})/g, '<redacted-key>')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '<redacted-jwt>')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, '$1 <redacted>')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g, '<private-key>')
    // high-entropy standalone tokens (not path segments)
    .replace(/(?<![\w/.-])(?=[A-Za-z0-9_\-+]*[0-9])(?=[A-Za-z0-9_\-+]*[A-Z])(?=[A-Za-z0-9_\-+]*[a-z])[A-Za-z0-9_\-+]{32,}={0,2}(?![\w/])/g, '<redacted>');
}

export function truncate(text, max) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// --- transcript parsing --------------------------------------------------------
const INTERESTING = ['hook_', 'stop_hook_summary', 'systemMessage', '"tool_use"', 'permissionDecision'];

function isoDay(ts) {
  return typeof ts === 'string' && ts.length >= 10 ? ts.slice(0, 10) : 'unknown';
}

function toolResultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (c && typeof c.text === 'string' ? c.text : '')).join('\n');
  return '';
}

/**
 * Parse one transcript's lines into events. `state.commands` maps tool_use id
 * → Bash command (shared across files so subagent transcripts resolve too).
 * Returns { events, stopDurations, hookLatency } appended into `acc`.
 */
export function parseTranscriptLine(line, acc, { since } = {}) {
  if (!INTERESTING.some((k) => line.includes(k))) return;
  let o;
  try {
    o = JSON.parse(line);
  } catch {
    return;
  }
  if (!o || typeof o !== 'object') return;
  const ts = o.timestamp;
  if (beforeSince(ts, since)) {
    // still learn tool_use ids so later blocks can resolve their command
    if (o.type !== 'assistant') return;
  }
  const day = isoDay(ts);
  const inWindow = !since || day === 'unknown' || !beforeSince(ts, since);

  // assistant tool_use → remember Bash commands by id
  if (o.type === 'assistant' && Array.isArray(o.message?.content)) {
    for (const c of o.message.content) {
      if (c && c.type === 'tool_use' && c.name === 'Bash' && c.input && typeof c.input.command === 'string') {
        acc.commands.set(c.id, c.input.command);
        acc.lastBash = c.input.command;
      }
    }
    return;
  }
  if (!inWindow) return;

  const push = (kind, hookEvent, hookName, text, toolUseID) => {
    if (!text || !String(text).trim()) return;
    acc.events.push({
      kind,
      hookEvent: hookEvent || 'unknown',
      hookName: hookName || '',
      day,
      cls: normalizeMessage(text),
      toolUseID: toolUseID || null,
      command: toolUseID && acc.commands.has(toolUseID) ? acc.commands.get(toolUseID) : null,
    });
  };

  const a = o.attachment;
  if (a && typeof a === 'object') {
    if (a.type === 'hook_blocking_error') {
      const be = a.blockingError;
      const text = typeof be === 'string' ? be : be && be.blockingError;
      push('hook_blocking_error', a.hookEvent, a.hookName, text, a.toolUseID);
    } else if (a.type === 'hook_system_message') {
      push('hook_system_message', a.hookEvent, a.hookName, a.content, a.toolUseID);
    } else if (a.type === 'hook_success' && Number.isFinite(a.durationMs)) {
      const key = a.hookName || a.hookEvent || 'unknown';
      (acc.hookLatency[key] ||= []).push(a.durationMs);
    }
    if (typeof a.systemMessage === 'string') push('systemMessage', a.hookEvent, a.hookName, a.systemMessage, a.toolUseID);
    return;
  }

  if (typeof o.systemMessage === 'string') push('systemMessage', o.hookEvent, '', o.systemMessage, o.toolUseID);

  if (o.type === 'system' && o.subtype === 'stop_hook_summary') {
    const infos = Array.isArray(o.hookInfos) ? o.hookInfos : [];
    let total = 0;
    let seen = false;
    for (const h of infos) {
      if (h && Number.isFinite(h.durationMs)) {
        total += h.durationMs;
        seen = true;
        acc.stopHookDurations.push(h.durationMs);
      }
    }
    if (seen) acc.stopDurations.push(total);
    return;
  }

  // PreToolUse denial surfaced as an is_error tool_result
  if (o.type === 'user' && o.permissionDecision && o.permissionDecision.source === 'hook') {
    const tr = Array.isArray(o.message?.content) ? o.message.content.find((c) => c && c.type === 'tool_result') : null;
    if (!tr) return;
    const text = toolResultText(tr.content);
    const labels = text.split('\n').filter((l) => l.startsWith('  - ')).map((l) => l.slice(4));
    const reason = o.permissionDecision.reasonCode || 'hook';
    const event = /PreToolUse/.test(reason) ? 'PreToolUse' : reason.replace(/^hook:\s*/, '');
    const headline = (text.split(']: ')[1] || text).split('\n')[0];
    for (const label of labels.length ? labels : [headline]) {
      push('tool_denial', event, '', label, tr.tool_use_id);
    }
  }
}

export function newAccumulator() {
  return { events: [], commands: new Map(), lastBash: null, stopDurations: [], stopHookDurations: [], hookLatency: {} };
}

export async function parseTranscriptFile(file, acc, opts) {
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) parseTranscriptLine(line, acc, opts);
}

// --- aggregation ---------------------------------------------------------------
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((x, y) => x - y);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

const stats = (v) => ({ n: v.length, p50: percentile(v, 50), p95: percentile(v, 95), max: v.length ? Math.max(...v) : null });

export function aggregate(acc, { top = 15, cmdTop = 20 } = {}) {
  const byKey = new Map();
  for (const e of acc.events) {
    const key = `${e.hookEvent} | ${e.kind} | ${e.cls}`;
    let r = byKey.get(key);
    if (!r) {
      r = { key, hookEvent: e.hookEvent, kind: e.kind, cls: e.cls, count: 0, days: {}, commands: new Map() };
      byKey.set(key, r);
    }
    r.count += 1;
    r.days[e.day] = (r.days[e.day] || 0) + 1;
    if (e.hookEvent === 'PreToolUse' && e.command) {
      const c = truncate(redact(e.command), 160);
      r.commands.set(c, (r.commands.get(c) || 0) + 1);
    }
  }
  const classes = [...byKey.values()].sort((x, y) => y.count - x.count || x.key.localeCompare(y.key));
  const latency = Object.fromEntries(
    Object.entries(acc.hookLatency)
      .map(([k, v]) => [k, stats(v)])
      .sort((x, y) => (y[1].p95 ?? 0) - (x[1].p95 ?? 0)),
  );
  return {
    totalEvents: acc.events.length,
    classes: classes.map((r, i) => ({
      hookEvent: r.hookEvent,
      kind: r.kind,
      cls: r.cls,
      count: r.count,
      perDay: i < top ? Object.fromEntries(Object.entries(r.days).sort()) : undefined,
      commands:
        r.hookEvent === 'PreToolUse'
          ? [...r.commands.entries()].sort((x, y) => y[1] - x[1]).slice(0, cmdTop).map(([command, count]) => ({ command, count }))
          : undefined,
    })),
    stop: { perStop: stats(acc.stopDurations), perHook: stats(acc.stopHookDurations) },
    hookLatency: latency,
  };
}

// --- file discovery ---------------------------------------------------------------
export function parseArgs(argv) {
  const opts = { projectsDir: path.join(os.homedir(), '.claude', 'projects'), match: [], since: null, json: false, limit: 20000, hook: 'sensitive', mode: 'inproc', sampleChars: 200 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--projects-dir') opts.projectsDir = next();
    else if (a === '--match') opts.match.push(next());
    else if (a === '--since') opts.since = next();
    else if (a === '--json') opts.json = true;
    else if (a === '--limit') opts.limit = Number.parseInt(next(), 10) || opts.limit;
    else if (a === '--sample-chars') opts.sampleChars = Math.max(1, Number.parseInt(next(), 10) || 200);
    else if (a === '--hook') opts.hook = next();
    else if (a === '--mode') opts.mode = next();
    else if (a === '--help' || a === '-h') opts.help = true;
  }
  if (!opts.match.length) opts.match = ['KHOA-EXTENAL'];
  if (opts.since && (!SINCE_RE.test(opts.since) || !sinceToMs(opts.since))) throw new Error(`--since must be YYYY-MM-DD or YYYY-MM-DDTHH:MM[:SS][Z], got ${opts.since}`);
  return opts;
}

export async function listTranscripts({ projectsDir, match, since }) {
  const sinceMs = sinceToMs(since);
  const out = [];
  const walk = async (dir) => {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) await walk(p);
      else if (ent.isFile() && ent.name.endsWith('.jsonl')) {
        if (sinceMs) {
          try {
            if ((await fsp.stat(p)).mtimeMs < sinceMs) continue; // nothing appended after `since`
          } catch {
            continue;
          }
        }
        out.push(p);
      }
    }
  };
  const top = await fsp.readdir(projectsDir, { withFileTypes: true });
  for (const ent of top) {
    if (ent.isDirectory() && match.some((m) => ent.name.includes(m))) await walk(path.join(projectsDir, ent.name));
  }
  // Older first so tool_use ids are learned before later blocks reference them.
  return out.sort();
}

// --- report ---------------------------------------------------------------------------
function renderText(rep, meta) {
  const L = [];
  L.push(`field-telemetry: ${meta.files} transcript(s), since ${meta.since || 'all'}, ${rep.totalEvents} hook message(s), ${meta.ms} ms`);
  L.push('', '## Top classes (hookEvent | kind | class)');
  rep.classes.slice(0, 30).forEach((c, i) => L.push(`${String(i + 1).padStart(2)}. ${String(c.count).padStart(5)}  ${c.hookEvent} | ${c.kind} | ${c.cls}`));
  L.push('', '## Per-day counts (top 15)');
  rep.classes.slice(0, 15).forEach((c, i) => L.push(`${String(i + 1).padStart(2)}. ${Object.entries(c.perDay || {}).map(([d, n]) => `${d.slice(5)}:${n}`).join(' ')}`));
  L.push('', '## Bash command before each PreToolUse block (top 20 per class)');
  for (const c of rep.classes.filter((x) => x.commands && x.commands.length)) {
    L.push(`- [${c.count}] ${c.cls}`);
    for (const cmd of c.commands) L.push(`    ${String(cmd.count).padStart(3)}x ${cmd.command}`);
  }
  const f = (s) => `n=${s.n} p50=${s.p50 ?? '-'}ms p95=${s.p95 ?? '-'}ms max=${s.max ?? '-'}ms`;
  L.push('', '## Stop hook duration', `per Stop (sum of hooks): ${f(rep.stop.perStop)}`, `per hook command:        ${f(rep.stop.perHook)}`);
  L.push('', '## Hook latency (hook_success durationMs, top 15 by p95)');
  Object.entries(rep.hookLatency).slice(0, 15).forEach(([k, s]) => L.push(`  ${k.padEnd(34)} ${f(s)}`));
  return L.join('\n');
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write('Usage: field-telemetry.mjs [--projects-dir DIR] [--match SUBSTR]... [--since YYYY-MM-DD[THH:MM]] [--json]\n');
    return 0;
  }
  const t0 = Date.now();
  const files = await listTranscripts(opts);
  const acc = newAccumulator();
  for (const f of files) await parseTranscriptFile(f, acc, { since: opts.since });
  const rep = aggregate(acc);
  const meta = { files: files.length, since: opts.since, ms: Date.now() - t0 };
  process.stdout.write(opts.json ? `${JSON.stringify({ meta, ...rep }, null, 2)}\n` : `${renderText(rep, meta)}\n`);
  return 0;
}

const isDirect = (() => {
  try {
    return process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (isDirect) {
  main().then(
    (code) => { process.exitCode = code; },
    (err) => {
      process.stderr.write(`field-telemetry: ${err && err.message ? err.message : err}\n`);
      process.exitCode = 1;
    },
  );
}
