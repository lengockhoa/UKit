#!/usr/bin/env node
// V5-03 lifecycle metrics from REAL run data (repo-only; scripts/bench/** never ships).
// Read-only over: a mission journal (events*.jsonl), the project decisions.tsv, and the host
// transcripts directory (Claude Code *.jsonl). Emits counts/durations only — never paths,
// prompt text, command text or secrets.
//   444 admitted→verified time (dispatch start→end, background job start→end, release-verify jobs)
//   445 model recommendation calls and which ones changed action (decisions.tsv)
//   446 owner preference questions vs permission requests/denials (transcripts)
//   449 replay + stale-invalidation cost (loadGraph fold timing on the real journal; invalidation events)
//   456 wait attribution: provider / tool-test / review / owner / permission / queue
// Usage: node scripts/bench/v5-03-lifecycle-metrics.mjs --mission <dir> --decisions <tsv> --transcripts <dir> [--out f.json]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const missionDir = arg('--mission');
const decisionsTsv = arg('--decisions');
const transcriptsDir = arg('--transcripts');
const outFile = arg('--out');
if (!missionDir || !decisionsTsv || !transcriptsDir) {
  process.stderr.write('usage: --mission <dir> --decisions <tsv> --transcripts <dir> [--out f.json]\n');
  process.exit(2);
}

const pct = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const dist = (arr) => ({ n: arr.length, p50: pct(arr, 50), p90: pct(arr, 90), max: arr.length ? Math.max(...arr) : null, sum: arr.reduce((a, b) => a + b, 0) });
const sec = (ms) => Math.round(ms / 100) / 10;
const distS = (arr) => { const d = dist(arr); return { n: d.n, p50s: d.p50 == null ? null : sec(d.p50), p90s: d.p90 == null ? null : sec(d.p90), maxs: d.max == null ? null : sec(d.max), totalH: Math.round((d.sum / 3600000) * 100) / 100 }; };

async function eachLine(file, fn) {
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) { if (line) fn(line); }
}

// ── mission journal ─────────────────────────────────────────────────────────
const WANT = /"kind":"(prompt|dispatch|dispatch\.end|dispatch\.async|job\.start|job\.end|task\.update|ac\.update|release\.record|evidence\.add|mutation\.intent|mutation\.receipt)"/;
const segs = fs.readdirSync(missionDir).filter((f) => /^events(\.\d+)?\.jsonl$/.test(f)).sort((a, b) => (a === 'events.jsonl') - (b === 'events.jsonl') || a.localeCompare(b));
let totalEvents = 0; let journalBytes = 0;
const kindCount = {};
const dispatch = new Map(); const jobs = new Map();
const prompts = { user: 0, system: 0 };
const taskStatus = {}; const acStatus = {};
let releases = 0; let intents = 0; let receipts = 0;
for (const f of segs) {
  journalBytes += fs.statSync(path.join(missionDir, f)).size;
  await eachLine(path.join(missionDir, f), (line) => {
    totalEvents += 1;
    const km = /"kind":"([a-z._-]+)"/.exec(line); if (km) kindCount[km[1]] = (kindCount[km[1]] || 0) + 1;
    if (!WANT.test(line)) return;
    let e; try { e = JSON.parse(line); } catch { return; }
    const d = e.data || {};
    switch (e.kind) {
      case 'prompt': prompts[d.origin === 'user' ? 'user' : 'system'] += 1; break;
      case 'dispatch': dispatch.set(d.toolUseId, { start: d.startedAt || e.ts, bg: Boolean(d.background), type: d.subagentType || '', lane: d.lane || null }); break;
      case 'dispatch.async': { const x = dispatch.get(d.toolUseId); if (x) x.bg = true; break; }
      case 'dispatch.end': { const x = dispatch.get(d.toolUseId); if (x && !x.end) { x.end = e.ts; x.status = d.status; } break; }
      case 'job.start': jobs.set(d.jobId, { kind: d.kind, start: d.startedAt || e.ts }); break;
      case 'job.end': { const j = jobs.get(d.jobId); if (j && !j.end) { j.end = e.ts; j.outcome = d.outcome; } break; }
      case 'task.update': if (d.patch?.status) taskStatus[d.patch.status] = (taskStatus[d.patch.status] || 0) + 1; break;
      case 'ac.update': if (d.patch?.status) acStatus[d.patch.status] = (acStatus[d.patch.status] || 0) + 1; break;
      case 'release.record': releases += 1; break;
      case 'mutation.intent': intents += 1; break;
      case 'mutation.receipt': receipts += 1; break;
      default: break;
    }
  });
}
const dDur = (filter) => [...dispatch.values()].filter((x) => x.end && filter(x)).map((x) => x.end - x.start).filter((v) => v >= 0);
const jDur = (filter) => [...jobs.values()].filter((x) => x.end && filter(x)).map((x) => x.end - x.start).filter((v) => v >= 0);
const dispatchByStatus = {}; for (const x of dispatch.values()) { const s = x.end ? (x.status || 'ended') : 'open'; dispatchByStatus[s] = (dispatchByStatus[s] || 0) + 1; }
const m444 = {
  definition: 'admitted = dispatch/job start event; verified result = its completed end event (mission journal). Comparable classes are reported separately, never pooled.',
  dispatchForeground: distS(dDur((x) => !x.bg && x.status === 'completed')),
  dispatchBackground: distS(dDur((x) => x.bg && x.status === 'completed')),
  reviewDispatch: distS(dDur((x) => x.status === 'completed' && /review/i.test(x.type))),
  releaseVerifyJobs: distS(jDur((x) => x.kind === 'release-verify' || x.kind === 'full-suite')),
  bashBackgroundJobs: distS(jDur((x) => x.kind === 'bash')),
  dispatchByStatus,
};

