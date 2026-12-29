// compact-report.mjs - what constant context compaction costs the owner, measured from the host's own session file.
// Shown by itself after a compaction when it keeps happening (hook-chain-runner.mjs on Claude Code, ukit-bridge.js on
// omp) and on demand by `ukit status --compact` (all hosts; Codex has no hooks).
//
// Two units, never mixed: context size (trigger, baseline) is TOKENS the host measured; what filled the context is
// CHARACTERS of text counted here. A number the host did not write is null ("not measured"), never 0.
// Reads counts, sizes and tool names only: no prompt, command or output text leaves this module. Changes no setting.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SHIPPED_WINDOW } from './context-capacity.mjs';
import { cwdInProject, listRollouts } from './mission/codex-rollout.mjs';
import { resolveLanguagePolicy } from './mission/language.mjs';

const MIN = 60_000;
export const WINDOW_MS = 60 * MIN;
export const MAX_BYTES = 64 * 1024 * 1024; // the end of the file only; heavy sessions write 1-9 MB per compaction
const CHUNK = 1024 * 1024;
const MAX_LINE = 16 * 1024 * 1024;
const MIN_COMPACTIONS = 3;
const HIGH_BASELINE = 0.5; // share of the trigger already in use right after a compaction
const BASELINE_AGE_MS = 3 * WINDOW_MS;
const RECENT_CYCLES = 5;
const BIG_RESULT = 10_000; // characters; the limit option 1 suggests
const PREVIEW = 2_000; // what Claude Code keeps inline of a result over the limit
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
/** Whose text a user-side message is: the hosts also deliver notifications and tagged notes as user messages. */
const sender = (c) => {
  const text = (typeof c === 'string' ? c : (Array.isArray(c) ? c.find((p) => typeof p?.text === 'string')?.text : '')) || '';
  if (/^\s*<task-notification/.test(text)) return 'agents';
  return /^\s*(<|# AGENTS\.md)/.test(text) ? 'other' : 'owner';
};
const median = (list) => {
  const s = list.filter((v) => v != null).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** One session-file record -> [{kind:'compact'|'usage'|'call'|'in', ...}], for Claude Code, omp and Codex. */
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
        if (c?.type === 'tool_use') out.push({ kind: 'call', id: c.id, name: c.name, chars: jsonLen(c.input) });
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
        if (c?.type === 'toolCall') out.push({ kind: 'call', id: c.id, name: c.name, chars: jsonLen(c.arguments) });
        else if (c?.type === 'text') out.push({ kind: 'in', what: 'own', chars: len(c.text) });
      }
      return out;
    }
    // Codex
    case 'compacted': return [{ kind: 'compact', host: 'codex', auto: null, pre: null, ms: null }];
    case 'event_msg': return p?.type === 'token_count' && p.info?.last_token_usage
      ? [{ kind: 'usage', host: 'codex', tokens: num(p.info.last_token_usage.input_tokens) }] : [];
    case 'response_item': {
      if (p?.type === 'function_call' || p?.type === 'custom_tool_call') return [{ kind: 'call', id: p.call_id, name: p.name, chars: jsonLen(p.arguments ?? p.input) }];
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
  const cycle = (at) => ({ at, base: null, peak: null, flow: {}, tools: {}, saved: 0 });
  const state = { host: null, firstTs: null, lastTs: null, skipped: 0, compactions: [], cycles: [cycle(null)] };
  let cur = state.cycles[0];
  const flow = (what, chars, name) => {
    if (!chars || cur.base == null) return; // before the first measured request it is part of the baseline
    cur.flow[what] = (cur.flow[what] || 0) + chars;
    if (name) cur.tools[name] = (cur.tools[name] || 0) + chars;
  };
  return {
    state,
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
          cur = cycle(ts);
          state.cycles.push(cur);
        } else if (e.kind === 'usage') {
          if (e.tokens == null) continue; // error replies carry zeros
          cur.base ??= e.tokens;
          cur.peak = Math.max(cur.peak ?? 0, e.tokens);
        } else if (e.kind === 'call') {
          if (names.size > 5_000) names.clear();
          names.set(e.id, String(e.name ?? ''));
          flow('own', e.chars);
        } else {
          const name = e.what ? null : (e.name ?? names.get(e.id) ?? '');
          const what = e.what ?? TOOL_KIND.get(String(name).toLowerCase()) ?? 'other';
          flow(what, e.chars, name);
          if (what === 'commands' && cur.base != null && e.chars > BIG_RESULT) cur.saved += e.chars - PREVIEW;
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
    return { ...collector.state, whole: start === 0 };
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

/** The report's numbers for the hour that ends at `end`. */
export function analyze(session, { end = session?.lastTs } = {}) {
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
  let saved = 0;
  for (const c of filled) {
    for (const [k, v] of Object.entries(c.flow)) flow[k] = (flow[k] || 0) + v;
    for (const [k, v] of Object.entries(c.tools)) tools[k] = (tools[k] || 0) + v;
    saved += c.saved;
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
    savedShare: share(saved),
  };
  r.often = r.count >= MIN_COMPACTIONS;
  r.highBaseline = r.baselineCycles >= 3 && r.baselineShare != null && r.baselineShare >= HIGH_BASELINE;
  r.advice = advise(r);
  return r;
}

/** The option to recommend, from the measured main cause: 'output' | 'delegate' | 'split' | 'window'. */
function advise(r) {
  if (r.highBaseline) return 'split';
  if (r.savedShare >= 0.15) return 'output';
  const top = r.inflow[0]?.name;
  if (['commands', 'reads', 'searches', 'agents'].includes(top)) return 'delegate';
  return top ? 'split' : 'window';
}

const TEXT = {
  vi: {
    locale: 'vi-VN',
    title: (r) => (r.often ? 'UKit: phiên này bị nén ngữ cảnh liên tục.' : (r.highBaseline ? 'UKit: phiên này vừa nén xong đã đầy quá nửa.' : 'UKit: báo cáo nén ngữ cảnh của phiên.')),
    count: (r, n, m) => `- Số lần: ${r.atLeast ? 'ít nhất ' : ''}${n} lần ${r.autoKnown ? 'tự nén' : 'nén'} trong ${m} phút ${r.atLeast ? 'cuối đọc được' : 'qua'}`,
    gap: (m) => `, cách nhau khoảng ${m} phút`,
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
    output: (how, p) => `1. Giới hạn kết quả lệnh dài: ${how}.${p ? ` Bớt được khoảng ${p}% lượng chữ đi vào (ước lượng).` : ''} Đổi lại: agent đôi khi phải mở file để xem phần bị cắt.`,
    outputHow: {
      claude: 'đặt "bashOutputMaxChars": 10000 trong .claude/settings.local.json (Claude Code từ 2.1.261), phần dài hơn được lưu ra file',
      omp: 'đặt tools.artifactSpillThreshold: 10 trong .omp/config.yml, phần dài hơn được lưu ra file',
      codex: 'đặt tool_output_token_limit = 3000 trong config.toml của Codex, phần dài hơn bị cắt',
    },
    delegate: '2. Giao việc đọc nhiều và lệnh in nhiều cho agent phụ, chỉ nhận kết luận ngắn. Đổi lại: agent phụ dùng token riêng.',
    split: '3. Mỗi việc lớn một phiên mới, ghi trạng thái ra file trước khi chuyển. Đổi lại: phiên mới phải đọc lại trạng thái.',
    window: (how, p) => `4. Nới cửa sổ thêm khoảng 50.000 token: ${how}.${p ? ` Lâu nén hơn khoảng ${p}% (ước lượng).` : ''} Đổi lại: mỗi lượt gửi nhiều token hơn, và chỉ dùng được khi model nhận trên 200.000 token.`,
    windowHow: {
      claude: 'trong .claude/settings.local.json, mục env, đặt CLAUDE_CODE_AUTO_COMPACT_WINDOW "230000" và CLAUDE_CODE_MAX_CONTEXT_TOKENS "250000"',
      omp: 'tăng compaction.thresholdTokens trong .omp/config.yml',
      codex: 'tăng model_auto_compact_token_limit trong config.toml của Codex',
    },
    why: {
      output: (r, pct) => `Đề xuất: cách 1, vì bớt được khoảng ${pct(r.savedShare)}% lượng chữ đi vào mà không đổi cách làm việc.`,
      delegate: (r, pct, kinds) => `Đề xuất: cách 2, vì ${kinds[r.inflow[0].name]} chiếm nhiều nhất (${pct(r.inflow[0].share)}%).`,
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
    title: (r) => (r.often ? 'UKit: this session keeps compacting its context.' : (r.highBaseline ? 'UKit: this session is over half full right after each compaction.' : 'UKit: context compaction report for this session.')),
    count: (r, n, m) => `- How often: ${r.atLeast ? 'at least ' : ''}${n} ${r.autoKnown ? 'automatic ' : ''}compaction${r.count === 1 ? '' : 's'} in the last ${m} minutes${r.atLeast ? ' that could be read' : ''}`,
    gap: (m) => `, about ${m} minutes apart`,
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
    output: (how, p) => `1. Limit long command output: ${how}.${p ? ` Cuts about ${p}% of the incoming text (estimate).` : ''} Trade-off: the agent sometimes has to look up the part that was cut.`,
    outputHow: {
      claude: 'set "bashOutputMaxChars": 10000 in .claude/settings.local.json (Claude Code 2.1.261 or later); longer output is saved to a file',
      omp: 'set tools.artifactSpillThreshold: 10 in .omp/config.yml; longer output is saved to a file',
      codex: 'set tool_output_token_limit = 3000 in the Codex config.toml; longer output is cut',
    },
    delegate: '2. Give broad reading and noisy commands to a helper agent and take back a short conclusion. Trade-off: the helper uses its own tokens.',
    split: '3. Start a new session for each large piece of work, with the state saved to a file first. Trade-off: the new session has to read that state again.',
    window: (how, p) => `4. Enlarge the window by about 50,000 tokens: ${how}.${p ? ` About ${p}% longer between compactions (estimate).` : ''} Trade-off: each request sends more tokens, and it only works if your model accepts more than 200,000.`,
    windowHow: {
      claude: 'in .claude/settings.local.json, under env, set CLAUDE_CODE_AUTO_COMPACT_WINDOW "230000" and CLAUDE_CODE_MAX_CONTEXT_TOKENS "250000"',
      omp: 'raise compaction.thresholdTokens in .omp/config.yml',
      codex: 'raise model_auto_compact_token_limit in the Codex config.toml',
    },
    why: {
      output: (r, pct) => `Recommended: option 1, because it removes about ${pct(r.savedShare)}% of the incoming text without changing how you work.`,
      delegate: (r, pct, kinds) => `Recommended: option 2, because ${kinds[r.inflow[0].name]} take${r.inflow[0].name === 'commands' ? 's' : ''} the most room (${pct(r.inflow[0].share)}%).`,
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

/** The report as plain lines. `full` adds the tool names (on-demand report). */
export function formatReport(r, { lang = 'vi', full = false } = {}) {
  const t = TEXT[lang] || TEXT.en;
  if (!r) return [t.unread];
  const n = (v) => Math.round(v).toLocaleString(t.locale);
  const tokens = (v) => n(Math.round(v / 1000) * 1000);
  const minutes = (ms) => (ms < 10 * MIN ? (Math.max(ms, MIN / 10) / MIN).toLocaleString(t.locale, { maximumFractionDigits: 1 }) : n(ms / MIN));
  const host = r.host || 'claude';
  const room = r.trigger != null && r.baseline != null ? r.trigger - r.baseline : 0;
  const lines = [
    t.title(r),
    `${t.count(r, r.count, minutes(r.seenMs))}${r.gapMs == null || !r.count ? '' : t.gap(minutes(r.gapMs))}.`,
    ...(r.count ? [r.compactingMs == null ? t.noTime : t.time(minutes(r.compactingMs), pct(r.compactingShare ?? 0))] : []),
    r.trigger == null ? t.noSize : t.size(tokens(r.trigger), r.baseline == null ? t.noBase : t.base(tokens(r.baseline), r.baselineShare == null ? null : pct(r.baselineShare))),
    r.inflow.length ? t.flow(r.inflow.slice(0, full ? 7 : 3).map((x) => `${t.kinds[x.name]} ${pct(x.share)}%`).join(', ')) : t.noFlow,
    ...(full && r.tools.length ? [t.tools(r.tools.slice(0, 6).map((x) => `${x.name || '?'} ${pct(x.share)}%`).join(', '))] : []),
  ];
  if (!r.often && !r.highBaseline) return [...lines, t.calm];
  return [
    ...lines,
    t.choose,
    t.output(t.outputHow[host], r.savedShare >= 0.05 ? pct(r.savedShare) : null),
    t.delegate,
    t.split,
    // UKit stops new work at 250k, so there is no room to enlarge a window that already runs past 200k.
    ...(r.trigger > 200_000 ? [] : [t.window(t.windowHow[host], room > 0 ? pct(50_000 / room) : null)]),
    t.why[r.advice](r, pct, t.kinds),
    t.end,
    ...(full ? [] : [t.more]),
  ];
}

/**
 * Settings outside UKit's own that keep Claude Code from using the project's window: [{key, where}], names only.
 * The project's settings.json wins over the user's; settings.local.json wins over it. CLAUDE_CODE_DISABLE_1M_CONTEXT
 * counts wherever it is, but only matters for a window over 200,000.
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
    const place = [['.claude/settings.local.json', local], ['.claude/settings.json', project], ['your own ~/.claude/settings.json', read(user)], ['the shell environment', env]]
      .find(([, values]) => values[key] !== undefined);
    if (place && !/^(|0|false|no|off)$/i.test(String(place[1][key]))) found.push({ key, where: place[0] });
  }
  for (const key of ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'CLAUDE_CODE_MAX_CONTEXT_TOKENS']) {
    if (local[key] !== undefined && String(local[key]) !== String(project[key])) found.push({ key, where: '.claude/settings.local.json' });
  }
  return found;
}

export function reportLanguage(projectRoot) {
  let config = null;
  try { config = JSON.parse(fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')); } catch { /* defaults */ }
  return resolveLanguagePolicy(config).delivery === 'vi' ? 'vi' : 'en';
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
    const r = analyze(session, { end: now });
    if (!r || !(r.often || r.highBaseline)) return null;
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
  return [...formatReport(analyze(await readSession(file)), { lang: language, full: true }), `(${path.basename(file)})`];
}
