// TASK-C100-002 — Execution trees (top 20 turns + case127) and top-20 agent lifetime profiles.
// Analysis-only, read-only over the transcript corpus: no LLM calls, no production changes.
// FR-002 + FR-012 of docs/AI_HANDOFF/SPEC.md: pass 1 reuses loadCorpus() from
// scripts/audit/subagent-cost/reader.mjs; a second raw pass only reads compaction markers,
// per-call cache-key presence and Read tool_use path hashes. Prompt text is never emitted.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadCorpus } from '../subagent-cost/reader.mjs';

const DEFAULT_ROOT = path.join(os.homedir(), '.claude', 'projects', '-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit');
const DEFAULT_OUT_DIR = 'docs/analysis/c100';
const DEFAULT_SNAPSHOT = 'docs/analysis/subagent-cost-report.json';

const sha1 = (value) => createHash('sha1').update(value).digest('hex').slice(0, 12);
const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** Same traversal order as reader.transcriptFiles so raw-pass keys align with loadCorpus output. */
function listTranscripts(root) {
  const files = [];
  const entries = fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      files.push({ file: path.join(root, entry.name), key: entry.name, sessionId: entry.name.slice(0, -'.jsonl'.length), agentId: null, isAgent: false });
    }
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const subagentsDir = path.join(root, entry.name, 'subagents');
    let subagentEntries;
    try {
      subagentEntries = fs.readdirSync(subagentsDir, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
      throw error;
    }
    for (const agentEntry of subagentEntries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!agentEntry.isFile() || !agentEntry.name.endsWith('.jsonl')) continue;
      const stem = agentEntry.name.slice(0, -'.jsonl'.length);
      files.push({
        file: path.join(subagentsDir, agentEntry.name),
        key: path.join(entry.name, 'subagents', agentEntry.name),
        sessionId: entry.name,
        agentId: stem.replace(/^agent-/, ''),
        isAgent: true,
      });
    }
  }
  return files;
}

function isCompactionMarker(record) {
  return record?.isCompactSummary === true || record?.type === 'summary' || record?.subtype === 'compact_boundary';
}

function explicitOutcome(record) {
  if (typeof record?.outcome === 'string' && record.outcome) return record.outcome;
  if (record?.subtype === 'success' || record?.subtype === 'error' || record?.subtype === 'failure') return record.subtype;
  return null;
}

const cacheStatus = (present, value) => (!present ? 'absent' : value > 0 ? 'present' : 'zero');

/**
 * Second raw pass. Returns per-file: compaction marker count, per-assistant-record
 * cache-key status (read/write: present|absent|zero, keyed like reader dedupe keys),
 * Read tool_use path hashes and explicit outcome signals. Read-only.
 */
async function rawPass(root) {
  const files = listTranscripts(root);
  const byFile = new Map();
  let globalLines = 0;
  let compactionMarkers = 0;
  let readToolCalls = 0;
  for (const info of files) {
    const entry = { compactions: 0, cacheMeta: new Map(), readPaths: new Map(), toolUseSeen: false, outcome: null };
    const stream = fs.createReadStream(info.file, { encoding: 'utf8' });
    const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        globalLines += 1;
        if (!line.trim()) continue;
        let record;
        try {
          record = JSON.parse(line);
        } catch {
          continue;
        }
        if (isCompactionMarker(record)) {
          entry.compactions += 1;
          compactionMarkers += 1;
        }
        const outcome = explicitOutcome(record);
        if (outcome != null && entry.outcome == null) entry.outcome = outcome;
        if (record.type !== 'assistant') continue;
        const message = record.message ?? {};
        const rawKey = message.id ?? record.requestId ?? record.uuid ?? `line:${globalLines}`;
        const usage = message.usage ?? {};
        // A key counts as recorded only when it holds a usable number (null/''/NaN are absent, like reader.mjs).
        const recorded = (...keys) => {
          for (const k of keys) {
            const v = usage[k];
            if (v === undefined || v === null) continue;
            const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
            return Number.isFinite(n) && n >= 0 ? { present: true, value: n } : { present: false, value: 0 };
          }
          return { present: false, value: 0 };
        };
        const readRec = recorded('cache_read_input_tokens', 'cache_read_tokens');
        const writeRec = recorded('cache_creation_input_tokens', 'cache_creation_tokens');
        const hasRead = readRec.present;
        const hasWrite = writeRec.present;
        const readValue = readRec.value;
        const writeValue = writeRec.value;
        entry.cacheMeta.set(String(rawKey), { read: cacheStatus(hasRead, readValue), write: cacheStatus(hasWrite, writeValue) });
        for (const part of message.content ?? []) {
          if (part?.type === 'tool_use' && typeof part.input?.file_path === 'string') {
            entry.toolUseSeen = true;
            readToolCalls += 1;
            const hash = sha1(part.input.file_path);
            entry.readPaths.set(hash, (entry.readPaths.get(hash) ?? 0) + 1);
          }
        }
      }
    } finally {
      lines.close();
      stream.destroy();
    }
    byFile.set(info.key, entry);
  }
  return { byFile, files: files.length, compactionMarkers, readToolCalls };
}

