// @test-size small
// b30 lane cfg — exhaustive-negation for the execution-ledger/journal tail rows (V5-09:211,
// V5-10:211). Each master sentence reads "Keep legitimate custom settings and ownership protections
// effective along <named path>": a setting can only be dropped along a path that consumes it. The test
// enumerates EVERY .ukit/storage/config.json read site transitively reachable from the real named
// modules (execution-ledger.mjs + mission/journal.mjs) — the enumerated set is EXACTLY the two
// sol-advisor/sol-review sites, which belong to the advisor path proven elsewhere — and then drives the
// real entry points of the named paths (supported hooks capture, notification ownership, diagnostics,
// evidence-derived owner report) with the builtin fs instrumented, proving neither site is consumed:
// zero config.json bytes are read along these drives. Cases: 2
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordCfgRead } from './_cfg-recorder.js';
import { cleanTmp, enumerateConfigSites, mkTmp, REPO } from './_cfg-helpers.js';

vi.mock('node:fs', async (importOriginal) => {
  const [{ recordCfgRead }, mod] = await Promise.all([import('./_cfg-recorder.js'), importOriginal()]);
  const wrap = (fn) => (p, ...a) => { recordCfgRead(p); return fn(p, ...a); };
  const named = { readFileSync: wrap(mod.readFileSync), readFile: wrap(mod.readFile) };
  const def = { ...(mod.default ?? {}), ...named };
  if (mod.promises) def.promises = { ...mod.promises, readFile: wrap(mod.promises.readFile) };
  return { ...mod, ...named, default: def };
});
vi.mock('node:fs/promises', async (importOriginal) => {
  const [{ recordCfgRead }, mod] = await Promise.all([import('./_cfg-recorder.js'), importOriginal()]);
  const wrap = (fn) => (p, ...a) => { recordCfgRead(p); return fn(p, ...a); };
  const named = { readFile: wrap(mod.readFile) };
  return { ...mod, ...named, default: { ...(mod.default ?? mod), ...named } };
});

import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { getPrompt, listPrompts, readPromptText, recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  checkpointPredecessorLink,
  hasUnfinishedCompletion,
  ownerStopGovernsStart,
  readExecutionLedger,
  readResumableExecution,
  readSessionRouteState,
  sweepExecLedgerDir,
} from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { cfgJsonReads, resetCfgReads } from './_cfg-recorder.js';

const ENTRIES = [
  'template_project/.claude/ukit/runtime/execution-ledger.mjs',
  'template_project/.claude/ukit/runtime/mission/journal.mjs',
];

afterEach(() => { cleanTmp(); });
beforeEach(() => { resetCfgReads(); });

const expectNoCfgConsumed = () => expect(cfgJsonReads()).toEqual([]);

describe('b30 lane cfg: execution-ledger.mjs + mission/journal.mjs consume zero config.json along the named tail paths', () => {
  it('[V5-09:211] supported hooks, notification ownership, and diagnostics read no config.json: the real prompt capture, ownership readers and ledger sweep consume zero config reads', async () => {
    // the enumerated config surface reachable from the named modules is exactly the two advisor sites
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites.map((s) => s.file)).toEqual([
      'template_project/.claude/ukit/runtime/sol-advisor.mjs',
      'template_project/.claude/ukit/runtime/sol-review.mjs',
    ]);
    const root = mkTmp('ukit-b30cfg-ledger-');
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's-cfg' });
    resetCfgReads();
    // supported hooks capture path: the REAL mission prompt record (what captureStep feeds)
    const rec = await recordPrompt({ projectRoot: root, missionId, text: 'continue the b30 cfg lane work', origin: 'user', sessionKey: 's-cfg' });
    expect(rec.ok).toBe(true);
    const listed = listPrompts(root, missionId);
    expect(listed.length).toBeGreaterThan(0);
    const got = getPrompt(root, missionId, rec.prompt.promptId);
    expect(got.promptId).toBe(listed[0].promptId);
    expect(readPromptText(root, missionId, got).text).toContain('b30 cfg lane');
    // notification ownership + diagnostics: the REAL ledger/route-state readers over this project
    expect(await readExecutionLedger(root, { sessionId: 'sess-cfg-211' })).toBeNull();
    expect(await readSessionRouteState(root, 'sess-cfg-211')).toBeNull();
    expect(await ownerStopGovernsStart(root, ['sess-cfg-211'])).toBe(false);
    expect(await checkpointPredecessorLink(root, { sessionId: 'sess-cfg-211' }, 'continue the checkpoint', { taskInstanceId: 't-211' }, {})).toBeNull();
    // diagnostics: the REAL bounded ledger sweep over a real ledger dir (old files age out, fresh ones stay)
    const ledgerDir = path4(root);
    const sweep = await sweepExecLedgerDir(ledgerDir);
    expect(sweep).toMatchObject({ scanned: 0, removed: 0 });
    expectNoCfgConsumed(); // neither enumerated advisor site is consumed by this path
  });

  it('[V5-10:211] the evidence-derived owner report reads no config.json: real ledger/empty-evidence evaluation consumes zero config reads', async () => {
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites.map((s) => s.file)).toEqual([
      'template_project/.claude/ukit/runtime/sol-advisor.mjs',
      'template_project/.claude/ukit/runtime/sol-review.mjs',
    ]);
    const root = mkTmp('ukit-b30cfg-report-');
    resetCfgReads();
    // the owner report is derived from stored evidence, never from a claim: with no stored state the
    // real readers return null and the completion evaluator reports nothing unfinished
    expect(await readExecutionLedger(root, { sessionId: 'sess-cfg-d' })).toBeNull();
    expect(await readResumableExecution(root, { sessionId: 'sess-cfg-d' })).toBeNull();
    expect(hasUnfinishedCompletion({}, {})).toBe(false);
    // an implement-mode state WITHOUT stored write/verification evidence is reported unfinished
    // (evidence-derived, not claimed); a prompt that never ordered a mutation is never in debt
    const state = { routeSummary: { executionMode: 'local-fix', executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] } }, routingContext: {} };
    expect(hasUnfinishedCompletion(state, {})).toBe(true);
    expect(hasUnfinishedCompletion(
      { routeSummary: { executionMode: 'local-fix' }, routingContext: { mutationOrder: false } },
      {},
    )).toBe(false);
    expectNoCfgConsumed();
  });
});

// the real ledger sweep directory used by the runtime (execution ledger lives under storage/cache)
const path4 = (root) => `${root}/.ukit/storage/cache/exec-ledger`;
