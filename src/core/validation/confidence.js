const HEDGING_WORDS = [
  'maybe',
  'might',
  'i think',
  'probably',
  'possibly',
  'could be',
  'perhaps',
  'có thể',
  'chắc là',
  'hình như',
];

const VERIFICATION_WORDS = [
  'verified',
  'tested',
  'passes',
  'passed',
  'checked',
  'confirmed',
  'validated',
  'đã test',
  'đã kiểm tra',
];

function normalize(text) {
  return String(text ?? '').toLowerCase();
}

function buildResult(score, factors) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const level = clamped >= 80 ? 'high' : clamped >= 50 ? 'medium' : 'low';
  const action = clamped >= 80 ? 'respond' : clamped >= 50 ? 'warn' : 'clarify';

  return {
    score: clamped,
    level,
    factors,
    action,
  };
}

export function scoreConfidence(output, taskType, context = '') {
  const normalizedOutput = normalize(output);
  const normalizedContext = normalize(context);
  const factors = [];
  let score = 50;

  if (normalizedContext.trim().length >= 24) {
    score += 15;
    factors.push({ name: 'context_availability', impact: 'positive', reason: 'Enough task context is available.' });
  } else {
    score -= 20;
    factors.push({ name: 'context_availability', impact: 'negative', reason: 'Very little context is available.' });
  }

  if (normalizedOutput.length >= 60 && !HEDGING_WORDS.some((word) => normalizedOutput.includes(word))) {
    score += 15;
    factors.push({ name: 'task_clarity', impact: 'positive', reason: 'Output is specific and direct.' });
  } else if (normalizedOutput.length < 30) {
    score -= 10;
    factors.push({ name: 'task_clarity', impact: 'negative', reason: 'Output is too short to inspire confidence.' });
  }

  const hedges = HEDGING_WORDS.filter((word) => normalizedOutput.includes(word));
  if (hedges.length > 0) {
    score -= 30;
    factors.push({ name: 'model_certainty', impact: 'negative', reason: `Hedging language detected: ${hedges.join(', ')}.` });
  } else {
    score += 10;
    factors.push({ name: 'model_certainty', impact: 'positive', reason: 'Language is direct rather than hedged.' });
  }

  const verificationHits = VERIFICATION_WORDS.filter((word) => normalizedOutput.includes(word));
  if (verificationHits.length > 0) {
    score += 20;
    factors.push({ name: 'verification', impact: 'positive', reason: `Verification signals found: ${verificationHits.join(', ')}.` });
  } else if (taskType === 'coding' || taskType === 'debug' || taskType === 'debug_hard') {
    score -= 10;
    factors.push({ name: 'verification', impact: 'negative', reason: 'No verification evidence was provided for a technical task.' });
  }

  if (/\b(previous|existing|again|recall|memory)\b/.test(normalizedContext)) {
    score += 5;
    factors.push({ name: 'prior_knowledge', impact: 'positive', reason: 'Context suggests continuity with prior knowledge.' });
  }

  return buildResult(score, factors);
}
