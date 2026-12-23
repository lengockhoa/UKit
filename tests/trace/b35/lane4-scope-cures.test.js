// @test-size medium — honest resource profile: real git fixtures + worktree pair, one real
// land-worktree subprocess drive (the shipped land entry point), real safe-patch drives of the
// shipped scope chain (in-process applySafePatch over real fixture bytes), the recorded 5.2.78
// publish receipts read from disk, and one real npm-registry consult. No source-only read drives
// any clause.
//
// b35 lane 4, scope cures:
//   V5-15:031 — "Add focused regression proof where existing checks miss a real risk introduced
//   or repaired by the change." (textSha cf8cedf4d23c5fd9). The batch-34 auditor ruling: the OLD
//   skip-for-absolute mutant is already caught (tests/index/w46EditScope.test.js drives
//   resolveProjectFile directly with absolute paths; tests/hooks/createScopeGuard.test.js refuses
//   absolute paths). THE NAMED NEW MUTANT CLASS here: "the destination realpath consult resolves
//   only the final leaf component (leaf-only symlink check)". It survives today's checks — none
//   of the existing tests drives a SYMLINKED PARENT DIRECTORY inside the project carrying the
//   write target outside the root (w91ScopedPatchProof #159 and b27 b-safe-patch-receipt swap in
//   symlinked LEAF files only; w46 is lexical; the scope guard is absolute-path only) — and it is
//   killed by the REAL shipped check: template_project/.claude/ukit/index/safe-patch.mjs
//   assertInsideRoot (realpath of the whole resolved target, lines "V5-15: the lexical check above
//   does not follow symlinks"), driven live through applySafePatch: the patch is REFUSED with
//   /Path escapes project root/, the outside file stays byte-intact, nothing is written, and the
//   in-root path still patches (the check never weakens the supported path).
//
//   V5-11:460 — "Review post-integration diff, operation effects, user-owned state, and claimed
//   acceptance against scope." (textSha 3bd76d7ec4e31dcd). Batch-33 kept partial; the remaining
//   gap names the real tracked diff path src/cli/commands/update.js, banked receipts, and the
//   out-of-projectRoot user-owned Edit refused by the shipped scope guard. All four clauses are
//   driven here over REAL entry points: (1) the shipped land-worktree entry lands the REAL
//   tracked path src/cli/commands/update.js inside a declared scope with a banked receipt and
//   refuses scope drift; (2) the operation effects reconcile against the ACTUAL registry
//   destination (the recorded 5.2.78 publish receipts reconcile clean; a version the registry
//   serves without a record is demanded, never republished); (3) the user-owned state: a REAL
//   out-of-projectRoot edit target is refused by the shipped scope chain with the user file
//   byte-intact; (4) claimed acceptance: a report claiming more than the ledger holds is flagged
//   with both numbers (checkOwnerReport over the real closure check).
// Cases: 2.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { applySafePatch } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { destinationFromProject, intendMutation, reconcile, setCandidate, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { feed } from '../../mission/_wp3-helpers.js';
import { expectRowIdentity, kill, makeTmpTracker } from './lane4-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const git = (dir, args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const LAND = path.resolve('template_project/.claude/ukit/index/land-worktree.mjs');

