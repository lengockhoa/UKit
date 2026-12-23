// @test-size medium
// b26 lane F2: one real install (runInstallPipeline into a temp project, HOME isolated) drives the installed
// mission hook + close-check evaluator and the update ownership inventory (install.json + install journal).
// Cases: 9
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { runMission } from '../../../src/cli/commands/mission.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ENV_KEYS = ['HOME', 'USERPROFILE', 'UKIT_CODEX_PLUGIN', 'UKIT_SELF_IMPROVE', 'UKIT_TEST_FAULT_AT'];
const sha = (s) => createHash('sha256').update(s).digest('hex');
const TWO = 'Add a CSV export to the reports page.\nAlso add pagination to the audit table.';

let base; let proj; let meta; let journalFile; let cfg; let hookMod; let savedEnv; let warns;

const install = (version) => runInstallPipeline({ packageVersion: version, pathConfig: cfg, dryRun: false, homeDir: path.join(base, 'home') });

beforeAll(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b26-f2-')));
  fs.mkdirSync(path.join(base, 'home'));
  process.env.HOME = path.join(base, 'home');
  process.env.USERPROFILE = path.join(base, 'home');
  process.env.UKIT_CODEX_PLUGIN = 'off';
  process.env.UKIT_SELF_IMPROVE = '0';
  delete process.env.UKIT_TEST_FAULT_AT;
  proj = path.join(base, 'proj');
  fs.mkdirSync(proj);
  execFileSync('git', ['init', '-q'], { cwd: proj });
  meta = path.join(proj, '.claude/ukit/.ukit/install.json');
  journalFile = path.join(proj, '.claude/ukit/.ukit/install.journal.json');
  cfg = {
    projectRoot: proj,
    templatesRoot: path.join(REPO, 'template_project'),
    manifestPath: path.join(REPO, 'manifests', 'platform.full.yaml'),
    installMetaPath: meta,
    backupRoot: path.join(proj, '.claude/ukit/.ukit/backups'),
  };
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try { await install('9.9.0-f2'); } finally { log.mockRestore(); warn.mockRestore(); }
  // The evaluator under test is the installed copy, not the package source.
  hookMod = await import(pathToFileURL(path.join(proj, '.claude/hooks/mission-capture.mjs')).href);
}, 30000);

afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv ?? {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (base) fs.rmSync(base, { recursive: true, force: true });
});

beforeEach(() => {
  process.exitCode = 0;
  fs.rmSync(path.join(proj, '.ukit/storage/mission'), { recursive: true, force: true });
  warns = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation((m) => warns.push(String(m)));
});
afterEach(() => { vi.restoreAllMocks(); delete process.env.UKIT_TEST_FAULT_AT; process.exitCode = 0; });

async function cli(sk, ...argv) {
  const lines = [];
  await runMission({ projectRoot: proj, argv, sessionKey: sk, log: (l) => lines.push(String(l)) });
  const code = process.exitCode ?? 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), code };
}
// The hook's deadline is not under test here: a generous one keeps the capture of the 40 KB master from degrading
// to a no-op on a loaded machine (the release gate runs this file in parallel with other heavy lanes).
const hook = (sk, prompt) => hookMod.runHook({ projectRoot: proj, deadlineMs: 30000, env: {}, payload: { hook_event_name: 'UserPromptSubmit', prompt, session_id: sk } });
const closeJson = async (sk) => JSON.parse((await cli(sk, 'close-check', '--json')).out);
const missionDir = (id) => path.join(proj, '.ukit/storage/mission', id);
const inventory = () => JSON.parse(fs.readFileSync(meta, 'utf8'));
const inventoryPaths = () => inventory().files.map((f) => f.p);
const put = (rel, c) => { const a = path.join(proj, rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, c); };
const has = (rel) => fs.existsSync(path.join(proj, rel));
const seedInventory = (entries) => { const m = inventory(); m.files.push(...entries); fs.writeFileSync(meta, JSON.stringify(m, null, 2)); };
const backupsOf = (rel) => { const d = path.join(cfg.backupRoot, path.dirname(rel)); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.startsWith(`${path.basename(rel)}.`)) : []; };

