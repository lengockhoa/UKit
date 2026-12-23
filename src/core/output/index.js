// The compression itself has one implementation: the runtime file delivered to projects. Here stay only the figures `ukit status` prints.
import { detectOutputProfile, normalizeOutputHistoryDocument } from '../../../template_project/.claude/ukit/runtime/output-compression.mjs';

export { appendOutputHistory, compressToolOutput, maybeSweepTeeCache, sweepTeeCache } from '../../../template_project/.claude/ukit/runtime/output-compression.mjs';

export function summarizeOutputHistory(rawHistory) {
  const history = normalizeOutputHistoryDocument(rawHistory);
  if (history.entries.length === 0) {
    return {
      lastCompressedAt: 'never',
      savingsLabel: 'n/a',
      entryCount: 0,
      recoveryCount: 0,
      byProfile: [],
    };
  }

  const totalBefore = history.entries.reduce((sum, entry) => sum + (entry.tokensBefore ?? 0), 0);
  const totalSaved = history.entries.reduce((sum, entry) => sum + (entry.savedTokens ?? 0), 0);
  const recoveryCount = history.entries.reduce((sum, entry) => sum + (entry.rawSaved ? 1 : 0), 0);
  const latest = history.entries[0];
  const percentage = totalBefore > 0 ? Math.trunc((totalSaved / totalBefore) * 100) : 0;
  const byProfileMap = new Map();

  for (const entry of history.entries) {
    const profile = typeof entry.profile === 'string' && entry.profile.trim()
      ? entry.profile.trim()
      : (detectOutputProfile(String(entry.command ?? ''))?.id ?? 'generic');
    const bucket = byProfileMap.get(profile) ?? {
      profile,
      entryCount: 0,
      totalBefore: 0,
      totalSaved: 0,
      recoveryCount: 0,
    };
    bucket.entryCount += 1;
    bucket.totalBefore += Number(entry.tokensBefore ?? 0);
    bucket.totalSaved += Number(entry.savedTokens ?? 0);
    bucket.recoveryCount += entry.rawSaved ? 1 : 0;
    byProfileMap.set(profile, bucket);
  }

  const byProfile = [...byProfileMap.values()]
    .map((bucket) => ({
      ...bucket,
      savingsLabel: bucket.entryCount > 0 && bucket.totalBefore > 0
        ? `${Math.trunc((bucket.totalSaved / bucket.totalBefore) * 100)}% avg`
        : 'n/a',
    }))
    .sort((left, right) => (
      right.totalSaved - left.totalSaved
      || right.entryCount - left.entryCount
      || left.profile.localeCompare(right.profile)
    ));

  return {
    lastCompressedAt: latest.timestamp ? new Date(latest.timestamp).toISOString() : 'unknown',
    savingsLabel: `${percentage}% avg`,
    entryCount: history.entries.length,
    recoveryCount,
    byProfile,
  };
}
