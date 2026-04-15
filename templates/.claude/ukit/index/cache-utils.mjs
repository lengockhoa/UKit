#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_RECENT_CACHE_MAX_ENTRIES = 6;

export async function readRecentCache(cachePath, { maxEntries = DEFAULT_RECENT_CACHE_MAX_ENTRIES } = {}) {
  const raw = await readJson(cachePath, null);
  return normalizeCacheDocument(raw, { maxEntries });
}

export async function readRecentCacheEntry(
  cachePath,
  requestKey,
  {
    maxEntries = DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    touch = false,
  } = {},
) {
  if (typeof requestKey !== 'string' || !requestKey) {
    return null;
  }

  const cache = await readRecentCache(cachePath, { maxEntries });
  const entryIndex = cache.entries.findIndex((entry) => entry.requestKey === requestKey);
  if (entryIndex < 0) {
    return null;
  }

  const entry = cache.entries[entryIndex];
  if (!touch || entryIndex === 0) {
    return entry;
  }

  const touchedEntry = {
    ...entry,
    updatedAt: Date.now(),
  };
  const entries = [
    touchedEntry,
    ...cache.entries.slice(0, entryIndex),
    ...cache.entries.slice(entryIndex + 1),
  ].slice(0, maxEntries);
  const document = buildCacheDocument(entries, { maxEntries });
  await writeJson(cachePath, document);
  return document.entries[0] ?? touchedEntry;
}

export async function writeRecentCacheEntry(
  cachePath,
  entry,
  { maxEntries = DEFAULT_RECENT_CACHE_MAX_ENTRIES } = {},
) {
  const normalizedEntry = normalizeCacheEntry(entry);
  if (!normalizedEntry) {
    return readRecentCache(cachePath, { maxEntries });
  }

  const cache = await readRecentCache(cachePath, { maxEntries });
  const entries = [
    normalizedEntry,
    ...cache.entries.filter((existingEntry) => existingEntry.requestKey !== normalizedEntry.requestKey),
  ].slice(0, maxEntries);
  const document = buildCacheDocument(entries, { maxEntries });
  await writeJson(cachePath, document);
  return document;
}

function normalizeCacheDocument(raw, { maxEntries = DEFAULT_RECENT_CACHE_MAX_ENTRIES } = {}) {
  const candidates = [];

  if (Array.isArray(raw?.entries)) {
    candidates.push(...raw.entries);
  }

  if (
    !Array.isArray(raw?.entries)
    && raw
    && typeof raw === 'object'
    && typeof raw.requestKey === 'string'
    && raw.requestKey
  ) {
    candidates.push(raw);
  }

  return buildCacheDocument(candidates, { maxEntries });
}

function buildCacheDocument(entries, { maxEntries = DEFAULT_RECENT_CACHE_MAX_ENTRIES } = {}) {
  const normalizedEntries = entries
    .map((entry) => normalizeCacheEntry(entry))
    .filter(Boolean)
    .sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0))
    .filter((entry, index, list) => list.findIndex((candidate) => candidate.requestKey === entry.requestKey) === index)
    .slice(0, maxEntries);

  const latestEntry = normalizedEntries[0] ?? null;
  return latestEntry
    ? {
        requestKey: latestEntry.requestKey,
        updatedAt: latestEntry.updatedAt,
        entries: normalizedEntries,
      }
    : {
        entries: [],
      };
}

function normalizeCacheEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    return null;
  }

  const requestKey = typeof entry.requestKey === 'string' ? entry.requestKey : '';
  if (!requestKey) {
    return null;
  }

  const updatedAt = Number(entry.updatedAt);
  const normalizedEntry = {
    ...entry,
    requestKey,
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
  };
  delete normalizedEntry.entries;
  return normalizedEntry;
}

async function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(typeof filePath === 'string' && filePath ? filePath : '.'), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(value), 'utf8');
}
