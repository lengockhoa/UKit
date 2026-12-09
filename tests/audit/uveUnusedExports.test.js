import { describe, it, expect } from 'vitest';
import { findUnreferenced, exportsOf } from '../../scripts/audit/unused-exports.mjs';

// Allow-list: UVE exports with no production caller, each kept deliberately (test-covered protocol contract).
const ALLOW = {
  'uve-preflight.mjs:environmentFailures': 'failing-checks view of checkVerifyEnvironment, covered by uvePreflight.test.js',
  'uve-slots.mjs:cancelQueued': 'queued-work cancel contract, covered by uveCoordinator.test.js',
  'uve-worker-hygiene.mjs:checkAction': 'leak-detection contract, covered by uveWorkerProtocol.test.js',
  'uve-worker-protocol.mjs:encodeFrame': 'max-frame-size protocol contract',
  'uve-worker-protocol.mjs:chunkResults': 'gapless chunking protocol contract',
  'uve-worker-protocol.mjs:executeWithPolicy': 'no-silent-retry / new attemptId contract',
  'uve-worker-protocol.mjs:makeRequest': 'request constructor used by worker protocol, receipts and trust tests',
};

describe('uve unreferenced exports guard', () => {
  const found = findUnreferenced();
  const key = (r) => `${r.file.split('/').pop()}:${r.name}`;

  it('has no unreferenced uve-*.mjs export outside the reasoned allow-list', () => {
    expect(found.map(key).filter((k) => !(k in ALLOW))).toEqual([]);
  });

  it('keeps every allow-list entry still unreferenced and test-covered (no stale entries)', () => {
    const map = new Map(found.map((r) => [key(r), r]));
    for (const k of Object.keys(ALLOW)) {
      expect(map.has(k), `stale allow-list entry ${k}`).toBe(true);
      expect(map.get(k).testRefs, `${k} lost its test`).toBeGreaterThan(0);
    }
  });

  it('parses declaration and export-list forms', () => {
    expect(exportsOf('export function a(){}\nexport const b=1;\nexport { c, d as e };').sort()).toEqual(['a', 'b', 'c', 'e']);
  });
});