const agentFileKey = (agent) => path.join(agent.sessionId, 'subagents', `agent-${agent.agentId}.jsonl`);
const sessionIdOfTurn = (turnId) => (turnId.includes('#') ? turnId.slice(0, turnId.lastIndexOf('#')) : turnId);
const intervalsWithGap = (a, b) => a.firstTs != null && a.lastTs != null && b.firstTs != null && b.lastTs != null && a.firstTs <= b.lastTs && b.firstTs <= a.lastTs;

function groupCount(agents, keyOf) {
  const groups = new Map();
  for (const item of agents) {
    const key = keyOf(item);
    if (key == null) continue;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  let repeated = 0;
  for (const size of groups.values()) if (size >= 2) repeated += size;
  return repeated;
}

function buildTrees(corpus, raw) {
  const agentsByTurn = new Map();
  for (const item of corpus.agents) {
    if (!agentsByTurn.has(item.turnId)) agentsByTurn.set(item.turnId, []);
    agentsByTurn.get(item.turnId).push(item);
  }
  const callsByTurn = new Map();
  for (const call of corpus.calls) {
    if (!callsByTurn.has(call.turnId)) callsByTurn.set(call.turnId, []);
    callsByTurn.get(call.turnId).push(call);
  }
  const rows = [];
  for (const [turnId, agents] of agentsByTurn) {
    let parallelPairs = 0;
    let sequentialPairs = 0;
    for (let i = 0; i < agents.length; i += 1) {
      for (let j = i + 1; j < agents.length; j += 1) {
        if (intervalsWithGap(agents[i], agents[j])) parallelPairs += 1;
        else sequentialPairs += 1;
      }
    }
    const retries = groupCount(agents, (a) => (a.promptHash != null ? `${a.agentType ?? ''}\u0000${a.promptHash}` : null)) > 0
      ? agents.reduce((count, a, index) => {
        if (a.promptHash == null) return count;
        const duplicates = agents.filter((b, j) => j > index && b.agentType === a.agentType && b.promptHash === a.promptHash).length;
        return count + duplicates;
      }, 0)
      : 0;
    const outcome = agents.map((a) => raw.byFile.get(agentFileKey(a))?.outcome).find((value) => value != null) ?? 'UNKNOWN';
    rows.push({
      turnId,
      sessionId: sessionIdOfTurn(turnId),
      agents: agents.length,
      calls: (callsByTurn.get(turnId) ?? []).length,
      maxDepth: agents.reduce((max, a) => Math.max(max, a.depth ?? 0), 0),
      parallel: parallelPairs > 0,
      sequentialVsParallel: { parallelPairs, sequentialPairs },
      repeatedPromptHashAgents: groupCount(agents, (a) => a.promptHash ?? null),
      repeatedAgentTypeAgents: groupCount(agents, (a) => a.agentType ?? null),
      retries,
      outcome,
    });
  }
  rows.sort((a, b) => b.agents - a.agents || b.calls - a.calls || a.turnId.localeCompare(b.turnId));
  const top20 = rows.slice(0, 20);
  const exact = rows.find((row) => row.agents === 127);
  const case127 = exact
    ? { ...exact, matched: true }
    : rows.length
      ? { ...rows[0], matched: false }
      : { matched: false, turnId: null, sessionId: null, agents: 0, calls: 0, note: 'no turns with attributed agents found' };
  return { top20, case127, turnsWithAgents: rows.length };
}

const mode = (values) => {
  const counts = new Map();
  let best = null;
  let bestCount = 0;
  for (const value of values) {
    if (value == null) continue;
    const count = (counts.get(value) ?? 0) + 1;
    counts.set(value, count);
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
};

function buildLifetimes(corpus, raw) {
  const callsByAgent = new Map();
  for (const call of corpus.calls) {
    if (call.agentId == null) continue;
    const key = `${call.sessionId}\u0000${call.agentId}`;
    if (!callsByAgent.has(key)) callsByAgent.set(key, []);
    callsByAgent.get(key).push(call);
  }
  const rows = corpus.agents.map((item) => {
    const calls = (callsByAgent.get(`${item.sessionId}\u0000${item.agentId}`) ?? [])
      .slice()
      .sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0) || String(a.id ?? '').localeCompare(String(b.id ?? '')));
    const perCall = { inputSide: [], fresh: [], cacheRead: [], cacheWrite: [], output: [] };
    const cumulativeUncached = [];
    const perCallUncached = [];
    const cacheMetaStatus = [];
    const fileEntry = raw.byFile.get(agentFileKey(item));
    let run = 0;
    let readKeysPresent = 0;
    let writeKeysPresent = 0;
    for (const call of calls) {
      const fresh = call.input ?? 0;
      const read = call.cacheRead ?? 0;
      const write = call.cacheWrite ?? 0;
      const output = call.output ?? 0;
      perCall.inputSide.push(fresh + read + write);
      perCall.fresh.push(fresh);
      perCall.cacheRead.push(read);
      perCall.cacheWrite.push(write);
      perCall.output.push(output);
      const uncached = fresh + write; // metrics.mjs formula: input + cacheWrite
      run += uncached;
      perCallUncached.push(uncached);
      cumulativeUncached.push(run);
      const meta = call.id != null ? fileEntry?.cacheMeta.get(call.id) : undefined;
      if (meta) {
        if (meta.read !== 'absent') readKeysPresent += 1;
        if (meta.write !== 'absent') writeKeysPresent += 1;
        cacheMetaStatus.push(meta.read === 'present' || meta.write === 'present' ? 'present' : meta.read === 'absent' && meta.write === 'absent' ? 'absent' : 'zero');
      } else {
        cacheMetaStatus.push('unknown');
      }
    }
    const knees = [];
    for (let i = 1; i < perCallUncached.length; i += 1) {
      const priorMedian = median(perCallUncached.slice(Math.max(0, i - 10), i));
      if (priorMedian != null && perCallUncached[i] > 2 * priorMedian) {
        knees.push({ callIndex: i + 1, perCallUncached: perCallUncached[i], priorMedian });
      }
    }
    let repeatedReads = 'unknown';
    if (fileEntry?.toolUseSeen) {
      const repeated = [...fileEntry.readPaths.entries()].filter(([, count]) => count > 1);
      repeatedReads = {
        method: 'sha1-12 of tool_use input.file_path per agent transcript',
        distinctPaths: fileEntry.readPaths.size,
        repeatedPaths: repeated.length,
        maxReads: repeated.reduce((max, [, count]) => Math.max(max, count), 0),
      };
    }
    const uncachedTotal = cumulativeUncached.at(-1) ?? 0;
    const ratio = calls.length ? readKeysPresent / calls.length : 0;
    return {
      agentId: item.agentId,
      sessionId: item.sessionId,
      turnId: item.turnId,
      agentType: item.agentType,
      depth: item.depth,
      model: mode(calls.map((call) => call.model)) ?? item.metaModel ?? 'unknown',
      calls: calls.length,
      uncached: uncachedTotal,
      inputSide: perCall.inputSide.reduce((a, b) => a + b, 0),
      output: perCall.output.reduce((a, b) => a + b, 0),
      perCall,
      cumulativeUncached,
      growthRate: calls.length >= 2
        ? { tokensPerCall: (cumulativeUncached.at(-1) - cumulativeUncached[0]) / (calls.length - 1), label: 'ESTIMATED' }
        : { tokensPerCall: null, label: 'UNKNOWN' },
      knees,
      compactions: fileEntry && fileEntry.compactions > 0 ? fileEntry.compactions : 'unknown',
      repeatedReads,
      cacheMetaStatus,
      cacheMetaConfidence: {
        readKeysPresent,
        writeKeysPresent,
        calls: calls.length,
        readKeyRatio: ratio,
        verdict: ratio === 1 ? 'high' : ratio >= 0.5 ? 'medium' : 'low',
      },
      outcome: fileEntry?.outcome ?? 'UNKNOWN',
    };
  });
  rows.sort((a, b) => b.uncached - a.uncached || b.inputSide - a.inputSide || a.agentId.localeCompare(b.agentId));
  return { agents: rows.slice(0, 20), agentsTotal: rows.length };
}