describe('b26 F2: installed admission and end-to-end installed evaluator', () => {
  it('[V5-01:054] a second session restores the installed admission state and its next action', async () => {
    const installed = inventoryPaths();
    expect(installed).toContain('.claude/hooks/mission-capture.mjs');
    expect(installed.some((p) => p.startsWith('.claude/ukit/runtime/mission/'))).toBe(true);
    await hook('s1-054', TWO);
    const first = await closeJson('s1-054');
    // another session, no shared memory: only the persisted installed state
    const restored = (await cli('s2-054', 'restore')).out;
    expect(restored).toMatch(new RegExp(`^\\[mission ${first.missionId}\\] objective P-1: Add a CSV export to the reports page\\.`, 'm'));
    const lines = restored.split('\n');
    expect(lines).toContain('- R-1 (P-1) [active] Add a CSV export to the reports page');
    expect(lines).toContain('- R-2 (P-1) [active] Also add pagination to the audit table');
    expect(lines).toContain('NEXT: Start T-1: Add a CSV export to the reports page');
    expect((await cli('s2-054', 'raw', 'P-1')).out).toBe(TWO);
    // continuing from current state: the second session's next prompt joins the same admitted mission
    await hook('s2-054', 'Also add a date filter to the reports page.');
    const after = await closeJson('s2-054');
    expect(after.missionId).toBe(first.missionId);
    expect(after.requirements.total).toBe(3);
    expect((await cli('s1-054', 'restore')).out.split('\n')).toContain('- R-3 (P-2) [active] Also add a date filter to the reports page');
  });

  it('[V5-10:237] a cold reader in a second session reproduces the installed evaluator verdict and evidence', async () => {
    await hook('s1-237', TWO);
    expect((await cli('s1-237', 'verify', 'AC-1', 'review', 'rev-1')).code).toBe(0);
    const s1 = await closeJson('s1-237');
    const s2 = await closeJson('s2-237');
    expect(s2).toEqual(s1);
    expect(s2).toMatchObject({ verdict: 'not-closable', status: 'unverified', requirements: { total: 2, satisfied: 1 } });
    expect(s2.unverified).toEqual([{ id: 'R-2', reason: expect.any(String) }]);
    const r1 = s2.audit.find((a) => a.id === 'R-1');
    expect(r1).toMatchObject({ promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'review', ref: 'rev-1', taskRevision: expect.any(Number) }] });
    // the second session continues from that state: it adds only the missing evidence
    expect((await cli('s2-237', 'verify', 'AC-2', 'review', 'rev-2')).code).toBe(0);
    const done = await closeJson('s2-237');
    expect(done).toMatchObject({ verdict: 'closable', status: 'ok', requirements: { total: 2, satisfied: 2 } });
    expect(done.audit.find((a) => a.id === 'R-1')).toEqual(r1);
    expect(done.audit.find((a) => a.id === 'R-2').results).toMatchObject([{ acId: 'AC-2', kind: 'review', ref: 'rev-2' }]);
  });

  it('[V5-10:238] the installed evaluator is ready only when the install, the master and the evidence are all present', async () => {
    const master = `${TWO}\n\n\`\`\`\n${'x'.repeat(40000)}\n\`\`\`\n`;
    await hook('s1-238', master);
    // execution state missing: no verified evidence
    let r = await closeJson('s1-238');
    expect(r).toMatchObject({ verdict: 'not-closable', status: 'unverified' });
    expect(r.items).toEqual(['R-1: no verified AC evidence', 'R-2: no verified AC evidence', 'R-3: no verified AC evidence']);
    await cli('s1-238', 'verify', 'all', 'review', 'rev-1');
    expect(await closeJson('s1-238')).toMatchObject({ verdict: 'closable', status: 'ok' });
    // source missing: the stored master (over the inline limit, kept as a side file) is gone
    const side = path.join(missionDir(r.missionId), 'prompts', 'P-1.txt');
    const kept = fs.readFileSync(side);
    fs.rmSync(side);
    r = await closeJson('s2-238');
    expect(r).toMatchObject({ verdict: 'not-closable', status: 'refused' });
    expect(r.items).toEqual(['R-1: refused (source-prompt-incomplete, P-1)', 'R-2: refused (source-prompt-incomplete, P-1)', 'R-3: refused (source-prompt-incomplete, P-1)']);
    fs.writeFileSync(side, kept);
    expect(await closeJson('s2-238')).toMatchObject({ verdict: 'closable', status: 'ok' });
    // policy: a standing owner STOP keeps it not ready even with source and evidence present
    await hook('s1-238', 'STOP');
    r = await closeJson('s2-238');
    expect(r).toMatchObject({ verdict: 'not-closable', status: 'stopped', ownerStop: { promptId: 'P-2' } });
    expect(r.items).toEqual(['standing owner STOP (P-2)']);
  });

  it('[V5-10:238] policy that disables recording keeps the installed evaluator without a mission to close', async () => {
    const f = path.join(proj, '.ukit/storage/config.json');
    const before = fs.readFileSync(f, 'utf8');
    try {
      fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(before), mission: { enabled: false } }));
      await hook('s1-238p', TWO);
      const { out, code } = await cli('s1-238p', 'close-check', '--json');
      expect(code).toBe(1);
      expect(JSON.parse(out)).toMatchObject({ verdict: 'not-closable', status: 'no-mission', missionId: null });
    } finally { fs.writeFileSync(f, before); }
  });

  it('[V5-10:240] installed close-check with an unreadable evaluator state reports the exact fallback, never complete', async () => {
    await hook('s1-240', TWO);
    await cli('s1-240', 'verify', 'all', 'review', 'rev-1');
    const good = await closeJson('s1-240');
    expect(good.verdict).toBe('closable');
    const dir = missionDir(good.missionId);
    const graph = fs.readFileSync(path.join(dir, 'graph.json'), 'utf8');
    const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8');
    // recovery: an unreadable graph snapshot is rebuilt from the event log, same verdict and evidence
    fs.writeFileSync(path.join(dir, 'graph.json'), '{not json');
    expect(await closeJson('s2-240')).toEqual(good);
    fs.writeFileSync(path.join(dir, 'graph.json'), graph);
    // recovery: a torn last event line (crash mid-append) is ignored, the committed events still count
    fs.writeFileSync(path.join(dir, 'events.jsonl'), `${events}{torn line\n`);
    expect(await closeJson('s2-240')).toEqual(good);
    // fallback: both the snapshot and the event log lost -> exact reason, never closable
    fs.writeFileSync(path.join(dir, 'events.jsonl'), '{garbage\n');
    fs.rmSync(path.join(dir, 'graph.json'));
    const lost = await cli('s2-240', 'close-check', '--json');
    expect(lost.code).toBe(1);
    expect(JSON.parse(lost.out)).toMatchObject({ verdict: 'not-closable', status: 'unverified', items: ['no requirements recorded'] });
    // fallback: an unreadable active-mission pointer -> no mission, never closable
    fs.writeFileSync(path.join(proj, '.ukit/storage/mission/active.json'), '{bad');
    const none = await cli('s2-240', 'close-check', '--json');
    expect(none.code).toBe(1);
    expect(JSON.parse(none.out)).toMatchObject({ verdict: 'not-closable', status: 'no-mission', missionId: null });
  });
});

