import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { checkStaleSpec } from '../../template_project/.claude/ukit/index/stale-spec-check.mjs';

let root;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24-uve-eol-'));
  await fs.mkdir(path.join(root, '.claude/hooks'), { recursive: true });
  await fs.writeFile(path.join(root, '.claude/hooks/a.js'), 'const a = 1;\r\nconst b = 2;\r\nconst c = 3;\nexport { a, b, c };\r\n');
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const check = (oldString) => checkStaleSpec({
  projectRoot: root,
  payload: { tool_name: 'Edit', tool_input: { file_path: '.claude/hooks/a.js', old_string: oldString, new_string: 'x' } },
});

describe('old_string read with LF endings from a file that mixes line endings', () => {
  it.each(['const a = 1;\nconst b = 2;\n', 'const b = 2;\nconst c = 3;\nexport'])('matches %j', async (oldString) => {
    expect((await check(oldString)).status).toBe('ok');
  });

  it('still blocks text that is not in the file', async () => {
    expect((await check('const a = 1;\nconst z = 9;\n')).code).toBe('stale-spec');
  });
});