function buildCrossCheck(corpus, snapshotPath) {
  let snapshot;
  try {
    snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  } catch {
    return { available: false, snapshot: snapshotPath, note: `snapshot unreadable: ${snapshotPath}` };
  }
  const rawByAgent = new Map();
  for (const call of corpus.calls) {
    if (call.agentId == null) continue;
    const key = call.agentId;
    const current = rawByAgent.get(key) ?? { calls: 0, uncached: 0 };
    current.calls += 1;
    current.uncached += (call.input ?? 0) + (call.cacheWrite ?? 0);
    rawByAgent.set(key, current);
  }
  const rawByTurn = new Map();
  for (const call of corpus.calls) {
    const current = rawByTurn.get(call.turnId) ?? { calls: 0, uncached: 0 };
    current.calls += 1;
    current.uncached += (call.input ?? 0) + (call.cacheWrite ?? 0);
    rawByTurn.set(call.turnId, current);
  }
  const compare = (list, rawMap, idKey) => (list ?? []).map((row) => {
    const raw = rawMap.get(row[idKey]) ?? null;
    return {
      [idKey]: row[idKey],
      present: raw != null,
      snapshot: { calls: row.calls ?? null, uncached: row.uncached ?? null },
      raw: raw ? { calls: raw.calls, uncached: raw.uncached } : null,
      callsMatch: raw != null && raw.calls === (row.calls ?? null),
      uncachedMatch: raw != null && raw.uncached === (row.uncached ?? null),
    };
  });
  const topAgents = compare(snapshot.metrics?.topAgents, rawByAgent, 'agentId');
  const topTurns = compare(snapshot.metrics?.topTurns, rawByTurn, 'turnId');
  const mismatches = [...topAgents, ...topTurns].filter((row) => row.present && !(row.callsMatch && row.uncachedMatch)).length;
  return { available: true, snapshot: snapshotPath, topAgents, topTurns, mismatches };
}

