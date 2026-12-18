// @test-size small
// b28 lane D2 — memory write gate: a strict write that fails the gate names its exact
// recovery condition ("add evidence: a file path that exists, a commit sha, or an episode
// id") and every named recovery actually recovers (existing in-project file, a real git
// commit sha, a real ledger episode id; a symlink escaping the project is not evidence),
// and the supported failure semantics are preserved (exact too-large and near-duplicate
// reasons, secret rejections carry labels only — never the value, memory.writeGate 'off'
// disables the gate, the export lane keeps its {user, projects, sessions} shape).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { addRecord, loadRecords } from '../../../src/core/memory/storeV2.js';
import { mutateMemory } from '../../../src/core/memory/mutateMemory.js';
import { checkProposalText } from '../../../src/core/memory/writeGate.js';
import { exportMemory } from '../../../src/core/memory/store.js';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { buildRuntimePaths } from '../../../src/core/runtimePaths.js';

let base; let root; let home; let pid; let commitSha; let episodeId;

function writeConfig(proj, extra = {}) {
  const cfg = buildDefaultRuntimeConfig();
  fs.writeFileSync(path.join(proj, '.ukit/storage/config.json'), JSON.stringify({ ...cfg, ...extra }));
}

beforeAll(async () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b28d-gate-')));
  root = path.join(base, 'proj');
  fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  writeConfig(root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'proj-gate' }));
  fs.writeFileSync(path.join(root, 'docs', 'notes.md'), '# notes\n');
  home = path.join(base, 'home');
  fs.mkdirSync(home);
  pid = (await resolveProjectIdentity(root, { homeDir: home, mint: true })).projectId;
  // a real git commit: the 'command' evidence locator names it.
  execSync('git init -q && git config user.email t@t && git config user.name t && git add docs/notes.md && git commit -qm omega', { cwd: root });
  commitSha = execSync('git rev-parse HEAD', { cwd: root }).toString().trim().slice(0, 7);
  // a real ledger episode: `kind: 'ledger'` evidence must name an existing episode id.
  const ep = await addRecord(root, { type: 'episode', scope: 'repo', text: 'omega gate episode recorded for evidence checks', createdBy: 'tester', projectId: pid }, { homeDir: home });
  episodeId = ep.id;
  // a symlink inside the project that escapes it: not project evidence.
  const outside = path.join(base, 'outside.md');
  fs.writeFileSync(outside, 'outside\n');
  fs.symlinkSync(outside, path.join(root, 'escape.md'));
});

afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

const strictAdd = (text, envelope = {}) => mutateMemory(
  { kind: 'project', projectRoot: root, homeDir: home },
  {
    op: 'add', actor: 'agent',
    payload: { type: 'project_rule', scope: 'repo', text, createdBy: 'agent', projectId: pid, ...envelope.payload },
    ...envelope.rest,
  },
);

