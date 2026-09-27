import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// TASK-C85-013 (BL-013), case 7: canonical↔mirror parity lock for the session
// history extractor. The mirror cannot import src/, so this test pins the
// export surface and asserts identical extraction on the same fixtures.
import * as canonical from '../../src/index/sessionHistoryExtractor.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIRROR_PATH = path.join(
  root,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'session-history-extractor.mjs',
);

const EXPECTED_EXPORTS = [
  'DEFAULT_HISTORY_MAX_BYTES',
  'extractHistorySignals',
  'extractHistorySignalsAsync',
  'normalizeHistorySignals',
];

describe('session-history-extractor.mjs parity with src/index/sessionHistoryExtractor.js', () => {
  it('exposes the identical export surface', async () => {
    const mirror = await import(MIRROR_PATH);
    for (const name of EXPECTED_EXPORTS) {
      expect(typeof mirror[name], `missing export ${name}`).toBe(
        typeof canonical[name],
      );
    }
    expect(mirror.DEFAULT_HISTORY_MAX_BYTES).toBe(canonical.DEFAULT_HISTORY_MAX_BYTES);
  });

  it('the mirror never imports src/ (self-contained mirror)', () => {
    const source = fs.readFileSync(MIRROR_PATH, 'utf8');
    expect(source).not.toMatch(/from ['"][^'"]*src\//);
    expect(source).not.toMatch(/import\([^)]*src\//);
  });

  it('extraction is identical on happy, malformed, degraded, and clamp fixtures', async () => {
    const mirror = await import(MIRROR_PATH);
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-history-parity-'));
    try {
      const args = {
        routeFingerprint: 'routefp-v3:p',
        requestKey: 'route-v3:p',
      };
      const fixtures = [
        // happy: failed marker + re-ask
        [
          JSON.stringify({ type: 'ukit-route', requestKey: args.requestKey, outcome: 'failed' }),
          JSON.stringify({ type: 'user', message: { content: 'fix the save button' } }),
        ],
        // malformed + canary text (bounded classification only)
        [
          '{broken',
          JSON.stringify({ type: 'ukit-route', requestKey: args.requestKey, outcome: 'verified' }),
          JSON.stringify({ type: 'user', message: { content: 'no, still wrong' } }),
        ],
        // empty transcript
        [],
      ];
      for (const lines of fixtures) {
        const transcriptPath = path.join(tmpDir, 't.jsonl');
        await fsp.writeFile(transcriptPath, lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
        const [fromCanonical, fromMirror] = await Promise.all([
          canonical.extractHistorySignals({ transcriptPath, ...args }),
          mirror.extractHistorySignals({ transcriptPath, ...args }),
        ]);
        expect(fromMirror).toEqual(fromCanonical);

        const [fromCanonicalAsync, fromMirrorAsync] = await Promise.all([
          canonical.extractHistorySignalsAsync({ transcriptPath, ...args }),
          mirror.extractHistorySignalsAsync({ transcriptPath, ...args }),
        ]);
        expect(fromMirrorAsync).toEqual(fromCanonicalAsync);
      }

      // degraded: missing file
      const missing = path.join(tmpDir, 'missing.jsonl');
      expect(
        await mirror.extractHistorySignals({ transcriptPath: missing, ...args }),
      ).toEqual(
        await canonical.extractHistorySignals({ transcriptPath: missing, ...args }),
      );

      // clamp: >99 markers
      const clampPath = path.join(tmpDir, 'clamp.jsonl');
      await fsp.writeFile(
        clampPath,
        Array.from({ length: 120 }, () =>
          JSON.stringify({ type: 'ukit-route', requestKey: args.requestKey, outcome: 'failed' }),
        ).join('\n') + '\n',
        'utf8',
      );
      expect(
        await mirror.extractHistorySignals({ transcriptPath: clampPath, ...args }),
      ).toEqual(
        await canonical.extractHistorySignals({ transcriptPath: clampPath, ...args }),
      );
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
