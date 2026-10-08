const HEAVY_INPUT_SIDE_MIN = 250_000;
const HEAVY_OUTPUT_MAX = 2_000;
const MIN_HEAVY_CALLS_FOR_VERDICT = 10;
const TOP_LIMIT = 20;

const isFiniteNumber = Number.isFinite;
const inputSide = (call) => (isFiniteNumber(call.input) ? call.input : 0)
  + (isFiniteNumber(call.cacheRead) ? call.cacheRead : 0)
  + (isFiniteNumber(call.cacheWrite) ? call.cacheWrite : 0);
const ratio = (numerator, denominator) => denominator > 0 ? numerator / denominator : null;
const agentType = (agent) => agent.agentType ?? 'unknown';
const sortText = (a, b) => String(a) < String(b) ? -1 : (String(a) > String(b) ? 1 : 0);

function getAgents(corpus) {
  return Array.isArray(corpus?.agents) ? corpus.agents.filter((agent) => agent && typeof agent === 'object') : [];
}

function getCalls(corpus) {
  return Array.isArray(corpus?.calls) ? corpus.calls.filter((call) => call && typeof call === 'object') : [];
}

function collectSegments(agents) {
  const byHash = new Map();
  for (const agent of agents) {
    if (!Array.isArray(agent.segments)) continue;
    for (const segment of agent.segments) {
      if (!segment || typeof segment !== 'object' || segment.h == null
        || !isFiniteNumber(segment.t) || segment.t < 0) continue;
      if (!byHash.has(segment.h)) byHash.set(segment.h, []);
      byHash.get(segment.h).push({
        h: segment.h,
        t: segment.t,
        turnId: agent.turnId,
        agentId: agent.agentId,
        agentType: agentType(agent),
      });
    }
  }
  return byHash;
}

function repeatedOccurrences(occurrences) {
  // A segment can occur more than once inside an agent prompt. Repetition is
  // measured between agents, so retain that agent's first occurrence only.
  const firstByAgent = new Map();
  for (const occurrence of occurrences) {
    if (occurrence.agentId == null || firstByAgent.has(occurrence.agentId)) continue;
    firstByAgent.set(occurrence.agentId, occurrence);
  }
  const distinctAgents = [...firstByAgent.values()];
  if (distinctAgents.length < 2) return null;
  return distinctAgents;
}

function duplicateBreakdown(occurrences) {
  const agents = repeatedOccurrences(occurrences);
  if (!agents) return null;

  let withinTokens = 0;
  let crossTokens = 0;
  const first = agents[0];
  for (const occurrence of agents.slice(1)) {
    if (occurrence.turnId === first.turnId) withinTokens += occurrence.t;
    else crossTokens += occurrence.t;
  }
  return {
    withinTokens,
    crossTokens,
    count: agents.length,
    displayTokens: first.t,
    duplicateTokens: withinTokens + crossTokens,
  };
}

function computeAmplification(corpus, agents, calls) {
  const agentsById = new Map(agents.filter((agent) => agent.agentId != null)
    .map((agent) => [agent.agentId, agent]));
  const inputByType = new Map();
  for (const call of calls) {
    const agent = agentsById.get(call.agentId);
    if (!agent || call.zero || (call.depth ?? agent.depth ?? 1) <= 0) continue;
    const type = agentType(agent);
    inputByType.set(type, (inputByType.get(type) ?? 0) + inputSide(call));
  }

  const promptsByType = new Map();
  for (const agent of agents) {
    if (agent.agentId == null || (agent.depth ?? 1) <= 0
      || !isFiniteNumber(agent.promptTokensEst) || agent.promptTokensEst < 0) continue;
    const type = agentType(agent);
    promptsByType.set(type, (promptsByType.get(type) ?? 0) + agent.promptTokensEst);
  }

  const inputTotal = [...inputByType.values()].reduce((sum, value) => sum + value, 0);
  const promptTotal = [...promptsByType.values()].reduce((sum, value) => sum + value, 0);
  const types = [...new Set([...inputByType.keys(), ...promptsByType.keys()])].sort(sortText);
  return {
    overall: promptTotal === 0 ? null : inputTotal / promptTotal,
    byType: Object.fromEntries(types.map((type) => [
      type,
      (promptsByType.get(type) ?? 0) === 0 ? null : (inputByType.get(type) ?? 0) / promptsByType.get(type),
    ])),
  };
}

