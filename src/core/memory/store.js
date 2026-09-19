import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { buildRuntimePaths } from '../runtimePaths.js';
import { readJsonIfExists, writeJson } from '../fileOps.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { runHygiene } from './hygiene.js';

function defaultUserMemory() {
  return {
    preferences: {},
    rules: [],
    updatedAt: Date.now(),
  };
}

async function readMemoryJson(filePath) {
  try {
    return await readJsonIfExists(filePath);
  } catch (error) {
    console.warn(`[UKit] Ignoring corrupt memory JSON file ${filePath}: ${error?.message ?? String(error)}`);
    return null;
  }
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
    const content = await readMemoryJson(fullPath);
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
  const conventionCount = Array.isArray(projectMemory.conventions) ? projectMemory.conventions.length : 0;
  const techStack = Array.isArray(projectMemory.techStack) ? projectMemory.techStack.join(', ') : '';
  return `${projectMemory.name ?? projectMemory.id ?? 'project'} — ${decisionCount} decisions, ${conventionCount} conventions${techStack ? ` — ${techStack}` : ''}`;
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

export async function exportMemory(projectRoot) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const user = (await readMemoryJson(runtimePaths.userMemoryPath)) ?? defaultUserMemory();
  const projects = (await readDirectoryJsonItems(runtimePaths.projectsDir)).map((item) => item.content);
  const sessions = (await readDirectoryJsonItems(runtimePaths.sessionsDir)).map((item) => item.content);

  return { user, projects, sessions };
}

export async function listMemoryItems(projectRoot) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const userMemory = (await readMemoryJson(runtimePaths.userMemoryPath)) ?? defaultUserMemory();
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

export async function forgetMemoryItem(projectRoot, memoryId) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  if (memoryId === 'user:user' || memoryId === 'user') {
    await writeJson(runtimePaths.userMemoryPath, defaultUserMemory());
    return { removed: true, type: 'user', path: runtimePaths.userMemoryPath };
  }

  const id = String(memoryId);
  const separatorIndex = id.indexOf(':');
  if (separatorIndex <= 0 || separatorIndex === id.length - 1) {
    return { removed: false, type: null, path: null };
  }

  const type = id.slice(0, separatorIndex);
  const rawId = id.slice(separatorIndex + 1);
  if (rawId.includes('/') || rawId.includes('\\') || rawId === '..') {
    return { removed: false, type, path: null };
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
  const relativeTarget = path.relative(path.resolve(baseDir), path.resolve(targetPath));
  if (!relativeTarget || relativeTarget.startsWith('..') || path.isAbsolute(relativeTarget)) {
    return { removed: false, type, path: null };
  }

  try {
    await fs.unlink(targetPath);
    return { removed: true, type, path: targetPath };
  } catch {
    return { removed: false, type, path: targetPath };
  }
}

