// @test-size small
// b29 lane S (V5-04:089, V5-07:211, V5-10:059, V5-20:089): project-owned settings in the real
// .ukit/storage/config.json stay effective along the real index query CLI (index.fusion), the real
// sol advisor lane (solReview.enabled / solReview.advisor.enabled are separately supported), and the
// goal provider-availability reconciliation (orchestration.routeCooldownMs through the mission dispatch
// completion). Every leg restores the config. Cases: 3
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanTmp, makeRepo, refresh, query, BASE_FILES } from '../b28/_a28-helpers.js';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { dispatchStart, dispatchEnd } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { runAdvise } from '../../../template_project/.claude/ukit/runtime/sol-advisor.mjs';
import { clearConfig, configPath, setConfig } from './_s-helpers.js';

afterEach(() => { cleanTmp(); cleanRoots(); process.exitCode = 0; });

const events = (root) => fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl'), 'utf8')
  .trim().split('\n').map((l) => JSON.parse(l));

describe('b29 lane S: provider and advisor settings stay effective along their real product paths', () => {
  it('[V5-04:089] the project-owned index.fusion setting stays effective along the real query CLI dependency-ready query work, and never leaks to a project without it', async () => {
    const a = makeRepo(BASE_FILES);
    expect(refresh(a).status).toBe(0);
    setConfig(a, { index: { fusion: true } });
    const weak = 'beta module overview details please';
    // control: an identical project without the stored setting writes no fusion telemetry
    const b = makeRepo(BASE_FILES);
    expect(refresh(b).status).toBe(0);
    expect(query(b, weak).status).toBe(0);
    expect(fs.existsSync(path.join(b, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl'))).toBe(false);
    // project A: the same weak query through the same real CLI is fused (vector lane merged, rrf)
    const q = query(a, weak);
    expect(q.status).toBe(0);
    const last = events(a).at(-1);
    expect(last.mode).toBe('index-query');
    expect(last.lanes.vector.hits).toBeGreaterThanOrEqual(1);
    expect(last.merge).toBe('rrf');
    // an incremental index update absorbs an edit and the setting still steers the next query
    fs.writeFileSync(path.join(a, 'src/beta.js'), 'export function renderGadget() {\n  return 22;\n}\n');
    expect(refresh(a, ['--changed', 'src/beta.js']).status).toBe(0);
    query(a, weak);
    expect(events(a).at(-1).mode).toBe('index-query');
    // control stays clean across its own queries too
    query(b, weak);
    expect(fs.existsSync(path.join(b, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl'))).toBe(false);
  });

  it('[V5-07:211] solReview.enabled and the separately supported solReview.advisor.enabled each disable the real advisor lane from the project config; restore re-arms it', async () => {
    const c = await setup('sol-s1');
    const root = c.projectRoot;
    setConfig(root, { solReview: { enabled: false } });
    const off = await runAdvise({ projectRoot: root, sessionId: 'sol-s1', stage: 'implementation', question: 'is this correct?' });
    expect(off.status).toBe('failed');
    expect(off.reason).toBe('disabled (solReview.enabled/advisor.enabled=false)');
    // the ukit:advisor surface has its OWN switch: advisor.enabled=false alone disables it
    setConfig(root, { solReview: { enabled: true, advisor: { enabled: false } } });
    const advisorOff = await runAdvise({ projectRoot: root, sessionId: 'sol-s1', stage: 'implementation', question: 'is this correct?' });
    expect(advisorOff.status).toBe('failed');
    expect(advisorOff.reason).toBe('disabled (solReview.enabled/advisor.enabled=false)');
    // restore (no stored setting): the lane is live again — the call now passes the disabled gate
    clearConfig(root);
    const live = await runAdvise({ projectRoot: root, sessionId: 'sol-s1', stage: 'implementation', question: '' });
    expect(live.status).toBe('usage');
    expect(live.reason).toBe('--question required');
  });

  it('[V5-10:059 and V5-20:089] orchestration.routeCooldownMs steers the provider-availability cooldown written by the real dispatch completion; restore returns the shipped default', async () => {
    const c = await setup('cd-s1');
    const dispatchAndFail = async () => {
      const started = await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'cd-s1', toolUseId: 'tu-cd-1', description: 'worker work', tier: 'code' });
      expect(started.ok !== false).toBe(true);
      return dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'cd-s1', toolUseId: 'tu-cd-1', status: 'failed', resultText: 'usage limit reached: insufficient quota' });
    };
    // the owner's custom cooldown: the route.unavailable window carries the configured duration
    setConfig(c.projectRoot, { orchestration: { routeCooldownMs: 123456 } });
    const before = Date.now();
    const r = await dispatchAndFail();
    expect(r.ok).toBe(true);
    const evs = fs.readFileSync(path.join(c.projectRoot, '.ukit', 'storage', 'mission', c.missionId, 'events.jsonl'), 'utf8')
      .trim().split('\n').map((l) => JSON.parse(l));
    const unavailable = evs.filter((e) => e.kind === 'route.unavailable');
    expect(unavailable).toHaveLength(1);
    expect(unavailable[0].data.tier).toBe('code');
    expect(unavailable[0].data.reason).toBe('quota');
    expect(unavailable[0].data.until).toBeGreaterThanOrEqual(before + 123456);
    expect(unavailable[0].data.until).toBeLessThanOrEqual(Date.now() + 123456);
    // restore (no stored setting): a new failing dispatch gets the shipped 15-minute window
    clearConfig(c.projectRoot);
    expect(fs.existsSync(configPath(c.projectRoot))).toBe(false);
    const started = await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'cd-s1', toolUseId: 'tu-cd-2', description: 'worker work', tier: 'lite' });
    expect(started.ok !== false).toBe(true);
    const before2 = Date.now();
    await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'cd-s1', toolUseId: 'tu-cd-2', status: 'failed', resultText: '429 rate limit exceeded' });
    const evs2 = fs.readFileSync(path.join(c.projectRoot, '.ukit', 'storage', 'mission', c.missionId, 'events.jsonl'), 'utf8')
      .trim().split('\n').map((l) => JSON.parse(l));
    const second = evs2.filter((e) => e.kind === 'route.unavailable').at(-1);
    expect(second.data.until).toBeGreaterThanOrEqual(before2 + 15 * 60 * 1000 - 1000);
    expect(second.data.until).toBeLessThanOrEqual(Date.now() + 15 * 60 * 1000);
  });
});
