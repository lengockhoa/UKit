// Two graph computations that do not depend on each other run at the same time. The shipped program computes one graph per process
// and shares only the stored state of one project, behind that project's lock. Here the first computation is held at that lock,
// so it is provably still under way while the others start, compute and end.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { commitImpactCheckpoint, planWithUve } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { resetNativeBackendCache } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { BASIC, makeProject, universeOf } from '../../helpers/uveFixture.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';

const bin = resolveHostBinary(); const nativeOptions = { env: { ...process.env, UKIT_NATIVE_BIN: bin, UKIT_NATIVE: '' } };
const made = []; beforeEach(resetNativeBackendCache); afterEach(() => { resetNativeBackendCache(); while (made.length) made.pop().cleanup(); });
const project = () => { const p = makeProject(BASIC); made.push(p); return p; };
const plan = (p, changed) => planWithUve({ root: p.root, universe: universeOf(p.root), index: { ...p.index(), testsMap: universeOf(p.root).map((t) => ({ sourceFile: t, tests: [t] })) }, lastEnv: null, semanticEnabled: false, nativeOptions, changed });
const answer = (x) => ({ authority: x.authority, files: Object.fromEntries(Object.entries(x.files).map(([f, r]) => [f, r.status])) });
const find = (dir, re) => fs.readdirSync(dir, { recursive: true }).map(String).find((f) => re.test(path.basename(f)));
/** A project with a stored state and one edited leaf file. */
async function ready() {
  const p = project(); expect(await commitImpactCheckpoint(await plan(p, []), { options: nativeOptions })).toMatchObject({ committed: true });
  p.write('src/leaf.js', 'export const leaf = 2;\n'); return p;
}

(bin ? describe : describe.skip)('independent graph computations', () => {
  it('UVE:555 a graph computation of another project, and a read-only one of the same project, start and end while the first is still running', async () => {
    const a = await ready(); const b = await ready(); const alone = answer(await plan(await ready(), ['src/leaf.js']));
    expect(alone).toEqual({ authority: 'native-impact', files: { 'tests/a.test.js': 'required', 'tests/b.test.js': 'required', 'tests/c.test.js': 'unaffected', 'tests/d.test.js': 'unaffected' } });
    const state = path.join(a.root, '.ukit'); const pointer = path.join(state, find(state, /^checkpoint-.*\.json$/)); const lock = pointer.replace(/\.json$/, '.lock');
    // the program waits about a second for the lock; on a loaded machine the others can take longer than that, so the overlap is looked for more than once
    let seen = false; let r = null;
    for (let n = 0; n < 10 && !seen; n += 1) {
      const [planA, planB] = [await plan(a, ['src/leaf.js']), await plan(b, ['src/leaf.js'])];
      fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, host: os.hostname(), at: Date.now() }));
      let ended = false; const held = commitImpactCheckpoint(planA, { options: nativeOptions }).then((x) => { ended = true; return x; });
      const [other, same] = await Promise.all([plan(b, ['src/leaf.js']), plan(a, ['src/leaf.js'])]);
      const otherStored = await commitImpactCheckpoint(planB, { options: nativeOptions }); seen = !ended; fs.rmSync(lock, { force: true });
      r = { other, same, otherStored, first: await held };
      expect(answer(same)).toEqual(alone); expect(otherStored.committed).toBe(true); if (n === 0) expect(answer(other)).toEqual(alone);
    }
    expect(seen).toBe(true); expect(r.first).toMatchObject({ committed: true }); // freed, the first one stores its result as well
  }, 60_000);
});
