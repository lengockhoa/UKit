import { listMemoryItems } from './store.js';

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'with', 'in', 'on', 'is', 'are',
  'this', 'that', 'it', 'as', 'by', 'be', 'use', 'using', 'implement', 'fix', 'task',
  'cần', 'và', 'là', 'cho', 'một', 'những', 'dùng',
]);

function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s./:_-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text) {
  return normalize(text)
    .split(/\s+/)
    .filter((token) => token && !STOPWORDS.has(token) && token.length > 1);
}

function buildSegments(item) {
  const content = item.content ?? {};

  if (item.type === 'user') {
    return [
      { text: item.summary, weight: 2 },
      { text: JSON.stringify(content.preferences ?? {}), weight: 1 },
      { text: (content.rules ?? []).join(' '), weight: 2 },
    ];
  }

  if (item.type === 'project') {
    return [
      { text: item.summary, weight: 2 },
      { text: content.name, weight: 2 },
      { text: content.architecture, weight: 3 },
      { text: (content.techStack ?? []).join(' '), weight: 2 },
      { text: (content.activeRules ?? []).join(' '), weight: 2 },
      { text: (content.conventions ?? []).join(' '), weight: 1 },
      { text: (content.decisions ?? []).map((decision) => `${decision.what} ${decision.why}`).join(' '), weight: 7 },
    ];
  }

  return [
    { text: item.summary, weight: 2 },
    { text: content.taskDescription, weight: 4 },
    { text: content.outcome, weight: 1 },
    { text: (content.keyActions ?? []).join(' '), weight: 3 },
    { text: (content.nextSteps ?? []).join(' '), weight: 2 },
    { text: (content.filesChanged ?? []).join(' '), weight: 1 },
    { text: (content.decisionsMade ?? []).map((decision) => `${decision.what} ${decision.why}`).join(' '), weight: 4 },
  ];
}

function getTimestamp(item) {
  return item.content?.updatedAt
    ?? item.content?.endedAt
    ?? item.content?.startedAt
    ?? 0;
}

function summarizeForSearch(item) {
  const content = item.content ?? {};

  if (item.type === 'project') {
    const decisions = (content.decisions ?? []).map((decision) => decision.what).slice(0, 3).join('; ');
    return decisions ? `${item.summary} — ${decisions}` : item.summary;
  }

  if (item.type === 'session') {
    const actions = (content.keyActions ?? []).slice(0, 2).join('; ');
    return actions ? `${item.summary} — ${actions}` : item.summary;
  }

  return item.summary;
}

function scoreItem(item, queryTokens) {
  if (queryTokens.length === 0) {
    return 1;
  }

  let score = 0;
  const segments = buildSegments(item);

  for (const segment of segments) {
    const segmentTokens = new Set(tokenize(segment.text));
    for (const token of queryTokens) {
      if (segmentTokens.has(token)) {
        score += segment.weight;
      }
    }
  }

  if (score === 0) {
    return 0;
  }

  const recencyBonus = getTimestamp(item) > 0 ? Math.min(1, getTimestamp(item) / Date.now()) : 0;
  return score + recencyBonus;
}

function withinScope(item, scope, projectId) {
  if (scope !== 'all' && item.type !== scope) {
    return false;
  }

  if (!projectId) {
    return true;
  }

  if (item.type === 'project') {
    return item.content?.id === projectId;
  }

  if (item.type === 'session') {
    return item.content?.projectId === projectId;
  }

  return true;
}

function buildSearchResult(item, relevanceScore) {
  return {
    id: item.id,
    summary: summarizeForSearch(item),
    relevanceScore,
    source: item.type,
    timestamp: getTimestamp(item),
    sourcePath: item.sourcePath,
  };
}

export async function search(query, scope = 'all', limit = 10, { projectRoot, projectId } = {}) {
  const items = await listMemoryItems(projectRoot);
  const queryTokens = tokenize(query);

  return items
    .filter((item) => withinScope(item, scope, projectId))
    .map((item) => ({
      item,
      score: scoreItem(item, queryTokens),
    }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => (
      right.score - left.score
      || getTimestamp(right.item) - getTimestamp(left.item)
      || right.item.summary.localeCompare(left.item.summary)
    ))
    .slice(0, limit)
    .map((entry) => buildSearchResult(entry.item, entry.score));
}

function findRelatedItemIds(targetItem, allItems) {
  if (targetItem.type === 'session') {
    const projectId = targetItem.content?.projectId;
    return allItems
      .filter((item) => item.id !== targetItem.id)
      .filter((item) => (
        (item.type === 'project' && item.content?.id === projectId)
        || (item.type === 'session' && item.content?.projectId === projectId)
      ))
      .map((item) => item.id)
      .slice(0, 5);
  }

  if (targetItem.type === 'project') {
    const projectId = targetItem.content?.id;
    return allItems
      .filter((item) => item.id !== targetItem.id)
      .filter((item) => item.type === 'session' && item.content?.projectId === projectId)
      .map((item) => item.id)
      .slice(0, 5);
  }

  return allItems
    .filter((item) => item.id !== targetItem.id && item.type !== 'user')
    .map((item) => item.id)
    .slice(0, 5);
}

export async function expand(id, { projectRoot } = {}) {
  const items = await listMemoryItems(projectRoot);
  const target = items.find((item) => item.id === id);
  if (!target) {
    return { id, fullContent: '', relatedItems: [] };
  }

  return {
    id: target.id,
    fullContent: JSON.stringify(target.content, null, 2),
    relatedItems: findRelatedItemIds(target, items),
  };
}

function buildInjectionSnippet(item) {
  const content = item.content ?? {};
  if (item.type === 'project') {
    const decisions = (content.decisions ?? []).map((decision) => decision.what).slice(0, 3).join('; ');
    const rules = (content.activeRules ?? []).slice(0, 2).join('; ');
    return `${content.name ?? content.id ?? 'Project'} — decisions: ${decisions || 'n/a'}${rules ? ` — rules: ${rules}` : ''}`;
  }

  if (item.type === 'session') {
    const actions = (content.keyActions ?? []).slice(0, 2).join('; ');
    const nextSteps = (content.nextSteps ?? []).slice(0, 2).join('; ');
    return `${content.taskDescription ?? item.id} — outcome: ${content.outcome ?? 'unknown'}${actions ? ` — actions: ${actions}` : ''}${nextSteps ? ` — next: ${nextSteps}` : ''}`;
  }

  return `User memory — rules: ${(content.rules ?? []).slice(0, 3).join('; ') || 'n/a'}`;
}

function trimToTokenBudget(lines, maxTokens) {
  const selected = [];
  let used = 0;

  for (const line of lines) {
    const estimated = Math.max(1, Math.ceil(line.length / 4));
    if (selected.length > 0 && used + estimated > maxTokens) {
      break;
    }
    selected.push(line);
    used += estimated;
  }

  return selected;
}

export async function getContextInjection(currentTask, projectId, { projectRoot, maxTokens = 1000, limit = 5 } = {}) {
  const items = await listMemoryItems(projectRoot);
  const rankedItems = await search(currentTask, 'all', limit * 2, { projectRoot, projectId });
  const chosenIds = rankedItems.map((item) => item.id);
  const selectedItems = chosenIds
    .map((id) => items.find((item) => item.id === id))
    .filter(Boolean);

  if (selectedItems.length === 0) {
    return '';
  }

  const lines = [
    '## Previous Context',
    ...selectedItems.map((item) => `- [${item.type}] ${buildInjectionSnippet(item)}`),
  ];

  return trimToTokenBudget(lines, maxTokens).join('\n');
}
