// compact-report.mjs - what constant context compaction costs the owner, measured from the host's own session file.
// Shown by itself after a compaction when it keeps happening (hook-chain-runner.mjs on Claude Code, ukit-bridge.js on
// omp) and on demand by `ukit status --compact` (all hosts; Codex has no hooks).
//
// A round is one message of the owner with everything done for it. Context size and growth are TOKENS the host
// measured; what filled the context is CHARACTERS of text counted here. Only the effect of a shorter output limit turns
// characters into tokens (CHARACTERS_PER_TOKEN). A number the host did not write is null ("not measured"), never 0.
// Reads counts, sizes and tool names only: no prompt, command or output text leaves this module. Changes no setting.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOST_WINDOW_SLOPE, MAX_WINDOW, SHIPPED_WINDOW, withoutShippedPins } from './context-capacity.mjs';
import { stripAnsi } from './failure-lines.mjs';
import { cwdInProject, listRollouts } from './mission/codex-rollout.mjs';
import { resolveLanguagePolicy } from './mission/language.mjs';
import { callKind, CHARACTERS_PER_TOKEN, createRun, RUN_REQUESTS } from './read-runs.mjs';

const MIN = 60_000;
export const WINDOW_MS = 60 * MIN;
export const MAX_BYTES = 64 * 1024 * 1024; // the end of the file only; heavy sessions write 1-9 MB per compaction
const CHUNK = 1024 * 1024;
const MAX_LINE = 16 * 1024 * 1024;
const MIN_COMPACTIONS = 3;
const HIGH_BASELINE = 0.5; // share of the trigger already in use right after a compaction
const BASELINE_AGE_MS = 3 * WINDOW_MS;
const RECENT_CYCLES = 5;
const GOAL = 10; // rounds between two compactions
const GOAL_MIN = 5;
// The limit option 1 suggests, in characters. Claude Code and omp have UKit's limit of 8,000 already
// (tokenPipeline.maxResultCharacters); Codex has no hooks, so there it is the host's own, 3,000 tokens.
const RESULT_LIMIT = { claude: 4_000, omp: 4_000, codex: 6_600 };
const CUT_SHARE = 0.7; // of long output in those sessions; JSON, failed commands and second looks stay whole
const WINDOW_STEP = 50_000;
const REPEAT_MS = WINDOW_MS;
const REPEAT_WORSE_MS = 15 * MIN;
const STATE_FILE = 'compact-report.json';

