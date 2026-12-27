const DEFAULT_CONFIG = {
  archiveAfterDays: 30,
  maxSessionsKept: 20,
  maxPatternCandidates: 50,
  conflictResolution: 'latest_wins',
  redactPatterns: [
    /\bsk-[a-z0-9_-]+/gi,
    /api[_-]?key\s*[:=]\s*[^\s,;]+/gi,
    /password\s*[:=]\s*[^\s,;]+/gi,
  ],
};

const CATEGORY_KEYWORDS = {
  database: ['postgresql', 'mysql', 'sqlite', 'mariadb', 'mongodb', 'redis'],
  api_style: ['rest', 'graphql', 'grpc'],
  auth: ['jwt', 'session', 'oauth', 'saml', 'apikey', 'api key'],
  backend_framework: ['express', 'fastify', 'nestjs', 'koa', 'hono'],
  frontend_framework: ['react', 'vue', 'svelte', 'angular'],
};

function clone(value) {
  if (value === undefined || value === null) {
    return {};
  }

  return JSON.parse(JSON.stringify(value));
}

function normalize(text) {
  return String(text ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function uniqueStrings(values) {
  return [...new Set((values ?? []).filter(Boolean))];
}

function redactString(text, patterns) {
  let result = String(text ?? '');
  for (const pattern of patterns) {
    result = result.replace(pattern, '[REDACTED]');
  }
  return result;
}

function redactValue(value, patterns) {
  if (typeof value === 'string') {
    return redactString(value, patterns);
  }

  if (Array.isArray(value)) {
    return value.map((entry) => redactValue(entry, patterns));
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, redactValue(entry, patterns)]),
    );
  }

  return value;
}

function inferDecisionCategory(decisionText) {
  const normalized = normalize(decisionText);
  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    if (keywords.some((keyword) => ` ${normalized} `.includes(` ${keyword} `))) {
      return category;
    }
  }

  return null;
}

export function detectConflict(newDecision, existingDecisions = []) {
  const newCategory = inferDecisionCategory(newDecision?.what);
  if (!newCategory) {
    return null;
  }

  const normalizedNewWhat = normalize(newDecision?.what);
  return existingDecisions.find((decision) => {
    if (!decision || decision.id === newDecision?.id) {
      return false;
    }

    const existingCategory = inferDecisionCategory(decision.what);
    if (existingCategory !== newCategory) {
      return false;
    }

    return normalize(decision.what) !== normalizedNewWhat;
  }) ?? null;
}

function resolveDecisionConflicts(projectMemory, conflictResolution) {
  const decisions = [...(projectMemory.decisions ?? [])].sort((left, right) => (left.when ?? 0) - (right.when ?? 0));
  const conflicts = [];

  for (let index = 0; index < decisions.length; index += 1) {
    const current = decisions[index];
    const prior = decisions.slice(0, index).filter((decision) => !decision.supersededBy);
    const conflict = detectConflict(current, prior);
    if (!conflict) {
      continue;
    }

    conflicts.push({ oldDecisionId: conflict.id, newDecisionId: current.id });
    if (conflictResolution === 'latest_wins') {
      conflict.supersededBy = current.id;
    }
  }

  projectMemory.decisions = decisions;
  return conflicts;
}

function archiveSessions(projectMemory, config) {
  const now = config.now ?? Date.now();
  const maxAgeMs = config.archiveAfterDays * 24 * 60 * 60 * 1000;
  const sessions = [...(projectMemory.sessions ?? [])].sort((left, right) => (right.endedAt ?? 0) - (left.endedAt ?? 0));

  const retained = [];
  const archived = [];

  for (const session of sessions) {
    const sessionEndedAt = session.endedAt ?? session.startedAt ?? 0;
    const isExpired = sessionEndedAt > 0 ? (now - sessionEndedAt) > maxAgeMs : false;
    const overLimit = retained.length >= config.maxSessionsKept;

    if (isExpired || overLimit) {
      archived.push(session);
    } else {
      retained.push(session);
    }
  }

  projectMemory.sessions = retained;
  return archived;
}

