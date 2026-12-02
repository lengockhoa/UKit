// TASK-C100-010 — Attribution-gap extractor (SPEC FR-010 + §10).
// Analysis-only, read-only over the transcript corpus: no LLM calls, no runtime/schema changes.
// Takes the agents loadCorpus could not attribute to a parent turn (turnId "<session>#unattributed")
// plus the C99 snapshot (stats.unattributed / stats.noParent) and tries to resolve each one by
// tracing meta.toolUseId (main AND nested agent transcripts), parentAgentId (transitive, with a
// global fallback across sessions) and timestamps. Unresolved agents stay "unresolved" with their
// candidate turns listed — they are NEVER allocated to a turn or task by guess. Also reports, for
// the full corpus, which invocation-level attribution fields are derivable from raw transcripts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { loadCorpus } from '../subagent-cost/reader.mjs';

const DEFAULT_ROOT = path.join(os.homedir(), '.claude', 'projects', '-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit');
const DEFAULT_OUT = 'docs/analysis/c100/attribution-gap.json';
const DEFAULT_SNAPSHOT = 'docs/analysis/subagent-cost-report.json';

const UNATTRIBUTED_SUFFIX = '#unattributed';

// Top-level record keys that could carry a provider / gateway identity (same spirit as
// usage-provenance.mjs PROVIDER_TOP_KEYS; the model name is never a provider signal).
const PROVIDER_KEYS = ['provider', 'providerId', 'apiProvider', 'upstream', 'upstreamModel', 'routedVia', 'baseURL', 'baseUrl'];
const GATEWAY_KEYS = ['gateway', 'gatewayId', 'gatewayName'];
const CACHE_KEYS = ['cache_read_input_tokens', 'cache_read_tokens', 'cache_creation_input_tokens', 'cache_creation_tokens'];
const NUMERIC_FIELDS = {
  input: ['input_tokens'],
  cache_read: CACHE_KEYS.slice(0, 2),
  cache_write: CACHE_KEYS.slice(2),
  output: ['output_tokens'],
};

function parseArgs(args) {
  const opts = {};
  const allowed = new Set(['--root', '--out', '--snapshot']);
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

/** Same traversal order as reader.transcriptFiles so ids align with loadCorpus output. */
function listTranscripts(root) {
  const files = [];
  const entries = fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      files.push({ file: path.join(root, entry.name), sessionId: entry.name.slice(0, -'.jsonl'.length), agentId: null, isAgent: false });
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
      files.push({
        file: path.join(subagentsDir, agentEntry.name),
        sessionId: entry.name,
        agentId: agentEntry.name.slice(0, -'.jsonl'.length).replace(/^agent-/, ''),
        isAgent: true,
      });
    }
  }
  return files;
}

const timestampMs = (value) => {
  const result = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(result) ? result : null;
};
// Usable numeric value only: null/undefined, blank strings, booleans and NaN are not recordings.
const numeric = (value) => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};

/**
 * Raw pass over every transcript: indexes tool_use blocks per session — main-session blocks
 * (the only ones the snapshot attribution consults) and blocks emitted inside agent
 * transcripts (nested delegation) — plus per-invocation field-presence flags for the
 * field-coverage report. Streaming chunks sharing a message id collapse to the last chunk,
 * mirroring loadCorpus dedupe. Read-only; prompt text is never emitted.
 */
