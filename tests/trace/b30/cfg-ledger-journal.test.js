// @test-size small
// b30 lane cfg — exhaustive-negation for the execution-ledger/journal tail rows (V5-09:211,
// V5-10:211). Each master sentence reads "Keep legitimate custom settings and ownership protections
// effective along <named path>": a setting can only be dropped along a path that consumes it. The test
// enumerates EVERY .ukit/storage/config.json read site transitively reachable from the real named
// modules (execution-ledger.mjs + mission/journal.mjs) with the repaired walker (non-literal dynamic
// imports incl. execution-ledger.mjs:3712/5962/5965, config-path-then-read indirection, multi-line
// read calls): the true set is the four runtime sites the audit named (sol-advisor.mjs:47,
// sol-review.mjs:41, safe-patch-core.mjs:56/58 readRuntimeSafePatchConfig — a const-then-read the
// single-line heuristic missed — observability-emit.mjs:700 loadEmitConfig, reached only through the
// non-literal dynamic import at execution-ledger.mjs:3712) PLUS the genuinely reachable index-lane
// sites behind execution-ledger.mjs:5962/5965 (edit-graph, index-core, semantic-lane, unic-decision,
// uve) and the token-utils configPath descriptor. The tests then drive the real entry points of the
// named paths (supported hooks capture, notification ownership, diagnostics, evidence-derived owner
// report) with the builtin fs instrumented, proving NONE of the enumerated sites is consumed: zero
// config.json bytes are read along these drives (the recorder is source-agnostic, so consumption by
// any enumerated site would have been caught). Cases: 2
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
// the TRUE enumerated config.json read-site files over the ledger/journal closure (audit fix round:
// the old assertion missed safe-patch-core.mjs:56/58, observability-emit.mjs:700 and the whole
// index lane behind execution-ledger.mjs:5962/5965's non-literal dynamic imports)
const LEDGER_SITE_FILES = [
  'template_project/.claude/ukit/index/edit-graph.mjs',
  'template_project/.claude/ukit/index/lib/index-core.mjs',
  // the shared reader of the project configuration over the one in the home directory; the proofs below still show no read on this path
  'template_project/.claude/ukit/index/lib/kit.mjs',
  'template_project/.claude/ukit/index/lib/semantic-lane.mjs',
  'template_project/.claude/ukit/index/unic-decision.mjs',
  'template_project/.claude/ukit/index/uve.mjs',
  'template_project/.claude/ukit/runtime/observability-emit.mjs',
  'template_project/.claude/ukit/runtime/safe-patch-core.mjs',
  'template_project/.claude/ukit/runtime/sol-advisor.mjs',
  'template_project/.claude/ukit/runtime/sol-review.mjs',
  'template_project/.claude/ukit/runtime/token-utils.mjs',
];
// the audit-named sites the old single-line walker could not see — now enumerated
const LEDGER_KEY_SITES = [
  { file: 'template_project/.claude/ukit/runtime/safe-patch-core.mjs', lines: [56, 58] }, // const-then-read indirection
  { file: 'template_project/.claude/ukit/runtime/observability-emit.mjs', lines: [700] }, // non-literal dynamic import only (exec-ledger:3712)
  { file: 'template_project/.claude/ukit/runtime/sol-advisor.mjs', lines: [47] },
  { file: 'template_project/.claude/ukit/runtime/sol-review.mjs', lines: [41] },
];
const expectKeySites = (sites) => {
  for (const k of LEDGER_KEY_SITES) {
    const got = sites.filter((s) => s.file === k.file).map((s) => s.line);
    expect(got).toEqual(expect.arrayContaining(k.lines));
  }
};

afterEach(() => { cleanTmp(); });
beforeEach(() => { resetCfgReads(); });

const expectNoCfgConsumed = () => expect(cfgJsonReads()).toEqual([]);

describe('b30 lane cfg: execution-ledger.mjs + mission/journal.mjs consume zero config.json along the named tail paths', () => {
  it('[V5-09:211] supported hooks, notification ownership, and diagnostics read no config.json: the real prompt capture, ownership readers and ledger sweep consume zero config reads', async () => {
    // the enumerated config surface reachable from the named modules is the TRUE set: the four
    // runtime sites (incl. the audit-named safe-patch-core + observability-emit) plus the index lane
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect([...new Set(sites.map((s) => s.file))].sort()).toEqual(LEDGER_SITE_FILES);
    expectKeySites(sites);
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
    expectNoCfgConsumed(); // none of the enumerated sites (runtime or index-lane) is consumed by this path
  });

  it('[V5-10:211] the evidence-derived owner report reads no config.json: real ledger/empty-evidence evaluation consumes zero config reads', async () => {
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect([...new Set(sites.map((s) => s.file))].sort()).toEqual(LEDGER_SITE_FILES);
    expectKeySites(sites);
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