export async function buildOutputs(root, { snapshotPath = DEFAULT_SNAPSHOT } = {}) {
  const corpus = await loadCorpus(root);
  const raw = await rawPass(root);
  const trees = buildTrees(corpus, raw);
  const lifetimes = buildLifetimes(corpus, raw);
  const crossCheck = buildCrossCheck(corpus, snapshotPath);
  return {
    trees: {
      schema: 'c100-trees/v1',
      generatedAt: new Date().toISOString(),
      root: path.resolve(root),
      stats: {
        turnsWithAgents: trees.turnsWithAgents,
        agentsTotal: corpus.agents.length,
        callsTotal: corpus.calls.length,
        unattributedAgents: corpus.stats.unattributed,
        rawFilesScanned: raw.files,
      },
      top20: trees.top20,
      case127: trees.case127,
      crossCheck,
      method: {
        source: 'loadCorpus() from scripts/audit/subagent-cost/reader.mjs plus one read-only raw pass for compaction markers, cache-key presence and Read path hashes',
        ranking: 'turns ranked by attributed agent count desc, then calls desc, then turnId',
        parallel: 'two agents overlap when [firstTs,lastTs] intervals intersect (SPEC 14)',
        retries: 'heuristic: same agentType AND same promptHash submitted >=2x within one turn (ESTIMATED)',
        outcome: 'explicit record.outcome or subtype success|error|failure only; otherwise the literal UNKNOWN (SPEC 14, never guessed)',
        case127: 'turn with exactly 127 agents; when absent, the max-agents turn with matched:false',
        crossCheck: 'docs/analysis/subagent-cost-report.json metrics.topAgents/topTurns compared with raw per-agent/per-turn totals (FR-012); uncached = input + cacheWrite',
        privacy: 'prompt and description text never emitted; only sha1-12 hashes',
      },
      labels: {
        agents: 'OBSERVED', calls: 'OBSERVED', maxDepth: 'OBSERVED', parallel: 'OBSERVED',
        repeatedPromptHashAgents: 'OBSERVED', repeatedAgentTypeAgents: 'OBSERVED',
        retries: 'ESTIMATED', outcome: 'UNKNOWN unless explicit signal', case127: 'OBSERVED', crossCheck: 'OBSERVED',
      },
    },
    lifetimes: {
      schema: 'c100-lifetimes/v1',
      generatedAt: new Date().toISOString(),
      root: path.resolve(root),
      stats: {
        agentsTotal: lifetimes.agentsTotal,
        agentsRanked: lifetimes.agents.length,
        rawFilesScanned: raw.files,
        compactionMarkersFound: raw.compactionMarkers,
        readToolCalls: raw.readToolCalls,
      },
      agents: lifetimes.agents,
      method: {
        source: 'loadCorpus() calls joined per agent; per-call model and cache metadata from raw transcripts (FR-012)',
        uncached: 'per call = input_tokens + cache_creation_input_tokens (same formula as scripts/audit/subagent-cost/metrics.mjs)',
        inputSide: 'per call = input + cacheRead + cacheWrite',
        fresh: 'per call = input_tokens (non-cache input side)',
        cumulativeUncached: 'running sum of per-call uncached by call index; length equals call count',
        growthRate: '(cumulative[last] - cumulative[0]) / (calls - 1) tokens per call; ESTIMATED; UNKNOWN for single-call agents',
        knee: 'call where per-call uncached exceeds 2x the median of the prior 10 calls; ESTIMATED; descriptive statistic only, never a tenure/reset/policy threshold (SPEC 14)',
        compactions: 'raw markers isCompactSummary|type=summary|subtype=compact_boundary in the agent transcript; none found -> literal unknown (SPEC 14)',
        repeatedReads: 'sha1-12 of tool_use input.file_path per agent transcript; no tool_use with file_path found -> literal unknown',
        cacheMetaStatus: 'per call from raw usage keys: present (any cache key > 0) | zero (keys present, all 0) | absent (no cache keys); unknown when the record carries no alignable id',
        cacheMetaConfidence: 'readKeysPresent/calls ratio -> high (1.0) | medium (>=0.5) | low; ESTIMATED',
        outcome: 'explicit record.outcome or subtype success|error|failure only; otherwise the literal UNKNOWN (SPEC 14, never guessed)',
        privacy: 'tool path text never emitted; only sha1-12 hashes',
      },
      labels: {
        perCall: 'OBSERVED', cumulativeUncached: 'OBSERVED', growthRate: 'ESTIMATED', knees: 'ESTIMATED',
        compactions: 'OBSERVED count else unknown', repeatedReads: 'OBSERVED by path hash else unknown',
        cacheMetaStatus: 'OBSERVED', cacheMetaConfidence: 'ESTIMATED', model: 'OBSERVED', outcome: 'UNKNOWN unless explicit signal',
      },
    },
  };
}

