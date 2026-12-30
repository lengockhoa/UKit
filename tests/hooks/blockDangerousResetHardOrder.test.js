import { describe, it, expect } from 'vitest';
import * as guard from '../../template_project/.claude/hooks/block-dangerous.mjs';

const run = async (command) => {
  const r = await guard.runHook({ payload: {}, payloadText: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    projectRoot: '/tmp', env: {}, deadlineMs: 3000, signal: new AbortController().signal });
  return r.stdout ? 'block' : 'allow';
};

describe('block-dangerous: git reset --hard in any argument order', () => {
  for (const c of ['git reset --hard', 'git reset HEAD~1 --hard', 'git reset origin/main --hard', 'git reset -q HEAD --hard',
    'git reset HEAD~1 --hard && git status', 'git -C sub reset HEAD~1 --hard', 'sh -c "git reset HEAD~1 --hard"']) {
    it(`blocks ${c}`, async () => { expect(await run(c)).toBe('block'); });
  }
  for (const c of ['git reset HEAD~1 --soft', 'git reset --mixed HEAD~1', 'git reset HEAD file.js', 'git reset --mixed HEAD~1; echo --hard', 'git reset HEAD~1 --hard-ish', 'git reset HEAD~1 --keep']) {
    it(`allows ${c}`, async () => { expect(await run(c)).toBe('allow'); });
  }
});