async function rawPass(root) {
  const mainToolUses = new Map(); // sessionId -> Map(toolUseId -> ts)
  const agentToolUses = new Map(); // sessionId -> Map(toolUseId -> { ts, ownerAgentId })
  const coverage = new Map(); // INVOCATION field -> { derivedCount, absentCount }
  for (const field of Object.keys(FIELD_SOURCES)) coverage.set(field, { derivedCount: 0, absentCount: 0 });
  const tally = (field, derived) => {
    coverage.get(field)[derived ? 'derivedCount' : 'absentCount'] += 1;
  };
  let total = 0;
  const metaCache = new Map(); // meta file path -> parsed meta|null
  const metaFor = (file) => {
    if (!metaCache.has(file)) metaCache.set(file, readMetaSync(file));
    return metaCache.get(file);
  };
  for (const info of listTranscripts(root)) {
    const stream = fs.createReadStream(info.file, { encoding: 'utf8' });
    const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
    let lineNo = 0;
    const deduped = new Map();
    try {
      for await (const line of lines) {
        lineNo += 1;
        if (!line.trim()) continue;
        let record;
        try {
          record = JSON.parse(line);
        } catch {
          continue;
        }
        if (record?.type !== 'assistant') continue;
        // Tool_use ids are indexed from EVERY assistant line (mirroring loadCorpus, which
        // collects them before dedupe so ids on dropped streaming chunks still resolve);
        // field coverage below counts deduped records only (last chunk wins).
        const message = record.message ?? {};
        for (const part of message.content ?? []) {
          if (part?.type !== 'tool_use' || typeof part.id !== 'string') continue;
          const target = info.isAgent ? agentToolUses : mainToolUses;
          if (!target.has(info.sessionId)) target.set(info.sessionId, new Map());
          target.get(info.sessionId).set(part.id, info.isAgent ? { ts: timestampMs(record.timestamp), ownerAgentId: info.agentId } : timestampMs(record.timestamp));
        }
        const key = record.message?.id ?? record.requestId ?? record.uuid ?? `line:${lineNo}`;
        deduped.set(String(key), record);
      }
    } finally {
      lines.close();
      stream.destroy();
    }
    for (const record of deduped.values()) {
      total += 1;
      const message = record.message ?? {};
      const usage = message.usage && typeof message.usage === 'object' ? message.usage : null;
      const ts = timestampMs(record.timestamp);
      tally('call_id', message.id != null || record.requestId != null || record.uuid != null);
      tally('agent_id', info.isAgent);
      tally('model_id', message.model != null || record.model != null);
      tally('request_ts', ts != null);
      const metaTaskId = info.isAgent ? metaFor(path.join(root, info.sessionId, 'subagents', `agent-${info.agentId}.meta.json`)) : null;
      const taskId = record.taskId ?? record.task_id ?? metaTaskId?.taskId ?? metaTaskId?.task_id ?? null;
      tally('task_id', taskId != null);
      const parentAgentId = info.isAgent ? (metaTaskId?.parentAgentId ?? null) : null;
      tally('parent_agent_id', parentAgentId != null);
      tally('provider_id', PROVIDER_KEYS.some((key) => record[key] != null));
      tally('gateway_id', GATEWAY_KEYS.some((key) => record[key] != null));
      tally('cache_metadata_status', Boolean(usage) && CACHE_KEYS.some((key) => numeric(usage[key]) != null));
      for (const [field, keys] of Object.entries(NUMERIC_FIELDS)) {
        tally(field, Boolean(usage) && keys.some((key) => numeric(usage[key]) != null));
      }
    }
  }
  return { mainToolUses, agentToolUses, coverage: Object.fromEntries(coverage), total };
}

