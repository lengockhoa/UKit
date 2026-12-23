// The state before UVE, from the log written while that work went on (docs/release/evidence/uve-before.json).
// The log is private; what git holds of the same facts is compared here.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const json = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const rec = json('docs/release/evidence/uve-before.json');
const report = readFileSync(path.join(root, 'docs/release/evidence/uve-before.md'), 'utf8');
const base = rec.baseline.commit;
const at = (s) => Date.parse(s);
const when = (c) => at(git('show', '-s', '--format=%cI', c));
const has = (c) => { try { git('cat-file', '-e', `${c}^{commit}`); return true; } catch { return false; } };
const full = has(base) && has(rec.baseline.firstUveCommit);

describe.skipIf(!full)('the state before UVE', () => { // 2026-12-23: a shallow clone does not have these commits
  it('UVE:021 the repository was inspected before the structure was chosen and before the first commit of the engine', () => {
    const steps = rec.inspection;
    for (let i = 1; i < steps.length; i += 1) expect(at(steps[i].at)).toBeGreaterThan(at(steps[i - 1].at));
    const find = (re) => steps.findIndex((s) => re.test(s.what));
    expect(find(/existing engine/)).toBeGreaterThan(find(/request/));
    expect(find(/length of the files/)).toBeGreaterThan(find(/existing engine/));
    expect(find(/plan written/)).toBeGreaterThan(find(/length of the files/));
    expect(git('rev-parse', `${rec.baseline.firstUveCommit}^`)).toBe(base);
    expect(when(rec.baseline.firstUveCommit)).toBeGreaterThan(at(steps.at(-1).at));
    const { lines } = steps.find((s) => s.lines);
    expect(Object.keys(lines)).toHaveLength(7);
    for (const [file, n] of Object.entries(lines)) expect(git('show', `${base}:${file}`).split('\n').length, file).toBe(n);
  });

  it('UVE:022 version, package, active branches and release process were identified at the start', () => {
    const pkg = JSON.parse(git('show', `${base}:package.json`));
    expect([pkg.name, pkg.version]).toEqual([rec.baseline.package, rec.baseline.version]);
    const [listed, inUse, released] = rec.identification;
    for (const s of rec.identification) expect(at(s.at)).toBeLessThan(at(rec.inspection[0].at));
    expect(Object.keys(listed.branches)).toEqual(expect.arrayContaining(['main', 'fix/uiux-3.9.2', 'origin/main']));
    for (const [branch, commit] of Object.entries(listed.branches)) if (has(commit)) expect(when(commit), branch).toBeLessThanOrEqual(at(listed.at));
    for (const [branch, version] of Object.entries(listed.versions)) {
      if (has(listed.branches[branch])) expect(JSON.parse(git('show', `${listed.branches[branch]}:package.json`)).version).toBe(version);
    }
    expect(git('show', '-s', '--format=%s', inUse.commit)).toBe(inUse.subject);
    git('merge-base', '--is-ancestor', inUse.commit, base);
    for (const step of ['push', 'tag', 'GitHub release', 'npm publish', 'publication check']) expect(released.what).toContain(step);
  });

  it('UVE:035 listing the cases was timed apart from running them, on the baseline, first and again', () => {
    const { listing } = rec;
    expect(listing.commit).toBe(base);
    const of = (kind) => listing.runs.filter((r) => r.kind === kind);
    expect(of('first').length).toBeGreaterThanOrEqual(2);
    expect(of('again').length).toBeGreaterThanOrEqual(4);
    const inventory = json('docs/release/evidence/v5-b48-l1-baseline.json');
    for (const r of listing.runs) {
      expect(r.ms).toBeGreaterThan(1000);
      expect(r.cases).toBe(listing.cases);
      expect(at(r.startedAt)).toBeGreaterThan(at(rec.baseline.firstUveCommittedAt));
    }
    // The inventory was listed without the Python environment and without the git history, and names both files for it.
    const more = Object.entries(listing.beyondInventory); for (const [file] of more) expect(JSON.stringify(inventory.discovered.notListed)).toContain(file);
    expect(inventory.discovered.listed.cases + more.reduce((n, [, c]) => n + c, 0)).toBe(listing.cases);
    expect(listing.command).toMatch(/^vitest list /);
    expect(listing.note).toContain('no test ran');
  });

  it('UVE:036, UVE-P2:L547 running, build, package, review and publication check were timed separately', () => {
    const t = rec.timings;
    expect(t.verification.printed.at(-1)).toBe(`Done in ${t.verification.seconds.toFixed(2)}s.`);
    const sum = t.verification.phases.reduce((n, p) => n + p.ms, 0) / 1000;
    expect(sum).toBeLessThan(t.verification.seconds);
    expect(sum).toBeGreaterThan(t.verification.seconds * 0.98);
    expect(t.build.printed[0]).toContain(String(t.build.seconds));
    for (const p of [t.review, t.publication]) expect(Math.abs((at(p.endedAt) - at(p.startedAt)) / 1000 - p.seconds)).toBeLessThan(1);
    const labels = json('docs/release/evidence/v5-b48-l1-baseline.json').inventory.release.phases.map((p) => p.label);
    expect(t.verification.phases.map((p) => p.label)).toEqual(labels);
    expect(labels.some((l) => /Core/i.test(l)) && labels.some((l) => /package dry-run/.test(l))).toBe(true);
    expect(at(t.verification.seenPassedAt)).toBeGreaterThan(when(base));
    expect(at(t.publication.endedAt)).toBeLessThan(when(rec.baseline.firstUveCommit));
  });

  it('UVE:039 the report states the commands, times, machine and evidence of the record', () => {
    const t = rec.timings;
    for (const s of [base.slice(0, 8), rec.baseline.version, rec.machine.model, `${rec.machine.memGb} GB`, `${rec.machine.logical} cores`, rec.machine.node,
      t.verification.command, t.verification.startedAt, t.build.command, '1161.7 s', '56.3 s', '247.7 s', '584 s', rec.listing.command]) expect(report, s).toContain(s);
    for (const p of t.verification.phases) expect(report).toContain(`| ${p.label} | ${(p.ms / 1000).toFixed(1)} |`);
    for (const r of rec.listing.runs) expect(report).toContain(`${(r.ms / 1000).toFixed(1)} s`);
    const m = json(rec.machine.source).machine;
    expect([m.model, m.logical, m.memGb, m.platform, m.node]).toEqual([rec.machine.model, rec.machine.logical, rec.machine.memGb, rec.machine.platform, rec.machine.node]);
    expect(report).toContain('extract was made on 2026-12-23');
  });

  it('UVE:622 the Bazel persistent-worker design was weighed in a commit before the one that reuses workers', () => {
    const { evaluation, implementation } = rec.workerReuse;
    const doc = git('show', `${evaluation.commit}:${evaluation.file}`);
    for (const s of evaluation.says) expect(doc).toContain(s);
    expect(doc).toMatch(/Bazel persistent workers: reuse a process only for hermetic actions, with a protocol, cancellation and recycle limits/);
    git('merge-base', '--is-ancestor', evaluation.commit, implementation.commit);
    expect(when(evaluation.commit)).toBeLessThan(when(implementation.commit));
    const runner = 'template_project/.claude/ukit/index/test-batches.mjs';
    expect(git('show', `${evaluation.commit}:${runner}`)).not.toMatch(/persistentWorkers/);
    expect(git('show', `${implementation.commit}:${runner}`)).toMatch(/persistentWorkers: false/);
  });

  it('UVE:537 Buck2 DICE was weighed in a commit before the program that decides which results stay valid', () => {
    const { evaluation, implementation, earlier } = rec.invalidation;
    const rows = git('show', `${evaluation.commit}:${evaluation.file}`).split('\n').filter((l) => l.startsWith(`| ${evaluation.design} |`));
    expect(rows).toHaveLength(evaluation.principles);
    expect(rows.join('\n')).toMatch(/typed keys[\s\S]*stops the invalidation[\s\S]*one owner process/);
    git('merge-base', '--is-ancestor', evaluation.commit, implementation.commit);
    expect(when(evaluation.commit)).toBeLessThan(when(implementation.commit));
    expect(git('ls-tree', '-r', '--name-only', evaluation.commit, '--', implementation.file)).toBe('');
    expect(git('show', `${implementation.commit}:${implementation.file}`)).toMatch(/This is the only place that decides it/);
    expect(git('ls-tree', '-r', '--name-only', evaluation.commit, '--', earlier.file)).toBe(earlier.file);
    expect(readFileSync(path.join(root, evaluation.file), 'utf8')).toContain('was written without this evaluation');
  });
});
