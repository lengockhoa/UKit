const HIGH_COMPLEXITY_KEYWORDS = [
  'architecture',
  'architect',
  'design',
  'trade-off',
  'tradeoff',
  'security',
  'compare',
  'why',
  'reasoning',
  'scalable',
  'system design',
];

const LOW_COMPLEXITY_KEYWORDS = [
  'rename',
  'add field',
  'change text',
  'format',
  'typo',
  'update label',
  'refactor name',
];

const REVIEW_KEYWORDS = ['review', 'code review', 'audit'];
const DEBUG_KEYWORDS = ['debug', 'bug', 'stack trace', 'error', 'crash', 'retry', 'failed attempt', 'failure'];
const CODING_HINTS = ['src/', 'package.json', 'function', 'class', 'implement', 'file', '.js', '.ts', '.tsx', '.jsx', '```'];

function normalize(text) {
  return String(text ?? '').toLowerCase();
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeyword(text, keyword) {
  if (keyword.startsWith('.')) {
    return new RegExp(`(?:^|[\\s/\\\\])[^\\s/\\\\]+${escapeRegExp(keyword)}(?:$|[\\s)\\],.;:])`).test(text);
  }

  if (keyword.includes(' ')) {
    return new RegExp(`\\b${keyword.split(/\\s+/).map(escapeRegExp).join('\\\\s+')}\\b`).test(text);
  }

  return new RegExp(`\\b${escapeRegExp(keyword)}\\b`).test(text);
}

function countFileHints(text) {
  const explicitCount = Number.parseInt(normalize(text).match(/\b(\d+)\s+files?\b/)?.[1] ?? '0', 10);
  const pathMatches = normalize(text).match(/\b[\w./-]+\.(?:js|ts|tsx|jsx|json|md|yaml|yml)\b/g) ?? [];
  return Math.max(explicitCount, new Set(pathMatches).size);
}

export function detectComplexity(message, context = '') {
  const combined = normalize(`${message}\n${context}`);
  const wordCount = combined.split(/\s+/).filter(Boolean).length;
  const fileHints = countFileHints(combined);
  const hasRetryPattern = /\b(retry|failed|failure|attempt)\b/.test(combined);
  const highSignals = HIGH_COMPLEXITY_KEYWORDS.filter((keyword) => matchesKeyword(combined, keyword)).length;
  const lowSignals = LOW_COMPLEXITY_KEYWORDS.filter((keyword) => matchesKeyword(combined, keyword)).length;

  if (highSignals > 0 || fileHints > 5 || (hasRetryPattern && /\b(debug|error|crash|stack trace)\b/.test(combined))) {
    return 'high';
  }

  if (lowSignals > 0 || (fileHints <= 1 && wordCount <= 24 && !hasRetryPattern)) {
    return 'low';
  }

  return 'medium';
}

function detectTaskType(message, context = '', complexity = 'medium') {
  const combined = normalize(`${message}\n${context}`);

  if (DEBUG_KEYWORDS.some((keyword) => matchesKeyword(combined, keyword)) && complexity === 'high') {
    return 'debug_hard';
  }

  if (HIGH_COMPLEXITY_KEYWORDS.some((keyword) => matchesKeyword(combined, keyword))) {
    return 'reasoning';
  }

  if (REVIEW_KEYWORDS.some((keyword) => matchesKeyword(combined, keyword))) {
    return 'review';
  }

  if (CODING_HINTS.some((keyword) => matchesKeyword(combined, keyword))) {
    return 'coding';
  }

  return 'simple_chat';
}

function recommendTier(type, complexity) {
  if (type === 'simple_chat' && complexity === 'low') {
    return 'fast';
  }

  if (type === 'reasoning') {
    return 'powerful';
  }

  if (type === 'debug_hard' && complexity === 'high') {
    return 'powerful';
  }

  if (type === 'review') {
    return complexity === 'high' ? 'powerful' : 'balanced';
  }

  if (type === 'coding') {
    return complexity === 'high' ? 'powerful' : 'balanced';
  }

  return complexity === 'low' ? 'fast' : 'balanced';
}

function buildReason(type, complexity) {
  if (type === 'simple_chat') {
    return 'Short conversational request without strong coding or reasoning signals.';
  }

  if (type === 'debug_hard') {
    return 'Debugging request includes repeated failures or stack-trace style signals.';
  }

  if (type === 'reasoning') {
    return 'Request asks for architecture, comparison, trade-offs, or deeper analysis.';
  }

  if (type === 'review') {
    return complexity === 'high'
      ? 'Review request touches higher-risk or cross-cutting areas.'
      : 'Review request is scoped enough for the balanced tier.';
  }

  if (type === 'coding') {
    return complexity === 'high'
      ? 'Implementation spans multiple modules or difficult trade-offs.'
      : 'Normal implementation work is best handled by the balanced tier.';
  }

  return 'Fallback routing decision.';
}

export function classifyTask(userMessage, context = '') {
  const complexity = detectComplexity(userMessage, context);
  const type = detectTaskType(userMessage, context, complexity);
  const recommendedTier = recommendTier(type, complexity);

  return {
    type,
    complexity,
    recommendedTier,
    reason: buildReason(type, complexity),
  };
}

export function selectModel(classification, config) {
  const tier = classification?.recommendedTier ?? 'balanced';
  if (config?.[tier]) {
    return config[tier];
  }

  if (tier === 'powerful' && config?.advisorModel) {
    return config.advisorModel;
  }

  if (tier === 'balanced' && config?.defaultModel) {
    return config.defaultModel;
  }

  if (tier === 'fast' && config?.fast) {
    return config.fast;
  }

  return config?.defaultModel ?? config?.balanced ?? config?.fast ?? config?.powerful ?? null;
}
