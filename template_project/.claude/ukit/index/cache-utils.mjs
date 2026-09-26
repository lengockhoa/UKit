#!/usr/bin/env node
// Cache read-modify-write cycles run in separate node processes (query/triage/route/
// resolve-context hooks and CLI calls can fire concurrently). They must serialize on
// withFileLock — without it, concurrent writers each append against a stale snapshot
// and silently drop each other's entries (verified: 20 concurrent writers kept 2).
import fs from 'node:fs/promises';
import path from 'node:path';
import { readJson, withFileLock } from '../runtime/token-utils.mjs';

// Cache files stay single-line compact JSON (locked by tests): they sit inside .claude/
// and pretty-printing them would turn every cache touch into a noisy multi-line diff.
// Atomic like token-utils writeJson (tmp + rename), only compact.
async function writeCacheJson(cachePath, value) {
  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  const tempPath = `${cachePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    await fs.writeFile(tempPath, JSON.stringify(value), 'utf8');
    await fs.rename(tempPath, cachePath);
  } catch (error) {
    try {
      await fs.rm(tempPath, { force: true });
    } catch {
      // ignore cleanup errors
    }
    throw error;
  }
}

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
  // A full/unwritable cache must never reject the read — degrade to the
  // in-memory touched entry (same contract as token-utils readPromptCacheEntry).
  try {
    return await withFileLock(cachePath, async () => {
      const locked = await readRecentCache(cachePath, { maxEntries });
      const lockedIndex = locked.entries.findIndex((lockedEntry) => lockedEntry.requestKey === requestKey);
      if (lockedIndex < 0) {
        return touchedEntry;
      }
      const lockedEntry = {
        ...locked.entries[lockedIndex],
        updatedAt: touchedEntry.updatedAt,
      };
      const entries = [
        lockedEntry,
        ...locked.entries.slice(0, lockedIndex),
        ...locked.entries.slice(lockedIndex + 1),
      ].slice(0, maxEntries);
      const document = buildCacheDocument(entries, { maxEntries });
      await writeCacheJson(cachePath, document);
      return document.entries[0] ?? lockedEntry;
    });
  } catch {
    return touchedEntry;
  }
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

  return withFileLock(cachePath, async () => {
    const cache = await readRecentCache(cachePath, { maxEntries });
    const entries = [
      normalizedEntry,
      ...cache.entries.filter((existingEntry) => existingEntry.requestKey !== normalizedEntry.requestKey),
    ].slice(0, maxEntries);
    const document = buildCacheDocument(entries, { maxEntries });
    await writeCacheJson(cachePath, document);
    return document;
  });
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