const KIND_OF_TOOL = {
  commands: ['bash', 'bashoutput', 'powershell', 'shell', 'local_shell', 'exec_command', 'write_stdin', 'unified_exec', 'eval'],
  reads: ['read', 'notebookread', 'view_image', 'read_file'],
  searches: ['grep', 'glob', 'find', 'search', 'ls', 'lsp', 'ast_grep', 'websearch', 'webfetch', 'web_search', 'toolsearch', 'browser'],
  agents: ['agent', 'task', 'taskoutput', 'job', 'spawn_agent', 'wait_agent', 'sendmessage'],
};
const TOOL_KIND = new Map(Object.entries(KIND_OF_TOOL).flatMap(([kind, names]) => names.map((n) => [n, kind])));
const num = (v) => (Number.isFinite(v) && v > 0 ? v : null);
const len = (v) => (typeof v === 'string' ? v.length : 0);
const jsonLen = (v) => { if (typeof v === 'string') return v.length; try { return JSON.stringify(v ?? '').length; } catch { return 0; } };
/** Characters of the text parts; pictures are not counted. */
const textLen = (c) => (Array.isArray(c) ? c.reduce((n, p) => n + (typeof p === 'string' ? p.length : len(p?.text)), 0) : len(c));
// Tags the hosts and UKit put around their own notes (Claude Code and omp, then Codex). Any other "<" is the owner's text.
const HOST_NOTE = /^\s*(?:# AGENTS\.md|<(?:system-reminder|local-command-[a-z]+|command-(?:name|args|contents)|bash-(?:input|stdout|stderr)|user-prompt-submit-hook|ukit[_-][\w-]+|environment_context|user_instructions|INSTRUCTIONS|permissions instructions|collaboration_mode|turn_aborted|subagent_notification|user_shell_command|skill)[\s>])/;
/** Whose text a user-side message is: the hosts also deliver notifications and tagged notes as user messages. */
const sender = (c) => {
  const text = (typeof c === 'string' ? c : (Array.isArray(c) ? c.find((p) => typeof p?.text === 'string')?.text : '')) || '';
  if (/^\s*<task-notification/.test(text)) return 'agents';
  if (/^\s*<command-message>/.test(text)) return 'owner'; // a slash command that starts work
  if (text.startsWith('[Request interrupted')) return 'other';
  return HOST_NOTE.test(text) ? 'other' : 'owner';
};
const median = (list) => {
  const s = list.filter((v) => v != null).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** One session-file record -> [{kind:'compact'|'usage'|'call'|'in', ...}], for Claude Code, omp and Codex. `run` is all that is kept of what a call does. */
export function readRecord(rec) {
  const p = rec?.payload;
  switch (rec?.type) {
    // Claude Code
    case 'system': {
      if (rec.subtype !== 'compact_boundary' || rec.isSidechain) return [];
      const m = rec.compactMetadata || {};
      return [{ kind: 'compact', host: 'claude', auto: m.trigger ? m.trigger === 'auto' : null, pre: num(m.preTokens), ms: num(m.durationMs) }];
    }
    case 'assistant': {
      if (rec.isSidechain) return [];
      const u = rec.message?.usage;
      const out = u ? [{ kind: 'usage', host: 'claude', tokens: num((u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)) }] : [];
      for (const c of Array.isArray(rec.message?.content) ? rec.message.content : []) {
        if (c?.type === 'tool_use') out.push({ kind: 'call', id: c.id, name: c.name, chars: jsonLen(c.input), run: callKind(c.name, c.input) });
        else if (c?.type === 'text') out.push({ kind: 'in', what: 'own', chars: len(c.text) });
      }
      return out;
    }
    case 'user': {
      if (rec.isSidechain || rec.isCompactSummary) return [];
      const c = rec.message?.content;
      const results = Array.isArray(c) ? c.filter((x) => x?.type === 'tool_result') : [];
      if (results.length) return results.map((r) => ({ kind: 'in', id: r.tool_use_id, chars: textLen(r.content) }));
      return [{ kind: 'in', what: rec.origin?.kind === 'task-notification' ? 'agents' : (rec.isMeta ? 'other' : sender(c)), chars: textLen(c) }];
    }
    case 'attachment': {
      if (rec.isSidechain) return [];
      const a = rec.attachment || {};
      if (a.type === 'queued_command') return [{ kind: 'in', what: a.commandMode === 'task-notification' || a.origin?.kind === 'task-notification' ? 'agents' : sender(a.prompt), chars: textLen(a.prompt) }];
      if (a.type === 'hook_additional_context') return [{ kind: 'in', what: 'other', chars: textLen(a.content) }];
      return []; // the rest is bookkeeping on disk, mostly not in the context
    }
    // omp
    case 'compaction': return [{ kind: 'compact', host: 'omp', auto: null, pre: num(rec.tokensBefore), ms: null }];
    case 'message': {
      const m = rec.message || {};
      if (m.role === 'toolResult') return [{ kind: 'in', name: m.toolName, chars: textLen(m.content) }];
      if (m.role !== 'assistant') return [{ kind: 'in', what: m.role === 'user' ? sender(m.content) : 'other', chars: textLen(m.content) }];
      const u = m.usage;
      const out = u ? [{ kind: 'usage', host: 'omp', tokens: num((u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0)) }] : [];
      for (const c of Array.isArray(m.content) ? m.content : []) {
        if (c?.type === 'toolCall') out.push({ kind: 'call', id: c.id, name: c.name, chars: jsonLen(c.arguments), run: callKind(c.name, c.arguments) });
        else if (c?.type === 'text') out.push({ kind: 'in', what: 'own', chars: len(c.text) });
      }
      return out;
    }
    // Codex
    case 'compacted': return [{ kind: 'compact', host: 'codex', auto: null, pre: null, ms: null }];
    case 'event_msg': return p?.type === 'token_count' && p.info?.last_token_usage
      ? [{ kind: 'usage', host: 'codex', tokens: num(p.info.last_token_usage.input_tokens) }] : [];
    case 'response_item': {
      if (p?.type === 'function_call' || p?.type === 'custom_tool_call') return [{ kind: 'call', id: p.call_id, name: p.name, chars: jsonLen(p.arguments ?? p.input), run: callKind(p.name, p.arguments ?? p.input) }];
      if (p?.type === 'function_call_output' || p?.type === 'custom_tool_call_output') return [{ kind: 'in', id: p.call_id, chars: typeof p.output === 'string' ? p.output.length : textLen(p.output?.content ?? p.output) }];
      if (p?.type === 'message') return [{ kind: 'in', what: p.role === 'assistant' ? 'own' : (p.role === 'user' ? sender(p.content) : 'other'), chars: textLen(p.content) }];
      return [];
    }
    default: return [];
  }
}

/** Splits a session into cycles (from one compaction to the next); keeps numbers only. */
export function createCollector() {
  const names = new Map();
  const cycle = (at) => ({ at, base: null, peak: null, flow: {}, tools: {}, rounds: 0 });
  // rounds: how much each one grew the context. saved and delegated: tokens of that growth the options would avoid;
  // delegated is an upper bound, as if every long run went to a subagent from its first request on.
  const state = { host: null, firstTs: null, lastTs: null, skipped: 0, compactions: [], cycles: [cycle(null)], prompts: 0, rounds: [], saved: 0, delegated: 0 };
  let cur = state.cycles[0];
  let size = null; // of the last request in this cycle
  // The request that is running: what its calls are, and the run it belongs to.
  const run = createRun();
  let request = 0;
  let calls = null; // 'read' | 'end' | null
  const endRun = () => { state.delegated += run.end(); };
  const finishRequest = (grew) => {
    if (calls === 'read') run.add(request, grew);
    request += 1;
    calls = null;
  };
  const startRound = () => {
    endRun();
    if (state.prompts > 0) cur.rounds += 1; // the one before is finished
    state.prompts += 1;
    state.rounds.push(0);
  };
  const flow = (what, chars, name) => {
    if (!chars || cur.base == null) return; // before the first measured request it is part of the baseline
    cur.flow[what] = (cur.flow[what] || 0) + chars;
    if (name) cur.tools[name] = (cur.tools[name] || 0) + chars;
  };
  return {
    state,
    end: endRun,
    line(text) {
      if (!text.trim()) return;
      let rec;
      try { rec = JSON.parse(text); } catch { state.skipped += 1; return; }
      const ts = Date.parse(rec?.timestamp);
      const events = readRecord(rec);
      if (Number.isFinite(ts) && !rec.isSidechain) {
        state.firstTs ??= ts;
        // Notes written when an old session is opened again are not work: they do not move the end of the period.
        if (events.some((e) => e.kind === 'compact' || e.kind === 'usage')) state.lastTs = Math.max(state.lastTs ?? ts, ts);
      }
      for (const e of events) {
        if (e.host) state.host ??= e.host;
        if (e.kind === 'compact') {
          if (!Number.isFinite(ts)) { state.skipped += 1; continue; }
          if (state.compactions.at(-1)?.at === ts) continue; // the same record copied into a resumed session
          state.compactions.push({ at: ts, auto: e.auto, pre: e.pre ?? cur.peak, ms: e.ms });
          cur.end = ts;
          finishRequest(0); // what it added went into the compaction
          cur = cycle(ts);
          state.cycles.push(cur);
          size = null;
        } else if (e.kind === 'usage') {
          if (e.tokens == null) continue; // error replies carry zeros
          cur.base ??= e.tokens;
          cur.peak = Math.max(cur.peak ?? 0, e.tokens);
          // The same number is the same request, written once per part.
          if (size != null && e.tokens !== size) finishRequest(Math.max(0, e.tokens - size));
          if (size != null && e.tokens > size) {
            if (!state.rounds.length) state.rounds.push(0); // the end of a round that began before the part read
            state.rounds[state.rounds.length - 1] += e.tokens - size;
          }
          size = e.tokens;
        } else if (e.kind === 'call') {
          if (e.run === 'end') { endRun(); calls = 'end'; } else if (e.run === 'read') calls ??= 'read';
          if (names.size > 5_000) names.clear();
          names.set(e.id, String(e.name ?? ''));
          flow('own', e.chars);
        } else {
          const name = e.what ? null : (e.name ?? names.get(e.id) ?? '');
          const what = e.what ?? TOOL_KIND.get(String(name).toLowerCase()) ?? 'other';
          flow(what, e.chars, name);
          if (what === 'owner') startRound();
          const limit = RESULT_LIMIT[state.host ?? 'claude'];
          // 1,000 more than the limit, as the limit itself does it: a cut has to be worth a second look.
          if (what === 'commands' && cur.base != null && e.chars >= limit + 1_000) state.saved += CUT_SHARE * (e.chars - limit) / CHARACTERS_PER_TOKEN;
        }
      }
    },
  };
}

/**
 * Reads the last `maxBytes` of a session file in small chunks. Returns the numbers, or null when the file cannot be
 * read or `deadline` (epoch ms) passes first: half a tail would miss the newest part.
 */
export async function readSession(file, { maxBytes = MAX_BYTES, deadline = Infinity } = {}) {
  let handle;
  try {
    handle = await fs.promises.open(file, 'r');
    const stat = await handle.stat();
    if (!stat.isFile()) return null;
    const start = Math.max(0, stat.size - maxBytes);
    const collector = createCollector();
    const chunk = Buffer.allocUnsafe(Math.min(CHUNK, Math.max(1, stat.size - start)));
    let parts = [];
    let size = 0;
    let drop = start > 0; // the first line of a tail is cut
    for (let pos = start; pos < stat.size;) {
      if (Date.now() > deadline) return null;
      const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, stat.size - pos), pos);
      if (!bytesRead) break;
      pos += bytesRead;
      let from = 0;
      for (let nl; (nl = chunk.subarray(0, bytesRead).indexOf(10, from)) >= 0; from = nl + 1) {
        if (drop) drop = false;
        else if (size) collector.line(Buffer.concat([...parts, chunk.subarray(from, nl)]).toString('utf8'));
        else collector.line(chunk.toString('utf8', from, nl));
        parts = []; size = 0;
      }
      if (!drop && from < bytesRead) { parts.push(Buffer.from(chunk.subarray(from, bytesRead))); size += bytesRead - from; }
      if (size > MAX_LINE) { parts = []; size = 0; drop = true; }
    }
    if (!drop && size) collector.line(Buffer.concat(parts).toString('utf8')); // a line still being written is only skipped
    collector.end();
    return { ...collector.state, whole: start === 0 };
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

/** Rounds between compactions in the part that was read, and what each option would make of them. */
function analyzeRounds(session, { trigger, baseline, windowTokens }) {
  const grew = session.rounds.filter((v) => v > 0);
  const total = grew.reduce((n, v) => n + v, 0);
  const perRound = grew.length ? total / grew.length : null;
  const closed = session.cycles.slice(0, -1); // each ended with a compaction
  const later = closed.slice(1);
  // The owner may have set a larger window outside UKit.
  const window = Math.max(windowTokens, Math.ceil((trigger ?? 0) / WINDOW_STEP) * WINDOW_STEP);
  const slope = session.host === 'claude' ? HOST_WINDOW_SLOPE : SHIPPED_WINDOW.ompCompactionThresholdTokens / SHIPPED_WINDOW.contextWindowTokens;
  const triggerAt = (tokens) => trigger + slope * (tokens - window);
  const known = perRound != null && trigger != null && baseline != null && trigger > baseline;
  const expect = (saved = 0, at = trigger, from = baseline) => (known ? (at - from) / (perRound * (1 - saved)) : null);
  const windowFor = (goal, saved = 0) => {
    if (!known) return null;
    const needed = window + (baseline + goal * perRound * (1 - saved) - trigger) / slope;
    return Math.max(window, Math.ceil(needed / WINDOW_STEP) * WINDOW_STEP);
  };
  const share = (tokens) => (total ? Math.min(0.95, tokens / total) : 0);
  const savedShare = share(session.saved);
  const delegatedShare = share(session.delegated);
  const fresh = session.whole ? session.cycles[0].base : null;
  // The smallest window that reaches the least goal, else the largest there is.
  const proposed = window >= MAX_WINDOW ? null : Math.min(MAX_WINDOW, Math.max(window + WINDOW_STEP, windowFor(GOAL_MIN) ?? 2 * window));
  return {
    // Without one message of the owner in the part read there is nothing to count.
    firstRounds: session.whole && session.prompts && closed.length ? closed[0].rounds : null,
    laterRounds: session.prompts && later.length ? median(later.map((c) => c.rounds)) : null,
    perRound,
    perRoundMedian: median(grew),
    savedShare,
    delegatedShare,
    window,
    proposed,
    expected: {
      now: expect(),
      output: savedShare ? expect(savedShare) : null,
      delegate: delegatedShare ? expect(delegatedShare) : null,
      split: fresh != null && fresh < baseline ? expect(0, trigger, fresh) : null,
      window: proposed == null || !known ? null : expect(0, triggerAt(proposed)),
    },
    windowFor: known ? { least: windowFor(GOAL_MIN), goal: windowFor(GOAL), leastDelegated: windowFor(GOAL_MIN, delegatedShare), goalDelegated: windowFor(GOAL, delegatedShare) } : null,
  };
}

/** The report's numbers for the hour that ends at `end`; rounds are counted over everything that was read. */
export function analyze(session, { end = session?.lastTs, windowTokens = SHIPPED_WINDOW.contextWindowTokens, overrides = [] } = {}) {
  if (!session || !Number.isFinite(end) || session.firstTs == null) return null;
  const known = session.compactions.filter((c) => c.at <= end + MIN);
  const since = end - WINDOW_MS;
  const from = Math.max(since, session.firstTs);
  const recent = known.filter((c) => c.at >= since && c.auto !== false);
  const gaps = recent.map((c) => { const i = known.indexOf(c); return i > 0 ? c.at - known[i - 1].at : null; });
  const timed = recent.filter((c) => c.ms != null);
  const compactingMs = timed.length ? timed.reduce((n, c) => n + c.ms, 0) : null;
  const seenMs = Math.max(0, end - from);
  // Size right after a compaction. A file that ends at a compaction has none for that one yet.
  const cycles = session.cycles.filter((c) => c.at != null && c.at <= end + MIN && c.base != null).slice(-RECENT_CYCLES);
  const last = known.slice(-RECENT_CYCLES);
  const baseline = median(cycles.map((c) => c.base));
  const trigger = median(last.map((c) => c.pre));
  // The cycle that ends at the first compaction seen has no start in a cut file; its inflow still counts.
  const filled = session.cycles.filter((c) => c.base != null && (c.end ?? end) >= since).slice(-RECENT_CYCLES);
  const flow = {};
  const tools = {};
  for (const c of filled) {
    for (const [k, v] of Object.entries(c.flow)) flow[k] = (flow[k] || 0) + v;
    for (const [k, v] of Object.entries(c.tools)) tools[k] = (tools[k] || 0) + v;
  }
  const chars = Object.values(flow).reduce((n, v) => n + v, 0);
  const share = (v) => (chars ? v / chars : 0);
  const sorted = (o) => Object.entries(o).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([name, v]) => ({ name, chars: v, share: share(v) }));
  const r = {
    host: session.host,
    count: recent.length,
    autoKnown: recent.every((c) => c.auto != null),
    atLeast: !session.whole && session.firstTs > since,
    seenMs,
    gapMs: median(gaps),
    compactingMs,
    compactingShare: compactingMs != null && seenMs ? Math.min(1, compactingMs / seenMs) : null,
    trigger,
    baseline,
    baselineCycles: cycles.filter((c) => c.at >= end - BASELINE_AGE_MS).length,
    baselineShare: baseline != null && trigger ? baseline / trigger : null,
    chars,
    inflow: sorted(flow),
    tools: sorted(tools),
    overrides,
    ...analyzeRounds(session, { trigger, baseline, windowTokens }),
  };
  r.often = r.count >= MIN_COMPACTIONS;
  r.highBaseline = r.baselineCycles >= 3 && r.baselineShare != null && r.baselineShare >= HIGH_BASELINE;
  r.fewRounds = r.laterRounds != null && r.laterRounds < GOAL_MIN;
  r.advice = advise(r);
  return r;
}

/** The option to recommend, from the measured main cause: 'output' | 'delegate' | 'split' | 'window'. */
function advise(r) {
  if (r.highBaseline) return 'split';
  if (r.delegatedShare >= 0.15 && r.delegatedShare >= r.savedShare) return 'delegate';
  if (r.savedShare >= 0.15) return 'output';
  const top = r.inflow[0]?.name;
  if (['commands', 'reads', 'searches', 'agents'].includes(top)) return 'delegate';
  return top ? 'split' : 'window';
}

const bothHosts = (text) => ({ claude: text, omp: text });

const TEXT = {
  vi: {
    locale: 'vi-VN',
    title: (r) => (r.often ? 'UKit: phiên này bị nén ngữ cảnh liên tục.' : (r.highBaseline ? 'UKit: phiên này vừa nén xong đã đầy quá nửa.' : (r.fewRounds ? 'UKit: phiên này nén ngữ cảnh lại khi chưa làm được 5 vòng.' : 'UKit: báo cáo nén ngữ cảnh của phiên.'))),
    count: (r, n, m) => `- Số lần: ${r.atLeast ? 'ít nhất ' : ''}${n} lần ${r.autoKnown ? 'tự nén' : 'nén'} trong ${m} phút ${r.atLeast ? 'cuối đọc được' : 'qua'}`,
    gap: (m) => `, cách nhau khoảng ${m} phút`,
    rounds: (first, later) => `- Số vòng làm được (một vòng là một tin nhắn của bạn và mọi việc làm cho nó): ${[first == null ? '' : `${first} vòng trước lần nén đầu`, later == null ? '' : `thường ${later} vòng giữa hai lần nén sau đó`].filter(Boolean).join(', ')}. Mục tiêu ${GOAL}, ít nhất ${GOAL_MIN}.`,
    noRounds: '- Số vòng giữa hai lần nén: chưa đo được.',
    perRound: (mid, mean) => `- Mỗi vòng thêm vào ngữ cảnh: thường khoảng ${mid} token, trung bình ${mean} token.`,
    expected: (x, enough) => ` Dự kiến khoảng ${x} vòng mỗi lần nén${enough ? '' : `, riêng cách này chưa đạt ${GOAL_MIN}`}.`,
    expectedAtMost: (x, enough) => ` Dự kiến nhiều nhất khoảng ${x} vòng mỗi lần nén, nếu lần nào cũng giao${enough ? '' : `; riêng cách này chưa đạt ${GOAL_MIN}`}.`,
    needed: (least, goal) => `Nếu chỉ nới cửa sổ: ${least ? `muốn ${GOAL_MIN} vòng cần khoảng ${least} token` : `không cửa sổ nào tới 1.000.000 token đạt được ${GOAL_MIN} vòng`}${goal ? `, ${GOAL} vòng cần khoảng ${goal}` : (least ? `, ${GOAL} vòng thì tới 1.000.000 cũng chưa đủ` : '')}.`,
    neededDelegated: (least, goal) => `Nếu làm cả cách 2 và lần nào cũng giao: ${least ? `${GOAL_MIN} vòng cần khoảng ${least} token` : `${GOAL_MIN} vòng thì tới 1.000.000 token cũng chưa đủ`}${goal ? `, ${GOAL} vòng cần khoảng ${goal}` : (least ? `, ${GOAL} vòng thì tới 1.000.000 cũng chưa đủ` : '')}.`,
    overridden: (key, where) => `Lưu ý: ${key} đang được đặt trong ${where}, nên cửa sổ đặt ở cách 4 có thể không có tác dụng. UKit không sửa chỗ đó.`,
    time: (m, p) => `- Thời gian: riêng việc nén mất ${m} phút, bằng ${p}% thời gian đó.`,
    noTime: '- Thời gian nén: chưa đo được (công cụ này không ghi lại).',
    size: (t, b) => `- Mỗi lần nén: model đọc lại khoảng ${t} token để viết tóm tắt, rồi làm tiếp từ ${b}.`,
    base: (b, p) => `khoảng ${b} token${p == null ? '' : ` (đã đầy ${p}%)`}`,
    noBase: 'mức chưa đo được',
    noSize: '- Số token mỗi lần nén: chưa đo được.',
    flow: (list) => `- Thứ làm đầy ngữ cảnh (ước lượng theo số ký tự): ${list}.`,
    noFlow: '- Thứ làm đầy ngữ cảnh: chưa đo được.',
    kinds: { commands: 'kết quả lệnh', reads: 'đọc file', searches: 'tìm kiếm', agents: 'báo cáo của agent phụ', own: 'chữ agent tự viết', owner: 'tin nhắn của bạn', other: 'công cụ khác' },
    tools: (list) => `- Công cụ trả về nhiều nhất: ${list}.`,
    choose: 'Các cách xử lý:',
    output: (how, p) => `1. Rút ngắn kết quả lệnh dài: ${how}.${p ? ` Bớt được khoảng ${p}% lượng tăng của ngữ cảnh (ước lượng).` : ''} Đổi lại: agent đôi khi phải đọc lại phần bị cắt.`,
    outputHow: {
      ...bothHosts('UKit đã giới hạn sẵn 8.000 ký tự mỗi kết quả, hạ tokenPipeline.maxResultCharacters xuống 4000 trong .ukit/storage/config.json; bản đầy đủ vẫn được lưu ra file'),
      codex: 'đặt tool_output_token_limit = 3000 trong config.toml của Codex, phần dài hơn bị cắt',
    },
    delegate: '2. Giao việc đọc nhiều và lệnh in nhiều cho agent phụ, chỉ nhận kết luận ngắn. Đổi lại: agent phụ dùng token riêng.',
    split: '3. Mỗi việc lớn một phiên mới, ghi trạng thái ra file trước khi chuyển. Đổi lại: phiên mới phải đọc lại trạng thái.',
    window: (raw, shown) => `4. Nới cửa sổ lên ${shown} token: đặt compact.contextWindowTokens thành ${raw} trong .ukit/storage/config.json rồi chạy ukit install. Đổi lại: mỗi lượt gửi nhiều token hơn, và model phải thật sự nhận được cửa sổ đó.`,
    why: {
      output: (r, pct) => `Đề xuất: cách 1, vì bớt được khoảng ${pct(r.savedShare)}% lượng tăng của ngữ cảnh mà không đổi cách làm việc.`,
      delegate: (r, pct, kinds) => (r.delegatedShare >= 0.15 ? `Đề xuất: cách 2, vì các chuỗi từ ${RUN_REQUESTS} lần đọc và chạy lệnh liền nhau tạo ra khoảng ${pct(r.delegatedShare)}% lượng tăng của ngữ cảnh (mức bớt được nhiều nhất, vì không phải lần nào cũng giao).` : `Đề xuất: cách 2, vì ${kinds[r.inflow[0].name]} chiếm nhiều nhất (${pct(r.inflow[0].share)}%).`),
      split: (r, pct) => (r.highBaseline ? `Đề xuất: cách 3, vì vừa nén xong ngữ cảnh đã đầy ${pct(r.baselineShare)}%.` : 'Đề xuất: cách 3, vì ngữ cảnh đầy do chính cuộc làm việc dài, không do một loại kết quả nào.'),
      window: () => 'Chưa đề xuất được: chưa đủ số đo để biết nguyên nhân.',
    },
    calm: 'Đề xuất: chưa cần đổi gì.',
    end: 'Không làm gì cũng được: việc vẫn chạy tiếp, chỉ chậm và tốn hơn. UKit chưa đổi cài đặt nào. Muốn làm cách nào, cứ nói với agent.',
    more: 'Xem lại: ukit status --compact',
    none: 'Không tìm thấy phiên nào của dự án này để đo.',
    unread: 'Không đọc được số liệu từ phiên này.',
  },
  en: {
    locale: 'en-US',
    title: (r) => (r.often ? 'UKit: this session keeps compacting its context.' : (r.highBaseline ? 'UKit: this session is over half full right after each compaction.' : (r.fewRounds ? 'UKit: this session compacts again in under 5 rounds.' : 'UKit: context compaction report for this session.'))),
    count: (r, n, m) => `- How often: ${r.atLeast ? 'at least ' : ''}${n} ${r.autoKnown ? 'automatic ' : ''}compaction${r.count === 1 ? '' : 's'} in the last ${m} minutes${r.atLeast ? ' that could be read' : ''}`,
    gap: (m) => `, about ${m} minutes apart`,
    rounds: (first, later) => `- Rounds done (a round is one message of yours and everything done for it): ${[first == null ? '' : `${first} before the first compaction`, later == null ? '' : `typically ${later} between later ones`].filter(Boolean).join(', ')}. The goal is ${GOAL}, at least ${GOAL_MIN}.`,
    noRounds: '- Rounds between compactions: not measured.',
    perRound: (mid, mean) => `- Each round adds to the context: typically about ${mid} tokens, ${mean} on average.`,
    expected: (x, enough) => ` Expected: about ${x} rounds per compaction${enough ? '' : `; this alone does not reach ${GOAL_MIN}`}.`,
    expectedAtMost: (x, enough) => ` Expected: at most about ${x} rounds per compaction, if it is done every time${enough ? '' : `; this alone does not reach ${GOAL_MIN}`}.`,
    needed: (least, goal) => `With a larger window alone: ${least ? `${GOAL_MIN} rounds need about ${least} tokens` : `no window up to 1,000,000 tokens reaches ${GOAL_MIN} rounds`}${goal ? `, ${GOAL} need about ${goal}` : (least ? `, and even 1,000,000 is not enough for ${GOAL}` : '')}.`,
    neededDelegated: (least, goal) => `Together with option 2, done every time: ${least ? `${GOAL_MIN} rounds need about ${least} tokens` : `even 1,000,000 tokens are not enough for ${GOAL_MIN} rounds`}${goal ? `, ${GOAL} need about ${goal}` : (least ? `, and even 1,000,000 is not enough for ${GOAL}` : '')}.`,
    overridden: (key, where) => `Note: ${key} is set in ${where}, so the window of option 4 may have no effect. UKit does not change that place.`,
    time: (m, p) => `- Time: compacting alone took ${m} minutes, ${p}% of that period.`,
    noTime: '- Time spent compacting: not measured (this tool does not record it).',
    size: (t, b) => `- Each compaction: the model rereads about ${t} tokens to write a summary, then continues from ${b}.`,
    base: (b, p) => `about ${b} tokens${p == null ? '' : ` (already ${p}% full)`}`,
    noBase: 'a size not measured yet',
    noSize: '- Tokens per compaction: not measured.',
    flow: (list) => `- What fills the context (estimate, by characters): ${list}.`,
    noFlow: '- What fills the context: not measured.',
    kinds: { commands: 'command output', reads: 'file reads', searches: 'searches', agents: 'helper agent reports', own: 'text the agent writes', owner: 'your messages', other: 'other tools' },
    tools: (list) => `- Tools that returned the most: ${list}.`,
    choose: 'Your options:',
    output: (how, p) => `1. Shorten long command output: ${how}.${p ? ` Removes about ${p}% of what the context grows by (estimate).` : ''} Trade-off: the agent sometimes has to look up the part that was cut.`,
    outputHow: {
      ...bothHosts('UKit already limits one result to 8,000 characters; lower tokenPipeline.maxResultCharacters to 4000 in .ukit/storage/config.json; the whole output is still saved to a file'),
      codex: 'set tool_output_token_limit = 3000 in the Codex config.toml; longer output is cut',
    },
    delegate: '2. Give broad reading and noisy commands to a helper agent and take back a short conclusion. Trade-off: the helper uses its own tokens.',
    split: '3. Start a new session for each large piece of work, with the state saved to a file first. Trade-off: the new session has to read that state again.',
    window: (raw, shown) => `4. Enlarge the window to ${shown} tokens: set compact.contextWindowTokens to ${raw} in .ukit/storage/config.json and run ukit install. Trade-off: each request sends more tokens, and your model must really accept that window.`,
    why: {
      output: (r, pct) => `Recommended: option 1, because it removes about ${pct(r.savedShare)}% of what the context grows by, without changing how you work.`,
      delegate: (r, pct, kinds) => (r.delegatedShare >= 0.15 ? `Recommended: option 2, because runs of ${RUN_REQUESTS} or more reads and commands in a row make about ${pct(r.delegatedShare)}% of what the context grows by (the most it can save: it will not be done every time).` : `Recommended: option 2, because ${kinds[r.inflow[0].name]} take${r.inflow[0].name === 'commands' ? 's' : ''} the most room (${pct(r.inflow[0].share)}%).`),
      split: (r, pct) => (r.highBaseline ? `Recommended: option 3, because the context is already ${pct(r.baselineShare)}% full right after a compaction.` : 'Recommended: option 3, because the long conversation itself fills the context, not one kind of result.'),
      window: () => 'No recommendation yet: there are not enough measurements to know the cause.',
    },
    calm: 'Recommended: change nothing for now.',
    end: 'Doing nothing is fine too: work continues, only slower and at a higher cost. UKit has not changed any setting. To use an option, just tell the agent.',
    more: 'See it again: ukit status --compact --en',
    none: 'No session of this project was found to measure.',
    unread: 'This session could not be measured.',
  },
};

const pct = (v) => Math.max(v > 0 ? 1 : 0, Math.round(v * 100));

const needsReport = (r) => r.often || r.highBaseline || r.fewRounds;

/** A tool name out of the session file, safe to print in a terminal. */
const shownName = (name) => stripAnsi(String(name)).replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').trim().slice(0, 60) || '?';

/** The report as plain lines. `full` adds the tool names (on-demand report). */
export function formatReport(r, { lang = 'vi', full = false } = {}) {
  const t = TEXT[lang] || TEXT.en;
  if (!r) return [t.unread];
  const n = (v) => Math.round(v).toLocaleString(t.locale);
  const tokens = (v) => n(Math.round(v / 1000) * 1000);
  const minutes = (ms) => (ms < 10 * MIN ? (Math.max(ms, MIN / 10) / MIN).toLocaleString(t.locale, { maximumFractionDigits: 1 }) : n(ms / MIN));
  const host = r.host || 'claude';
  const count = (v) => v.toLocaleString(t.locale, { maximumFractionDigits: v < 10 ? 1 : 0 });
  const expected = (v, say = t.expected) => (v == null ? '' : say(count(v), v >= GOAL_MIN));
  const upTo = (v) => (v <= MAX_WINDOW ? n(v) : null);
  const lines = [
    t.title(r),
    `${t.count(r, r.count, minutes(r.seenMs))}${r.gapMs == null || !r.count ? '' : t.gap(minutes(r.gapMs))}.`,
    r.firstRounds == null && r.laterRounds == null ? t.noRounds : t.rounds(r.firstRounds, r.laterRounds == null ? null : count(r.laterRounds)),
    ...(r.perRound == null ? [] : [t.perRound(tokens(r.perRoundMedian), tokens(r.perRound))]),
    ...(r.count ? [r.compactingMs == null ? t.noTime : t.time(minutes(r.compactingMs), pct(r.compactingShare ?? 0))] : []),
    r.trigger == null ? t.noSize : t.size(tokens(r.trigger), r.baseline == null ? t.noBase : t.base(tokens(r.baseline), r.baselineShare == null ? null : pct(r.baselineShare))),
    r.inflow.length ? t.flow(r.inflow.slice(0, full ? 7 : 3).map((x) => `${t.kinds[x.name]} ${pct(x.share)}%`).join(', ')) : t.noFlow,
    ...(full && r.tools.length ? [t.tools(r.tools.slice(0, 6).map((x) => `${shownName(x.name)} ${pct(x.share)}%`).join(', '))] : []),
  ];
  if (!needsReport(r)) return [...lines, t.calm];
  return [
    ...lines,
    t.choose,
    t.output(t.outputHow[host], r.savedShare > 0 ? pct(r.savedShare) : null) + expected(r.expected.output),
    t.delegate + expected(r.expected.delegate, t.expectedAtMost),
    t.split + expected(r.expected.split),
    ...(r.proposed == null ? [] : [t.window(r.proposed, n(r.proposed)) + expected(r.expected.window)]),
    ...(r.windowFor ? [
      t.needed(upTo(r.windowFor.least), upTo(r.windowFor.goal)),
      ...(r.delegatedShare >= 0.05 ? [t.neededDelegated(upTo(r.windowFor.leastDelegated), upTo(r.windowFor.goalDelegated))] : []),
    ] : []),
    ...(host === 'claude' && r.proposed != null ? r.overrides.map((o) => t.overridden(o.key, o.where)) : []),
    t.why[r.advice](r, pct, t.kinds),
    t.end,
    ...(full ? [] : [t.more]),
  ];
}

/**
 * Settings outside UKit's own that keep Claude Code from using the project's window: [{key, where}], names only.
 * The project's settings.json wins over the user's; settings.local.json wins over it. CLAUDE_CODE_DISABLE_1M_CONTEXT
 * counts wherever it is, but only for a window over 200,000 and only for models Claude Code knows by name: names of
 * the owner's gateway got 1,000,000 with it set (2.1.332), so the report leaves it out.
 */
export function windowOverrides({ projectRoot, homeDir = os.homedir(), env = process.env, windowTokens = SHIPPED_WINDOW.contextWindowTokens } = {}) {
  const read = (file) => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))?.env ?? {}; } catch { return {}; }
  };
  const user = path.join(env.CLAUDE_CONFIG_DIR || path.join(homeDir, '.claude'), 'settings.json');
  const local = read(path.join(projectRoot, '.claude', 'settings.local.json'));
  const project = read(path.join(projectRoot, '.claude', 'settings.json'));
  const found = [];
  if (windowTokens > SHIPPED_WINDOW.contextWindowTokens) {
    const key = 'CLAUDE_CODE_DISABLE_1M_CONTEXT';
    const place = [['.claude/settings.local.json', local], ['.claude/settings.json', project], ['~/.claude/settings.json', read(user)], ['the shell environment', env]]
      .find(([, values]) => values[key] !== undefined);
    if (place && !/^(|0|false|no|off)$/i.test(String(place[1][key]))) found.push({ key, where: place[0] });
  }
  for (const key of ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'CLAUDE_CODE_MAX_CONTEXT_TOKENS']) {
    if (local[key] !== undefined && String(local[key]) !== String(project[key])) found.push({ key, where: '.claude/settings.local.json' });
  }
  return found;
}

