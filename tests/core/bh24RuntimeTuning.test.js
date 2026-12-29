import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyTuning } from '../../src/learning/selfImprove.js';

const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('tuning cooldown', () => {
  it('a stamp from the future does not hold the key forever', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-tuning-'));
    dirs.push(tmp);
    const key = 'orchestration.escalation.debugLoopThreshold';
    fs.mkdirSync(path.join(tmp, '.ukit/storage/learning'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.ukit/storage/learning/tuned.json'),
      JSON.stringify({ overrides: { [key]: 3 }, lastAppliedAt: { [key]: Date.parse('2099-01-01') } }));
    const suggestion = [{ target: key, suggested: 2 }];
    expect(await applyTuning(tmp, suggestion)).toEqual([{ key, from: 3, to: 2 }]);
    expect(await applyTuning(tmp, [{ target: key, suggested: 1 }])).toEqual([]);
  });
});
