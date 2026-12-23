// @test-size small
// Reads v5-b48-l3-a33.json: raw steps of two real predecessor updates, each killed while it was writing, retried and repeated. Cases: 6
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.join(import.meta.dirname, '../../..');
const A = JSON.parse(fs.readFileSync(path.join(root, 'docs/release/evidence/v5-b48-l3-a33.json'), 'utf8'));
const step = (k, label) => A[k].steps.find((s) => s.label === label);
const seen = (k, label) => step(k, label).observed;
const OWNER = ['owner state before', 'owner state after interruption', 'owner state after retry', 'owner state after second update'];

describe('A33: an update over work in progress, on two real predecessor packages', () => {
  it.each([['work', '5.2.83'], ['old', '3.10.4']])('V5-06:427 A33 the %s project really goes from its predecessor to the candidate through a killed update and a retry', (k, from) => {
    expect(A.candidate).toMatch(/^[0-9a-f]{40}$/); expect(step(k, 'predecessor version').out.trim()).toBe(`ukit ${from}`); expect(step(k, 'candidate version').out.trim()).not.toBe(`ukit ${from}`);
    const cut = seen(k, 'interrupted update'); expect(cut).toMatchObject({ code: null, signal: 'SIGKILL', journalLeft: true, record: from, journal: { status: 'in-progress', phase: 'apply' } });
    expect(cut.tree).not.toBe(seen(k, 'managed files before update')); // it was really halfway
    const after = seen(k, 'after retry'); expect(step(k, 'retry').exit).toBe(0); expect(after.journalLeft).toBe(false); expect(`ukit ${after.record.version}`).toBe(step(k, 'candidate version').out.trim()); expect(after.tree).not.toBe(cut.tree);
  });

  it('V5-06:427 A33 the owner files, settings and permissions are the same at every point, also right after the kill', () => {
    for (const k of ['work', 'old']) {
      const first = seen(k, OWNER[0]); expect(first).toMatchObject({ skill: true, note: 'keep me', cap: 5, rules: true });
      expect(first.permissions.allow).toContain('Bash(owner-tool:*)'); expect(first.permissions.deny).toContain('Read(./private/**)'); expect(first.permissions.ask).toEqual(['Bash(git push:*)']);
      for (const l of OWNER.slice(1)) { const now = seen(k, l); expect({ ...now, permissions: 0 }, `${k} ${l}`).toEqual({ ...first, permissions: 0 }); for (const list of ['allow', 'deny', 'ask']) expect(now.permissions[list], `${k} ${l} ${list}`).toEqual(expect.arrayContaining(first.permissions[list])); expect(now.permissions.defaultMode).toBe(first.permissions.defaultMode); }
    }
  });

  it('V5-06:427 A33 retired wrappers go only when their bytes are the published ones, and the edited one stays', () => {
    const before = seen('old', 'wrappers before'); const gone = before.filter((f) => !seen('old', 'wrappers after retry').includes(f));
    expect(gone.sort()).toEqual(['auto-allow-bash.sh', 'context-hardcap-gate.sh', 'pre-edit-backup.sh', 'protect-files.sh', 'stale-spec-guard.sh', 'verification-guard.sh']);
    expect(seen('old', 'wrappers after interruption')).toEqual(before); expect(seen('old', 'wrappers after second update')).toContain('block-dangerous.sh');
    // the ownership evidence is the shipped hash table: every removed file has an entry there
    const table = fs.readFileSync(path.join(root, 'src/core/data/v3-published-hashes.json'), 'utf8'); for (const f of gone) expect(table).toContain(`.claude/hooks/${f}`);
    expect(seen('work', 'wrappers after second update')).toEqual(seen('work', 'wrappers before'));
  });

  it('V5-06:427 A33 the running job survives the update and is settled once when it ends; STOP and the active task keep their state', () => {
    for (const l of ['job after interruption', 'job after update']) expect(seen('work', l)).toEqual({ alive: true });
    const pid = step('work', 'job start').command.match(/--pid (\d+)/)[1];
    for (const l of ['job status before', 'job status after']) expect(step('work', l).out).toContain(`job job-1 running pid=${pid} liveness=alive`);
    expect(step('work', 'job reconcile').out).toContain('liveness=dead -> settled failed'); expect(step('work', 'job reconcile again').out).toContain(`job job-1 failed pid=${pid} liveness=ended`); expect(seen('work', 'active after').openJobs).toBe(1); expect(seen('work', 'active after job end').openJobs).toBe(0);
    for (const w of ['stopped', 'active']) expect(seen('work', `${w} after`)).toEqual(seen('work', `${w} before`)); expect(seen('work', 'stopped after').stop).toBe(true);
    expect(seen('work', 'worker of the stopped task')).toMatchObject({ denied: true, reason: expect.stringContaining('Owner STOP is in effect') }); expect(seen('work', 'worker after resume').denied).toBe(false);
  });

  it('V5-06:427 A33 the update repeated on the updated project changes nothing', () => {
    for (const k of ['work', 'old']) { expect(step(k, 'second update')).toMatchObject({ exit: 0, out: expect.stringContaining('Already up to date.') }); const a = seen(k, 'after retry'); const b = seen(k, 'after second update'); expect(b.tree).toBe(a.tree); expect(b.record).toEqual(a.record); expect(step(k, 'diff after update').out).toMatch(/create=0, update=0/); }
  });
});