const readConfig = (projectRoot) => {
  try { return JSON.parse(fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')); } catch { return null; }
};
export const reportLanguage = (projectRoot) => (resolveLanguagePolicy(readConfig(projectRoot)).delivery === 'vi' ? 'vi' : 'en');

/** The project's window, and what would defeat one above the shipped size. */
function windowState(projectRoot) {
  const { contextWindowTokens } = withoutShippedPins(readConfig(projectRoot)?.compact);
  return { windowTokens: Math.min(MAX_WINDOW, num(contextWindowTokens) ?? SHIPPED_WINDOW.contextWindowTokens), overrides: windowOverrides({ projectRoot }) };
}

/** True once an hour per session, sooner only when clearly worse. Not recorded = not due, so it can never repeat each time. */
function takeTurn(projectRoot, sessionId, r, now) {
  const file = path.join(projectRoot, '.ukit', 'storage', 'cache', STATE_FILE);
  let told = {};
  try { told = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first time */ }
  if (!told || typeof told !== 'object' || Array.isArray(told)) told = {};
  const before = Object.hasOwn(told, sessionId) ? told[sessionId] : null;
  const age = now - before?.at;
  if (age >= 0 && age < REPEAT_MS) {
    const worse = r.count >= 2 * Math.max(before.count || 0, MIN_COMPACTIONS - 1) || (r.often && r.gapMs != null && before.gapMs != null && r.gapMs <= before.gapMs / 2);
    if (!worse || age < REPEAT_WORSE_MS) return false;
  }
  const kept = Object.entries(told).filter(([id]) => id !== sessionId).slice(-49);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries([...kept, [sessionId, { at: now, count: r.count, gapMs: r.gapMs }]])));
    fs.renameSync(tmp, file);
    return true;
  } catch { return false; }
}

