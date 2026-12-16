// b21 lane 3: V5-11 update (runInstallPipeline = the `ukit install/update` engine) classifies managed files by recorded
// provenance, retains modified/ambiguous/user paths, and keeps mission authorization, active jobs and STOP attributable.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { setPlan, setCandidate, startJob, grantRelease, readPlan, missionOwnerStopFor } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController, guardController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const dirs = [];
const mkProject = () => { const d = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'b21-l3-upd-'))), 'proj'); fs.mkdirSync(d); dirs.push(path.dirname(d)); return d; };
const put = (p, rel, c) => { const a = path.join(p, rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, c); };
const read = (p, rel) => fs.readFileSync(path.join(p, rel), 'utf8');
const exists = (p, rel) => fs.existsSync(path.join(p, rel));
const cfg = (project) => ({
  projectRoot: project,
  templatesRoot: path.join(ROOT, 'template_project'),
  manifestPath: path.join(ROOT, 'manifests', 'platform.full.yaml'),
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'),
  backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
const update = (project) => runInstallPipeline({ packageVersion: '0.0.0-test', pathConfig: cfg(project), dryRun: false, homeDir: path.join(path.dirname(project), 'home') });
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('V5-11 update: ownership classification and preservation', () => {
  it('[V5-11:062] [V5-11:066] managed files are classified by recorded provenance: only an unmodified recorded file is pruned; a modified one, an unhashed one and an unrecorded look-managed path are retained', async () => {
    const p = mkProject();
    const CLEAN = '.claude/skills/b21-old-clean/SKILL.md';
    const EDITED = '.claude/skills/b21-old-edited/SKILL.md';
    const NOHASH = '.claude/skills/b21-old-nohash/SKILL.md';
    const GHOST = '.claude/skills/b21-ghost/SKILL.md';
    put(p, CLEAN, 'shipped clean\n');
    put(p, EDITED, 'shipped edited\nOWNER EDIT\n');
    put(p, NOHASH, 'unknown provenance\n');
    put(p, GHOST, 'looks managed but never recorded\n');
    put(p, '.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', version: '4.9.0', files: [
      { p: CLEAN, t: 'f', h: sha('shipped clean\n') },
      { p: EDITED, t: 'f', h: sha('shipped edited\n') },
      { p: NOHASH, t: 'f' },
    ] }));
    const r = await update(p);
    expect(exists(p, '.claude/hooks/mission-capture.mjs')).toBe(true); // the update really applied the managed set
    expect(exists(p, CLEAN)).toBe(false);
    expect(r.prune.paths).toContain(CLEAN);
    expect(read(p, EDITED)).toBe('shipped edited\nOWNER EDIT\n');
    expect(read(p, NOHASH)).toBe('unknown provenance\n');
    expect(read(p, GHOST)).toBe('looks managed but never recorded\n');
    expect(r.prune.keptModified).toEqual(expect.arrayContaining([EDITED, NOHASH]));
    expect(r.prune.paths).not.toContain(EDITED);
    expect(r.prune.paths).not.toContain(NOHASH);
    expect(r.prune.paths).not.toContain(GHOST);
  }, 60000);

  it('[V5-11:064] [V5-11:286] task, release authorization, the active job and owner STOP survive an update still attributed to their original controller session', async () => {
    const p = mkProject();
    put(p, '.claude/settings.local.json', '{"env":{"B21_TOKEN_BINDING":"local-only"}}\n');
    const { missionId } = ensureMission({ projectRoot: p, sessionKey: 's1' });
    const A = { projectRoot: p, missionId };
    await setPlan({ ...A, objective: 'ship 9.9.9', milestones: [{ id: 'm1', title: 'release' }] });
    await setCandidate({ ...A, id: 'cand-9', version: '9.9.9' });
    expect((await acquireController({ ...A, sessionKey: 's1' })).generation).toBe(1);
    expect((await startJob({ ...A, sessionKey: 's1', jobId: 'verify-1', kind: 'release-verify', hostId: 'bg-77' })).ok).toBe(true);
    expect((await grantRelease({ ...A, sessionKey: 's1', version: '9.9.9', by: 'owner' })).ok).not.toBe(false);
    await recordPrompt({ projectRoot: p, missionId, sessionKey: 's1', text: 'STOP', origin: 'user', ownerStop: true });
    const before = readPlan(p, missionId);
    expect(missionOwnerStopFor(p, ['s1'])).toBeTruthy();

    await update(p);
    expect(exists(p, '.claude/hooks/mission-capture.mjs')).toBe(true);

    const after = readPlan(p, missionId);
    expect(after.objective).toBe(before.objective);
    expect(after.jobs.find((j) => j.jobId === 'verify-1')).toMatchObject({ by: { session: 's1', generation: 1 }, hostId: 'bg-77', candidate: 'cand-9' });
    expect(after.evidence.filter((e) => e.kind === 'release-grant').map((e) => e.ref)).toEqual(['publish@9.9.9']);
    expect(missionOwnerStopFor(p, ['s1'])).toBeTruthy();
    expect(read(p, '.claude/settings.local.json')).toBe('{"env":{"B21_TOKEN_BINDING":"local-only"}}\n');
    // the lease still belongs to s1: another session cannot write through the controller fence after the update
    expect((await guardController({ ...A, sessionKey: 's2' })).ok).toBe(false);
    expect((await guardController({ ...A, sessionKey: 's1' })).ok).toBe(true);
  }, 60000);
});
