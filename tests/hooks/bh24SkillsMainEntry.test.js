// Shipped CLIs run through a linked directory, as `.codex/ukit/...` is (bug hunt 24).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const UKIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/ukit');
const dirs = [];
afterAll(() => { for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true }); });

// `linked` is the runtime seen through a directory link.
function linkedRuntime() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-main-')));
  dirs.push(dir);
  fs.cpSync(path.join(UKIT, 'index/unic-gateway.mjs'), path.join(dir, 'real/index/unic-gateway.mjs'));
  fs.cpSync(path.join(UKIT, 'runtime/self-improve-trigger.mjs'), path.join(dir, 'real/runtime/self-improve-trigger.mjs'));
  fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'linked'), 'junction');
  return dir;
}

const run = (dir, args) => spawnSync(process.execPath, args, {
  cwd: dir, encoding: 'utf8', timeout: 30_000, env: { ...process.env, HOME: dir, USERPROFILE: dir, CODEX_HOME: dir },
});

describe('a CLI started through a linked directory', () => {
  it('unic-gateway.mjs prints its result', () => {
    const dir = linkedRuntime();
    const res = run(dir, [path.join(dir, 'linked/index/unic-gateway.mjs'), '--json']);
    expect(JSON.parse(res.stdout)).toHaveProperty('unicMode');
  });

  it('self-improve-trigger.mjs starts the pass', async () => {
    const dir = linkedRuntime();
    const marker = path.join(dir, 'started');
    fs.mkdirSync(path.join(dir, 'pkg/bin'), { recursive: true });
    fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'pkg/package.json'), '{"name":"@ngockhoale/ukit","type":"commonjs"}');
    fs.writeFileSync(path.join(dir, 'pkg/bin/ukit'), `require('fs').writeFileSync(${JSON.stringify(marker)}, 'x');`);
    fs.writeFileSync(path.join(dir, '.ukit/storage/cli.json'), JSON.stringify({ node: process.execPath, bin: path.join(dir, 'pkg/bin/ukit') }));
    run(dir, [path.join(dir, 'linked/runtime/self-improve-trigger.mjs'), dir]);
    // The pass is detached: wait for the stand-in CLI to leave its marker.
    for (let i = 0; i < 200 && !fs.existsSync(marker); i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fs.existsSync(marker)).toBe(true);
  });
});
