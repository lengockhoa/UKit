import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/protect-files.mjs';

let root;
beforeAll(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-protect-paths-')); });
afterAll(() => { fs.rmSync(root, { recursive: true, force: true }); });

// The payload the omp bridge builds: `file_path` is the first target, `paths` lists all of them.
const edit = async (paths) => {
  const payload = { tool_name: 'Edit', cwd: root, tool_input: { file_path: paths[0], paths } };
  const result = await runHook({ payload, projectRoot: root, env: { CLAUDE_PROJECT_DIR: root } });
  return result.stdout;
};

describe('file guard checks every target of a multi-file edit', () => {
  test.each(['.git/config', '.env', 'id_rsa'])('denies %s listed second', async (target) => {
    expect(await edit(['src/a.js', target])).toContain('deny');
  });

  test('allows ordinary files', async () => {
    expect(await edit(['src/a.js', 'src/b.js'])).toBe('');
  });
});
