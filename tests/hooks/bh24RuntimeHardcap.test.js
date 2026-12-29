import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateHardcapGate } from '../../template_project/.claude/ukit/runtime/context-hardcap-core.mjs';

const runtimeDir = path.resolve('template_project/.claude/ukit/runtime');
let base; let real; let link;
beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-hardcap-')));
  real = path.join(base, 'real'); link = path.join(base, 'link');
  fs.mkdirSync(path.join(real, '.ukit/storage/cache'), { recursive: true });
  fs.mkdirSync(path.join(real, 'docs'));
  fs.symlinkSync(real, link, 'junction');
  fs.writeFileSync(path.join(real, '.ukit/storage/cache/compact-pressure.json'),
    JSON.stringify({ sessionId: 's', estimatedTotalTokens: 300000, updatedAt: new Date().toISOString() }));
});
afterEach(() => { fs.rmSync(base, { recursive: true, force: true }); });

const gate = async (projectRoot, file) => (await evaluateHardcapGate({
  payload: { session_id: 's', tool_name: 'Write', tool_input: { file_path: file } }, projectRoot, runtimeDir,
})).code;

describe('hard-cap STOP tier in a linked project folder', () => {
  it('lets a persist write through whichever spelling root and target use, and nothing else', async () => {
    expect(await gate(link, path.join(real, 'docs/STATUS.md'))).toBe(0);
    expect(await gate(real, path.join(link, 'docs/STATUS.md'))).toBe(0);
    expect(await gate(link, path.join(real, '.ukit/new/dir/a.md'))).toBe(0);
    expect(await gate(link, path.join(real, 'src/a.js'))).toBe(2);
    expect(await gate(real, path.join(base, 'docs/STATUS.md'))).toBe(2);
  });
});
