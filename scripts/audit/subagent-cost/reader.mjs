import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { createHash } from 'node:crypto';
import { classifyCacheRead, classifyCacheWrite, cacheMetadataStatus, extractIdentity } from './usage-fields.mjs';

const sha1 = (value) => createHash('sha1').update(value).digest('hex').slice(0, 12);
const timestampMs = (value) => {
  const result = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(result) ? result : null;
};
const estimateTokens = (text) => (text ? Math.ceil(text.length / 4) : 0);
const contentText = (content) => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text).join('\n');
};

async function readJsonl(file, stats, consume) {
  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      stats.lines += 1;
      if (!line.trim()) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        stats.malformed += 1;
        continue;
      }
      consume(record);
    }
  } finally {
    lines.close();
    stream.destroy();
  }
}

function transcriptFiles(root) {
  const files = [];
  const rootEntries = fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of rootEntries) {
    const entryPath = path.join(root, entry.name);
    if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      files.push({ file: entryPath, sessionId: entry.name.slice(0, -'.jsonl'.length), isAgent: false });
    }
  }
  for (const entry of rootEntries) {
    if (!entry.isDirectory()) continue;
    const sessionDir = path.join(root, entry.name);
    const subagentsDir = path.join(sessionDir, 'subagents');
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
        metaFile: path.join(subagentsDir, `${stem}.meta.json`),
        sessionId: entry.name,
        agentId: stem.replace(/^agent-/, ''),
        isAgent: true,
      });
    }
  }
  return files;
}