function normalizePatternText(text) {
  return String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function sanitizeProjectId(projectId) {
  return String(projectId).replace(/[\\/]/g, '-');
}

function projectMemoryPath(runtimePaths, projectId) {
  return path.join(runtimePaths.projectsDir, `${sanitizeProjectId(projectId)}.json`);
}

async function readProjectMemoryForId(runtimePaths, projectId) {
  const filePath = projectMemoryPath(runtimePaths, projectId);
  const existing = await readMemoryJson(filePath);
  const memory = {
    id: projectId,
    conventions: [],
    patternCandidates: [],
    ...existing,
  };
  return { filePath, memory };
}

const DEFAULT_MAX_ARCHIVED_SESSIONS = 50;

async function appendSessionArchive(runtimePaths, projectId, archivedSessions, maxArchivedSessions) {
  if (!archivedSessions || archivedSessions.length === 0) {
    return;
  }

  // Math.max(1, …): a fractional cap in (0,1) would floor to 0 and `slice(-0)`
  // silently disables the bound — exactly the unbounded-growth class this caps.
  const cap = Number.isFinite(maxArchivedSessions) && maxArchivedSessions > 0
    ? Math.max(1, Math.floor(maxArchivedSessions))
    : DEFAULT_MAX_ARCHIVED_SESSIONS;
  const archivePath = path.join(runtimePaths.projectsDir, `${sanitizeProjectId(projectId)}.archive.json`);
  const existing = (await readMemoryJson(archivePath)) ?? { sessions: [] };
  const sessions = Array.isArray(existing.sessions) ? existing.sessions : [];
  await writeJson(archivePath, { sessions: [...sessions, ...archivedSessions].slice(-cap) });
}

async function persistProjectMemoryWithHygiene(projectRoot, runtimePaths, projectId, filePath, memory) {
  const runtimeConfig = await loadRuntimeConfig(projectRoot);
  const memoryConfig = runtimeConfig.memory ?? {};
  const hygieneConfig = {
    archiveAfterDays: memoryConfig.archiveAfterDays,
    maxSessionsKept: memoryConfig.maxSessions,
    ...(memoryConfig.redactSecrets === false ? { redactPatterns: [] } : {}),
  };

  const { projectMemory: hygienicMemory, archivedSessions } = runHygiene(memory, hygieneConfig);
  await appendSessionArchive(runtimePaths, projectId, archivedSessions, memoryConfig.maxArchivedSessions);
  await writeJson(filePath, hygienicMemory);
  return hygienicMemory;
}

export async function runProjectHygiene(projectRoot, projectId) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const { filePath, memory } = await readProjectMemoryForId(runtimePaths, projectId);
  return persistProjectMemoryWithHygiene(projectRoot, runtimePaths, projectId, filePath, memory);
}

export async function proposePatternCandidate(projectRoot, projectId, candidate) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const { filePath, memory } = await readProjectMemoryForId(runtimePaths, projectId);

  const normalizedText = normalizePatternText(candidate?.text);
  if (!normalizedText) {
    throw new Error('proposePatternCandidate requires candidate.text');
  }

  const patternCandidates = Array.isArray(memory.patternCandidates) ? memory.patternCandidates : [];
  const existingPending = patternCandidates.find(
    (entry) => entry.status === 'pending' && normalizePatternText(entry.text) === normalizedText,
  );
  if (existingPending) {
    return existingPending;
  }

  const entry = {
    id: `pc_${crypto.randomBytes(6).toString('hex')}`,
    text: candidate.text,
    category: candidate?.category ?? null,
    detectedFrom: candidate?.detectedFrom ?? null,
    detectedAt: Date.now(),
    status: 'pending',
  };

  memory.patternCandidates = [...patternCandidates, entry];
  await persistProjectMemoryWithHygiene(projectRoot, runtimePaths, projectId, filePath, memory);
  return entry;
}

export async function listPendingPatternCandidates(projectRoot, projectId) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const { memory } = await readProjectMemoryForId(runtimePaths, projectId);
  const patternCandidates = Array.isArray(memory.patternCandidates) ? memory.patternCandidates : [];
  return patternCandidates.filter((entry) => entry.status === 'pending');
}

export async function resolvePatternCandidate(projectRoot, projectId, candidateId, decision) {
  if (decision !== 'approve' && decision !== 'reject') {
    throw new Error(`Unknown decision: ${decision}`);
  }

  const runtimePaths = buildRuntimePaths(projectRoot);
  const { filePath, memory } = await readProjectMemoryForId(runtimePaths, projectId);

  const patternCandidates = Array.isArray(memory.patternCandidates) ? memory.patternCandidates : [];
  const target = patternCandidates.find((entry) => entry.id === candidateId);
  if (!target) {
    throw new Error(`Pattern candidate not found: ${candidateId}`);
  }

  target.status = decision === 'approve' ? 'approved' : 'rejected';
  if (decision === 'approve') {
    const conventions = Array.isArray(memory.conventions) ? memory.conventions : [];
    if (!conventions.includes(target.text)) {
      memory.conventions = [...conventions, target.text];
    }
  }

  await persistProjectMemoryWithHygiene(projectRoot, runtimePaths, projectId, filePath, memory);
  return target;
}

export async function countMemoryItems(projectRoot) {
  const exported = await exportMemory(projectRoot);
  return {
    projectCount: exported.projects.length,
    sessionCount: exported.sessions.length,
    userCount: Object.keys(exported.user.preferences ?? {}).length + (exported.user.rules ?? []).length,
  };
}
