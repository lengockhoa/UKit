import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { candidateResults, renderResults } from '../../template_project/.claude/ukit/runtime/mission/review-log.mjs';
import { appendEvent } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const MISSION = 'M-bh24results';
let root;
beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-results-'));
  for (const [index, folder] of [undefined, 'pkg'].entries()) {
    await appendEvent(root, MISSION, {
      kind: 'verify.run', dedupeKey: `verify.run:${index}`, sessionKey: 's1',
      data: { command: 'npm test', status: 'passed', ...(folder ? { folder } : {}), observed: { sha256: 'x', reusedFiles: 1 } },
    });
  }
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('mission results folders', () => {
  it('names the folder of a run recorded below the project root, and only that one', () => {
    const groups = candidateResults(root, MISSION);
    expect(groups.flatMap((g) => g.results).map((r) => [r.type, r.folder])).toEqual([
      ['runner', undefined], ['cache', undefined], ['runner', 'pkg'], ['cache', 'pkg'],
    ]);
    const lines = renderResults(groups).split('\n').filter((line) => line.startsWith('  '));
    expect(lines.map((line) => line.includes('[in pkg]'))).toEqual([false, false, true, true]);
  });
});