function parseArgs(args) {
  const opts = {};
  const allowed = new Set(['--root', '--out-dir', '--snapshot']);
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (!allowed.has(flag)) throw new Error(`bad flag: ${flag}`);
    const value = args[i + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for ${flag}`);
    if (opts[flag]) throw new Error(`duplicate flag: ${flag}`);
    opts[flag] = value;
    i += 1;
  }
  return opts;
}

export async function main(args) {
  let opts;
  try {
    opts = parseArgs(args);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 1;
  }
  const root = opts['--root'] ?? DEFAULT_ROOT;
  let rootStat;
  try {
    rootStat = fs.statSync(root);
  } catch {
    process.stderr.write(`root not found: ${root}\n`);
    return 1;
  }
  if (!rootStat.isDirectory()) {
    process.stderr.write(`root not found: ${root}\n`);
    return 1;
  }
  const outDir = opts['--out-dir'] ?? DEFAULT_OUT_DIR;
  const snapshotPath = opts['--snapshot'] ?? DEFAULT_SNAPSHOT;
  const outputs = await buildOutputs(root, { snapshotPath });
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'trees.json'), `${JSON.stringify(outputs.trees, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, 'lifetimes.json'), `${JSON.stringify(outputs.lifetimes, null, 2)}\n`);
  process.stdout.write(`trees: ${outputs.trees.top20.length} rows, case127 agents=${outputs.trees.case127.agents} matched=${outputs.trees.case127.matched}\n`);
  process.stdout.write(`lifetimes: ${outputs.lifetimes.agents.length} agents, compactionMarkers=${outputs.lifetimes.stats.compactionMarkersFound}\n`);
  process.stdout.write(`crossCheck: available=${outputs.trees.crossCheck.available} mismatches=${outputs.trees.crossCheck.mismatches ?? 'n/a'}\n`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
