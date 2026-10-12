import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as guard from '../../template_project/.claude/hooks/block-dangerous.mjs';

// R3 CASE-03: a quoted heredoc fed to a pure text tool is data, even behind `cd x;` / `cd x &&`.
// Anything that can execute or expand the body, or any command outside the body, stays blocked.
const DIR = path.dirname(fileURLToPath(import.meta.url));
const { cases } = JSON.parse(fs.readFileSync(path.join(DIR, 'fixtures', 'blockDangerousHeredocCases.json'), 'utf8'));
const sub = (s) => s.replaceAll('@CLEAN@', 'git clean -' + 'fd').replaceAll('@RM@', 'rm -' + 'rf /').replaceAll('@PUSH@', 'git push --' + 'force');

describe('block-dangerous heredoc handling', () => {
  for (const c of cases) {
    it(`${c.expect}: ${c.name}`, async () => {
      const r = await guard.runHook({ payload: {}, payloadText: JSON.stringify({ tool_name: 'Bash', tool_input: { command: sub(c.command) } }),
        projectRoot: '/tmp', env: {}, deadlineMs: 3000, signal: new AbortController().signal });
      expect(r.stdout ? 'block' : 'allow').toBe(c.expect);
    });
  }
});
