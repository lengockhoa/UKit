import { describe, it, expect } from 'vitest';
import * as guard from '../../template_project/.claude/hooks/block-dangerous.mjs';

const run = async (command) => {
  const r = await guard.runHook({ payload: {}, payloadText: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    projectRoot: '/tmp', env: {}, deadlineMs: 3000, signal: new AbortController().signal });
  return r.stdout ? 'block' : 'allow';
};
const F = '-' + 'f';

describe('block-dangerous: git clean dry run in a combined flag', () => {
  for (const c of ['git clean -fdn', 'git clean -nfd', 'git clean -ndx', 'git clean -n -fd', 'git clean -fdn -e keep',
    // the dry-run switch may follow the other flag clusters
    'git clean -fd -n', 'git clean -f -d -n', 'git clean -xfd --dry-run']) {
    it(`allows ${c}`, async () => { expect(await run(c)).toBe('allow'); });
  }
  for (const c of [`git clean ${F}d`, `git clean -xd${F[1]}`, `git clean -n; git clean ${F}d`, `git clean -fdn && git clean ${F}d`,
    // -e takes the rest of the cluster as its pattern, so an n after it is no dry run
    `git clean ${F}denv`, `git clean ${F}den`, `git clean ${F}d -e -n`, `git clean ${F}d -n; git clean ${F}d`, `git clean ${F}de n`, `git clean -xd${F[1]}e n`]) {
    it(`blocks ${c}`, async () => { expect(await run(c)).toBe('block'); });
  }
});
