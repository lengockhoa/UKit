import { describe, it, expect, afterEach } from 'vitest';
import { deriveVerificationPlan } from '../../../template_project/.claude/ukit/index/verification-plan.mjs';
import { makeProject, BASIC } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const FIELDS = ['taskType', 'packageManager', 'mode', 'commands', 'fallbackCommands', 'reasons', 'notes', 'verdictKind', 'executionPolicy', 'context'];
const fakePlan = (order) => ({ files: Object.fromEntries(order.map((f) => [f, { status: 'required', reasons: [`imports (transitively) src/leaf.js: ${f} -> src/leaf.js`] }])), order, authority: 'native-impact' });
const proj = () => { const p = makeProject({ ...BASIC, 'package.json': JSON.stringify({ name: 'x', scripts: { test: 'vitest run' } }) }); projects.push(p); return p; };

describe('verification-plan takes test selection from the uve plan', () => {
  it('keeps the output contract and uses uve order for targeted commands', async () => {
    const p = proj();
    const plan = await deriveVerificationPlan({ rootDir: p.root, targetFile: 'src/leaf.js', taskType: 'simple', contextResult: { primaryTargets: ['src/leaf.js'], relatedTests: ['tests/legacy.test.js'] }, uvePlan: fakePlan(['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js']) });
    for (const f of FIELDS) expect(plan).toHaveProperty(f);
    expect(plan.mode).toBe('targeted-tests-first');
    expect(plan.commands).toEqual(['npm test -- tests/a.test.js', 'npm test -- tests/b.test.js']);
    expect(plan.commands.join(' ')).not.toContain('legacy');
    expect(plan.reasons).toContain('uve:native-impact');
  });
  it('index unavailable: falls back to context-declared tests, reason recorded', async () => {
    const p = proj();
    const plan = await deriveVerificationPlan({ rootDir: p.root, targetFile: 'src/leaf.js', taskType: 'simple', contextResult: { primaryTargets: ['src/leaf.js'], relatedTests: ['tests/legacy.test.js'] } });
    expect(plan.reasons).toContain('uve:index-unavailable'); expect(plan.commands).toContain('npm test -- tests/legacy.test.js');
  });
  it('uve plan with no direct dependents routes no targeted tests but keeps a non-empty floor', async () => {
    const p = proj();
    const plan = await deriveVerificationPlan({ rootDir: p.root, targetFile: 'src/other.js', taskType: 'simple', contextResult: { primaryTargets: ['src/other.js'], relatedTests: [] }, uvePlan: { files: {}, order: [], authority: 'conservative-fallback' } });
    expect(plan.commands.concat(plan.fallbackCommands).length).toBeGreaterThan(0);
  });
});
