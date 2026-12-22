// @test-size small
// What the release before the change did for its normal callers, and which shipped file owns each changed behaviour.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './l4-memory-drive.mjs';
import { R, S, CHG, digestAt, hit, known } from './l4-source-record.mjs';

describe('the source owner and its caller', () => {
  it('V5-18:034 the release before the change answered its normal callers, observed on the bytes it shipped, before any answer was changed', () => {
    const p = S.lab.prev; expect(p.projectVersion).toBe('5.2.83'); expect(R.comparator.sha256).toMatch(/^[0-9a-f]{64}$/);
    const old = p.symbols.filter((s) => hit(s.got)); expect(old.length).toBe(13);
    expect(p.symbols.filter((s) => !hit(s.got)).map((s) => s.q)).toEqual(['Cart.total', 'Order.total', 'src/a/open.js:openDoor', 'src/b/open.js:openDoor', 'lua_total', 'rotate_ledger']); // what the change then added
    for (const s of old) { expect(s.got.command).toMatch(/^node \.claude\/ukit\/index\/query-index\.mjs/); expect(s.got.exit).toBe(0); expect(hit(s.got)).toBe(`${s.want.file}:${s.want.line}`); }
    expect(S.edit.prev.authorized).toMatchObject({ exit: 0, changed: ['src/price.js'] }); expect(S.edit.prev.stale).toMatchObject({ exit: 1, changed: [] });
    // The observed modules are those of the commit the change started from, for every file the change did not own before it.
    if (known(CHG.baseCommit)) for (const m of ['index/safe-patch.mjs', 'index/lib/impact.mjs', 'index/lib/native.mjs']) expect(p.modules[m]).toBe(digestAt(CHG.baseCommit, m));
    for (const s of old) expect(hit(S.lab.cand.symbols.find((x) => x.q === s.q).got)).toBe(hit(s.got));
  });
  it('V5-18:483 every changed behaviour names one shipped source file, and the answer reported for it came from the command a user runs', () => {
    const own = CHG.changes.filter((c) => c.slice.startsWith('source-')); expect(own.length).toBe(2);
    for (const c of own) for (const f of c.files) { expect(f).toMatch(/^template_project\/\.claude\/ukit\/index\//); expect(fs.existsSync(path.join(REPO, f))).toBe(true); expect(c.scope.length).toBeGreaterThan(40);
      const m = f.replace('template_project/.claude/ukit/', ''); expect(S.lab.cand.modules[m]).toMatch(/^[0-9a-f]{64}$/); expect(S.lab.cand.modules[m]).not.toBe(S.lab.prev.modules[m]); const d = digestAt(R.candidate.commit, m); if (d) expect(S.lab.cand.modules[m]).toBe(d); }
    for (const s of [...S.lab.cand.symbols, ...S.lab.cand.literals]) expect(s.got.command).toMatch(/^node \.claude\/ukit\/index\/query-index\.mjs /);
  });
});