describe('memory write gate: exact recovery condition and preserved failure semantics', () => {
  it('[V5-17:057] a strict write without source evidence is rejected with its exact recovery condition, and each named condition (existing file, real commit sha, ledger episode id) recovers it while a symlink escaping the project does not', async () => {
    const noEvidence = await strictAdd('omega ownership write without any source evidence');
    expect(noEvidence).toMatchObject({ status: 'rejected', code: 'no-evidence' });
    expect(noEvidence.reason).toBe('no-evidence: add evidence: a file path that exists, a commit sha, or an episode id');
    // a locator that resolves outside the project is not evidence either.
    const escape = await strictAdd('omega ownership write citing an escaping symlink', {
      payload: { evidence: [{ kind: 'file', locator: 'escape.md', observed_at: Date.now(), fingerprint: null, trust_tier: 'verified' }] },
    });
    expect(escape).toMatchObject({ status: 'rejected', code: 'no-evidence' });
    expect(escape.reason).toBe('no-evidence: add evidence: a file path that exists, a commit sha, or an episode id');
    // recovery 1 — a file path that exists (inside the project).
    const byFile = await strictAdd('omega ownership write recovered by file evidence', {
      payload: { evidence: [{ kind: 'file', locator: 'docs/notes.md', observed_at: Date.now(), fingerprint: null, trust_tier: 'verified' }] },
    });
    expect(byFile.status).toBe('ok');
    expect((await loadRecords(root, { homeDir: home })).find((r) => r.id === byFile.record.id)?.created_by).toBe('agent');
    // recovery 2 — a commit sha (real git commit made in beforeAll).
    const byCommit = await strictAdd('omega ownership write recovered by commit evidence', {
      payload: { evidence: [{ kind: 'command', locator: commitSha, observed_at: Date.now(), fingerprint: null, trust_tier: 'verified' }] },
    });
    expect(byCommit.status).toBe('ok');
    // recovery 3 — an episode id from the ledger store.
    const byEpisode = await strictAdd('omega ownership write recovered by ledger episode evidence', {
      payload: { evidence: [{ kind: 'ledger', locator: episodeId, observed_at: Date.now(), fingerprint: null, trust_tier: 'verified' }] },
    });
    expect(byEpisode.status).toBe('ok');
  });

  it('[V5-17:058] supported failure semantics are preserved: exact too-large and near-duplicate reasons, secret rejections carry labels only, memory.writeGate off disables the gate, and the export lane keeps its legacy shape', async () => {
    // too-large: exact one-line recovery reason.
    const big = await strictAdd(`omega oversize ${'x'.repeat(1200)} end`);
    expect(big).toMatchObject({ status: 'rejected', code: 'too-large' });
    expect(big.reason).toBe(`too-large: text is ${`omega oversize ${'x'.repeat(1200)} end`.length} chars (max 1200); move the detail to docs/memory/ and keep one line here`);
    // near-duplicate (agent write lane): names the live record and the supported outs.
    const seed = await strictAdd('omega write gate preserves supported input failure semantics exactly', {
      payload: { evidence: [{ kind: 'file', locator: 'docs/notes.md', observed_at: Date.now(), fingerprint: null, trust_tier: 'verified' }] },
    });
    expect(seed.status).toBe('ok');
    const dup = await strictAdd('omega write gate preserves supported input failure semantics exactly for each lane', {
      payload: { evidence: [{ kind: 'file', locator: 'docs/notes.md', observed_at: Date.now(), fingerprint: null, trust_tier: 'verified' }] },
    });
    expect(dup).toMatchObject({ status: 'rejected', code: 'near-duplicate' });
    expect(dup.reason).toBe(`near-duplicate: 90% lexical overlap with ${seed.record.id}; update it, or pass supersedes: ["${seed.record.id}"] to replace it`);
    // near-duplicate (propose lane): the human-approval wording is preserved.
    const proposal = checkProposalText({
      text: 'omega write gate preserves supported input failure semantics exactly for each lane',
      existing: [{ id: seed.record.id, text: 'omega write gate preserves supported input failure semantics exactly for every lane' }],
      config: buildDefaultRuntimeConfig(),
      projectId: pid,
    });
    expect(proposal).toMatchObject({ ok: false, code: 'near-duplicate' });
    expect(proposal.reason.endsWith('; approve or reject that candidate instead')).toBe(true);
    // secret-detected: labels only — the matched value never leaves the gate.
    const secret = `sk-omega${'a1b2c3d4e5f6g7h8'.slice(0, 24)}-secretvalue`;
    const guarded = await strictAdd(`omega write gate found ${secret} in the note`);
    expect(guarded).toMatchObject({ status: 'rejected', reason: 'secret-detected' });
    expect(Array.isArray(guarded.labels)).toBe(true);
    expect(guarded.labels.length).toBeGreaterThan(0);
    expect(JSON.stringify(guarded)).not.toContain(secret);
    // memory.writeGate 'off' disables the whole gate: the same strict write without
    // evidence is admitted in a project configured off.
    const offRoot = path.join(base, 'proj-off');
    fs.mkdirSync(path.join(offRoot, '.ukit/storage'), { recursive: true });
    const cfg = buildDefaultRuntimeConfig();
    cfg.memory.writeGate = 'off';
    fs.writeFileSync(path.join(offRoot, '.ukit/storage/config.json'), JSON.stringify(cfg));
    fs.writeFileSync(path.join(offRoot, 'package.json'), JSON.stringify({ name: 'proj-gate-off' }));
    const offPid = (await resolveProjectIdentity(offRoot, { homeDir: home, mint: true })).projectId;
    const off = await mutateMemory(
      { kind: 'project', projectRoot: offRoot, homeDir: home },
      { op: 'add', actor: 'agent', payload: { type: 'project_rule', scope: 'repo', text: 'omega gate-off project admits a strict write without evidence', createdBy: 'agent', projectId: offPid } },
    );
    expect(off.status).toBe('ok');
    // the export lane (bulk read) keeps its supported shape.
    const exported = await exportMemory(root, { homeDir: home });
    expect(Object.keys(exported).sort()).toEqual(['projects', 'sessions', 'user']);
    expect(Array.isArray(exported.projects)).toBe(true);
    expect(Array.isArray(exported.sessions)).toBe(true);
    expect(exported.user).toEqual(expect.objectContaining({ preferences: expect.any(Object) }));
  });

  it('[V5-17:059] legitimate custom settings stay effective along the canonical paths: memoryV2.enabled=false disables the v2 write lane and the export lane reads the legacy files it owns', async () => {
    const legacyRoot = path.join(base, 'proj-legacy-knob');
    fs.mkdirSync(path.join(legacyRoot, '.ukit/storage'), { recursive: true });
    const cfg = buildDefaultRuntimeConfig();
    cfg.memoryV2.enabled = false;
    fs.writeFileSync(path.join(legacyRoot, '.ukit/storage/config.json'), JSON.stringify(cfg));
    fs.writeFileSync(path.join(legacyRoot, 'package.json'), JSON.stringify({ name: 'proj-legacy-knob' }));
    const legacyPid = (await resolveProjectIdentity(legacyRoot, { homeDir: home, mint: true })).projectId;
    // the canonical storage path for a v2-disabled project is the legacy project file.
    const legacyPaths = buildRuntimePaths(legacyRoot);
    await fsp.mkdir(legacyPaths.projectsDir, { recursive: true });
    const legacyContent = { id: legacyPid, conventions: ['omega legacy knob convention survives'], activeRules: [], decisions: [], updatedAt: 1700000000000 };
    await fsp.writeFile(path.join(legacyPaths.projectsDir, `${legacyPid}.json`), JSON.stringify(legacyContent));
    // write path: the disabled v2 lane refuses the write — the knob is effective.
    const blocked = await mutateMemory(
      { kind: 'project', projectRoot: legacyRoot, homeDir: home },
      { op: 'add', payload: { type: 'project_rule', scope: 'repo', text: 'omega must not be written while v2 is disabled', createdBy: 'tester', projectId: legacyPid } },
    );
    expect(blocked).toMatchObject({ status: 'disabled' });
    expect(fs.existsSync(legacyPaths.memoryV2RecordsPath)).toBe(false);
    // read/export path: the export lane reads the legacy files the project owns.
    const exported = await exportMemory(legacyRoot, { homeDir: home });
    expect(exported.projects).toHaveLength(1);
    expect(exported.projects[0]).toMatchObject({ id: legacyPid, conventions: ['omega legacy knob convention survives'] });
    expect(exported.user).toEqual(expect.objectContaining({ preferences: expect.any(Object) }));
  });
});
