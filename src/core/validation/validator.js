const REQUIREMENT_PREFIX = /^\s*(?:[-*•]|\d+[.)])\s+/;
const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'with', 'in', 'on', 'is', 'are',
  'be', 'this', 'that', 'it', 'as', 'by', 'run', 'add', 'use', 'please', 'giúp', 'hãy',
  'và', 'là', 'cho', 'cần', 'một', 'những',
]);

function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/```[\w-]*\n?/g, ' ')
    .replace(/```/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function unwrapCodeFence(output) {
  const match = String(output ?? '').match(/```(?:[\w-]+)?\n([\s\S]*?)```/);
  return match ? match[1].trim() : String(output ?? '').trim();
}

function tokenize(text) {
  return normalize(text)
    .split(/\s+/)
    .filter((token) => token && !STOPWORDS.has(token) && token.length > 1);
}

function parseRequirements(spec) {
  if (!spec) {
    return [];
  }

  if (Array.isArray(spec?.requirements)) {
    return spec.requirements.filter(Boolean);
  }

  if (typeof spec === 'string') {
    const lines = spec.split('\n').map((line) => line.trim()).filter(Boolean);
    const bulletLines = lines.filter((line) => REQUIREMENT_PREFIX.test(line));
    if (bulletLines.length > 0) {
      return bulletLines.map((line) => line.replace(REQUIREMENT_PREFIX, '').trim());
    }

    return lines.length > 0 ? [lines.join(' ')] : [];
  }

  return [];
}

function requirementCovered(requirement, output) {
  const outputTokens = new Set(tokenize(output));
  const requirementTokens = tokenize(requirement);
  if (requirementTokens.length === 0) {
    return true;
  }

  const matches = requirementTokens.filter((token) => outputTokens.has(token)).length;
  const threshold = requirementTokens.length <= 2 ? requirementTokens.length : Math.max(2, Math.ceil(requirementTokens.length * 0.6));
  return matches >= threshold;
}

function buildCompletenessCheck(output, spec) {
  const requirements = parseRequirements(spec);
  if (requirements.length === 0) {
    return { name: 'completeness', passed: true };
  }

  const missing = requirements.filter((requirement) => !requirementCovered(requirement, output));
  return {
    name: 'completeness',
    passed: missing.length === 0,
    details: missing.length === 0 ? undefined : `Missing requirement coverage: ${missing.join('; ')}`,
  };
}

function countListItems(output) {
  return String(output ?? '')
    .split('\n')
    .filter((line) => /^\s*(?:[-*•]|\d+[.)])\s+/.test(line))
    .length;
}

function buildConsistencyCheck(output) {
  const text = String(output ?? '');
  const numericClaim = text.match(/\b(\d+)\s+(?:steps?|items?|checks?|requirements?|bước|mục)\b/i);
  if (!numericClaim) {
    return { name: 'consistency', passed: true };
  }

  const expectedCount = Number.parseInt(numericClaim[1], 10);
  const actualCount = countListItems(text);
  const passed = actualCount === expectedCount;

  return {
    name: 'consistency',
    passed,
    details: passed ? undefined : `Declared ${expectedCount} items but found ${actualCount}.`,
  };
}

function detectRequestedFormat(taskType, spec) {
  if (typeof spec === 'object' && typeof spec?.format === 'string') {
    return spec.format.toLowerCase();
  }

  const combined = `${taskType ?? ''}\n${typeof spec === 'string' ? spec : ''}`.toLowerCase();
  if (combined.includes('json')) return 'json';
  if (combined.includes('code')) return 'code';
  if (combined.includes('list')) return 'list';
  return 'text';
}

function buildFormatCheck(output, taskType, spec) {
  const format = detectRequestedFormat(taskType, spec);
  const raw = String(output ?? '').trim();

  if (format === 'json') {
    try {
      JSON.parse(unwrapCodeFence(raw));
      return { name: 'format', passed: true };
    } catch (error) {
      return { name: 'format', passed: false, details: `Invalid JSON output: ${error.message}` };
    }
  }

  if (format === 'code') {
    const passed = /```/.test(raw);
    return {
      name: 'format',
      passed,
      details: passed ? undefined : 'Expected a code block in the output.',
    };
  }

  if (format === 'list') {
    const passed = countListItems(raw) > 0;
    return {
      name: 'format',
      passed,
      details: passed ? undefined : 'Expected a list-style response.',
    };
  }

  return { name: 'format', passed: true };
}

export function validateOutput(output, taskType, spec) {
  const checks = [
    buildCompletenessCheck(output, spec),
    buildConsistencyCheck(output),
    buildFormatCheck(output, taskType, spec),
  ];

  const failedChecks = checks.filter((check) => !check.passed);

  return {
    passed: failedChecks.length === 0,
    checks,
    shouldRetry: failedChecks.length > 0,
    retryHint: failedChecks.length === 0
      ? undefined
      : `Previous output failed validation: ${failedChecks.map((check) => `${check.name}${check.details ? ` (${check.details})` : ''}`).join('; ')}`,
  };
}