/** The message to show the owner right after a compaction, or null. Never throws; any doubt is null. */
export async function ownerNotice({ projectRoot, sessionId, transcriptPath, now = Date.now(), budgetMs = 2_500 } = {}) {
  try {
    if (!projectRoot || !sessionId || !transcriptPath) return null;
    let timer; // a stalled disk never answers, so the read itself is not waited for either
    const late = new Promise((resolve) => { timer = setTimeout(resolve, budgetMs, null); });
    const session = await Promise.race([readSession(transcriptPath, { deadline: Date.now() + budgetMs }), late]);
    clearTimeout(timer);
    const r = analyze(session, { end: now, ...windowState(projectRoot) });
    if (!r || !needsReport(r)) return null;
    return takeTurn(projectRoot, String(sessionId), r, now) ? formatReport(r, { lang: reportLanguage(projectRoot) }).join('\n') : null;
  } catch { return null; }
}

const listing = (dir) => { try { return fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f)); } catch { return []; } };
const headCwd = (file) => {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(4096);
    // The first record can be longer than this (Codex puts its instructions there); cwd is near its start.
    const m = /"cwd"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(b.toString('utf8', 0, fs.readSync(fd, b, 0, b.length, 0)));
    return m ? JSON.parse(m[1]) : null;
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
};

