// b48 lane 5: the packed candidate against the published 5.2.83, whose behaviour on the same fixed inputs is recorded in
// docs/release/evidence/v5-b48-l5-baseline-5.2.83.json (tarball digest and command inside). Each case runs the inputs again.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DRIVES, IDEAS } from './l5-baseline.js';
import { REPO, mkBase, packPrefix, readJson } from './l5-installed.js';
import { RETIRED, RETIRED_EDITED, RETIRED_HOOK } from './l5-update.js';

const WIN = process.platform === 'win32';
const record = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-baseline-5.2.83.json'));
const was = record.observed;
let base; let prefix;
const now = async (name) => { const b = path.join(base, name); fs.mkdirSync(b); return JSON.parse(JSON.stringify(await DRIVES[name](prefix, b))); };
beforeAll(() => { base = mkBase('match'); prefix = packPrefix(base); }, 300_000);
afterAll(() => { fs.rmSync(base, { recursive: true, force: true }); });

it.skipIf(WIN)('V5-15:356 the same precise read and edits give the bytes and refusals the published version gave', async () => {
  const r = await now('readAndEdit');
  expect(record).toMatchObject({ version: '5.2.83', package: '@ngockhoale/ukit', tarballSha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
  // The recording is a real one: the unique anchor was patched, the unsafe ones were refused without a write.
  expect([was.readAndEdit.edits.unique.exit, was.readAndEdit.edits.ambiguous.exit, was.readAndEdit.edits.outside]).toEqual([0, 1, { exit: 1, created: false }]);
  expect(was.readAndEdit.edits.ambiguous.sha).not.toBe(was.readAndEdit.edits.unique.sha);
  expect(r).toEqual(was.readAndEdit);
}, 120_000);

it.skipIf(WIN)('V5-15:379 V5-15:161 the same prompts and commands get the recommendation, permission verdicts and scope of the published version', async () => {
  const r = await now('decide');
  const deny = Object.entries(was.decide.verdicts).filter(([, v]) => v.some((x) => x.decision === 'deny')).map(([k]) => k);
  expect(deny).toEqual(['wipeRoot', 'wipeHome', 'forcePush']);
  expect(new Set(Object.values(was.decide.routes).map((x) => x.recommendation)).size).toBe(5);
  // One intended difference: a plain "explain" no longer asks for a SQL skill. Without a skill the question is a plain read.
  expect(was.decide.routes.question).toMatchObject({ mode: 'informational', skills: ['sql-optimization-patterns'] });
  expect(r.routes).toEqual({ ...was.decide.routes, question: { ...was.decide.routes.question, policy: null, recommendation: 'task=simple | docs=[MEMORY.md]', skills: [] } });
  expect(r.verdicts).toEqual(was.decide.verdicts);
  expect(r.scope).toEqual(was.decide.scope); // one obligation, whatever was recommended in between
  expect(r.scope.texts.map((t) => t.split('|').at(-1))).toEqual(['Fix the empty list crash in src/a.js']);
}, 180_000);

it.skipIf(WIN)('V5-15:310 an adjacent idea stays an optional item, with no authority over the required work, as in the published version', async () => {
  const r = await now('ideas');
  const idea = (o) => o.texts.filter((t) => IDEAS.some((i) => t.includes(i)));
  expect(idea(r.after).map((t) => t.split('|')[0]).sort()).toEqual(['deferred', 'suggestion']);
  // Two obligations are counted; proving those two closes the task although neither idea was done, and no source moved.
  expect([r.before.requirements.total, r.before.open, r.after.verdict, r.sourceUntouched]).toEqual([2, 2, 'closable', true]);
  expect(r).toEqual(was.ideas);
}, 120_000);

it.skipIf(WIN)('V5-15:333 V5-15:121 three independent runs, the worker budget of three machines and the CI trigger match the published version', async () => {
  const r = await now('runners');
  expect(was.runners.red.map((x) => x.verdict)).toEqual(['FAIL', 'FAIL', 'FAIL']);
  expect(was.runners.green.map((x) => x.verdict)).toEqual(['PASS', 'PASS', 'PASS']);
  expect([r.red, r.green]).toEqual([was.runners.red, was.runners.green]);
  expect(r.machines).toEqual(was.runners.machines);
  expect(r.machines).toMatchObject({ apple: { budget: 8 }, hybridIntel: { budget: 8 }, container: { budget: 2, memLimitMb: 2048 } });
  expect(r.ci).toEqual(was.runners.ci);
  expect([r.ci.manualOnly.dryRun.outcome, r.ci.manualOnly.unasked.outcome, r.ci.onPush.dryRun.outcome, r.ci.onSchedule.dryRun.outcome]).toEqual(['DRY_RUN', 'BLOCKED', 'BLOCKED', 'BLOCKED']);
}, 300_000);

it.skipIf(WIN)('V5-13:310 V5-13:034 V5-15:034 an ordinary update of the same older project ends as it did with the published version, its ordinary caller observed before and after', async () => {
  const r = await now('update');
  expect(r.retired).toEqual({ [RETIRED]: { live: false, owned: false }, [RETIRED_EDITED]: { live: true, owned: false }, [RETIRED_HOOK]: { live: false, owned: false } });
  expect([was.update.callerBefore, r.callerBefore, r.callerAfter]).toEqual(Array(3).fill({ exit: 0, found: true }));
  expect([r.exit, r.reachedCandidate, r.editKept, r.ownerSkillKept, r.statusKept, r.provenance.everyOwnedFileExists]).toEqual([0, true, true, true, true, true]);
  // Two records are new in the install ledger: the operation that wrote it and where each side came from. Nothing else differs.
  expect(r).toEqual({ ...was.update, provenance: { ...was.update.provenance, keys: [...was.update.provenance.keys, 'operation', 'provenance'].sort() } });
}, 300_000);
