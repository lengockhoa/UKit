import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { ADAPTERS } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

// V5-16 #287/#250: an unavailable cargo/rustup toolchain gives a truthful diagnosis, never a green run.
let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cargo-miss-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const w = (rel, body) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), body); };
const report = () => path.join(root, 'r.txt');

describe('cargo toolchain unavailable', () => {
  it('running the real batch wrapper with no cargo on PATH exits 127 and parseReport names the missing toolchain', () => {
    w('Cargo.toml', '[package]\nname = "demo"\n');
    w('tests/a.rs', '#[test]\nfn a() {}\n');
    const cmd = ADAPTERS.cargo.batchCommand({ root, extra: [] }, ['tests/a.rs'], report());
    const r = spawnSync(cmd.cmd, cmd.args, { cwd: root, env: { PATH: path.join(root, 'nobin') }, encoding: 'utf8' });
    expect(r.status).toBe(127);
    const parsed = ADAPTERS.cargo.parseReport({ root }, ['tests/a.rs'], report());
    expect(parsed.ok).toBe(false);
    expect(parsed.results).toEqual([]);
    expect(parsed.error).toMatch(/cargo toolchain unavailable/);
    expect(parsed.error).toMatch(/rustup/);
  });

  it('a rustup message about a missing pinned toolchain is diagnosed with the exact next step', () => {
    fs.writeFileSync(report(), "error: toolchain '1.79.0-aarch64-apple-darwin' is not installed\n");
    const parsed = ADAPTERS.cargo.parseReport({ root }, [], report());
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toMatch(/toolchain '1\.79\.0-aarch64-apple-darwin' is not installed/);
    expect(parsed.error).toMatch(/rustup default stable or install the pinned toolchain/);
  });

  it('a normal passing report is not mistaken for a missing toolchain', () => {
    fs.writeFileSync(report(), 'Running tests/a.rs (x)\ntest a ... ok\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured\n');
    const parsed = ADAPTERS.cargo.parseReport({ root }, [], report());
    expect(parsed.ok).toBe(true);
    expect(parsed.results).toHaveLength(1);
  });

  it('a missing authentic cargo observation is visible: discover reports version null rather than inventing one', () => {
    w('Cargo.toml', '[package]\nname = "demo"\n');
    const saved = process.env.PATH;
    process.env.PATH = path.join(root, 'nobin');
    try {
      const d = ADAPTERS.cargo.discover({ root });
      expect(d.ok).toBe(true);
      expect(d.version).toBeNull();
    } finally { process.env.PATH = saved; }
  });
});
