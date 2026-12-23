// The state of this repository just before UVE, and every test case that went away since, checked against the recorded commits.
// Both records were made afterwards. The checks that need the old commit are skipped in a clone without history.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { filesUnder, inventory, lostCases } from '../../../scripts/bench/uve-baseline.mjs';

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const base = read('docs/release/evidence/v5-b48-l1-baseline.json'); const changes = read('docs/release/evidence/v5-b48-l1-test-changes.json');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 2 ** 26 }).trim();
const known = (c) => { try { git('cat-file', '-e', `${c}^{tree}`); return true; } catch { return false; } };
const history = [changes.from, changes.to, base.firstUveCommit.commit].every(known);
const about = (row) => base.contracts.filter((c) => c.rows.includes(row));

describe.skipIf(!history)('the commit before UVE, read again', () => {
  let tmp; let before; let now;
  const out = (commit, name, paths = []) => { const dir = path.join(tmp, name); fs.mkdirSync(dir); execFileSync('git', ['archive', '-o', `${dir}.tar`, commit, ...paths]); execFileSync('tar', ['-xf', `${dir}.tar`, '-C', dir]); return dir; };
  beforeAll(async () => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-base-')); before = out(changes.from, 'before'); now = await inventory(before); }, 120000);
  afterAll(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });
  const holds = (row, ...keys) => {
    for (const k of keys) expect(now[k], k).toEqual(base.inventory[k]);
    for (const c of about(row)) expect(fs.readFileSync(path.join(before, c.file), 'utf8').includes(c.anchor), `${c.about}: ${c.file}`).toBe(true);
  };

  it('the recorded commit is the parent of the first UVE commit and has no engine in it', () => {
    expect(base.baseline.commit).toBe(changes.from);
    expect(git('rev-parse', `${base.firstUveCommit.commit}^`)).toBe(changes.from);
    expect(fs.existsSync(path.join(before, 'template_project/.claude/ukit/index/uve.mjs'))).toBe(false);
    expect(git('ls-tree', '--name-only', base.firstUveCommit.commit, 'template_project/.claude/ukit/index/uve.mjs')).not.toBe('');
  });
  it('UVE:023 every V5 capability of the matrix at that commit has an integration contract that its file bears out', () => {
    holds('023', 'capabilities');
    const named = about('023').flatMap((c) => c.about.match(/V5-\d+/g)); const listed = now.capabilities.flatMap((c) => c.match(/V5-\d+/g));
    expect(listed.length).toBeGreaterThan(15); expect(listed.filter((id) => !named.includes(id))).toEqual([]);
    for (const c of about('023')) expect(c.contract.length, c.about).toBeGreaterThan(20);
  });
  it('UVE:024 frameworks, test directories, runners and selection scripts are the recorded ones', () => {
    holds('024', 'tests'); const t = now.tests;
    expect(t.frameworks).toMatchObject({ vitest: expect.any(String), cargo: true }); expect([...t.runnerAdapters].sort()).toEqual(['cargo', 'jest', 'pytest', 'vitest']);
    expect(Object.values(t.vitestDirectories).reduce((a, b) => a + b, 0)).toBe(t.vitestFiles); expect(t.selection.length).toBeGreaterThan(5);
  });
  it('UVE:025 cases and files are counted apart, and every file that was not listed has a reason', () => {
    const d = base.discovered; expect(d.vitestFiles).toBe(now.tests.vitestFiles); expect(d.listed.cases).toBeGreaterThan(d.listed.files);
    expect(Object.values(d.casesByDirectory).reduce((a, c) => a + (c.cases ?? c), 0)).toBe(d.listed.cases);
    const left = Object.values(d.notListed); expect(d.listed.files + left.reduce((n, x) => n + (x.length ?? x), 0)).toBe(d.vitestFiles);
    for (const f of left.flatMap((x) => (Array.isArray(x) ? x : []))) expect(fs.existsSync(path.join(before, f)), f).toBe(true);
  });
  it('UVE:026 the stages of release:verify are the recorded ones', () => { holds('026', 'release'); expect(now.release.phases.length).toBeGreaterThan(5); for (const p of now.release.phases) expect(p.command).not.toBe(''); });
  it('UVE:027 index scripts, runner state and history are the recorded ones', () => { holds('027', 'index'); expect(now.index.runnerState).toContain('history.json'); });
  it('UVE:028 crates, sources and the module that calls them are the recorded ones', () => { holds('028', 'native'); expect(now.native.crates).toContain('ukit-core'); expect(now.native.loadedBy.length).toBeGreaterThan(1); });
  it('UVE:029 the prebuilt targets and the missing optional dependencies are the recorded ones', () => { holds('029', 'native'); expect(Object.keys(now.native.targets)).toHaveLength(8); expect(now.native.optionalDependencies).toBe(null); });
  it('UVE:030 agents, hook events, routing and lifecycle modules are the recorded ones', () => { holds('030', 'agents'); expect(now.agents.hookEvents).toHaveProperty('SessionStart'); expect(now.agents.lifecycle.length).toBeGreaterThan(5); });
  it('UVE:031 what an approval had to show then is what the guard of that commit asks for', () => { holds('031'); expect(about('031').length).toBeGreaterThan(2); });
  it('UVE:032 worktree scripts and the candidate module are the recorded ones', () => { holds('032', 'worktrees'); expect(now.worktrees).toEqual(expect.arrayContaining(['allocate-task-worktree.mjs', 'cleanup-task-worktree.mjs'])); });
  it('UVE:033 mirrors, placeholders, environment files and fixtures are the recorded ones', () => {
    holds('033', 'generated'); expect(Object.keys(now.generated.placeholders).length).toBeGreaterThan(0); expect(now.generated.environmentFiles.length).toBeGreaterThan(0); expect(now.tests.fixtures.length).toBeGreaterThan(5);
  });
  it('UVE:007, UVE:455 the cases that went away between the two commits are exactly the recorded ones', () => {
    const after = out(changes.to, 'after', ['tests']); const lost = lostCases(filesUnder(before, 'tests'), filesUnder(after, 'tests'));
    const told = changes.changes.flatMap((c) => Object.entries(c.cases).flatMap(([f, l]) => l.map((t) => `${f} > ${t}`)));
    expect(told.sort()).toEqual(lost.map(([f, t]) => `${f} > ${t}`).sort()); expect(told).toHaveLength(changes.lost);
  }, 120000);
  it('UVE:455 each of them went with the commit named for it', () => {
    for (const c of changes.changes) {
      expect(git('show', '-s', '--format=%s', c.commit)).toBe(c.subject);
      const gone = git('show', '--no-renames', '--format=', '-U0', c.commit, '--', 'tests').split('\n').filter((l) => l.startsWith('-')).join('\n');
      for (const [f, titles] of Object.entries(c.cases)) for (const t of titles) expect(gone.includes(t), `${c.commit.slice(0, 8)} ${f}: ${t}`).toBe(true);
    }
  });
  it('UVE:456 a case went because its code went, or its behaviour or wording changed: the code was there and is gone, and the changed file is still tested', () => {
    const there = (commit, p) => git('ls-tree', '--name-only', commit, p) !== '';
    for (const c of changes.changes) {
      expect(['code-removed', 'behaviour-changed', 'reworded'], c.subject).toContain(c.kind);
      if (c.kind === 'code-removed') expect(c.removed.length).toBeGreaterThan(0); else expect(c.now.length).toBeGreaterThan(0);
      for (const p of c.removed ?? []) expect([there(`${c.commit}^`, p), there(c.commit, p), there(changes.to, p)], p).toEqual([true, false, false]);
      for (const p of c.now) expect(there(changes.to, p), p).toBe(true);
      expect(c.reason).not.toMatch(/slow|difficult|flaky|too long|timeout/i);
    }
  });
});

it('the records say that they were made afterwards and what they do not show', () => {
  expect(base.madeAfterwards).toBe(true); expect(changes.rule).toContain('says nothing about a weaker body');
});
