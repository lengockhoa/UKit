import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { missionDir, withMissionLock } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { readPlan, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

const roots = []; afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

describe('plan writes under contention', () => {
  it('a plan command waits for another writer instead of failing and being applied later', async () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-wait-')); roots.push(projectRoot); const missionId = 'M-20261223-wait01';
    let held; const holding = new Promise((r) => { held = r; });
    const other = withMissionLock(projectRoot, missionId, async () => { held(); for (let i = 0; i < 6; i += 1) await new Promise((r) => { setTimeout(r, 200); }); });
    await holding; const set = await setPlan({ projectRoot, missionId, objective: 'wait for the lock' }); await other;
    expect(set.ok).toBe(true); expect(readPlan(projectRoot, missionId).objective).toBe('wait for the lock');
    expect(fs.existsSync(path.join(missionDir(projectRoot, missionId), 'pending.jsonl'))).toBe(false);
  });
});