function normalizeConfig(config = {}) {
  const mergedConfig = { ...DEFAULT_CONFIG, ...config };
  return {
    ...mergedConfig,
    archiveAfterDays: Number.isFinite(mergedConfig.archiveAfterDays) && mergedConfig.archiveAfterDays > 0
      ? mergedConfig.archiveAfterDays
      : DEFAULT_CONFIG.archiveAfterDays,
    maxSessionsKept: Number.isInteger(mergedConfig.maxSessionsKept) && mergedConfig.maxSessionsKept > 0
      ? mergedConfig.maxSessionsKept
      : DEFAULT_CONFIG.maxSessionsKept,
    maxPatternCandidates: Number.isInteger(mergedConfig.maxPatternCandidates) && mergedConfig.maxPatternCandidates > 0
      ? mergedConfig.maxPatternCandidates
      : DEFAULT_CONFIG.maxPatternCandidates,
    redactPatterns: Array.isArray(mergedConfig.redactPatterns)
      ? mergedConfig.redactPatterns
      : DEFAULT_CONFIG.redactPatterns,
  };
}

// W3-F6: patternCandidates grew without bound — resolved entries were never
// evicted. Resolved entries older than archiveAfterDays drop first; the
// surviving list is then capped at maxPatternCandidates, evicting oldest
// detectedAt first and preferring to evict resolved over still-pending
// (a pending entry is an open decision; resolved ones are history).
const PATTERN_CANDIDATE_RESOLVED = new Set(['approved', 'rejected']);

function candidateDetectedAt(entry) {
  const detectedAt = Number(entry?.detectedAt ?? 0);
  return Number.isFinite(detectedAt) ? detectedAt : 0;
}

function prunePatternCandidates(projectMemory, config) {
  const candidates = Array.isArray(projectMemory.patternCandidates)
    ? projectMemory.patternCandidates
    : [];
  if (candidates.length === 0) return;

  const now = config.now ?? Date.now();
  const maxAgeMs = config.archiveAfterDays * 24 * 60 * 60 * 1000;
  const cap = config.maxPatternCandidates;

  // Age eviction: only resolved candidates — pending ones never expire unseen.
  const fresh = candidates.filter((entry) => {
    if (!PATTERN_CANDIDATE_RESOLVED.has(entry?.status)) return true;
    const detectedAt = candidateDetectedAt(entry);
    return detectedAt <= 0 || now - detectedAt <= maxAgeMs;
  });
  if (fresh.length <= cap) {
    projectMemory.patternCandidates = fresh;
    return;
  }

  // Cap eviction: oldest resolved first, then oldest pending — the newest
  // cap-sized survivors keep their original relative order.
  const isResolved = (entry) => PATTERN_CANDIDATE_RESOLVED.has(entry?.status);
  const resolved = fresh.filter(isResolved).sort((a, b) => candidateDetectedAt(a) - candidateDetectedAt(b));
  const pending = fresh.filter((entry) => !isResolved(entry)).sort((a, b) => candidateDetectedAt(a) - candidateDetectedAt(b));
  const dropCount = fresh.length - cap;
  const dropped = new Set([
    ...resolved.slice(0, dropCount),
    ...pending.slice(0, Math.max(0, dropCount - resolved.length)),
  ]);
  projectMemory.patternCandidates = fresh.filter((entry) => !dropped.has(entry));
}

export function runHygiene(projectMemory, config = {}) {
  const mergedConfig = normalizeConfig(config);
  const nextMemory = redactValue(clone(projectMemory), mergedConfig.redactPatterns);

  nextMemory.conventions = uniqueStrings(nextMemory.conventions);
  nextMemory.techStack = uniqueStrings(nextMemory.techStack);
  nextMemory.activeRules = uniqueStrings(nextMemory.activeRules);
  prunePatternCandidates(nextMemory, mergedConfig);
  const conflicts = resolveDecisionConflicts(nextMemory, mergedConfig.conflictResolution);
  const archivedSessions = archiveSessions(nextMemory, mergedConfig);

  return {
    projectMemory: nextMemory,
    archivedSessions,
    conflicts,
  };
}
