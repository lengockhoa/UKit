// TASK-C91-025 — the three diagnostics writers must use per-call-entropy tmp
// names so overlapping same-process writes never share (and tear) one tmp file.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { mineFailurePatterns } from '../../src/diagnostics/failurePatterns.js';
import { collectFeedbackEvents } from '../../src/diagnostics/feedbackEvents.js';
import { collectSkillAccuracy } from '../../src/diagnostics/skillAccuracy.js';

const WRITERS = [
  {
    name: 'mineFailurePatterns',
    fn: mineFailurePatterns,
    tmpRe: /\.failure-patterns-[0-9]+-.+\.tmp$/,
    artifact: path.join('.ukit', 'storage', 'cache', 'failure-patterns.json'),
  },
  {
    name: 'collectFeedbackEvents',
    fn: collectFeedbackEvents,
    tmpRe: /\.feedback-events-[0-9]+-.+\.tmp$/,
    artifact: path.join('.ukit', 'storage', 'learning', 'feedback-events.json'),
  },
  {
    name: 'collectSkillAccuracy',
    fn: collectSkillAccuracy,
    tmpRe: /\.skill-accuracy-[0-9]+-.+\.tmp$/,
    artifact: path.join('.ukit', 'storage', 'learning', 'skill-accuracy.json'),
  },
];

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c91-tmp-'));
  // bh534 (c8d85fdbd): writers skip folders without .ukit/storage, so model an installed project.
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('diagnostics artifact tmp names (C91-025)', () => {
  for (const { name, fn, tmpRe, artifact } of WRITERS) {
    it(`${name}: two overlapping same-process writes use distinct tmp names`, async () => {
      const spy = vi.spyOn(fs, 'writeFile');
      let tmps;
      try {
        await Promise.all([fn(tmpDir), fn(tmpDir)]);
        // Capture before restore — mockRestore() clears mock.calls.
        tmps = spy.mock.calls.map((c) => String(c[0])).filter((p) => p.endsWith('.tmp'));
      } finally {
        spy.mockRestore();
      }
      expect(tmps).toHaveLength(2);
      // Per-call entropy: pid-only names collide; names must differ per call.
      expect(new Set(tmps).size).toBe(2);
      for (const tmp of tmps) {
        expect(path.basename(tmp)).toMatch(tmpRe);
      }
    });

    it(`${name}: overlapping writes still publish one complete artifact`, async () => {
      await Promise.all([fn(tmpDir), fn(tmpDir)]);
      const published = JSON.parse(await fs.readFile(path.join(tmpDir, artifact), 'utf8'));
      expect(published).toBeTypeOf('object');
      expect(published.generatedAt).toBeTypeOf('string');
    });
  }
});