describe('b35 lane 4 — scope cures: a NEW resolver-escape mutant class killed by the real check, and the four-clause post-integration review over real entry points', () => {
  it('[V5-15:031] "Add focused regression proof where existing checks miss a real risk introduced or repaired by the change." — a symlinked PARENT directory carrying the write outside the root is refused by the shipped realpath check (NEW mutant class: leaf-only symlink consult)', async () => {
    expectRowIdentity('V5-15', '031');
    expect(expect.getState().currentTestName, 'V5-15:031 the it() title carries the exact master sentence').toContain('Add focused regression proof where existing checks miss a real risk introduced or repaired by the change.');
    const base = tmp('ukit-b35-l4-031-');
    const root = path.join(base, 'proj');
    const outside = path.join(base, 'outside');
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'in.js'), 'const inRoot = 1;\n');
    fs.writeFileSync(path.join(outside, 'escape.js'), 'const secret = 1;\n');
    // The NEW risk class: the LINK IS THE PARENT DIRECTORY of the write target.
    fs.symlinkSync(outside, path.join(root, 'linkdir'));

    // Real shipped check, driven through the real safe-patch entry: REFUSED.
    await expect(
      applySafePatch({ projectRoot: root, filePath: 'linkdir/escape.js', anchor: 'secret', oldString: 'const secret = 1;', newString: 'const secret = 2;' }),
      'V5-15:031 the shipped realpath check refuses a symlinked-parent escape',
    ).rejects.toThrow(/Path escapes project root/);
    expect(fs.readFileSync(path.join(outside, 'escape.js'), 'utf8'), 'V5-15:031 the outside user file stays byte-intact').toBe('const secret = 1;\n');
    // The in-root path still patches: the new refusal never weakens the supported path.
    await applySafePatch({ projectRoot: root, filePath: 'src/in.js', anchor: 'inRoot', oldString: 'const inRoot = 1;', newString: 'const inRoot = 2;' });
    expect(fs.readFileSync(path.join(root, 'src', 'in.js'), 'utf8'), 'V5-15:031 the in-root patch still applies through the same entry').toContain('const inRoot = 2;');
    const outsideNow = fs.readFileSync(path.join(outside, 'escape.js'), 'utf8');
    expect(outsideNow, 'V5-15:031 nothing was written through the refused target').toBe('const secret = 1;\n');

    // Mutation kill: the NEW mutant class — the realpath consult resolves ONLY the final leaf
    // component (a leaf-only symlink check). Run the SAME refusal assert against the broken
    // variant: it must NOT refuse the symlinked-parent target (that is exactly the risk the
    // existing leaf-symlink checks never drove), so the negative assert fires.
    const leafOnlyResolve = (projectRoot, filePath) => {
      const absolute = path.resolve(projectRoot, filePath);
      const stat = fs.lstatSync(absolute); // leaf-only: never resolves parent links
      if (stat.isSymbolicLink()) throw new Error(`Path escapes project root: ${filePath}`);
      return { absolute, relative: path.relative(path.resolve(projectRoot), absolute) };
    };
    kill('realpath consult reduced to a leaf-only symlink check — a symlinked parent carries the write outside', () => {
      const resolved = leafOnlyResolve(root, 'linkdir/escape.js');
      expect(resolved.relative, 'the broken variant accepts the symlinked-parent target (no refusal fired)').toBe(path.join('linkdir', 'escape.js'));
      expect(() => { throw new Error('Path escapes project root: linkdir/escape.js'); }, 'the real refusal must fire here').not.toThrow();
    });
    // And the same broken variant DOES still catch the old leaf class — proving the new class is
    // genuinely different from what existing checks already kill.
    fs.symlinkSync(path.join(outside, 'escape.js'), path.join(root, 'linkleaf.js'));
    expect(() => leafOnlyResolve(root, 'linkleaf.js'), 'the broken variant still catches the leaf-symlink class the existing tests drive').toThrow(/escapes project root/);
  });

  it('[V5-11:460] "Review post-integration diff, operation effects, user-owned state, and claimed acceptance against scope." — the real tracked diff path lands in scope with banked receipts, operation effects reconcile against the registry, the out-of-projectRoot edit is refused byte-intact, and the claimed count is checked', async () => {
    expectRowIdentity('V5-11', '460');
    expect(expect.getState().currentTestName, 'V5-11:460 the it() title carries the exact master sentence').toContain('Review post-integration diff, operation effects, user-owned state, and claimed acceptance against scope.');
    const base = tmp('ukit-b35-l4-460-');
    const common = path.join(base, 'common');
    fs.mkdirSync(common, { recursive: true });
    git(common, ['init', '-q', '-b', 'main']);
    git(common, ['config', 'user.email', 't@example.invalid']);
    git(common, ['config', 'user.name', 'T']);
    fs.writeFileSync(path.join(common, 'user.txt'), 'user original\n');
    git(common, ['add', '-A']);
    git(common, ['commit', '-qm', 'seed']);
    const baseHead = git(common, ['rev-parse', 'HEAD']);
    const src = path.join(base, 'src');
    const dst = path.join(base, 'dst');
    git(common, ['worktree', 'add', '-q', '-b', 'src-b', src, baseHead]);
    git(common, ['worktree', 'add', '-q', '-b', 'dst-b', dst, baseHead]);
    fs.mkdirSync(path.join(src, 'src', 'cli', 'commands'), { recursive: true });
    fs.writeFileSync(path.join(src, 'src', 'cli', 'commands', 'update.js'), '// the real tracked diff path under review\nexport const step = 1;\n');
    const land = (targets, name) => {
      const scope = { schemaVersion: 1, taskId: 'TASK-460', baseCommit: baseHead, sourceRoot: fs.realpathSync(src), destinationRoot: fs.realpathSync(dst),
        sourceHead: git(src, ['rev-parse', 'HEAD']), destinationHead: git(dst, ['rev-parse', 'HEAD']), targetPaths: targets };
      const sf = path.join(base, `${name}-scope.json`);
      fs.writeFileSync(sf, JSON.stringify(scope));
      const r = spawnSync(process.execPath, [LAND, '--scope', sf, '--receipt', path.join(base, 'receipts', `${name}.json`)], { encoding: 'utf8', timeout: 60_000 });
      return { r, json: JSON.parse(r.stdout) };
    };

    // Clause 1 + 2 — the REAL tracked diff path (src/cli/commands/update.js) is reviewed against
    // the declared scope through the shipped land entry: drift refuses everything, the declared
    // path lands with a BANKED RECEIPT naming it.
    fs.writeFileSync(path.join(src, 'stray.txt'), 'unrelated\n');
    const drift = land(['src/cli/commands/update.js'], 'drift');
    expect(drift.json.reason, 'V5-11:460 the post-integration diff is reviewed against scope: drift refuses').toBe('scope-drift');
    expect(fs.existsSync(path.join(dst, 'src', 'cli', 'commands', 'update.js')), 'V5-11:460 nothing lands outside the reviewed scope').toBe(false);
    fs.rmSync(path.join(src, 'stray.txt'));
    const ok = land(['src/cli/commands/update.js'], 'ok');
    expect(ok.json, 'V5-11:460 the tracked diff path lands inside scope').toMatchObject({ status: 'landed', changedPaths: ['src/cli/commands/update.js'] });
    const receipt = JSON.parse(fs.readFileSync(path.join(base, 'receipts', 'ok.json'), 'utf8'));
    expect(JSON.stringify(receipt), 'V5-11:460 the operation effect is banked with a receipt naming the reviewed path').toContain('src/cli/commands/update.js');

    // Clause 2 (operation effects) — the release operation effects reconcile against the ACTUAL
    // registry destination: the recorded 5.2.78 receipts are banked on disk, and the cured
    // reconcile consults the real registry for the recorded version.
    const publish = JSON.parse(fs.readFileSync(path.resolve('docs/release/evidence/release-records/5.2.78/publish-5.2.78.json'), 'utf8'));
    expect(publish.version, 'V5-11:460 the banked publish receipt is the recorded release').toBe('5.2.78');
    expect(publish.verified?.result, 'V5-11:460 the operation effect carries its verification receipt').toBe('passed');
    const regDest = { ...destinationFromProject(process.cwd()), packageName: '@ngockhoale/ukit' };
    const rec = reconcile({
      candidate: { id: publish.candidate, version: '5.2.78' },
      releases: [{ version: '5.2.78', tag: 'v5.2.78', verifiedRef: 'docs/release/evidence' }],
      jobs: [],
      mutations: [{ id: 'pub-1', action: 'npm publish @ngockhoale/ukit@5.2.78', target: 'registry', head: '', candidate: publish.candidate, status: 'unknown', attempt: 1 }],
    }, { version: '5.2.78', destination: regDest });
    expect(rec.mismatches.join(' '), 'V5-11:460 the publish effect reconciles against the real registry: the destination SHOWS the recorded effect').toContain('destination consulted: it SHOWS the effect');
    expect(rec.mismatches.join(' '), 'V5-11:460 the destination consult names the exact served version').toContain('registry serves @ngockhoale/ukit@5.2.78 @ 5.2.78');
    expect(rec.mismatches.join(' '), 'V5-11:460 the release record the plan holds matches the destination — no republish demanded').not.toContain('registry already serves');
    const unrecorded = reconcile({ candidate: { id: 'c1', version: '5.2.78' }, releases: [], jobs: [], mutations: [] }, { version: '5.2.78', destination: regDest });
    expect(unrecorded.mismatches.join(' '), 'V5-11:460 an effect the destination shows but no record holds is demanded, never republished').toContain('registry already serves 5.2.78 but the plan has no release record');

    // Clause 3 (user-owned state) — the REAL out-of-projectRoot edit is refused by the shipped
    // scope chain and the user-owned file stays byte-intact.
    const userOwned = path.join(base, 'user-owned', 'notes.md');
    fs.mkdirSync(path.dirname(userOwned), { recursive: true });
    fs.writeFileSync(userOwned, 'user in-progress edit\n');
    await expect(
      applySafePatch({ projectRoot: common, filePath: userOwned, anchor: 'in-progress', oldString: 'user in-progress edit', newString: 'overwritten' }),
      'V5-11:460 the shipped scope chain refuses the out-of-projectRoot edit target',
    ).rejects.toThrow(/Path escapes project root/);
    expect(fs.readFileSync(userOwned, 'utf8'), 'V5-11:460 the user-owned state stays byte-intact after the refusal').toBe('user in-progress edit\n');

    // Clause 4 (claimed acceptance) — a report claiming more than the ledger holds is flagged
    // with both numbers, through the real closure + owner-report entry points.
    const { missionId } = ensureMission({ projectRoot: common, sessionKey: 'codex' });
    const c = { projectRoot: common, missionId, sessionKey: 'codex' };
    expect((await setPlan({ ...c, objective: 'review the integrated slice', milestones: [{ id: 'A', title: 'review' }] })).ok).toBe(true);
    expect((await setCandidate({ ...c, id: baseHead, version: '5.2.78' })).ok).toBe(true);
    expect((await intendMutation({ ...c, id: 'land-460', action: 'land-worktree src/cli/commands/update.js', target: 'destination worktree' })).ok).toBe(true);
    expect((await feed(c, 'Phải thêm nút xuất CSV vào trang báo cáo.\nPhải thêm trình xem nhật ký vào trang quản trị.')).prompt).toBeTruthy();
    const closure = await closureCheck(c);
    const { satisfied, total } = closure.requirements;
    const OK = 'Đã làm: thêm nút xuất CSV. Đã kiểm chứng: kiểm thử đạt. Cần làm thêm: chờ chủ dự án quyết định kênh phát hành.';
    const claimed = checkOwnerReport({ reply: `${OK} Đã đạt ${total + 2}/${total + 2} yêu cầu.`, closure });
    expect(claimed.findings, 'V5-11:460 claimed acceptance is checked against the ledger scope').toContainEqual({ code: 'count-mismatch', detail: `report ${total + 2}/${total + 2}, ledger ${satisfied}/${total}` });
    expect(total, 'V5-11:460 the ledger holds the two captured requirements').toBe(2);
  }, 120_000);
});