/** The project's newest session file on any host, or the one named by path or id. */
export function findSession(projectRoot, { session = null, env = process.env } = {}) {
  if (session && /[\\/]|\.jsonl$/.test(session)) { const f = path.resolve(session); return fs.existsSync(f) ? f : null; }
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const roots = new Set([path.resolve(projectRoot)]);
  try { roots.add(fs.realpathSync(projectRoot)); } catch { /* as typed */ }
  const files = [...roots].flatMap((root) => [
    ...listing(path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects', root.replace(/[^a-zA-Z0-9]/g, '-'))),
    ...listing(path.join(env.PI_CODING_AGENT_DIR || path.join(home, '.omp', 'agent'), 'sessions', `--${root.replace(/^[\\/]/, '').replace(/[\\/:]/g, '-')}--`)),
  ]);
  files.push(...listRollouts(env.CODEX_HOME || path.join(home, '.codex'), session ? 500 : 50)
    .filter((f) => (session ? path.basename(f).includes(session) : true) && [...roots].some((root) => cwdInProject(headCwd(f) || '', root))));
  const time = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  return files.filter((f) => !session || path.basename(f).includes(session)).map((f) => [time(f), f]).sort((a, b) => b[0] - a[0])[0]?.[1] ?? null;
}

/** `ukit status --compact`: the full report for one session, as lines. */
export async function sessionReport({ projectRoot, session = null, lang = null, env = process.env } = {}) {
  const language = lang || reportLanguage(projectRoot);
  const file = findSession(projectRoot, { session, env });
  if (!file) return [TEXT[language].none];
  return [...formatReport(analyze(await readSession(file), windowState(projectRoot)), { lang: language, full: true }), `(${path.basename(file)})`];
}