// ── decisions.tsv (445) ────────────────────────────────────────────────────
const dec = { rows: 0, byDecision: {}, modelAnswered: 0, modelCalls: 0, actionChanging: 0, shadowAgree: 0, shadowDisagree: 0, unavailable: 0, deterministicOnly: 0, appliedRows: 0 };
await eachLine(decisionsTsv, (line) => {
  const c = line.split('\t'); if (c.length < 6 || c[1] !== 'decision-plane') return;
  dec.rows += 1;
  const decision = c[2]; const why = c[3]; const result = c[5];
  dec.byDecision[decision] = (dec.byDecision[decision] || 0) + 1;
  const deterministic = /stage=deterministic/.test(why);
  if (deterministic) { dec.deterministicOnly += 1; return; }
  dec.modelCalls += 1; // non-deterministic stage = a unic-decision batch was sent
  if (/^(timeout|unsupported|unavailable)/.test(result) || /agree=unknown/.test(result) && /^(timeout|unsupported)/.test(result)) dec.unavailable += 1;
  if (/agree=(agree|disagree|model)/.test(result)) dec.modelAnswered += 1;
  if (/agree=agree/.test(result)) dec.shadowAgree += 1;
  if (/agree=disagree/.test(result)) dec.shadowDisagree += 1;
  if (/-applied$/.test(decision)) { dec.appliedRows += 1; if (/agree=model/.test(result)) dec.actionChanging += 1; }
});
const m445 = {
  definition: 'model call = a decision-plane receipt whose stage is not deterministic; action-changing = an *-applied receipt whose answer came from the model (agree=model). Shadow rows never change action by construction.',
  ...dec,
};

// ── transcripts (446 + 456) ────────────────────────────────────────────────
const tFiles = fs.readdirSync(transcriptsDir).filter((f) => f.endsWith('.jsonl'));
const t = { files: tFiles.length, askUserQuestion: 0, askAnswered: 0, permissionDenied: 0, hookBlocked: 0, userRejected: 0,
  wait: { providerMs: [], ownerMs: [], toolTestMs: [], toolOtherMs: [], reviewAgentMs: [], otherAgentMs: [] } };
