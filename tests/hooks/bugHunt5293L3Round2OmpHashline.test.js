// omp's default edit tool (hashline) names its files in the body: `[PATH#TAG]` headers and `MV DEST` ops. The guards
// must see every one of them, and a patch-body edit must not be refused for an old_string it cannot have.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runToolCall } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const TEMPLATE = path.resolve('template_project');
const exec = (command, args, options = {}) => new Promise((resolve) => execFile(command, args, { cwd: options.cwd, timeout: options.timeout, maxBuffer: 1 << 22 },
  (error, stdout, stderr) => resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, killed: Boolean(error?.killed), stdout, stderr })));
const pi = { exec, sendMessage() {}, logger: { warn() {}, error() {}, debug() {} } };

let root;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh5293-hashline-')));
  fs.cpSync(path.join(TEMPLATE, '.claude'), path.join(root, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'));
  for (const f of ['.env', 'src/a.js']) fs.writeFileSync(path.join(root, f), 'A=1\n');
  for (const f of ['b', 'c']) fs.writeFileSync(path.join(root, `.claude/hooks/x-${f}.js`), `// ${f}\n`);
});
afterAll(() => { fs.rmSync(root, { recursive: true, force: true }); });

const call = async (toolName, input) => {
  const r = await runToolCall(pi, { type: 'tool_call', toolName, toolCallId: 't', input }, { projectRoot: root });
  return { blocked: Boolean(r.block || r.ask), reason: String(r.reason || '') };
};
const section = (file, extra = '') => `[${file}#1A2B]\nPUT 1.=1:\n+A=2${extra}`;
const patch = (...files) => `*** Begin Patch\n${files.map((f) => `*** Update File: ${f}\n@@\n+x`).join('\n')}\n*** End Patch`;
const backedUp = () => {
  const dir = path.join(root, '.ukit/storage/backups');
  return fs.readdirSync(dir).flatMap((d) => fs.readFileSync(path.join(dir, d, 'manifest.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).file));
};

describe('protected files behind hashline headers', () => {
  it.each([
    ['a plain section', { input: section('.env') }],
    ['a wrapped section', { input: `*** Begin Patch\n${section('.env')}\n*** End Patch` }],
    ['a second section', { input: `${section('src/a.js')}\n${section('.env')}` }],
    ['a move destination', { input: section('src/a.js', '\nMV .env') }],
  ])('edit: %s is refused', async (_label, input) => {
    expect((await call('edit', input)).blocked).toBe(true);
  });
  it('write: a read header used as the path is refused', async () => {
    expect((await call('write', { path: '[.env#1A2B]', content: 'A=2' })).blocked).toBe(true);
  });
  it('control: an ordinary file passes, whatever its body rows mention', async () => {
    expect((await call('edit', { input: section('src/a.js', '\n+[.env#1A2B]\n+MV .env') })).blocked).toBe(false);
  });
});

describe('multi-file and patch-body edits of shared-risk files', () => {
  it('a patch of two shared-risk files passes and backs both up', async () => {
    expect((await call('edit', { input: patch('.claude/hooks/x-b.js', '.claude/hooks/x-c.js') })).blocked).toBe(false);
    expect(backedUp()).toEqual(expect.arrayContaining(['.claude/hooks/x-b.js', '.claude/hooks/x-c.js']));
  });
  it('a hashline edit of a shared-risk file passes', async () => {
    expect((await call('edit', { input: section('.claude/hooks/x-b.js') })).blocked).toBe(false);
  });
  it('ast_edit is checked for every listed file, not only the first', async () => {
    const r = await call('ast_edit', { paths: ['src/a.js', '.claude/hooks/x-b.js'], ops: [{ pat: 'x', out: 'y' }] });
    expect(r.blocked).toBe(true);
    expect(r.reason).toContain('.claude/hooks/x-b.js');
  });
  it('control: an edit with neither body nor old text is still refused', async () => {
    expect((await call('edit', { path: '.claude/hooks/x-b.js' })).blocked).toBe(true);
  });
});
