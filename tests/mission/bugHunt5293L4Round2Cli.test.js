// Bug hunt 5.2.93, lane 4: `ukit mission verify --run` runs what was typed, not the redacted copy.
import { afterEach, describe, expect, test } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { runMission } from '../../src/cli/commands/mission.js';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { cleanRoots, mkRoot } from './_wp3-helpers.js';

afterEach(cleanRoots);

describe('mission verify --run', () => {
  test('a command holding a secret is executed as typed and only recorded redacted', async () => {
    const root = mkRoot();
    await recordPrompt({ projectRoot: root, sessionKey: 's1', text: 'fix the adder' });
    fs.writeFileSync(path.join(root, 'k.js'), "process.exit(process.argv[2] === 'password=hunter2hunter2' ? 0 : 1);\n");
    const out = [];
    const before = process.exitCode;
    process.exitCode = 0;
    await runMission({ argv: ['verify', 'all', 'test', 'node k.js password=hunter2hunter2', '--run'], projectRoot: root, sessionKey: 's1', log: (l) => out.push(String(l)) });
    const code = process.exitCode || 0;
    process.exitCode = before;
    expect(out.join('\n')).not.toMatch(/refused|hunter2hunter2/);
    expect(code).toBe(0);
  });
});
