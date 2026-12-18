// @test-size small
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backupIfNeeded } from '../../../template_project/.claude/ukit/index/pre-edit-backup.mjs';
import { verifyPostEdit } from '../../../template_project/.claude/ukit/index/post-edit-verify.mjs';

// Regression (5.1.2 review): the hook path ran UKIT test selection inside its 3000 ms deadline and
// never printed the result; a deadline exit 0 could turn a Safe Patch BLOCK into a skip.
const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

async function editedRiskyFile() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pe-optin-'));
  dirs.push(root);
  const rel = '.claude/ukit/x.mjs'; // shared-risk path: strict Safe Patch file
  fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, rel), 'export const a = 1;\n');
  const payload = { tool_name: 'Edit', tool_input: { file_path: path.join(root, rel) } };
  expect((await backupIfNeeded({ projectRoot: root, payload })).status).toBe('backed-up');
  fs.writeFileSync(path.join(root, rel), 'export const a = 2;\n');
  return { root, payload };
}

describe('post-edit-verify test selection is opt-in', () => {
  it('hook mode (default) does not run selection', async () => {
    const { root, payload } = await editedRiskyFile();
    const r = await verifyPostEdit({ projectRoot: root, payload });
    expect(r.status).toBe('ok');
    expect(r).not.toHaveProperty('testSelection');
  });

  it('selectTests: true (the --json/API path) returns a selection result', async () => {
    const { root, payload } = await editedRiskyFile();
    const r = await verifyPostEdit({ projectRoot: root, payload, selectTests: true });
    expect(r.status).toBe('ok');
    expect(r.testSelection).toMatchObject({ authority: 'conservative-fallback', ok: false }); // no index in the temp project
  });
});
