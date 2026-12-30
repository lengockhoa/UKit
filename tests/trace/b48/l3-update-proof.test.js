// @test-size heavy
// CAPTURE: v5-b48-l3-update-proof.json, a project installed by the published 5.2.63 and updated by the packed candidate. DRIVE: upgrade() with this checkout. Cases: 5
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { REPO } from './_l3-drive.js';
import { upgrade } from './_l3-baseline-drive.js';

const C = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../docs/release/evidence/v5-b48-l3-update-proof.json'), 'utf8'));
const PACK = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;

describe('the proof of a normal install and update, read through the installed entry points', { timeout: 300000 }, () => {
  let D; let both; beforeAll(() => { const cli = path.join(REPO, 'bin/ukit'); D = upgrade(cli, cli, { first: REPO, second: REPO }); both = [C, D]; }, 300000);
  const step = (d, l) => d.steps.find((s) => s.label === l);

  it('V5-05:229 a result recorded for candidate c1 is reported as a mismatch for c2, cannot release c2 and counts again only after it is recorded for c2', () => {
    for (const d of both) {
      expect(step(d, 'guard on c1').exit).toBe(0); expect(step(d, 'reconcile other candidate').out).toMatch(d === C ? /mismatch: candidate changed \(c1 -> c2\) -> setCandidate: evidence and jobs bound to the old candidate become stale/ : /mismatch: candidate changed \(c1 -> c2\) -> ukit mission plan candidate <id> \[version\]: evidence and jobs bound to the old candidate become stale/);
      expect(step(d, 'reconcile c1 results on c2').out).toContain('publish: not-eligible'); expect(step(d, 'guard with c1 results on c2')).toMatchObject({ exit: 1, out: expect.stringContaining('REFUSED - release gate unmet (not-eligible; missing: release-verify, review)') });
      expect([step(d, 'reconcile c2').out, step(d, 'guard on c2').exit]).toEqual([expect.stringMatching(/no mismatch\.[\s\S]*publish: eligible/), 0]);
    }
    expect(step(D, 'reconcile other candidate').out).toContain('publish: not-eligible (evidence belongs to another candidate)');
  });

  it('V5-05:231 the comparison goes from the package files to the installed files to the hook command that the host starts', () => {
    for (const d of both) for (const side of [d.before, d.after, d.last]) { expect(side.source.length).toBe(4); for (const f of side.source) { expect(f.package, f.file).toMatch(/^[0-9a-f]{16}$/); expect(f.installed, f.file).toBe(f.package); } }
    // the update really changed the runtime, so equal hashes are not a leftover of the first install
    expect(C.before.source.filter((f, i) => f.installed !== C.after.source[i].installed).map((f) => f.file)).toEqual(['.claude/ukit/runtime/mission/closure.mjs', '.claude/ukit/runtime/mission/goal.mjs', '.claude/ukit/index/route-catalog.mjs']);
    for (const d of both) { const h = d.after.hooks.filter((x) => x.event === 'PreToolUse' && /Agent/.test(x.matcher)); expect(h.length).toBe(1); expect(h[0].command).toMatch(/hook-chain-runner\.mjs" --emit-verdict - .*mission-capture\.mjs/); expect(d.data.dispatches[0]).toBe(1); }
  });

  it('V5-05:232 install record, diff, doctor, status and verify --run are the entry points that prove the install and the update', () => {
    expect([C.before.meta.version, C.after.meta.version]).toEqual(['5.2.63', '5.2.84']); expect(D.after.meta.version).toBe(PACK);
    for (const d of both) {
      for (const m of [d.before.meta, d.after.meta]) expect(m).toMatchObject({ tool: 'ukit', schemaVersion: 2, manifest: { name: 'ukit-full-platform', version: 1 } });
      expect(step(d, 'diff after update').out).toContain('Summary: create=0, update=0'); expect(step(d, 'doctor').exit).toBe(0); expect(step(d, 'status').out).toContain('Director:       claude-code / model host default');
      expect(step(d, 'proof')).toMatchObject({ command: 'ukit mission verify all test ukit install --run', exit: 0 }); expect(step(d, 'after proof')).toMatchObject({ verdict: 'closable', items: [] });
    }
    expect(step(C, 'diff before update').out).toMatch(/Summary: create=[1-9]\d*, update=[1-9]\d*/);
  });

  it('V5-05:236 the session that ran the update is the recorded producer of the proof and of the failing diagnostic before it', () => {
    for (const d of both) {
      const [bad, good] = ['node absent-check.js', 'ukit install'].map((c) => d.runs.find((r) => r.command === c)); expect([bad.status, bad.exitCode, good.status, good.exitCode]).toEqual(['failed', 1, 'passed', 0]);
      expect(good.producer.session).toMatch(/^[0-9a-f]{12}$/); expect(bad.producer).toEqual(good.producer); expect([bad.evidenceOwner, good.evidenceOwner]).toEqual([good.producer.session, good.producer.session]);
      // the diagnostic alone proves nothing; the merged runtime also stops counting the earlier pass that the failed check contradicts
      expect(step(d, 'failing diagnostic')).toMatchObject({ exit: 1, out: expect.stringContaining('no evidence recorded (the failed run is logged)') }); expect(step(d, 'after failing diagnostic').verdict).toBe('not-closable'); expect(step(d, 'after failing diagnostic').items).toContain('R-2: no verified AC evidence');
    }
    expect(step(D, 'after failing diagnostic').items).toContain('R-1: stale evidence (later-run-failed)');
  });

  it('V5-05:239 the stored mission, owner settings, owner Skill and generated copies of the earlier version are read back after the update', () => {
    for (const d of both) {
      expect(d.data).toEqual({ ownerModel: 'owner-code-model', ownerNote: 'keep me', ownerSkill: true, sameMission: true, dispatches: [1, 1] });
      expect(step(d, 'closed before update').verdict).toBe('closable'); expect(step(d, 'read after update')).toMatchObject({ verdict: 'closable', items: [], stale: [] }); expect(step(d, 'status').out).toContain('code owner-code-model|unic-code|default');
      expect(step(d, 'diff after update').out).toMatch(/create=0, update=0, unchanged=\d+/);
    }
  });
});
