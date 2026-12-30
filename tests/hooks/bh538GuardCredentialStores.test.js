import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// protect-files.mjs refuses writes to the .kube/config, .docker/config.json and _netrc credential stores;
// the secret-read guard must refuse printing them too (the same tokens leak either way).
const HOOK = path.join(process.cwd(), 'template_project', '.claude', 'hooks', 'sensitive-data-guard.sh');
let root;

function run(payload) {
  const r = spawnSync('bash', [HOOK], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', ...payload }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
  });
  return r.status;
}
const read = (file_path) => run({ tool_name: 'Read', tool_input: { file_path } });
const bash = (command) => run({ tool_name: 'Bash', tool_input: { command } });

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh538-'));
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('sensitive-data-guard credential stores', () => {
  it.each(['.kube/config', '.docker/config.json', '_netrc', '.pypirc'])(
    'Read and cat of %s are blocked',
    (rel) => {
      const file = path.join(root, 'home', rel);
      expect(read(file)).toBe(2);
      expect(bash(`cat ${file}`)).toBe(2);
    },
  );

  it.each(['docker/config.json', 'config/kube/config', 'kubeconfig.md'])(
    'the ordinary file %s still reads',
    (rel) => {
      const file = path.join(root, 'project', rel);
      expect(read(file)).toBe(0);
      expect(bash(`cat ${file}`)).toBe(0);
    },
  );
});
