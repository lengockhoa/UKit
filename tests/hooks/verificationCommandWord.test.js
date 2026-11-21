import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Verification evidence comes from the command word(s) that execute, never from arguments,
// paths, comments, heredoc bodies or quoted strings. Read-only viewers/searchers are not
// verification. Real mislabelled commands from this repo's own ledgers are pinned here.

const SESSION = 'sess-command-word';

async function kindOf(root, command) {
  await recordExecutionReceipt({
    projectRoot: root,
    payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: SESSION,
      tool_input: { command }, tool_output: { output: 'out', exitCode: 0 } },
    harness: 'claude-code',
  });
  const file = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger', `${SESSION}.json`);
  const ledger = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { receipts: [] };
  const receipt = [...(ledger.receipts || [])].reverse().find((r) => r.toolName === 'Bash');
  return { kind: receipt?.kind ?? null, verdict: receipt?.verdict?.kind ?? null, ledger };
}

describe('verification classification uses the command word only', () => {
  let root;
  beforeEach(() => { root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-cmdword-')); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each([
    "grep -n pytest file.txt",
    "grep -n 'yarn test' docs/x.md",
    "ls node_modules/.bin/vitest",
    "sed -n '1,40p' tests/jest/vitest.config.js",
    "cat tests/jest.config.js",
    "rg -n eslint src",
    "cat package.json | grep tsc",
    "grep -n vitest file | head",
    "echo yarn test",
    "sed -n 1,5p src/x.js; # pytest",
    "# yarn test\nls",
    "git log --grep=pytest",
    "yarn add -D vitest",
    "node .claude/ukit/index/test-batches.mjs plan",
    "node .claude/ukit/index/test-batches.mjs audit --changed",
    "npm install jest",
    "yarn why vitest",
    "npm ls eslint",
    "pip install pytest",
    "which vitest",
    "command -v vitest",
    "yarn --cwd test add lodash",
    "python script.py -m pytest",
    "python - -m pytest",
    "python -- -m pytest",
    "python3 -c 'print(1)' -m pytest",
    "python3 app.py --mode x -m mypy",
    "uv run python app.py -m pytest",
    "yarn dlx -p vitest echo",
    "npm run -w test",
    "npx -p vitest cowsay",
    "node -e 'process.exit(0)' vitest",
    "node -p 1 jest",
    "python3 - <<'EOF'\nimport subprocess\nsubprocess.run(['yarn','test'])\nEOF",
    "cat >> notes.md <<'EOF'\nran yarn vitest run\nEOF",
  ])('is not verification: %s', async (command) => {
    const { kind } = await kindOf(root, command);
    expect(kind).not.toBe('verification');
  });

  it.each([
    'yarn test',
    'npm test',
    'yarn test tests/hooks/a.test.js',
    'yarn vitest run tests/hooks/a.test.js',
    'yarn --cwd /tmp/x -s vitest run a.test.js',
    'pnpm -C pkg test',
    'npm --prefix pkg test',
    'yarn workspace foo test',
    'npx -p vitest vitest run',
    'timeout -s KILL 60 yarn test',
    'sudo -E yarn test',
    'corepack yarn test',
    'uv run --with x pytest',
    'python3 -W ignore -m pytest tests',
    'npm run -w pkg test',
    'node -r ./setup.js node_modules/.bin/jest',
    'npx vitest run',
    'node --test tests/a.test.js',
    'node .claude/ukit/index/test-batches.mjs run',
    'node .claude/ukit/index/test-batches.mjs run --guard data',
    'pytest -q',
    'python3 -m pytest tests',
    'uv run pytest',
    'cd /x && yarn test',
    'FOO=1 yarn vitest run',
    'node node_modules/.bin/vitest run',
    'node_modules/.bin/vitest run',
    'yarn release:verify',
    'tsc --noEmit',
    'node --check a.mjs',
    "bash -c 'yarn test'",
  ])('is still verification: %s', async (command) => {
    const { kind } = await kindOf(root, command);
    expect(kind).toBe('verification');
  });

  it('test runners still mint a test-verified verdict; type-checks stay check-only', async () => {
    expect((await kindOf(root, 'yarn vitest run tests/a.test.js')).verdict).toBe('test-verified');
    expect((await kindOf(root, 'node --test tests/a.test.js')).verdict).toBe('test-verified');
    expect((await kindOf(root, 'tsc --noEmit')).verdict).toBe('check-only');
  });

  it('a read-only grep never satisfies verification-evidence', async () => {
    const { ledger } = await kindOf(root, "grep -n pytest file.txt");
    expect(ledger.verificationSucceeded === true).toBe(false);
  });
});