function readMetaSync(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

const FIELD_SOURCES = {
  call_id: 'message.id ?? record.requestId ?? record.uuid on the assistant record',
  agent_id: 'subagent transcript path (<session>/subagents/agent-<id>.jsonl); absent on main-session calls',
  parent_agent_id: 'meta.json parentAgentId of the owning agent file',
  task_id: 'record.taskId/task_id or meta.json taskId/task_id (not observed in this corpus so far)',
  model_id: 'message.model ?? record.model',
  provider_id: 'top-level record provider keys (provider/providerId/apiProvider/upstream/upstreamModel/routedVia/baseURL/baseUrl)',
  gateway_id: 'top-level record gateway keys (gateway/gatewayId/gatewayName)',
  cache_metadata_status: 'usage cache keys present (cache_read_input_tokens/cache_read_tokens/cache_creation_input_tokens/cache_creation_tokens)',
  input: 'usage.input_tokens present with a usable numeric value',
  cache_read: 'usage.cache_read_input_tokens ?? usage.cache_read_tokens present with a usable numeric value',
  cache_write: 'usage.cache_creation_input_tokens ?? usage.cache_creation_tokens present with a usable numeric value',
  output: 'usage.output_tokens present with a usable numeric value',
  request_ts: 'record.timestamp parseable to a finite epoch ms value',
};

/** Last turn with ts <= at, plus the next turn after it (the bracket when attribution fails). */
function candidateTurnsFor(turns, at) {
  const sorted = turns.filter((turn) => turn.ts != null).sort((a, b) => a.ts - b.ts);
  let anchor = null;
  for (const turn of sorted) {
    if (at == null || turn.ts <= at) anchor = turn;
    else break;
  }
  const candidates = [];
  if (anchor) candidates.push(anchor.turnId);
  const next = sorted.find((turn) => !anchor || turn.ts > anchor.ts);
  if (next && next.turnId !== anchor?.turnId) candidates.push(next.turnId);
  if (!candidates.length && sorted.length) candidates.push(sorted[0].turnId);
  return candidates;
}

const tokensOf = (call) => (call.input ?? 0) + (call.cacheRead ?? 0) + (call.cacheWrite ?? 0) + (call.output ?? 0);

/**
 * Resolve every gap agent. Resolution order (each agent memoized; cycle-safe):
 *   1. toolUseId  — matched in a main-session index (snapshot method) or inside another
 *                   agent's transcript (nested delegation, resolved via the owning agent).
 *   2. parentAgentId — same-session parent first, then a global agentId scan; transitive.
 *   3. timestamps — bracketing turns listed as candidates; the agent stays unresolved and is
 *      NEVER assigned a turn or task by guess (FR-010).
 */
function resolveGapAgents(corpus, raw) {
  const gap = corpus.agents.filter((agent) => typeof agent.turnId === 'string' && agent.turnId.endsWith(UNATTRIBUTED_SUFFIX));
  const callsByAgent = new Map();
  for (const call of corpus.calls) {
    if (call.agentId == null) continue;
    const key = `${call.sessionId}\u0000${call.agentId}`;
    if (!callsByAgent.has(key)) callsByAgent.set(key, []);
    callsByAgent.get(key).push(call);
  }
  const turnsBySession = new Map();
  for (const turn of corpus.turns) {
    if (!turnsBySession.has(turn.sessionId)) turnsBySession.set(turn.sessionId, []);
    turnsBySession.get(turn.sessionId).push(turn);
  }
  const agentsById = new Map(); // "<session>\0<agentId>" and, uniquely, "<agentId>"
  for (const agent of corpus.agents) {
    agentsById.set(`${agent.sessionId}\u0000${agent.agentId}`, agent);
    if (!agentsById.has(agent.agentId)) agentsById.set(agent.agentId, agent);
  }
  const resolvedTurnByAgent = new Map(); // attributed agents: corpus turnId
  for (const agent of corpus.agents) {
    if (!gap.includes(agent) && !agent.turnId.endsWith(UNATTRIBUTED_SUFFIX)) {
      resolvedTurnByAgent.set(`${agent.sessionId}\u0000${agent.agentId}`, { turnId: agent.turnId, method: 'attributed' });
    }
  }

  const visiting = new Set();
  const resolveAgent = (agent) => {
    const key = `${agent.sessionId}\u0000${agent.agentId}`;
    if (resolvedTurnByAgent.has(key)) return resolvedTurnByAgent.get(key);
    if (visiting.has(key)) return null; // cycle guard
    visiting.add(key);
    let outcome = null;
    // 1. toolUseId — nested agent transcripts first (main-index hits are what the snapshot
    //    already tried; a hit here with no turn is reported, never guessed).
    if (agent.toolUseId != null) {
      const nested = raw.agentToolUses.get(agent.sessionId)?.get(agent.toolUseId);
      if (nested && nested.ownerAgentId !== agent.agentId) {
        const owner = agentsById.get(`${agent.sessionId}\u0000${nested.ownerAgentId}`) ?? agentsById.get(nested.ownerAgentId);
        const ownerTurn = owner ? resolveAgent(owner) : null;
        if (ownerTurn?.turnId) {
          outcome = { turnId: ownerTurn.turnId, method: 'toolUseId', viaAgentId: nested.ownerAgentId, via: `tool_use ${agent.toolUseId} inside agent-${nested.ownerAgentId} transcript` };
        }
      }
      if (!outcome) {
        const mainTs = raw.mainToolUses.get(agent.sessionId)?.get(agent.toolUseId);
        if (mainTs != null) {
          const candidates = candidateTurnsFor(turnsBySession.get(agent.sessionId) ?? [], mainTs);
          if (candidates.length) {
            outcome = { turnId: candidates[0], method: 'toolUseId', via: `tool_use ${agent.toolUseId} in main transcript` };
          }
        }
      }
    }
    // 2. parentAgentId — same session first, then global agentId scan; transitive via recursion.
    if (!outcome && agent.parentAgentId != null) {
      const parent = agentsById.get(`${agent.sessionId}\u0000${agent.parentAgentId}`)
        ?? (agent.parentAgentId !== agent.agentId ? agentsById.get(agent.parentAgentId) : undefined);
      if (parent) {
        const parentTurn = resolveAgent(parent);
        if (parentTurn?.turnId && !parentTurn.turnId.endsWith(UNATTRIBUTED_SUFFIX)) {
          outcome = { turnId: parentTurn.turnId, method: 'parentAgentId', viaAgentId: parent.agentId, via: `parentAgentId ${agent.parentAgentId}` };
        }
      }
    }
    visiting.delete(key);
    if (outcome) resolvedTurnByAgent.set(key, outcome);
    return outcome;
  };

  let tokensResolved = 0;
  let tokensUnresolved = 0;
  const byMethod = new Map();
  const items = gap.map((agent) => {
    const calls = callsByAgent.get(`${agent.sessionId}\u0000${agent.agentId}`) ?? [];
    const tokens = calls.reduce((sum, call) => sum + tokensOf(call), 0);
    const resolution = resolveAgent(agent);
    if (resolution) {
      tokensResolved += tokens;
      byMethod.set(resolution.method, (byMethod.get(resolution.method) ?? 0) + 1);
      return {
        agentId: agent.agentId,
        sessionId: agent.sessionId,
        agentType: agent.agentType,
        depth: agent.depth,
        calls: calls.length,
        tokens,
        meta: { toolUseId: agent.toolUseId, parentAgentId: agent.parentAgentId },
        status: 'resolved',
        method: resolution.method,
        assignedTurnId: resolution.turnId,
        via: resolution.via ?? null,
        candidateTurns: [],
      };
    }
    tokensUnresolved += tokens;
    const candidates = candidateTurnsFor(turnsBySession.get(agent.sessionId) ?? [], agent.firstTs);
    return {
      agentId: agent.agentId,
      sessionId: agent.sessionId,
      agentType: agent.agentType,
      depth: agent.depth,
      calls: calls.length,
      tokens,
      meta: { toolUseId: agent.toolUseId, parentAgentId: agent.parentAgentId },
      status: 'unresolved',
      method: null,
      assignedTurnId: null,
      task: null,
      via: null,
      candidateTurns: candidates,
      reason: agent.toolUseId == null && agent.parentAgentId == null
        ? 'no toolUseId and no parentAgentId in meta; timestamps only'
        : agent.parentAgentId != null
          ? 'parentAgentId target missing or itself unresolvable'
          : 'toolUseId not found in main or nested agent transcripts',
    };
  });
  items.sort((a, b) => a.sessionId.localeCompare(b.sessionId) || String(a.agentId).localeCompare(String(b.agentId)));
  return {
    gap,
    items,
    byMethod: Object.fromEntries([...byMethod.entries()].sort(([a], [b]) => a.localeCompare(b))),
    tokensResolved,
    tokensUnresolved,
  };
}

function proposedInvocationRecord(coverage, total) {
  const record = {};
  for (const [field, counts] of Object.entries(coverage)) {
    const derivable = total === 0 || counts.derivedCount === 0 ? 'UNKNOWN'
      : counts.absentCount === 0 ? 'yes'
        : 'partial';
    record[field] = { derivable, source: FIELD_SOURCES[field] };
  }
  return record;
}

export async function buildResult(root, { snapshotPath = DEFAULT_SNAPSHOT } = {}) {
  const corpus = await loadCorpus(root);
  const raw = await rawPass(root);
  const resolution = resolveGapAgents(corpus, raw);

  let snapshotStats = null;
  if (snapshotPath) {
    try {
      const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
      if (snapshot?.stats && typeof snapshot.stats === 'object') snapshotStats = snapshot.stats;
    } catch {
      snapshotStats = null;
    }
  }
  const snapshotCount = snapshotStats ? (snapshotStats.unattributed ?? null) : null;
  const snapshotNoParent = snapshotStats ? (snapshotStats.noParent ?? null) : null;
  const rawCount = resolution.gap.length;
  // stats.unattributed is incremented at first-attribution time and never decremented when the
  // corpus parentAgentId pass later re-assigns a turnId. Post-hoc reconstruction of that set:
  // turnId now real, but the toolUseId is absent or misses the main-session index (i.e. the
  // agent was counted via !parent). gap + countedThenReattributed === stats.unattributed.
  const countedThenReattributed = corpus.agents.filter((agent) => !agent.turnId.endsWith(UNATTRIBUTED_SUFFIX)
    && (agent.toolUseId == null || raw.mainToolUses.get(agent.sessionId)?.get(agent.toolUseId) == null)).length;
  const differenceExplanation = {
    snapshotCount,
    corpusStatsUnattributedNow: corpus.stats.unattributed,
    rawCount,
    countedThenReattributedByParentAgentIdPass: countedThenReattributed,
    identityCheck: rawCount + countedThenReattributed === corpus.stats.unattributed,
    corpusChangeSinceSnapshot: snapshotCount == null ? null : corpus.stats.unattributed - snapshotCount,
  };

  const notes = [
    '[OBSERVED] Gap set = agents whose loadCorpus turnId still ends in "#unattributed" after the corpus parentAgentId pass; total is the raw count found now, never assumed from the snapshot.',
    '[OBSERVED] Resolution order: meta.toolUseId (main and nested agent transcripts), then parentAgentId (same session, then global agentId scan, transitive), then timestamps.',
    '[OBSERVED] Unresolved agents keep status "unresolved" with candidateTurns listed; assignedTurnId and task stay null — nothing is allocated by guess (FR-010).',
    `[${rawCount === 0 ? 'OBSERVED' : 'UNKNOWN'}] Timestamp-only candidates bracket the agent firstTs with the surrounding user turns and are listed as candidates, never as an assignment.`,
    `[OBSERVED] tokensResolved/tokensUnresolved sum input + cacheRead + cacheWrite + output over the gap agents' calls (corpus call fields, loadCorpus).`,
    `[${snapshotStats ? 'OBSERVED' : 'UNKNOWN'}] ${snapshotStats
      ? `Snapshot stats.unattributed=${snapshotCount}, stats.noParent=${snapshotNoParent}; raw gap count=${rawCount}; matches=${rawCount === snapshotCount}.`
      : `Snapshot not found or unreadable at ${snapshotPath}; snapshotCount stays null (never written as 0).`}`,
    `[${differenceExplanation.identityCheck ? 'OBSERVED' : 'UNKNOWN'}] ${differenceExplanation.identityCheck
      ? `Snapshot-vs-raw difference explained: stats.unattributed (${corpus.stats.unattributed} now) = still-unattributed (${rawCount}) + agents counted at first pass but re-attributed afterwards by the corpus parentAgentId pass, which never decrements the counter (${countedThenReattributed}); corpus change since snapshot: ${differenceExplanation.corpusChangeSinceSnapshot}.`
      : `Identity gap + reattributed (${rawCount} + ${countedThenReattributed}) !== stats.unattributed (${corpus.stats.unattributed}); the difference is not fully explained.`}`,
    `[OBSERVED] fieldCoverage counts per deduped assistant record (streaming chunks sharing a message id collapse to the last chunk, mirroring loadCorpus).`,
    `[OBSERVED] proposedInvocationRecord marks a field derivable=yes when present on every record, partial when mixed, UNKNOWN when never observed; missing data is not written as 0.`,
    '[OBSERVED] Prompt text and descriptions are never emitted; only hashes/ids/counts leave the corpus.',
  ];

  return {
    schema: 'c100-attribution-gap/v1',
    generatedAt: new Date().toISOString(),
    root: path.resolve(root),
    stats: {
      corpusAgentsTotal: corpus.agents.length,
      corpusCallsTotal: corpus.calls.length,
      corpusStatsUnattributed: corpus.stats.unattributed,
      corpusStatsNoParent: corpus.stats.noParent,
      rawFilesScanned: corpus.stats.files,
      coverageRecords: raw.total,
    },
    unattributed: {
      snapshotCount,
      snapshotNoParent,
      rawCount,
      matches: snapshotCount == null ? null : rawCount === snapshotCount,
      differenceExplanation,
      total: rawCount,
      resolved: resolution.items.filter((item) => item.status === 'resolved').length,
      unresolved: resolution.items.filter((item) => item.status === 'unresolved').length,
      byMethod: resolution.byMethod,
      tokensResolved: resolution.tokensResolved,
      tokensUnresolved: resolution.tokensUnresolved,
      items: resolution.items,
    },
    fieldCoverage: Object.fromEntries(Object.entries(raw.coverage).map(([field, counts]) => [
      field,
      { ...counts, total: raw.total, source: FIELD_SOURCES[field] },
    ])),
    proposedInvocationRecord: proposedInvocationRecord(raw.coverage, raw.total),
    notes,
  };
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
  const result = await buildResult(root, { snapshotPath: opts['--snapshot'] ?? DEFAULT_SNAPSHOT });
  const out = path.resolve(opts['--out'] ?? DEFAULT_OUT);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  const { unattributed } = result;
  process.stdout.write(`unattributed: raw=${unattributed.rawCount} snapshot=${unattributed.snapshotCount ?? 'unknown'} resolved=${unattributed.resolved} unresolved=${unattributed.unresolved}\n`);
  process.stdout.write(`byMethod: ${JSON.stringify(unattributed.byMethod)}\n`);
  process.stdout.write(`fieldCoverage: ${Object.keys(result.fieldCoverage).length} fields over ${result.stats.coverageRecords} records -> ${out}\n`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
