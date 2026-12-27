import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as guard from '../../template_project/.claude/hooks/block-dangerous.mjs';

const { groups } = JSON.parse(fs.readFileSync(new URL('./fixtures/blockDangerousLeftovers5297.json', import.meta.url), 'utf8'));
const sub = (s) => s.replaceAll('@CLEAN@', 'git clean -' + 'fd').replaceAll('@DEL@', 'rm -' + 'rf');

describe('block-dangerous: what 5.2.96 left open', () => {
  for (const g of groups) {
    it(`${g.expect}: ${g.name}`, async () => {
      const wrong = [];
      for (const command of g.commands) {
        const r = await guard.runHook({ payload: {}, payloadText: JSON.stringify({ tool_name: 'Bash', tool_input: { command: sub(command).repeat(g.repeat ?? 1) } }),
          projectRoot: '/tmp', env: {}, deadlineMs: 3000, signal: new AbortController().signal });
        if ((r.stdout ? 'block' : 'allow') !== g.expect) wrong.push(command);
      }
      expect(wrong).toEqual([]);
    });
  }
});
