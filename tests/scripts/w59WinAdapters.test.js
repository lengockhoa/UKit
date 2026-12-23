// @test-size medium
// UVE test adapters on the REAL host OS (runs in CI "Native gates" on Windows, macOS and Linux): a real vitest run in a
// project whose path has spaces and Unicode, real npx resolution (win32 cannot spawn npx.cmd without a shell), real
// cargo target discovery and pytest venv lookup on the host filesystem. Results must be POSIX-relative ids everywhere.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ADAPTERS, nodeBin, discoverCargoTargets, parseCargoTestOutput, pythonCmd } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

const REPO = path.resolve('.');
const tmps = [];
afterAll(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const mk = (name) => { const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w59-adp-'))); tmps.push(base); const d = path.join(base, name); fs.mkdirSync(d, { recursive: true }); return d; };
const write = (root, rel, body) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); return f; };

// One real vitest project shared by the run cases: spaces + Unicode in every path segment we control.
let proj;
const project = () => {
  if (proj) return proj;
  const root = mk('my proj ü 日本');
  // Junction works on Windows without admin rights; plain dir symlink elsewhere. Node resolves vitest's deps via realpath.
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.symlinkSync(path.join(REPO, 'node_modules', 'vitest'), path.join(root, 'node_modules', 'vitest'), process.platform === 'win32' ? 'junction' : 'dir');
  write(root, 'package.json', JSON.stringify({ name: 'w59-adp', type: 'module' }));
  write(root, 'tests/sub dir/ok ü.test.js', "import { it, expect } from 'vitest';\nit('adds', () => { expect(1 + 1).toBe(2); });\n");
  write(root, 'tests/sub dir/bad.test.js', "import { it, expect } from 'vitest';\nit('fails on purpose', () => { expect(1).toBe(2); });\n");
  proj = root; return root;
};
const runBatch = (files) => {
  const root = project();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'w59-adp-run-')); tmps.push(tmpDir);
  const ctx = { root, extra: [], tmpDir, workers: 1 };
  const report = path.join(tmpDir, 'report.json');
  const cmd = ADAPTERS.vitest.batchCommand(ctx, files, report);
  const res = spawnSync(cmd.cmd, cmd.args, { cwd: root, env: { ...process.env, ...cmd.env, CI: '1' }, encoding: 'utf8', timeout: 60_000, windowsHide: true });
  return { res, parsed: ADAPTERS.vitest.parseReport(ctx, files, report) };
};

describe('UVE adapters on the real host OS', () => {
  // UVE #416
  it('UVE #416 vitest adapter runs a file under a path with spaces and Unicode and reports a POSIX id', () => {
    const { res, parsed } = runBatch(['tests/sub dir/ok ü.test.js']);
    expect(res.error).toBeUndefined();
    expect(res.status).toBe(0);
    expect(parsed.ok).toBe(true);
    expect(parsed.results).toEqual([{ id: 'tests/sub dir/ok ü.test.js > adds', file: 'tests/sub dir/ok ü.test.js', outcome: 'passed', ms: expect.any(Number) }]);
    expect(parsed.fileErrors).toEqual([]);
  }, 60_000);

  // UVE #412
  it('UVE #412 a failing test keeps the native nonzero exit code and the failed outcome', () => {
    const { res, parsed } = runBatch(['tests/sub dir/ok ü.test.js', 'tests/sub dir/bad.test.js']);
    expect(res.status).toBe(1);
    const byFile = Object.fromEntries(parsed.results.map((r) => [r.file, r.outcome]));
    expect(byFile).toEqual({ 'tests/sub dir/ok ü.test.js': 'passed', 'tests/sub dir/bad.test.js': 'failed' });
  }, 60_000);

  // UVE #402
  it('UVE #402 without a local install the runner falls back to npx in a form this OS can spawn', () => {
    const empty = mk('no deps');
    const bin = nodeBin({ root: empty }, 'vitest', 'vitest.mjs');
    if (process.platform === 'win32') {
      expect(bin.cmd).toBe(process.execPath); // npx.cmd cannot be spawned without a shell on current Node
      expect(bin.pre[0]).toMatch(/npx-cli\.js$/);
    } else {
      expect(bin).toEqual({ cmd: 'npx', pre: ['--no-install', 'vitest'] });
    }
    // Real spawn from the repo (vitest installed locally): must start and print the version on every OS.
    const r = spawnSync(bin.cmd, [...bin.pre, '--version'], { cwd: REPO, encoding: 'utf8', timeout: 60_000, windowsHide: true, env: { ...process.env, npm_config_yes: 'false' } });
    expect(r.error).toBeUndefined();
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/\d+\.\d+\.\d+/);
  }, 60_000);

  // UVE #402
  it('UVE #402 a local install is preferred and launched through this node binary', () => {
    const bin = nodeBin({ root: REPO }, 'vitest', 'vitest.mjs');
    expect(bin.cmd).toBe(process.execPath);
    expect(bin.pre).toEqual([path.join(REPO, 'node_modules', 'vitest', 'vitest.mjs')]);
  });

  // UVE #403
  it('UVE #403 cargo targets under spaced Unicode crate paths are discovered as POSIX-relative files', () => {
    const root = mk('ws ü');
    write(root, 'crates/my crate/Cargo.toml', '[package]\nname = "my-crate"\nversion = "0.1.0"\n');
    write(root, 'crates/my crate/src/lib.rs', '#[cfg(test)] mod t { #[test] fn a() {} }\n');
    write(root, 'crates/my crate/tests/it ü.rs', '#[test]\nfn b() {}\n');
    const targets = discoverCargoTargets(root, { dir: path.join(root, 'crates', 'my crate'), name: 'my-crate' });
    expect(targets.map((t) => t.file).sort()).toEqual(['crates/my crate/src/lib.rs', 'crates/my crate/tests/it ü.rs']);
    expect(targets.every((t) => !t.file.includes('\\'))).toBe(true);
  });

  // UVE #403
  it('UVE #403 cargo output with Windows backslash target paths maps to the same POSIX ids', () => {
    const out = [
      'Running unittests src\\lib.rs (target\\debug\\deps\\my_crate-0a1b.exe)', 'running 1 test', 'test t::a ... ok',
      'test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out',
      'Running tests\\it.rs (target\\debug\\deps\\it-9f.exe)', 'running 1 test', 'test b ... FAILED',
      'test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out',
    ].join('\r\n');
    const { results } = parseCargoTestOutput(out);
    expect(results).toEqual([
      { id: 'src/lib.rs::t::a', file: 'src/lib.rs', outcome: 'passed' },
      { id: 'tests/it.rs::b', file: 'tests/it.rs', outcome: 'failed' },
    ]);
  });

  // UVE #416
  it('UVE #416 pytest uses the project venv interpreter in its per-OS layout', () => {
    const root = mk('py proj ü');
    expect(pythonCmd({ root })).toBe(process.platform === 'win32' ? 'python' : 'python3');
    const exe = write(root, '.venv/Scripts/python.exe', '');
    expect(pythonCmd({ root })).toBe(exe);
    const posix = write(root, '.venv/bin/python', '');
    expect(pythonCmd({ root })).toBe(posix);
  });
});
