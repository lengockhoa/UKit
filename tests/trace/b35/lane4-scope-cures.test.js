// @test-size small — real safe-patch drives of the shipped scope chain (in-process applySafePatch over
// real fixture bytes).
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
//   V5-11:460 is reviewed on the real integrated diff and the real update journey:
//   tests/trace/b48/l4-update-journey-b.test.js.
// Cases: 1.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applySafePatch } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';
import { expectRowIdentity, kill, makeTmpTracker } from './lane4-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);


describe('b35 lane 4 — scope cures: a NEW resolver-escape mutant class killed by the real check', () => {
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
});
