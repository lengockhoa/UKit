// @test-size small
// b30 lane cfg — the language/goal tail row (V5-20:120). The master sentence reads "Keep legitimate
// custom settings and ownership protections effective along normalized meaning and source-to-requirement
// mapping". The test (1) enumerates EVERY .ukit/storage/config.json read site transitively reachable
// from the real named modules (mission/language.mjs + mission/goal.mjs) — the enumerated set is EXACTLY
// goal.mjs's routeCooldownMs read (goal.mjs:423), which steers the route.unavailable window, not the
// mapping — (2) drives the real normalization/mapping + ownership path with the builtin fs instrumented
// and proves zero config.json bytes are consumed by it (the language policy reaches the mapping as an
// explicit caller parameter, never a disk read), and (3) proves the ONE real read is live: with the
// owner's real orchestration.routeCooldownMs in .ukit/storage/config.json, the real dispatchEnd
// cooldown window through goal.mjs:423 follows the stored setting, and without it the default applies.
// Cases: 2
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordCfgRead } from './_cfg-recorder.js';
import { cleanTmp, configJsonPath, enumerateConfigSites, mkTmp, REPO, setRealConfig } from './_cfg-helpers.js';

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

import { appendEvent, ensureMission, readEventsOfKinds } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  bindDelivery,
  buildMapping,
  detectLanguage,
  forceOf,
  getNormalized,
  literalsOf,
  putNormalized,
  reserveNormalized,
  resolveLanguagePolicy,
} from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { dispatchEnd, dispatchStart } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { cfgJsonReads, resetCfgReads } from './_cfg-recorder.js';

const ENTRIES = [
  'template_project/.claude/ukit/runtime/mission/language.mjs',
  'template_project/.claude/ukit/runtime/mission/goal.mjs',
];
const SHA = 'a'.repeat(64);

afterEach(() => { cleanTmp(); });
beforeEach(() => { resetCfgReads(); });

const expectNoCfgConsumed = () => expect(cfgJsonReads()).toEqual([]);

const SOURCE = '# Master\n\n## 001 · Settings\n\nKeep `ukit.config.json` settings effective. MUST verify.\n';
const ENGLISH = '# Master\n\n## 001 · Settings\n\nKeep `ukit.config.json` settings effective. MUST verify.\n';

