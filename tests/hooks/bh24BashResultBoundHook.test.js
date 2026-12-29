// The Bash result limit through the real compression hook, for Claude Code and omp (15 cases, integration).
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runToolResult } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';
import { compressHookPayload } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const big = `${Array.from({ length: 500 }, (_, i) => `const line${i} = compute(${i}); // pad`).join('\n')}\n`;
let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bound-hook-')); });
afterEach(() => fs.rm(root, { recursive: true, force: true }));

const claude = (command, stdout, response = {}, extra = {}) => compressHookPayload({
  session_id: 's', hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command },
  tool_response: { stdout, stderr: '', interrupted: false, isImage: false, ...response }, ...extra,
}, { projectRoot: root });
const replaced = (out) => JSON.parse(out).hookSpecificOutput.updatedToolOutput;
const configure = async (tokenPipeline) => {
  await fs.mkdir(path.join(root, '.ukit/storage'), { recursive: true });
  await fs.writeFile(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ tokenPipeline }));
};

describe('Claude Code', () => {
  // Importing the omp bridge marks this process as omp; a Claude Code hook runs without that mark.
  beforeEach(() => { vi.stubEnv('UKIT_HARNESS', undefined); });
  afterEach(() => { vi.unstubAllEnvs(); });
  it('replaces only the text of a long file read and keeps stderr and the flags', async () => {
    const out = replaced(await claude('cat src/a.js', big, { stderr: 'warn' }));
    expect(out).toMatchObject({ stderr: 'warn', interrupted: false, isImage: false });
    expect(out.stdout.length).toBeLessThanOrEqual(8000);
    const stored = out.stdout.match(/whole output is in (\S+)/)[1];
    expect(await fs.readFile(stored, 'utf8')).toBe(big);
  });

  it('the same read again and a range of the cut file come back whole', async () => {
    expect(await claude('cat src/a.js', big)).not.toBe('');
    expect(await claude('cat src/a.js', big)).toBe('');
    expect(await claude("sed -n '2,400p' src/a.js", big.slice(40))).toBe('');
  });

  it('parallel calls each keep their note, so no second look is cut again', async () => {
    const outputs = Array.from({ length: 12 }, (_, i) => `// file ${i}\n${big}`);
    const first = await Promise.all(outputs.map((text, i) => claude(`cat src/f${i}.js`, text)));
    expect(first.every(Boolean)).toBe(true);
    for (const [i, text] of outputs.entries()) expect(await claude(`cat src/f${i}.js`, text)).toBe('');
  });

  it('a cut in one session does not free the same output in another', async () => {
    await claude('cat src/a.js', big);
    expect(await claude('cat src/a.js', big, {}, { session_id: 'other' })).not.toBe('');
  });

  it.each([
    ['a failed command', { exitCode: 1 }, {}],
    ['a failure event', {}, { hook_event_name: 'PostToolUseFailure' }],
    ['an interrupted command', { interrupted: true }, {}],
    ['a picture', { isImage: true }, {}],
    ['an output the host already shortened', { persistedOutputPath: '/x' }, {}],
  ])('leaves %s whole', async (_name, response, extra) => {
    expect(await claude('cat src/a.js', big, response, extra)).toBe('');
  });

  it('leaves an output above 30,000 characters to the host', async () => {
    expect(await claude('cat src/a.js', big.repeat(2))).toBe('');
  });

  it('0 turns it off', async () => {
    await configure({ outputCompression: true, maxResultCharacters: 0 });
    expect(await claude('cat src/a.js', big)).toBe('');
  });

  it('follows the owner value', async () => {
    await configure({ outputCompression: true, maxResultCharacters: 3000 });
    expect(replaced(await claude('cat src/a.js', big)).stdout.length).toBeLessThanOrEqual(3000);
  });
});

describe('omp', () => {
  // The bridge builds the payload; the real compression answers it.
  const throughBridge = async (details, extraText = '', before = '') => {
    const pi = {
      logger: { warn() {} },
      sendMessage() {},
      // The runner receives [runner, payload or @file, ...scripts].
      exec: async (_command, [, payload, ...scripts]) => {
        const input = JSON.parse(payload.startsWith('@') ? await fs.readFile(payload.slice(1), 'utf8') : payload);
        const results = [];
        for (const script of scripts) {
          const scriptName = path.basename(script);
          const stdout = scriptName === 'compress-output.mjs' ? await compressHookPayload(input, { projectRoot: root }) : '';
          results.push({ scriptName, code: 0, stdout, stderr: '', killed: false });
        }
        return { code: 0, stdout: JSON.stringify({ results }), stderr: '', killed: false };
      },
    };
    return runToolResult(pi, {
      toolName: 'bash', toolCallId: 't', sessionId: 's', input: { command: 'cat src/a.js' },
      content: [{ type: 'text', text: before + big + extraText }], details, isError: false,
    }, { projectRoot: root, context: {} });
  };

  it('replaces a long file read and keeps the details', async () => {
    const details = { exitCode: 0 };
    const out = await throughBridge(details);
    expect(out.content).toHaveLength(1);
    expect(out.content[0].text).toContain('[UKit cut ');
    expect(out.content[0].text.length).toBeLessThanOrEqual(8000);
    expect(out.details).toBe(details);
  });

  it('keeps the blank line and the indent an output starts with', async () => {
    const out = await throughBridge({ exitCode: 0 }, '', '\n    indented first line\n');
    expect(out.content[0].text.startsWith('\n    indented first line\nconst line0')).toBe(true);
  });

  it('leaves an output omp has shortened itself', async () => {
    expect(await throughBridge({ exitCode: 0, meta: { truncation: { totalLines: 9 } } })).toBeUndefined();
    expect(await throughBridge({ exitCode: 0 }, '[raw output: artifact://3]')).toBeUndefined();
  });
});
