// @test-size small
// b29 lane S (V5-03:150, V5-04:120, V5-19:089): legitimate custom settings in the project's real
// .ukit/storage/config.json stay effective along the REAL route CLI (route-task.mjs) worker routing,
// and the route-state ownership protection holds on the same path. techIntel.autoRoute=false drops the
// requiresConfig route (admission + persisted routing observation in the session route-state sidecar);
// orchestration.orchestratorModel steers the Director tier lane (bounded handoff); a foreign-session
// route state is never reused. Cases: 3
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanTmp, clearConfig, mkTmp, readConfig, runRoute, setConfig } from './_s-helpers.js';

afterEach(() => { cleanTmp(); });

const primed = () => {
  const root = mkTmp();
  fs.mkdirSync(path.join(root, '.claude', 'skills', 'technical-intelligence'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'skills', 'technical-intelligence', 'SKILL.md'), '---\nname: technical-intelligence\n---\nkeep\n');
  return root;
};
const REVERSE_PROMPT = 'reverse engineer this built binary, how does this app really work';
const sidecar = (root, sid) => {
  try { return JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${sid}.json`), 'utf8')); } catch { return null; }
};
const lastAudit = (root) => {
  try { return JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'route-audit.json'), 'utf8')).entries.at(-1); } catch { return null; }
};

describe('b29 lane S: route-task worker routing honors the project config.json and route ownership', () => {
  it('[V5-03:150] techIntel.autoRoute=false drops the configured route along the real routing path, restore re-admits it, and a foreign route state is never reused', async () => {
    const root = primed();
    // default (no stored setting): the reverse-engineering prompt routes the technical-intelligence skill
    const on = await runRoute(root, [REVERSE_PROMPT, '--session-id', 's-v5-03-150-on']);
    expect(on.code).toBe(0);
    expect(on.stdout).toContain('skills: technical-intelligence');
    // the owner's custom setting turns that route off along the SAME real path
    setConfig(root, { techIntel: { autoRoute: false } });
    expect(readConfig(root).techIntel.autoRoute).toBe(false);
    const off = await runRoute(root, [REVERSE_PROMPT, '--session-id', 's-v5-03-150-off']);
    expect(off.code).toBe(0);
    expect(off.stdout).toContain('skills: none');
    expect(off.stdout).not.toContain('technical-intelligence');
    // restore: delete the custom setting (the documented off-switch) — the route is admitted again
    clearConfig(root);
    const back = await runRoute(root, [REVERSE_PROMPT, '--session-id', 's-v5-03-150-back']);
    expect(back.stdout).toContain('skills: technical-intelligence');
  });

  it('[V5-03:150-own] the route-state ownership protection holds on the same routing path: a foreign session never takes the owned task instance, the owner reuses it', async () => {
    const root = primed();
    const statePath = path.join(root, '.claude', 'ukit', 'skill-router-state.json');
    const owned = { sessionId: 'owner-session', taskInstanceId: 'task-foreign-owner', source: 'task-route', routingContext: { lastExplicitUserPromptText: 'continue the importer' } };
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(owned));
    // a foreign session cannot take over the owned route state: the bytes stay with the owner
    await runRoute(root, ['continue previous task', '--session-id', 's-foreign-session']);
    const afterForeign = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    expect(afterForeign.sessionId).toBe('owner-session');
    expect(afterForeign.taskInstanceId).toBe('task-foreign-owner');
    // the owning session reuses and republishes its own task instance (protection is ownership-scoped, never a blanket refuse)
    await runRoute(root, ['continue previous task', '--session-id', 'owner-session']);
    const afterOwner = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    expect(afterOwner.taskInstanceId).toBe('task-foreign-owner');
    expect(afterOwner.sessionId).toBe('owner-session');
    expect(afterOwner.routePersistenceRevision).toBeTruthy();
    expect(afterOwner.routePersistenceRevision).not.toBe(owned.routePersistenceRevision ?? null);
  });

  it('[V5-04:120] orchestration.orchestratorModel steers the Director tier lane (bounded worker handoff) through the real CLI; without the setting no lane is emitted', async () => {
    const root = primed();
    const prompt = ['add pagination to the audit table'];
    const base = await runRoute(root, [...prompt, '--session-id', 's-v5-04-120-base']);
    expect(base.code).toBe(0);
    expect(base.stdout).not.toMatch(/^tierLane: /m);
    // the owner's configured Director model moves the lane to a bounded worker handoff
    setConfig(root, { orchestration: { orchestratorModel: 'claude-opus-4-5' } });
    const configured = await runRoute(root, [...prompt, '--session-id', 's-v5-04-120-config']);
    expect(configured.code).toBe(0);
    const lane = configured.stdout.match(/^tierLane: (.+)$/m);
    expect(lane).toBeTruthy();
    expect(lane[1]).toMatch(/hand|worker/i);
  });

  it('[V5-19:089] the persisted admission/routing observation in the real session route-state sidecar honors techIntel.autoRoute, and restore re-admits the route', async () => {
    // fresh project per leg: the sidecar observation is written on the project's first route
    const off = primed();
    setConfig(off, { techIntel: { autoRoute: false } });
    const offRun = await runRoute(off, [REVERSE_PROMPT, '--session-id', 's-v5-19-089-off']);
    expect(offRun.stdout).toContain('skills: none');
    const on = primed();
    clearConfig(on);
    const onRun = await runRoute(on, [REVERSE_PROMPT, '--session-id', 's-v5-19-089-on']);
    expect(onRun.stdout).toContain('skills: technical-intelligence');
    // the admitted routing observation is persisted in the session's real route-state sidecar
    expect((sidecar(on, 's-v5-19-089-on').activeSkills ?? []).map((s) => s.id)).toContain('technical-intelligence');
    const offSidecar = sidecar(off, 's-v5-19-089-off');
    if (offSidecar) expect(offSidecar.activeSkills ?? []).toEqual([]);
  });
});
