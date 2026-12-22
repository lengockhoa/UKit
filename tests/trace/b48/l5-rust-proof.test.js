// @test-size large
// b48 lane 5: proof about a Rust change and proof about the Rust guidance are separate records in an installed project,
// and a corrective change takes back only what it invalidated (V5-16). Real cargo, installed `ukit mission`.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cargo, cargoSuite, closeCheck, DEFECTS, edit, events, PLAN, planFor, TARGET } from './l5-cargo.js';
import { commitAll, sha256, write } from './l5-installed.js';

const SKILL = '.claude/skills/rust/SKILL.md';
describe.skipIf(!cargo)('b48 l5: Rust proof provenance', () => {
  let s;
  beforeAll(() => { s = cargoSuite('rproof'); }, 400_000);
  afterAll(() => { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 5 }); });

  it('V5-16:100 the run on the crate and the check on the guidance keep their own command, files, source and host', () => {
    const root = s.fresh({ 'check-skill.mjs': `import fs from 'node:fs';\nprocess.exit(/^name: rust$/m.test(fs.readFileSync('${SKILL}', 'utf8')) ? 0 : 1);\n` });
    s.mission(root, ['capture', 'Fix the parser bug in crates/core/src/parser.rs.\nRefresh the managed rust Skill.']);
    const check = 'node check-skill.mjs'; const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
    const prove = (id, cmd, file) => expect(s.mission(root, ['verify', id, 'test', cmd, '--run', '--files', file]).code).toBe(0);
    prove('AC-1', PLAN.target, TARGET); prove('AC-2', check, SKILL);
    const results = () => closeCheck(s, root).audit.flatMap((a) => a.results.map((r) => [a.id, r.ref]));
    expect(results()).toEqual([['R-1', PLAN.target], ['R-2', check]]);
    const runs = events(root, 'verify.run').map((e) => e.data);
    expect(runs.map((r) => [r.command, r.candidate.head, r.target, r.observed.exitCode, r.expected[0].ac])).toEqual([[PLAN.target, head, 'AC-1', 0, 'AC-1'], [check, head, 'AC-2', 0, 'AC-2']]);
    expect(runs[0].observed.output).toContain('test result: ok'); expect(runs[1].observed.output).not.toContain('test result'); expect(runs[0].observed.sha256).not.toBe(runs[1].observed.sha256);
    for (const r of runs) expect(r.env).toMatchObject({ platform: process.platform, arch: process.arch });
    // evidence for one never answers for the other: each goes stale with its own file only
    const stale = () => closeCheck(s, root).stale.map((x) => x.reqId ?? x.id ?? x.acId);
    const source = fs.readFileSync(path.join(root, TARGET), 'utf8'); const skill = fs.readFileSync(path.join(root, SKILL), 'utf8');
    fs.appendFileSync(path.join(root, SKILL), '\nchanged\n'); expect([closeCheck(s, root).stale.length, JSON.stringify(stale())]).toEqual([1, expect.stringMatching(/2/)]);
    fs.writeFileSync(path.join(root, SKILL), skill); expect(closeCheck(s, root).verdict).toBe('closable');
    fs.appendFileSync(path.join(root, TARGET), '// changed\n'); expect([closeCheck(s, root).stale.length, JSON.stringify(stale())]).toEqual([1, expect.stringMatching(/1/)]);
    fs.writeFileSync(path.join(root, TARGET), source);
    // the inspection result names the source it read, which is not the guidance file
    const intel = () => JSON.parse(spawnSync(process.execPath, [path.join(root, '.claude/ukit/index/project-intel.mjs'), 'collect'], { cwd: root, encoding: 'utf8' }).stdout);
    const before = intel(); expect(before.vcs.commit).toBe(head); expect(before.sourceFingerprint).not.toBe(sha256(path.join(root, SKILL)));
    fs.appendFileSync(path.join(root, SKILL), '\nchanged\n'); expect(intel().sourceFingerprint).toBe(before.sourceFingerprint);
    fs.appendFileSync(path.join(root, TARGET), '// changed\n'); expect(intel().sourceFingerprint).not.toBe(before.sourceFingerprint);
  }, 240_000);

  it('V5-16:289 after a corrective change the accepted run no longer counts and has to be made again on the corrected source', () => {
    const root = s.fresh(); const good = fs.readFileSync(path.join(root, TARGET), 'utf8'); edit(root, TARGET, DEFECTS.feature); commitAll(root);
    s.mission(root, ['capture', 'Fix the comma parser in crates/core/src/parser.rs.']);
    const prove = (cmd) => s.mission(root, ['verify', 'all', 'test', cmd, '--run']).code;
    const commands = planFor(root, TARGET).commands;
    expect(prove(PLAN.target)).toBe(0); expect(closeCheck(s, root).verdict).toBe('closable');
    // the wider planned run finds the defect the accepted one could not see
    expect(commands).toContain(PLAN.feature); expect(prove(PLAN.feature)).toBe(1);
    fs.writeFileSync(path.join(root, TARGET), good);
    expect(closeCheck(s, root)).toMatchObject({ verdict: 'not-closable', stale: [{ reason: 'candidate-changed' }] });
    // repeating the claim without a run does not bring the old result back
    s.mission(root, ['verify', 'all', 'test', PLAN.target]); expect(closeCheck(s, root).verdict).toBe('not-closable');
    expect(planFor(root, TARGET).commands).toEqual(commands);
    const n = events(root, 'verify.run').length;
    for (const cmd of commands) expect(prove(cmd), cmd).toBe(0);
    expect(events(root, 'verify.run')).toHaveLength(n + commands.length); expect(closeCheck(s, root).verdict).toBe('closable');
  }, 300_000);
});
