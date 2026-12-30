import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { compressHookPayload, compressToolOutput } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';
import { compactContextBlock, compressLine } from '../../template_project/.claude/ukit/runtime/token-utils.mjs';
import { compressLine as coreCompressLine } from '../../src/core/token/index.js';

const HOOK = fileURLToPath(new URL('../../template_project/.claude/ukit/runtime/output-compression.mjs', import.meta.url));
const noise = (count) => Array.from({ length: count }, (_, i) => `debug line ${i} padding padding padding`).join('\n');
let root;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'l5-compress-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const compress = async (stdout) => JSON.parse(await compressHookPayload(
  { tool_input: { command: 'npm test' }, tool_response: { stdout, exitCode: 1 } },
  { projectRoot: root },
)).hookSpecificOutput.updatedToolOutput.stdout;

describe('lane 5 output compression', () => {
  it('leaves a whole JSON document word for word, whatever printed it', async () => {
    const stdout = JSON.stringify(Array.from({ length: 800 }, (_, i) => ({ id: i, name: `item${i}` })), null, 2);
    const out = await compressHookPayload(
      { tool_input: { command: 'curl -s https://api.example.test/items | jq .' }, tool_response: { stdout, stderr: '' } },
      { projectRoot: root },
    );
    expect(out).toBe('');
  });

  it('does not answer a new failing run with the previous run', async () => {
    await compress(`${noise(300)}\nFAIL tests/alpha.test.js\nTests 1 failed`);
    const second = await compress(`${noise(300)}\nFAIL tests/beta.test.js\nTests 1 failed`);
    expect(second).toContain('beta');
    expect(second).not.toContain('alpha');
  });

  it('keeps the error line when path lines fill the anchor slots', () => {
    const lines = Array.from({ length: 200 }, (_, i) => `compiled src/mod/file${i}.ts ok with some padding text here`).join('\n');
    const result = compressToolOutput({ command: 'node build.js', stdout: `${lines}\nError: disk quota exceeded`, exitCode: 1 });
    expect(result.summary).toContain('disk quota');
  });

  it.each([true, false])('points at an existing tee log after a sweep (promptCache %s)', async (promptCache) => {
    await fs.mkdir(path.join(root, '.ukit/storage'), { recursive: true });
    await fs.writeFile(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ tokenPipeline: { outputCompression: true, promptCache } }));
    const stdout = `${noise(300)}\nFAIL tests/a.test.js`;
    await compress(stdout);
    await fs.rm(path.join(root, '.ukit/storage/cache/tee'), { recursive: true, force: true });
    const tee = (await compress(stdout)).match(/Tee log: (\S+)/)?.[1];
    expect(tee).toBeTruthy();
    await expect(fs.stat(path.join(root, tee))).resolves.toBeTruthy();
  });

  it('does not log exit code 0 when the payload carries none', async () => {
    const stdout = `${Array.from({ length: 600 }, (_, i) => `step ${i} compiling module number ${i}`).join('\n')}\nError: build broke`;
    spawnSync(process.execPath, [HOOK], {
      input: JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'make all' }, tool_response: { stdout, stderr: '' } }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
      cwd: root,
      encoding: 'utf8',
      timeout: 20000,
    });
    const dir = path.join(root, '.ukit/storage/cache/tee');
    const [file] = await fs.readdir(dir);
    const head = (await fs.readFile(path.join(dir, file), 'utf8')).split('\n').slice(0, 3);
    expect(head).not.toContain('Exit code: 0');
  });

  it('never splits an emoji into a lone surrogate', () => {
    const long = '\u{1F600}'.repeat(400);
    for (let n = 6; n < 10; n += 1) {
      const { text } = compactContextBlock([long], { header: `# h${'x'.repeat(n)}`, maxTokens: 10, anchorLines: [long] });
      expect(text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    }
  });

  it.each(['Cannot connect to localhost:3000', 'at handler (server.js:41:13)'])('keeps the address in "%s"', (line) => {
    expect(compressLine(line)).toBe(line);
    expect(coreCompressLine(line)).toBe(line);
  });

  it('takes no long time over a line with a very long run of blanks (5.2.94)', () => {
    const line = `error${' '.repeat(60_000)}x`;
    const start = performance.now();
    expect(compressLine(line)).toBe('error x');
    expect(coreCompressLine(line)).toBe('error x');
    expect(compressToolOutput({ command: 'make', stdout: `${line}\n${noise(300)}`, exitCode: 1 }).summary).toContain('error');
    expect(performance.now() - start).toBeLessThan(5_000); // about 30 s in all before
  });
});