const TEST_RE = /\b(vitest|test-batches|release:verify|verify-release|yarn test|node --test|test:)/;
for (const f of tFiles) {
  const pending = new Map(); // tool_use_id -> {name, ts, cls}
  let lastUserTs = null; let lastUserWasHuman = false;
  await eachLine(path.join(transcriptsDir, f), (line) => {
    if (!/^\{"(parentUuid|type)"/.test(line) || line.length > 8_000_000) return;
    let e; try { e = JSON.parse(line); } catch { return; }
    if (e.isSidechain) return;
    const ts = Date.parse(e.timestamp || ''); if (!Number.isFinite(ts)) return;
    const content = Array.isArray(e.message?.content) ? e.message.content : null;
    if (e.type === 'assistant' && content) {
      if (lastUserTs != null && !lastUserWasHuman) { const gap = ts - lastUserTs; if (gap >= 0 && gap < 30 * 60_000) t.wait.providerMs.push(gap); }
      lastUserTs = null;
      for (const b of content) {
        if (b?.type !== 'tool_use') continue;
        let cls = 'other';
        if (b.name === 'AskUserQuestion') { t.askUserQuestion += 1; cls = 'owner'; }
        else if (b.name === 'Bash' || b.name === 'bash') cls = TEST_RE.test(String(b.input?.command || '')) ? 'test' : 'other';
        else if (b.name === 'Agent' || b.name === 'Task') cls = /review/i.test(String(b.input?.subagent_type || '') + String(b.input?.description || '')) ? 'review' : 'agent';
        pending.set(b.id, { ts, cls });
      }
    } else if (e.type === 'user' && content) {
      let human = true;
      for (const b of content) {
        if (b?.type !== 'tool_result') continue;
        human = false;
        const p = pending.get(b.tool_use_id); pending.delete(b.tool_use_id);
        const text = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((x) => x?.text || '').join(' ') : '';
        if (b.is_error && /doesn't want to proceed|rejected|denied/i.test(text.slice(0, 400))) {
          if (/Permission to use|permission/i.test(text.slice(0, 400))) t.permissionDenied += 1; else t.userRejected += 1;
        }
        if (/blocked by|denied by hook|PreToolUse:.*hook error/i.test(text.slice(0, 400))) t.hookBlocked += 1;
        if (!p) continue;
        const dur = ts - p.ts; if (dur < 0) continue;
        if (p.cls === 'owner') { t.askAnswered += 1; t.wait.ownerMs.push(dur); }
        else if (p.cls === 'test') t.wait.toolTestMs.push(dur);
        else if (p.cls === 'review') t.wait.reviewAgentMs.push(dur);
        else if (p.cls === 'agent') t.wait.otherAgentMs.push(dur);
        else t.wait.toolOtherMs.push(dur);
      }
      lastUserTs = ts; lastUserWasHuman = human;
    }
  });
}
const m446 = {
  definition: 'owner preference question = AskUserQuestion tool call; permission request = host permission denial surfaced as a tool error; hook block = UKit/host hook refusal (no owner interaction).',
  ownerPreferenceQuestions: t.askUserQuestion, answered: t.askAnswered,
  permissionDenials: t.permissionDenied, ownerRejectedToolCalls: t.userRejected, hookBlocks: t.hookBlocked,
  permissionPromptsApproved: 'UNKNOWN (host does not journal approved prompts)',
};
const m456 = {
  definition: 'provider = tool_result/hook return → next assistant message (model latency incl. queue at the provider); tool-test/other = tool_use → tool_result for Bash test-like vs other commands; review/agent = Agent tool calls; owner = AskUserQuestion; permission waits are folded into tool time (host does not separate them) → UNKNOWN; queue = background job start→end from the mission journal.',
  provider: distS(t.wait.providerMs),
  toolTest: distS(t.wait.toolTestMs),
  toolOther: distS(t.wait.toolOtherMs),
  reviewAgent: distS(t.wait.reviewAgentMs),
  otherAgent: distS(t.wait.otherAgentMs),
  owner: distS(t.wait.ownerMs),
  permission: 'UNKNOWN',
  queueBackgroundJobs: distS(jDur(() => true)),
};

// ── 449 replay + stale invalidation (read-only fold of the real journal) ─────
const { loadGraph } = await import(path.join(repo, 'template_project/.claude/ukit/runtime/mission/graph.mjs'));
const { readEventsTail } = await import(path.join(repo, 'template_project/.claude/ukit/runtime/mission/store.mjs'));
const projectRoot = path.resolve(missionDir, '../../../..');
const missionId = path.basename(missionDir);
async function timedLoad(root) {
  const mem0 = process.memoryUsage().rss;
  const r0 = performance.now();
  const g = await loadGraph({ projectRoot: root, missionId });
  return { g, ms: Math.round(performance.now() - r0), rssDeltaMB: Math.round((process.memoryUsage().rss - mem0) / 1048576) };
}
// Tail path: a read-only shadow root whose event segments are symlinks to the real journal and whose graph.json
// is the real snapshot stamped with the anchor id (what the next persistGraph writes). The real mission is untouched.
const snapReal = JSON.parse(fs.readFileSync(path.join(missionDir, 'graph.json'), 'utf8'));
const anchor = readEventsTail(projectRoot, missionId, snapReal.lastSeq);
const shadow = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-v503-shadow-'));
const shadowMission = path.join(shadow, '.ukit/storage/mission', missionId);
fs.mkdirSync(shadowMission, { recursive: true });
for (const f of fs.readdirSync(missionDir)) if (/^events(\.\d+)?\.jsonl$/.test(f)) fs.symlinkSync(path.join(missionDir, f), path.join(shadowMission, f));
try { fs.copyFileSync(path.join(missionDir, 'bindings.json'), path.join(shadowMission, 'bindings.json')); } catch { /* none */ }
fs.writeFileSync(path.join(shadowMission, 'graph.json'), JSON.stringify({ ...snapReal, lastId: snapReal.lastId ?? anchor.anchorId }));
let tailRun; let fullRun;
try {
  tailRun = await timedLoad(shadow);
  fullRun = await timedLoad(projectRoot);
} finally { fs.rmSync(shadow, { recursive: true, force: true }); }
const g = fullRun.g;
const st = g.state || {};
const m449 = {
  definition: 'replay = loadGraph (snapshot + event fold + reclassify) on the real mission, read-only. tailPath = snapshot carries the anchor id -> only events after the snapshot seq are read; fullReadPath = snapshot without an anchor id (pre-5.2.19 snapshots) -> whole journal read. invalidation = task.update invalidated / ac.update stale events emitted over the mission lifetime.',
  tailPath: { wallMs: tailRun.ms, rssDeltaMB: tailRun.rssDeltaMB, anchored: anchor.anchorSeq === snapReal.lastSeq, sameLastSeq: tailRun.g.state.lastSeq === fullRun.g.state.lastSeq, sameReqCount: Object.keys(tailRun.g.state.reqs || {}).length === Object.keys(st.reqs || {}).length },
  fullReadPath: { wallMs: fullRun.ms, rssDeltaMB: fullRun.rssDeltaMB },
  reqs: Object.keys(st.reqs || {}).length, tasks: Object.keys(st.tasks || {}).length, edges: (st.edges || []).length,
  taskStatusEvents: taskStatus, acStatusEvents: acStatus,
};

const report = {
  schema: 'ukit.v5-03.lifecycle-metrics.v1', measuredAt: new Date().toISOString(), node: process.version,
  source: { missionSegments: segs.length, journalMB: Math.round(journalBytes / 1048576), events: totalEvents, prompts, releases, mutationIntents: intents, mutationReceipts: receipts, transcripts: t.files },
  eventKinds: kindCount,
  m444, m445, m446, m449, m456,
};
const json = JSON.stringify(report, null, 2);
if (outFile) fs.writeFileSync(outFile, `${json}\n`);
process.stdout.write(`${json}\n`);
