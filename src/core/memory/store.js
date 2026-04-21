import fs from 'node:fs/promises';
import path from 'node:path';
import { buildRuntimePaths } from '../runtimePaths.js';
import { readJsonIfExists, writeJson } from '../fileOps.js';

function defaultUserMemory() {
  return {
    preferences: {},
    rules: [],
    updatedAt: Date.now(),
  };
}

async function readDirectoryJsonItems(dirPath) {
  let entries = [];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const items = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) {
      continue;
    }

    const fullPath = path.join(dirPath, entry.name);
    const content = await readJsonIfExists(fullPath);
    if (content) {
      items.push({
        fileName: entry.name,
        filePath: fullPath,
        content,
      });
    }
  }

  return items.sort((left, right) => left.fileName.localeCompare(right.fileName));
}

function summarizeUserMemory(userMemory) {
  const preferenceCount = Object.keys(userMemory.preferences ?? {}).length;
  const ruleCount = Array.isArray(userMemory.rules) ? userMemory.rules.length : 0;
  return `${preferenceCount} preferences, ${ruleCount} rules`;
}

function summarizeProjectMemory(projectMemory) {
  const decisionCount = Array.isArray(projectMemory.decisions) ? projectMemory.decisions.length : 0;
  const techStack = Array.isArray(projectMemory.techStack) ? projectMemory.techStack.join(', ') : '';
  return `${projectMemory.name ?? projectMemory.id ?? 'project'} — ${decisionCount} decisions${techStack ? ` — ${techStack}` : ''}`;
}

function summarizeSessionMemory(sessionMemory) {
  const task = sessionMemory.taskDescription ?? sessionMemory.id ?? 'session';
  const outcome = sessionMemory.outcome ?? 'unknown';
  return `${task} — ${outcome}`;
}

function createSearchableText(type, content) {
  if (type === 'user') {
    return [
      JSON.stringify(content.preferences ?? {}),
      ...(content.rules ?? []),
    ].join('\n');
  }

  if (type === 'project') {
    return [
      content.name,
      content.architecture,
      ...(content.techStack ?? []),
      ...(content.activeRules ?? []),
      ...(content.conventions ?? []),
      ...((content.decisions ?? []).flatMap((decision) => [decision.what, decision.why])),
    ].filter(Boolean).join('\n');
  }

  return [
    content.taskDescription,
    content.outcome,
    ...(content.keyActions ?? []),
    ...(content.nextSteps ?? []),
    ...(content.filesChanged ?? []),
  ].filter(Boolean).join('\n');
}

function computeRelevance(searchableText, query) {
  if (!query) {
    return 1;
  }

  const haystack = searchableText.toLowerCase();
  const needle = query.toLowerCase();
  if (!haystack.includes(needle)) {
    return 0;
  }

  const parts = needle.split(/\s+/).filter(Boolean);
  let score = 1;
  for (const part of parts) {
    if (haystack.includes(part)) {
      score += 1;
    }
  }

  return score;
}

export async function exportMemory(projectRoot) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const user = (await readJsonIfExists(runtimePaths.userMemoryPath)) ?? defaultUserMemory();
  const projects = (await readDirectoryJsonItems(runtimePaths.projectsDir)).map((item) => item.content);
  const sessions = (await readDirectoryJsonItems(runtimePaths.sessionsDir)).map((item) => item.content);

  return { user, projects, sessions };
}

export async function listMemoryItems(projectRoot) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const userMemory = (await readJsonIfExists(runtimePaths.userMemoryPath)) ?? defaultUserMemory();
  const projectMemories = await readDirectoryJsonItems(runtimePaths.projectsDir);
  const sessionMemories = await readDirectoryJsonItems(runtimePaths.sessionsDir);

  return [
    {
      id: 'user:user',
      type: 'user',
      summary: summarizeUserMemory(userMemory),
      searchableText: createSearchableText('user', userMemory),
      sourcePath: runtimePaths.userMemoryPath,
      content: userMemory,
    },
    ...projectMemories.map((item) => ({
      id: `project:${item.content.id ?? item.fileName.replace(/\.json$/, '')}`,
      type: 'project',
      summary: summarizeProjectMemory(item.content),
      searchableText: createSearchableText('project', item.content),
      sourcePath: item.filePath,
      content: item.content,
    })),
    ...sessionMemories.map((item) => ({
      id: `session:${item.content.id ?? item.fileName.replace(/\.json$/, '')}`,
      type: 'session',
      summary: summarizeSessionMemory(item.content),
      searchableText: createSearchableText('session', item.content),
      sourcePath: item.filePath,
      content: item.content,
    })),
  ];
}

export async function searchMemoryItems(projectRoot, query, { limit = 10 } = {}) {
  const items = await listMemoryItems(projectRoot);
  return items
    .map((item) => ({
      ...item,
      relevanceScore: computeRelevance(`${item.summary}\n${item.searchableText}`, query),
    }))
    .filter((item) => item.relevanceScore > 0)
    .sort((left, right) => right.relevanceScore - left.relevanceScore)
    .slice(0, limit);
}

export async function forgetMemoryItem(projectRoot, memoryId) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  if (memoryId === 'user:user' || memoryId === 'user') {
    await writeJson(runtimePaths.userMemoryPath, defaultUserMemory());
    return { removed: true, type: 'user', path: runtimePaths.userMemoryPath };
  }

  const [type, rawId] = String(memoryId).split(':');
  if (!type || !rawId) {
    return { removed: false, type: null, path: null };
  }

  const baseDir = type === 'project'
    ? runtimePaths.projectsDir
    : type === 'session'
      ? runtimePaths.sessionsDir
      : null;
  if (!baseDir) {
    return { removed: false, type: null, path: null };
  }

  const targetPath = path.join(baseDir, `${rawId}.json`);
  try {
    await fs.unlink(targetPath);
    return { removed: true, type, path: targetPath };
  } catch {
    return { removed: false, type, path: targetPath };
  }
}

export async function countMemoryItems(projectRoot) {
  const exported = await exportMemory(projectRoot);
  return {
    projectCount: exported.projects.length,
    sessionCount: exported.sessions.length,
    userCount: Object.keys(exported.user.preferences ?? {}).length + (exported.user.rules ?? []).length,
  };
}
