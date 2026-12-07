import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { planWithUve, commitImpactCheckpoint } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { resetNativeBackendCache } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { makeProject, universeOf, BASIC } from '../../helpers/uveFixture.mjs';

const bin = process.platform === 'win32' ? null : resolveHostBinary();
// Native only proves tests it knows from the tests-map; a test outside the map can never be proven unaffected.
const idx = (p) => ({ ...p.index(), testsMap: universeOf(p.root).map((t) => ({ sourceFile: t, tests: [t] })) });
const projects = [];
beforeEach(() => resetNativeBackendCache());
afterEach(() => { resetNativeBackendCache(); while (projects.length) projects.pop().cleanup(); });

(bin ? describe : describe.skip)('real native impact op via UKIT_NATIVE_BIN', () => {
  it('cold state is uncertain (conservative); after a committed checkpoint the op proves unaffected tests', async () => {
    const p = makeProject(BASIC); projects.push(p);
    const nativeOptions = { env: { ...process.env, UKIT_NATIVE_BIN: bin, UKIT_NATIVE: '' } };
    const args = { root: p.root, universe: universeOf(p.root), index: idx(p), lastEnv: null, semanticEnabled: false, nativeOptions };
    const cold = await planWithUve({ ...args, changed: [] });
    expect(cold.authority).toBe('conservative-fallback'); expect(cold.native.backend).toBe('native'); expect(cold.counts.unaffected).toBe(0);
    expect(cold.files['tests/c.test.js'].reasons[0]).toBe('uncertain');
    const commit = await commitImpactCheckpoint(cold, { options: nativeOptions });
    expect(commit.committed).toBe(true);
    p.write('src/leaf.js', 'export const leaf = 2;\n');
    const warm = await planWithUve({ ...args, index: idx(p), changed: ['src/leaf.js'] });
    expect(warm.authority).toBe('native-impact'); expect(warm.native.producerVersion).toMatch(/\d/);
    expect(warm.files['tests/c.test.js'].status).toBe('unaffected');
    expect(warm.files['tests/a.test.js'].status).toBe('required');
  });
});
