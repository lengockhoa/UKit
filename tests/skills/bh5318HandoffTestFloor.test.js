// The handoff "Test selection" non-empty floor ships to user projects (RULES.md + handoff-planner).
// It must not mandate the UKit-repo-only `yarn test:release-core` script, which a user project does
// not define; it names the project's broadest declared test script, matching verification-plan.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const TP = path.resolve(import.meta.dirname, '../../template_project');
const read = (rel) => fs.readFileSync(path.join(TP, rel), 'utf8');

describe('handoff test-selection floor is runnable in a user project', () => {
  it.each([
    'docs/AI_HANDOFF/RULES.md',
    '.claude/agents/handoff-planner.md',
    '.omp/agents/handoff-planner.md',
  ])('%s falls back to the project test script, not only the UKit-repo script', (rel) => {
    const text = read(rel);
    expect(text).not.toMatch(/MUST fall back to `yarn test:release-core`/);
    const floor = text.split('\n').find((l) => /MUST fall back to/.test(l));
    expect(floor).toMatch(/broadest declared test script/);
    expect(floor).toMatch(/`test` script/);
  });
  it('verification-plan.mjs uses the same floor order (test:release-core when defined, else test)', () => {
    expect(read('.claude/ukit/index/verification-plan.mjs'))
      .toContain("scripts['test:release-core'] ? 'test:release-core' : (scripts.test ? 'test' : null)");
  });
});