function summarizeSegments(byHash) {
  let totalTokens = 0;
  let duplicateTokens = 0;
  let withinTokens = 0;
  let crossTokens = 0;
  const repeated = [];

  for (const [hash, occurrences] of byHash) {
    totalTokens += occurrences.reduce((sum, item) => sum + item.t, 0);
    const breakdown = duplicateBreakdown(occurrences);
    if (!breakdown) continue;
    duplicateTokens += breakdown.duplicateTokens;
    withinTokens += breakdown.withinTokens;
    crossTokens += breakdown.crossTokens;
    repeated.push({
      h: hash,
      t: breakdown.displayTokens,
      count: breakdown.count,
      agentTypes: [...new Set(occurrences.filter((item) => item.agentId != null)
        .map((item) => item.agentType))].sort(sortText),
      duplicateTokens: breakdown.duplicateTokens,
    });
  }

  repeated.sort((a, b) => b.duplicateTokens - a.duplicateTokens || sortText(a.h, b.h));
  return {
    totalTokens,
    duplicateTokens,
    withinTokens,
    crossTokens,
    topRepeatedSegments: repeated.slice(0, TOP_LIMIT).map(({ duplicateTokens: _tokens, ...segment }) => segment),
  };
}

function computeReplayHypothesis(calls, agents, byHash) {
  const agentsById = new Map(agents.filter((agent) => agent.agentId != null)
    .map((agent) => [agent.agentId, agent]));
  const heavyCalls = calls.filter((call) => {
    const agent = agentsById.get(call.agentId);
    if (!agent || call.zero || (call.depth ?? agent.depth ?? 1) <= 0) return false;
    return inputSide(call) >= HEAVY_INPUT_SIDE_MIN
      && isFiniteNumber(call.output) && call.output <= HEAVY_OUTPUT_MAX;
  });
  const heavyTurns = new Set(heavyCalls.map((call) => call.turnId).filter((turnId) => turnId != null));
  const sharedHeavyTurns = new Set();

  for (const occurrences of byHash.values()) {
    const agentIdsByTurn = new Map();
    for (const occurrence of repeatedOccurrences(occurrences) ?? []) {
      if (occurrence.turnId == null || !heavyTurns.has(occurrence.turnId)) continue;
      if (!agentIdsByTurn.has(occurrence.turnId)) agentIdsByTurn.set(occurrence.turnId, new Set());
      agentIdsByTurn.get(occurrence.turnId).add(occurrence.agentId);
    }
    for (const [turnId, ids] of agentIdsByTurn) if (ids.size >= 2) sharedHeavyTurns.add(turnId);
  }

  return {
    verdict: heavyCalls.length < MIN_HEAVY_CALLS_FOR_VERDICT
      ? 'inconclusive'
      : (sharedHeavyTurns.size > 0 ? 'supported' : 'not_supported'),
    heavyCalls: heavyCalls.length,
    heavyTurns: heavyTurns.size,
    sharedHeavyTurns: sharedHeavyTurns.size,
    share: ratio(sharedHeavyTurns.size, heavyTurns.size),
  };
}

export function computeDuplicates(corpus) {
  const agents = getAgents(corpus);
  const calls = getCalls(corpus);
  const byHash = collectSegments(agents);
  const segments = summarizeSegments(byHash);
  const amplification = computeAmplification(corpus, agents, calls);

  return {
    amplification: amplification.overall,
    amplificationByType: amplification.byType,
    duplicateRatio: ratio(segments.duplicateTokens, segments.totalTokens),
    withinTurn: {
      tokens: segments.withinTokens,
      ratio: ratio(segments.withinTokens, segments.totalTokens),
    },
    crossTurn: {
      tokens: segments.crossTokens,
      ratio: ratio(segments.crossTokens, segments.totalTokens),
    },
    topRepeatedSegments: segments.topRepeatedSegments,
    replayHypothesis: computeReplayHypothesis(calls, agents, byHash),
  };
}