describe('b30 lane cfg: mission/language.mjs + mission/goal.mjs normalized meaning and source-to-requirement mapping', () => {
  it('[V5-20:120] the enumerated config surface is exactly goal.mjs:423 and the real normalization/mapping + ownership path consumes zero config reads', async () => {
    // enumeration: language.mjs contributes NOTHING; the only reachable read is goal.mjs:423's routeCooldownMs
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites.map((s) => s.file)).toEqual(['template_project/.claude/ukit/runtime/mission/goal.mjs']);
    expect(sites).toHaveLength(1);
    expect(sites[0].text).toContain('routeCooldownMs');
    const root = mkTmp('ukit-b30cfg-lang-');
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's-cfg' });
    resetCfgReads();
    // normalized meaning + mapping: the language policy arrives as an explicit caller parameter (the
    // caller's real config object), never a disk read along this path
    expect(resolveLanguagePolicy({ language: { operating: 'en', delivery: 'vi' } })).toEqual({ operating: 'en', delivery: 'vi' });
    expect(bindDelivery({ projectRoot: root, missionId, config: { language: { delivery: 'vi' } } })).toMatchObject({ delivery: 'vi' });
    expect(detectLanguage('đã sửa xong lỗi này rồi').lang).toBe('vi');
    expect(literalsOf('Keep `ukit.config.json` and the version 5.2.74 intact.')).toEqual(expect.arrayContaining(['`ukit.config.json`', '5.2.74']));
    expect(forceOf('MUST verify the result.')).toContain('mandatory');
    const map = buildMapping(SOURCE, ENGLISH);
    expect(map.coverage.mapped).toBeGreaterThan(0);
    // the normalized record is stored under the real mission (budget = one call per sha)
    const reserve = reserveNormalized({ projectRoot: root, missionId, sha: SHA, owner: 's-cfg' });
    expect(reserve.status).toBe('reserved');
    const put = putNormalized({ projectRoot: root, missionId, sha: SHA, english: ENGLISH.trim(), mapping: map.mapping, source: SOURCE, producer: 's-cfg' });
    expect(put.ok).toBe(true);
    expect(getNormalized(root, missionId, SHA).english).toBe(ENGLISH.trim());
    // ownership protection along the goal path: a foreign session never ends another session's dispatch
    const start = await dispatchStart({ projectRoot: root, missionId, sessionKey: 'owner-s', engine: 'claude', toolUseId: 'tu-120', tier: 'code', description: 'cfg lane dispatch' });
    expect(start.ok).toBe(true);
    const foreign = await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'tu-120', status: 'completed', sessionKey: 'foreign-s' });
    expect(foreign).toMatchObject({ ok: false, reason: 'foreign-dispatch', ownerSession: 'owner-s' });
    const own = await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'tu-120', status: 'completed', sessionKey: 'owner-s' });
    expect(own.ok).toBe(true);
    // the completed mapping/ownership drive consumed zero config.json bytes: goal.mjs:423 was never reached
    expectNoCfgConsumed();
  });

  it('[V5-20:120-live] the one real read is live: orchestration.routeCooldownMs in the real .ukit/storage/config.json steers the real goal.mjs cooldown window, restore falls back to the default', async () => {
    const configured = mkTmp('ukit-b30cfg-coolA-');
    const midA = ensureMission({ projectRoot: configured, sessionKey: 's-cfg' }).missionId;
    setRealConfig(configured, { orchestration: { routeCooldownMs: 120_000 } }); // the owner's REAL stored key
    const bare = mkTmp('ukit-b30cfg-coolB-');
    const midB = ensureMission({ projectRoot: bare, sessionKey: 's-cfg' }).missionId;

    // configured project: a failed dispatch on a real capacity failure opens route.unavailable for the STORED window
    await dispatchStart({ projectRoot: configured, missionId: midA, sessionKey: 'owner-s', engine: 'claude', toolUseId: 'tu-A', tier: 'code', description: 'quota probe' });
    const endA = await dispatchEnd({ projectRoot: configured, missionId: midA, toolUseId: 'tu-A', status: 'failed', resultText: 'usage limit reached (quota)', sessionKey: 'owner-s' });
    expect(endA.ok).toBe(true);
    const evA = readEventsOfKinds(configured, midA, ['route.unavailable']).at(-1);
    expect(evA.data.tier).toBe('code');
    expect(evA.data.reason).toBe('quota');
    const windowA = evA.data.until - Date.now();
    expect(windowA).toBeGreaterThan(118_000);
    expect(windowA).toBeLessThanOrEqual(121_000);
    // the real read happened through goal.mjs:423 against the project's real config.json
    expect(cfgJsonReads().some((p) => p === configJsonPath(configured))).toBe(true);

    // bare project: the same real path falls back to the documented default (15 min) with no stored key
    resetCfgReads();
    await dispatchStart({ projectRoot: bare, missionId: midB, sessionKey: 'owner-s', engine: 'claude', toolUseId: 'tu-B', tier: 'code', description: 'quota probe' });
    const endB = await dispatchEnd({ projectRoot: bare, missionId: midB, toolUseId: 'tu-B', status: 'failed', resultText: 'usage limit reached (quota)', sessionKey: 'owner-s' });
    expect(endB.ok).toBe(true);
    const evB = readEventsOfKinds(bare, midB, ['route.unavailable']).at(-1);
    const windowB = evB.data.until - Date.now();
    expect(windowB).toBeGreaterThan(898_000);
    expect(windowB).toBeLessThanOrEqual(901_000);
  });
});
