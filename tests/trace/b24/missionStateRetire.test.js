// @test-size small
// b24 F2 (V5-08:207): the REAL mission runtime retires obsolete resume state in the mission store only when supersession (newer checkpoint /
// applied spool) and ownership (this mission's own managed file names) are both proven; foreign and live state stays. 2 cases, real store + checkpoint runtime.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed } from '../../mission/_wp3-helpers.js';
import { writeCheckpoint, latestCheckpoint, KEEP_CHECKPOINTS } from '../../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { drainSpool, missionDir, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);

describe('mission store retires only superseded, owned resume state', () => {
  it('[b24-207-checkpoints] superseded older checkpoints of this mission are retired; the newest and files this mission does not own stay', async () => {
    const a = await setup('s1');
    const b = await setup('s1'); // another mission, another project: its state is not ours to retire
    await feed(a, 'Add pagination to the audit table.');
    for (let i = 0; i < 2; i += 1) await writeCheckpoint({ ...b, trigger: `b${i}` });
    const dir = path.join(missionDir(a.projectRoot, a.missionId), 'checkpoints');
    for (let i = 0; i < KEEP_CHECKPOINTS + 2; i += 1) await writeCheckpoint({ ...a, trigger: `c${i}` });
    fs.writeFileSync(path.join(dir, 'owner-notes.json'), '{"keep":"me"}'); // not a managed <seq>.json name
    await writeCheckpoint({ ...a, trigger: 'last' });
    const names = fs.readdirSync(dir).sort();
    const seqs = names.filter((n) => /^\d+\.json$/.test(n)).map((n) => parseInt(n, 10));
    expect(seqs).toHaveLength(KEEP_CHECKPOINTS); // superseded ones are gone ...
    expect(Math.min(...seqs)).toBe(Math.max(...seqs) - KEEP_CHECKPOINTS + 1); // ... exactly the oldest ones, contiguous newest kept
    expect(names).toContain('owner-notes.json'); // ... but an unowned file in the same directory is untouched
    expect(latestCheckpoint(a.projectRoot, a.missionId)).toMatchObject({ trigger: 'last', seq: Math.max(...seqs) }); // resume still works
    expect(fs.readdirSync(path.join(missionDir(b.projectRoot, b.missionId), 'checkpoints')).filter((n) => /^\d+\.json$/.test(n))).toHaveLength(2); // other mission untouched
  });
  it('[b24-207-spool] a spooled event is retired only after it is applied to the journal; a live writer\'s temp file stays, an abandoned one goes, foreign files stay', async () => {
    const c = await setup('s1');
    const dir = missionDir(c.projectRoot, c.missionId);
    const claimed = path.join(dir, 'pending.draining-1-1.jsonl');
    fs.writeFileSync(claimed, `${JSON.stringify({ kind: 'delay.note', dedupeKey: 'b24-207', data: { n: 1 } })}\n`);
    const liveTmp = path.join(dir, `pending.jsonl.${process.pid}.${Date.now()}.tmp`);
    const deadTmp = path.join(dir, 'pending.jsonl.1.2.tmp');
    const foreign = path.join(dir, 'pending.notes.txt');
    fs.writeFileSync(liveTmp, 'x'); fs.writeFileSync(deadTmp, 'x'); fs.writeFileSync(foreign, 'mine');
    const old = new Date(Date.now() - 5 * 60_000); fs.utimesSync(deadTmp, old, old);
    expect(await drainSpool(c.projectRoot, c.missionId)).toBe(1);
    expect(readEvents(c.projectRoot, c.missionId).some((e) => e.kind === 'delay.note' && e.data.n === 1)).toBe(true); // applied first ...
    expect(fs.existsSync(claimed)).toBe(false); // ... then the superseded spool is retired
    expect(fs.existsSync(deadTmp)).toBe(false); // abandoned > 60 s
    expect(fs.existsSync(liveTmp)).toBe(true); // a live writer may still rename it
    expect(fs.readFileSync(foreign, 'utf8')).toBe('mine'); // not ours
  });
});