describe('b26 F2: update caller and ownership inventory', () => {
  it('[V5-13:054] a second update run continues from the persisted ownership inventory', async () => {
    const A = '.claude/skills/f2-old-a/SKILL.md';
    const B = '.claude/skills/f2-old-b/SKILL.md';
    put(A, 'a'); put(B, 'b');
    seedInventory([{ p: A, t: 'file', h: sha('a') }, { p: B, t: 'file', h: sha('b') }]);
    process.env.UKIT_TEST_FAULT_AT = 'pruneDone';
    await expect(install('9.9.1-f2')).rejects.toThrow('UKIT_TEST_FAULT: interrupted at pruneDone');
    delete process.env.UKIT_TEST_FAULT_AT;
    // persisted evidence: the interrupted caller (version, start, phase) and what it already removed
    const j = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
    expect(j).toMatchObject({ status: 'in-progress', phase: 'prune', version: '9.9.1-f2', pruned: [{ p: A, h: sha('a'), done: true }] });
    expect(has(A)).toBe(false);
    expect(has(B)).toBe(true);
    expect(inventoryPaths()).toEqual(expect.arrayContaining([A, B]));
    put(A, 'a'); // the owner recreates A with identical bytes before the next run
    const r = await install('9.9.1-f2');
    expect(r.interruptedRun).toEqual({ interrupted: true, phase: 'prune', startedAt: j.startedAt, version: '9.9.1-f2', plannedWrites: j.planned.length, prunedPaths: [A], operation: j.operation });
    expect(warns).toContain('[UKit] Note: a previous install/update was interrupted (phase: prune). Resuming safely — owner files are never re-deleted.');
    expect(r.prune).toEqual({ removed: 1, paths: [B], keptModified: [] });
    expect(fs.readFileSync(path.join(proj, A), 'utf8')).toBe('a');
    expect(has(B)).toBe(false);
    expect(fs.existsSync(journalFile)).toBe(false);
    expect(inventoryPaths()).not.toContain(A);
    expect(inventoryPaths()).not.toContain(B);
  });

  it('[V5-13:055] an update is ready to act on a file only when policy, the journal owner and the file hash agree', async () => {
    const outOfScope = 'src/f2-owner.js'; // policy: outside the prune scope
    const edited = '.claude/skills/f2-edited/SKILL.md'; // source: bytes differ from the recorded hash
    const done = '.claude/skills/f2-done/SKILL.md'; // execution state: an earlier run already removed it
    const ready = '.claude/skills/f2-ready/SKILL.md'; // all three hold
    put(outOfScope, 'owner'); put(edited, 'edited by owner'); put(done, 'recreated'); put(ready, 'ready');
    seedInventory([
      { p: outOfScope, t: 'file', h: sha('owner') },
      { p: edited, t: 'file', h: sha('as written') },
      { p: done, t: 'file', h: sha('recreated') },
      { p: ready, t: 'file', h: sha('ready') },
    ]);
    fs.writeFileSync(journalFile, JSON.stringify({ schemaVersion: 1, status: 'in-progress', phase: 'prune', startedAt: '2026-01-01T00:00:00.000Z', version: '9.9.1-f2', planned: [], pruned: [{ p: done, h: sha('recreated'), done: true }] }));
    const r = await install('9.9.2-f2');
    expect(r.prune).toEqual({ removed: 1, paths: [ready], keptModified: [edited] });
    expect(has(ready)).toBe(false);
    expect(backupsOf(ready)).toHaveLength(1);
    expect(fs.readFileSync(path.join(proj, outOfScope), 'utf8')).toBe('owner');
    expect(fs.readFileSync(path.join(proj, edited), 'utf8')).toBe('edited by owner');
    expect(fs.readFileSync(path.join(proj, done), 'utf8')).toBe('recreated');
    expect(warns).toContain(`[UKit] Note: kept obsolete path ${edited} — it was modified since UKit wrote it. Delete it manually if intended.`);
    expect(r.interruptedRun).toMatchObject({ phase: 'prune', version: '9.9.1-f2', prunedPaths: [done] });
  });

  it('[V5-13:057] a corrupt install journal falls back to conservative ownership and deletes nothing it cannot prove', async () => {
    const clean = '.claude/skills/f2-clean/SKILL.md';
    const edited = '.claude/skills/f2-edited2/SKILL.md';
    const owner = 'src/f2-owner2.js';
    put(clean, 'c'); put(edited, 'd edited'); put(owner, 'owner');
    seedInventory([{ p: clean, t: 'file', h: sha('c') }, { p: edited, t: 'file', h: sha('d') }, { p: owner, t: 'file', h: sha('owner') }]);
    fs.writeFileSync(journalFile, '\u0000garbage');
    const r = await install('9.9.3-f2');
    expect(r.interruptedRun).toEqual({ interrupted: true, phase: 'unknown', startedAt: null, version: null, plannedWrites: 0, prunedPaths: [] });
    expect(warns).toContain('[UKit] Note: a previous install/update was interrupted (phase: unknown). Resuming safely — owner files are never re-deleted.');
    // only a hash-proven UKit copy goes, with a restore point; everything else stays
    expect(r.prune).toEqual({ removed: 1, paths: [clean], keptModified: [edited] });
    expect(backupsOf(clean)).toHaveLength(1);
    expect(fs.readFileSync(path.join(proj, edited), 'utf8')).toBe('d edited');
    expect(fs.readFileSync(path.join(proj, owner), 'utf8')).toBe('owner');
    expect(fs.existsSync(journalFile)).toBe(false);
  });

  it('[V5-13:057] a corrupt ownership inventory stops the update with the exact reason and deletes nothing', async () => {
    const clean = '.claude/skills/f2-clean3/SKILL.md';
    put(clean, 'c');
    seedInventory([{ p: clean, t: 'file', h: sha('c') }]);
    const good = fs.readFileSync(meta, 'utf8');
    try {
      fs.writeFileSync(meta, '{broken');
      await expect(install('9.9.4-f2')).rejects.toThrow(/^Install metadata is corrupt: .*install\.json is not valid JSON \(.*\)\. Remove it to reinstall cleanly, or restore it from a backup — UKit will not overwrite it\.$/);
      expect(fs.readFileSync(meta, 'utf8')).toBe('{broken');
      expect(fs.readFileSync(path.join(proj, clean), 'utf8')).toBe('c');
      expect(fs.existsSync(journalFile)).toBe(false);
    } finally { fs.writeFileSync(meta, good); }
  });
});
