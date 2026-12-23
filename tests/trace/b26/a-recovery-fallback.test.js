// @test-size small
// b26 lane A family 0: a material failure (missing steering material, missing verification receipt, missing master) yields an exact named recovery condition and no unsafe effect.
// Cases: 3
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir, missionRoot } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

async function cli(projectRoot, sessionKey, ...argv) {
  const lines = [];
  await runMission({ projectRoot, argv, sessionKey, log: (l) => lines.push(String(l)) });
  const code = process.exitCode ?? 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), code };
}
const hook = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, env: {}, payload: { hook_event_name: 'UserPromptSubmit', prompt, session_id: c.sessionKey } });
const missionDirs = (root) => fs.readdirSync(missionRoot(root)).filter((n) => /^M-/.test(n));
const bytes = (f) => (fs.existsSync(f) ? fs.readFileSync(f) : null);

describe('b26 lane A: exact recovery or fallback condition on a material failure', () => {
  it('[V5-01:179] a steering prompt whose material is missing stays pending with an exact re-ingest condition', async () => {
    const c = await setup('s1');
    await hook(c, 'Add a CSV export to the reports page.');
    await hook(c, 'Also build the importer described in the attached appendix `appendix-b.md`.');
    const pre = JSON.parse((await cli(c.projectRoot, 's1', 'close-check', '--json')).out);
    // exact condition: the missing file, the steering prompt that referenced it, the reason and the recovery step
    expect(pre.materials).toEqual([{ ref: 'appendix-b.md', promptId: 'P-2', reason: 'ENOENT' }]);
    expect(pre.items).toContain('missing material appendix-b.md (referenced by P-2, ENOENT); place it inside the project root - the next capture ingests it into this same task');
    expect(pre.verdict).toBe('not-closable');
    // no unsafe effect: the steering requirement itself is kept, not dropped
    const steer = Object.values((await loadGraph(c)).state.reqs).filter((r) => r.promptId === 'P-2');
    expect(steer.some((r) => /importer/.test(r.text) && r.status === 'active')).toBe(true);
    // recovery: the material appears and the next capture ingests it under the same mission
    fs.writeFileSync(path.join(c.projectRoot, 'appendix-b.md'), 'Importer must support CSV and JSON files.');
    await hook(c, 'Continue with the importer.');
    const post = JSON.parse((await cli(c.projectRoot, 's1', 'close-check', '--json')).out);
    expect(post.missionId).toBe(c.missionId);
    expect(post.materials).toEqual([]);
    expect(post.items.some((x) => /missing material/.test(x))).toBe(false);
    expect(missionDirs(c.projectRoot)).toEqual([c.missionId]);
    expect(listPrompts(c.projectRoot, c.missionId).some((p) => p.text === 'Importer must support CSV and JSON files.')).toBe(true);
  });

  it('[V5-09:240] final guard with a missing receipt names the exact prerequisite instead of accepting', async () => {
    const c = await setup('s1');
    fs.writeFileSync(path.join(c.projectRoot, 'plan.json'), JSON.stringify({ objective: 'ship 1.0.0', milestones: [{ id: 'publish', title: 'publish' }], releaseGates: ['release-verify'] }));
    expect((await cli(c.projectRoot, 's1', 'plan', 'set', 'plan.json')).code).toBe(0);
    expect((await cli(c.projectRoot, 's1', 'plan', 'candidate', 'cand-a', '1.0.0')).code).toBe(0);
    // material failure: the verification receipt for the candidate does not exist
    const refused = await cli(c.projectRoot, 's1', 'guard', 'npm', 'publish', '--tag', 'latest');
    expect([refused.out.split('\n')[0], refused.code]).toEqual(['[UKit] mission guard: REFUSED - release gate unmet (not-eligible; missing: release-verify). Do not publish.', 1]);
    expect(refused.out.split('\n').slice(1).join('\n')).toMatch(/release-verify: /); // and says why
    // no unsafe effect: nothing was accepted as released
    expect(readPlan(c.projectRoot, c.missionId).releases || []).toEqual([]);
    // recovery: recording exactly the named prerequisite turns the refusal into acceptance
    expect((await cli(c.projectRoot, 's1', 'plan', 'evidence', 'release-verify', 'rv-1')).code).toBe(0);
    expect(await cli(c.projectRoot, 's1', 'guard', 'npm', 'publish', '--tag', 'latest')).toEqual({ out: '[UKit] mission guard: allowed (publish command; no STOP, gates met).', code: 0 });
  });

  it('[V5-15:057] a missing --master keeps the binding unchanged and blocks with the exact reason', async () => {
    const c = await setup('s1');
    fs.writeFileSync(path.join(c.projectRoot, 'master.md'), 'Add a CSV export to the reports page.\n');
    const first = await cli(c.projectRoot, 's1', 'capture', '--master', 'master.md');
    expect([first.out.split('\n')[0], first.code]).toEqual(['[UKit] mission: prompt captured.', 0]);
    const files = ['active.json'].map((f) => path.join(missionRoot(c.projectRoot), f))
      .concat(['journal.jsonl', 'events.jsonl', 'graph.json'].map((f) => path.join(missionDir(c.projectRoot, c.missionId), f)));
    const before = files.map(bytes);
    // material failure: the referenced master does not exist
    const missing = path.join('docs', 'master-v2.md');
    expect(await cli(c.projectRoot, 's1', 'capture', '--master', missing)).toEqual({ out: '[UKit] mission: cannot read master file: ENOENT', code: 1 });
    // the binding (active session -> mission), journal, events and graph are byte-identical; no second mission
    expect(files.map(bytes)).toEqual(before);
    expect(missionDirs(c.projectRoot)).toEqual([c.missionId]);
    // recovery: once the named file exists, the same command binds it to the same mission with its exact digest
    fs.mkdirSync(path.join(c.projectRoot, 'docs'));
    const text = 'Add an audit log viewer to the admin page.\n';
    fs.writeFileSync(path.join(c.projectRoot, missing), text);
    const again = await cli(c.projectRoot, 's1', 'capture', '--master', missing);
    expect([again.out.split('\n')[0], again.code]).toEqual(['[UKit] mission: prompt captured.', 0]);
    const p2 = listPrompts(c.projectRoot, c.missionId).find((p) => p.promptId === 'P-2');
    expect(p2.textSha256).toBe(crypto.createHash('sha256').update(text).digest('hex'));
    expect(missionDirs(c.projectRoot)).toEqual([c.missionId]);
  });
});