async function readMeta(file) {
  try {
    const value = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function makeCall(record, sessionId, agentId, agentType, depth, ts, priorTs, meta = null) {
  const message = record.message ?? {};
  const usage = message.usage ?? {};
  const input = Number(usage.input_tokens) || 0;
  const readMetric = classifyCacheRead(usage);
  const writeMetric = classifyCacheWrite(usage);
  const cacheRead = readMetric.value;
  const cacheWrite = writeMetric.value;
  const identity = extractIdentity(record, meta);
  const output = Number(usage.output_tokens) || 0;
  const key = message.id ?? record.requestId ?? record.uuid;
  return {
    id: key == null ? null : String(key),
    sessionId,
    turnId: null,
    agentId: agentId ?? null,
    agentType: agentType ?? null,
    model: message.model ?? record.model ?? null,
    ts,
    latencyMs: ts != null && priorTs != null && ts >= priorTs ? ts - priorTs : null,
    input,
    cacheRead,
    cacheWrite,
    cacheReadStatus: readMetric.status,
    cacheWriteStatus: writeMetric.status,
    cacheMetadataStatus: cacheMetadataStatus(readMetric, writeMetric),
    providerId: identity.providerId,
    gatewayId: identity.gatewayId,
    taskId: identity.taskId,
    spawnPrefixHash: identity.spawnPrefixHash,
    output,
    zero: input === 0 && cacheRead === 0 && cacheWrite === 0 && output === 0,
    depth,
    _dedupeKey: key == null ? null : String(key),
  };
}

function hashFinalReferences(finalText, parentText) {
  if (!finalText || !parentText) return null;
  const words = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const finalWords = words(finalText);
  const parentWords = words(parentText);
  if (finalWords.length < 5 || parentWords.length < 5) return null;
  const grams = new Set();
  for (let i = 0; i <= parentWords.length - 5; i += 1) {
    grams.add(sha1(parentWords.slice(i, i + 5).join(' ')));
  }
  let matches = 0;
  let total = 0;
  for (let i = 0; i <= finalWords.length - 5; i += 1) {
    total += 1;
    if (grams.has(sha1(finalWords.slice(i, i + 5).join(' ')))) matches += 1;
  }
  return total ? matches / total : null;
}

export async function loadCorpus(root, { since = null, until = null } = {}) {
  let rootStat;
  try {
    rootStat = fs.statSync(root);
  } catch {
    throw new Error(`root not found: ${root}`);
  }
  if (!rootStat.isDirectory()) throw new Error(`root not found: ${root}`);

  const stats = {
    files: 0, lines: 0, malformed: 0, zeroUsage: 0, dupIds: 0,
    missingMeta: 0, noParent: 0, unattributed: 0,
  };
  const files = transcriptFiles(root);
  const mainFilesBySession = new Map();
  const agentFiles = [];
  const promptRecordsBySession = new Map();
  const toolUsesBySession = new Map();
  const calls = [];
  const agents = [];
  const turns = [];
  const sinceMs = since == null ? null : timestampMs(since);
  const untilMs = until == null ? null : timestampMs(until);

  for (const fileInfo of files) {
    stats.files += 1;
    const meta = fileInfo.isAgent ? await readMeta(fileInfo.metaFile) : null;
    if (fileInfo.isAgent && !meta) stats.missingMeta += 1;
    const agentType = fileInfo.isAgent ? (meta?.agentType ?? null) : null;
    const depth = fileInfo.isAgent
      ? (Number.isFinite(meta?.spawnDepth) ? meta.spawnDepth : 1)
      : 0;
    const deduped = new Map();
    const userRecords = [];
    let previousTs = null;
    let finalAssistantText = null;

    await readJsonl(fileInfo.file, stats, (record) => {
      const ts = timestampMs(record.timestamp);
      if (!fileInfo.isAgent && record.type === 'user' && !record.isSidechain) {
        const body = contentText(record.message?.content ?? record.content);
        if (body.trim()) userRecords.push({ ts, body });
      }
      if (record.type !== 'assistant') return;

      const call = makeCall(
        record,
        fileInfo.sessionId,
        fileInfo.isAgent ? fileInfo.agentId : null,
        fileInfo.isAgent ? (agentType ?? record.attributionAgent ?? 'unknown') : null,
        depth,
        ts,
        previousTs,
        meta,
      );
      previousTs = ts;
      const key = call._dedupeKey ?? `line:${stats.lines}`;
      if (deduped.has(key) && call._dedupeKey != null) stats.dupIds += 1;
      deduped.set(key, { call, record });

      if (fileInfo.isAgent) {
        const text = contentText(record.message?.content);
        if (text) finalAssistantText = text;
      } else {
        for (const part of record.message?.content ?? []) {
          if (part?.type !== 'tool_use' || typeof part.id !== 'string') continue;
          if (!toolUsesBySession.has(fileInfo.sessionId)) toolUsesBySession.set(fileInfo.sessionId, new Map());
          toolUsesBySession.get(fileInfo.sessionId).set(part.id, { ts, record, tool: part });
        }
      }
    });

    const records = [...deduped.values()];
    if (fileInfo.isAgent) {
      agentFiles.push({ fileInfo, meta, agentType, depth, records, finalAssistantText });
    } else {
      mainFilesBySession.set(fileInfo.sessionId, records);
      promptRecordsBySession.set(fileInfo.sessionId, userRecords);
    }
  }

  const turnsBySession = new Map();
  for (const [sessionId, prompts] of promptRecordsBySession) {
    prompts.sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
    const sessionTurns = prompts.map((prompt, index) => ({
      turnId: `${sessionId}#${index + 1}`,
      sessionId,
      ts: prompt.ts,
      promptHash: sha1(prompt.body),
      promptTokensEst: estimateTokens(prompt.body),
    }));
    turnsBySession.set(sessionId, sessionTurns);
    turns.push(...sessionTurns);
  }

  function turnForTime(sessionId, ts) {
    const sessionTurns = turnsBySession.get(sessionId) ?? [];
    let selected = null;
    for (const turn of sessionTurns) {
      if (ts == null || turn.ts == null || turn.ts <= ts) selected = turn;
      else break;
    }
    return selected;
  }

  const parentTextBySessionTurn = new Map();
  for (const [sessionId, records] of mainFilesBySession) {
    let latestTurn = null;
    const assistantTextsByTurn = new Map();
    for (const { call, record } of records) {
      const turn = turnForTime(sessionId, call.ts);
      if (turn) latestTurn = turn;
      call.turnId = latestTurn?.turnId ?? `${sessionId}#unattributed`;
      if (record.message?.content) {
        const text = contentText(record.message.content);
        if (text) assistantTextsByTurn.set(call.turnId, text);
      }
      calls.push(call);
    }
    for (const [turnId, text] of assistantTextsByTurn) {
      parentTextBySessionTurn.set(`${sessionId}\u0000${turnId}`, text);
    }
  }

  agentFiles.sort((a, b) => {
    const aTs = a.records[0]?.call.ts ?? 0;
    const bTs = b.records[0]?.call.ts ?? 0;
    return aTs - bTs || a.fileInfo.agentId.localeCompare(b.fileInfo.agentId);
  });
  const agentsById = new Map();
  for (const { fileInfo, meta, agentType, depth, records, finalAssistantText } of agentFiles) {
    const toolUseId = meta?.toolUseId ?? null;
    const parent = toolUseId == null ? null : toolUsesBySession.get(fileInfo.sessionId)?.get(toolUseId) ?? null;
    if (!parent) stats.noParent += 1;
    const turn = parent ? turnForTime(fileInfo.sessionId, parent.ts) : null;
    const turnId = turn?.turnId ?? `${fileInfo.sessionId}#unattributed`;
    if (!turn) stats.unattributed += 1;

    const delegatedPrompt = typeof parent?.tool?.input?.prompt === 'string' ? parent.tool.input.prompt : '';
    const description = typeof meta?.description === 'string' ? meta.description : '';
    const segments = delegatedPrompt.split(/\n\s*\n/)
      .map((segment) => segment.trim())
      .filter((segment) => segment.length >= 200)
      .map((segment) => ({ h: sha1(segment), t: estimateTokens(segment) }));
    const firstTs = records.reduce((value, item) => item.call.ts == null ? value : value == null ? item.call.ts : Math.min(value, item.call.ts), null);
    const lastTs = records.reduce((value, item) => item.call.ts == null ? value : value == null ? item.call.ts : Math.max(value, item.call.ts), null);
    const parentText = parentTextBySessionTurn.get(`${fileInfo.sessionId}\u0000${turnId}`) ?? '';
    const agent = {
      agentId: fileInfo.agentId,
      sessionId: fileInfo.sessionId,
      turnId,
      agentType: agentType ?? records.find((item) => item.record.attributionAgent)?.record.attributionAgent ?? 'unknown',
      descriptionHash: description ? sha1(description) : null,
      toolUseId,
      depth,
      parentAgentId: meta?.parentAgentId ?? null,
      metaModel: meta?.model ?? null,
      hasMeta: Boolean(meta),
      promptHash: delegatedPrompt ? sha1(delegatedPrompt) : null,
      promptTokensEst: delegatedPrompt ? estimateTokens(delegatedPrompt) : null,
      segments,
      finalTokensEst: finalAssistantText ? estimateTokens(finalAssistantText) : null,
      finalRefRatio: hashFinalReferences(finalAssistantText, parentText),
      firstTs,
      lastTs,
    };
    agents.push(agent);
    agentsById.set(`${fileInfo.sessionId}\u0000${fileInfo.agentId}`, agent);
    for (const { call } of records) {
      call.turnId = turnId;
      calls.push(call);
    }
  }

  // Resolve explicit parent-agent links when the parent transcript is present; retain null for unknown links.
  for (const agent of agents) {
    if (agent.parentAgentId != null) {
      const parent = agentsById.get(`${agent.sessionId}\u0000${agent.parentAgentId}`);
      if (parent && agent.turnId.endsWith('#unattributed')) agent.turnId = parent.turnId;
    }
  }

  stats.zeroUsage = calls.reduce((count, call) => count + (call.zero ? 1 : 0), 0);
  const filteredCalls = calls.filter((call) =>
    (sinceMs == null || (call.ts != null && call.ts >= sinceMs)) &&
    (untilMs == null || (call.ts != null && call.ts <= untilMs)));
  for (const call of filteredCalls) {
    delete call._dedupeKey;
  }
  return { calls: filteredCalls, turns, agents, stats };
}
