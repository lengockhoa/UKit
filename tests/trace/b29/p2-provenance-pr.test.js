// @test-size medium
// Lane P2 PR row V5-06:064: precise applicability and evidence are RETAINED on the admitted owner task. A real
// `ukit mission capture` (the owner admits the task) + `verify --run --files` record that binds its exact kind,
// command, requirement (reqId), owning task, run exit code, candidate HEAD and the file's exact bytes; a result
// for UNADMITTED scope is refused with its reason (plan.mjs unadmitted-expansion) and only after the owner
// accepts the expansion does the admitted x-<id> milestone retain its update. The retained evidence record
// survives unchanged across the plan operations. Cases: 1.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, gitRepo, cliAs, withEnv, graph, sessionDigest, missionOf } from '../b28/_p-helpers.js';
import { candidateOf, hashFile, producerOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const KEY = 'sess-p2pr';
const ENV = { UKIT_HARNESS: 'omp' };
const SENTENCE = 'Retain precise applicability and evidence on the admitted owner task.';
const CMD = 'node -e "process.exit(0)"';

it('[V5-06:064] precise applicability and evidence are retained on the admitted owner task (unadmitted scope is refused with its reason; the record survives plan writes)', async () => {
  const root = mkRoot();
  const head = gitRepo(root);
  const A = cliAs(root, KEY);
  // the owner admits the task: real capture of the row's sentence
  expect((await A('capture', SENTENCE)).code).toBe(0);
  expect((await A('controller', 'acquire')).code).toBe(0);
  // a real multi-step plan + a proposed (unadmitted) scope expansion
  fs.writeFileSync(path.join(root, 'plan.json'), JSON.stringify({ objective: 'P2 row check', milestones: [{ id: 'M1', title: 'main' }] }));
  expect((await A('plan', 'set', 'plan.json')).code).toBe(0);
  expect((await A('plan', 'expansion', 'propose', 'e1', 'widened scope')).code).toBe(0);
  const before = readPlan(root, missionOf(root));
  expect(before.expansions.some((x) => x.id === 'e1' && x.status === 'proposed')).toBe(true);

  const bytes = 'const marker = "p2pr";\n';
  fs.writeFileSync(path.join(root, 'f.js'), bytes);
  const canonical = producerOf({ sessionKey: KEY, controllerGeneration: 1, env: ENV });
  await withEnv(ENV, async () => {
    expect((await A('verify', 'AC-1', 'test', CMD, '--run', '--files', 'f.js')).code).toBe(0);
  });

  // precise applicability + evidence RETAINED on the admitted owner task: exact kind, command, requirement,
  // owning task, run exit code, candidate HEAD, producer and the file's exact bytes (per-file sha1)
  const readRec = async () => (await graph(root)).state.acs['AC-1'];
  let ac = await readRec();
  expect(ac.evidence).toHaveLength(1);
  let rec = ac.evidence[0];
  expect(rec).toMatchObject({ kind: 'test', ref: CMD, command: CMD, status: 'passed', runBound: { exitCode: 0, via: 'run' }, reqId: ac.reqId, taskId: ac.taskId, evidenceOwner: sessionDigest(KEY) });
  expect(rec.producer).toEqual(canonical);
  expect(rec.candidate).toEqual(candidateOf(root));
  expect(rec.candidate.head).toBe(head);
  expect(rec.files).toEqual(['f.js']);
  expect(rec.hashes['f.js']).toBe(hashFile(root, 'f.js'));

  // precise applicability: a result for UNADMITTED scope is refused with its reason, never recorded
  const refused = await A('plan', 'milestone', 'x-e1', 'done', 'result for unadmitted scope');
  expect(refused.code).toBe(1);
  expect(refused.out).toContain('unadmitted-expansion');
  expect(readPlan(root, missionOf(root)).milestones.some((m) => m.id === 'x-e1')).toBe(false);

  // the owner admits the expansion; the admitted owner task now retains the milestone update
  expect((await A('plan', 'expansion', 'accepted', 'e1')).code).toBe(0);
  expect((await A('plan', 'milestone', 'x-e1', 'done', 'owner-accepted scope completed')).code).toBe(0);
  const st = readPlan(root, missionOf(root));
  const x1 = st.milestones.find((m) => m.id === 'x-e1');
  expect(x1).toMatchObject({ id: 'x-e1', status: 'done', note: 'owner-accepted scope completed' });

  // the earlier evidence record is retained unchanged across the plan operations
  ac = await readRec();
  expect(ac.evidence).toHaveLength(1);
  rec = ac.evidence[0];
  expect(rec).toMatchObject({ ref: CMD, status: 'passed', evidenceOwner: sessionDigest(KEY), producer: canonical });
  expect(rec.hashes['f.js']).toBe(hashFile(root, 'f.js'));
  expect(rec.candidate.head).toBe(head);
});
