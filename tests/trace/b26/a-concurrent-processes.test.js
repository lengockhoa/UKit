// @test-size medium
// b26 lane A family 3 (V5-03:075): several OS processes run the real mission-capture hook at the same instant (released by a
// barrier file); the store lock / seq / claim / graph-conflict controls must keep owner steering intact and leave the
// established requirement, defaults and repository policy untouched. Cases: 2
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionRoot, readActive, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CHILD = path.join(path.dirname(fileURLToPath(import.meta.url)), '_capture-child.mjs');
const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const tmp = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); dirs.push(d); return d; };
const missionDirs = (root) => (fs.existsSync(missionRoot(root)) ? fs.readdirSync(missionRoot(root)).filter((n) => /^M-/.test(n)) : []);
const poll = async (cond, ms = 15000) => { const end = Date.now() + ms; while (!cond()) { if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 10)); } };

// One OS process per prompt; all block on the barrier until every child has loaded the hook, then are released together.
async function race(root, prompts, sessionKey = 's1') {
  const barrier = tmp('ukit-b26-barrier-');
  const procs = [];
  const kids = prompts.map((prompt, i) => new Promise((resolve, reject) => {
    const payload = JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt, session_id: sessionKey, ukit_harness: 'codex' });
    const p = spawn(process.execPath, [CHILD, root, barrier, String(i), payload], { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] });
    procs.push(p);
    let out = ''; let err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(JSON.parse(out)) : reject(new Error(`child ${i} exit ${code}: ${err}`))));
  }));
  // A barrier timeout must not leave children running against a temp dir the test is about to delete.
  try { await poll(() => prompts.every((_, i) => fs.existsSync(path.join(barrier, `ready-${i}`)))); } catch (e) { for (const p of procs) p.kill(); await Promise.allSettled(kids); throw e; }
  fs.writeFileSync(path.join(barrier, 'go'), '1');
  return Promise.all(kids);
}

const writeConfig = (root, cfg) => {
  const f = path.join(root, '.ukit', 'storage', 'config.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const text = `${JSON.stringify(cfg, null, 2)}\n`;
  fs.writeFileSync(f, text);
  return { f, text };
};
const STEERING = ['Also add pagination to the audit table.', 'Also add a dark mode toggle to the settings page.', 'Also add an export button to the billing page.', 'Also add a search box to the users page.'];

describe('b26 lane A: concurrent access across real OS processes', () => {
  it('[V5-03:075] four processes steering one task at once all persist, with unique ids, monotonic seq and unchanged defaults and policy', async () => {
    const root = tmp('ukit-b26-race-');
    const cfg = writeConfig(root, { mission: { enabled: true }, autonomy: { level: 'balanced' } });
    await captureStep({ projectRoot: root, payload: { prompt: 'Add a CSV export to the reports page.', session_id: 's1', ukit_harness: 'codex' } }); // established requirement
    const [missionId] = missionDirs(root);
    const results = await race(root, STEERING);
    expect(results).toEqual(STEERING.map(() => ({ code: 0 })));
    expect(missionDirs(root)).toEqual([missionId]); // no racer forked a second mission
    expect(readActive(root).activeMissionId).toBe(missionId);
    // owner steering: every racing prompt journaled exactly once under a distinct claimed id
    const users = listPrompts(root, missionId).filter((p) => p.origin === 'user');
    expect(users.map((p) => p.promptId).sort()).toEqual(['P-1', 'P-2', 'P-3', 'P-4', 'P-5']);
    expect(new Set(users.map((p) => p.text))).toEqual(new Set(['Add a CSV export to the reports page.', ...STEERING]));
    // store lock/seq control: gapless strictly increasing seq (a lost or doubled write would leave a gap or repeat) and unique dedupe keys
    const evs = readEvents(root, missionId);
    expect(evs.map((e) => e.seq)).toEqual(evs.map((_, i) => i + 1));
    const keys = evs.map((e) => e.dedupeKey).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
    // graph conflict control: each racer's requirement landed once, under its own id (a lost update would overwrite or merge ids)
    const reqs = Object.values((await loadGraph({ projectRoot: root, missionId })).state.reqs);
    const live = (re) => reqs.filter((r) => re.test(r.text) && r.status === 'active');
    for (const re of [/CSV export/, /pagination/, /dark mode/, /export button/, /search box/]) expect(live(re)).toHaveLength(1);
    expect(new Set(reqs.map((r) => r.id)).size).toBe(reqs.length);
    expect(reqs.filter((r) => r.status === 'active')).toHaveLength(5);
    // established defaults / repository policy are only read by the racers
    expect(fs.readFileSync(cfg.f, 'utf8')).toBe(cfg.text);
  }, 30000);

  it('[V5-03:075] repository policy that disables mission capture is honoured identically by every racing process', async () => {
    const root = tmp('ukit-b26-policy-');
    const cfg = writeConfig(root, { mission: { enabled: false }, autonomy: { level: 'conservative' } });
    const results = await race(root, STEERING);
    expect(results).toEqual(STEERING.map(() => ({ code: 0 })));
    expect(missionDirs(root)).toEqual([]); // no racer captured or created anything against the owner's policy
    expect(fs.readFileSync(cfg.f, 'utf8')).toBe(cfg.text);
  }, 30000);
});
