// Collect script, npm pack contents, install pipeline wiring and discover parity.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { collectPrebuilds } from '../../scripts/native/collect-prebuilds.mjs';
import { NATIVE_TARGETS, prebuildKeyFor } from '../../src/native/prebuilds.js';
import { resetNativeBackendCache, resolveNativeBackend, runNativeOp } from '../../template_project/.claude/ukit/index/lib/native.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tmps = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pbk-')); tmps.push(d); return d; };
afterEach(() => { resetNativeBackendCache(); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function fakeRoot() {
  const r = mk();
  fs.writeFileSync(path.join(r, 'package.json'), JSON.stringify({ version: '1.2.3' }));
  return r;
}
function artifact(entries, withSums = true, badSum = null) {
  const dir = mk();
  const lines = [];
  for (const [key, name, content] of entries) {
    fs.mkdirSync(path.join(dir, `native-prebuilds-${key}`, key), { recursive: true });
    fs.writeFileSync(path.join(dir, `native-prebuilds-${key}`, key, name), content);
    lines.push(`${badSum === key ? '0'.repeat(64) : sha(content)}  ${key}/${name}`);
  }
  if (withSums) fs.writeFileSync(path.join(dir, 'SHA256SUMS'), `${lines.join('\n')}\n`);
  return dir;
}

describe('collect-prebuilds', () => {
  it('places artifacts, writes manifest + SHA256SUMS, reports missing targets', () => {
    const root = fakeRoot();
    const res = collectPrebuilds({ root, from: artifact([['linux-x64-musl', 'ukit-native', 'a'], ['win32-x64', 'ukit-native.exe', 'b']]) });
    expect(res.problems).toEqual([]);
    expect(res.present.sort()).toEqual(['linux-x64-musl', 'win32-x64']);
    expect(res.missing).toHaveLength(6);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'prebuilds', 'manifest.json'), 'utf8'));
    expect(manifest.version).toBe('1.2.3');
    expect(manifest.targets['win32-x64'].sha256).toBe(sha('b'));
    expect(fs.readFileSync(path.join(root, 'prebuilds', 'SHA256SUMS'), 'utf8')).toContain(`${sha('a')}  linux-x64-musl/ukit-native`);
  });
  it('a checksum mismatch against SHA256SUMS is a problem and the file is not placed', () => {
    const root = fakeRoot();
    const res = collectPrebuilds({ root, from: artifact([['linux-x64-gnu', 'ukit-native', 'a']], true, 'linux-x64-gnu') });
    expect(res.problems[0]).toMatch(/linux-x64-gnu: checksum mismatch/);
    expect(res.present).toEqual([]);
    expect(fs.existsSync(path.join(root, 'prebuilds', 'linux-x64-gnu'))).toBe(false);
  });
  it('--local without a build reports a problem, never compiles', () => {
    const res = collectPrebuilds({ root: fakeRoot(), local: true });
    expect(res.problems.length).toBe(1);
  });
});

describe('npm pack contents', () => {
  it('includes prebuilds/ and the loader, excludes native/target', () => {
    const out = execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' });
    const files = JSON.parse(out)[0].files.map((f) => f.path);
    expect(files.some((f) => f.startsWith('prebuilds/'))).toBe(true);
    expect(files).toContain('src/native/prebuilds.js');
    expect(files.some((f) => f.startsWith('native/'))).toBe(false);
    expect(files.some((f) => f.includes('/target/'))).toBe(false);
  }, 120000);
  it('prebuilds/ only holds known target directories + manifest/sums', () => {
    const allowed = new Set(['manifest.json', 'SHA256SUMS', 'darwin-arm64', 'darwin-x64', 'linux-x64-gnu', 'linux-arm64-gnu', 'linux-x64-musl', 'linux-arm64-musl', 'win32-x64', 'win32-arm64']);
    for (const entry of fs.readdirSync(path.join(ROOT, 'prebuilds'))) expect(allowed.has(entry)).toBe(true);
  });
});

describe('manual-only workflow', () => {
  it('native-prebuilds.yml triggers only on workflow_dispatch and builds 8 targets', () => {
    const text = fs.readFileSync(path.join(ROOT, '.github/workflows/native-prebuilds.yml'), 'utf8');
    const on = /^on:\n((?:[ \t]+.*\n)+)/m.exec(text)[1].split('\n').filter((l) => /^ {2}\S/.test(l)).map((l) => l.trim().replace(':', ''));
    expect(on).toEqual(['workflow_dispatch']);
    const keys = [...text.matchAll(/^ {8}key: \[(.*)\]/gm)].flatMap((m) => m[1].split(',').map((k) => k.trim()));
    expect(keys.sort()).toEqual(NATIVE_TARGETS.map((x) => x.key).sort());
  });
});

const hostKey = prebuildKeyFor();
const localBin = hostKey && fs.existsSync(path.join(ROOT, 'prebuilds', hostKey, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'));

describe.skipIf(!localBin)('local prebuilt binary', () => {
  it('installs into a project and discover output equals JS discovery', async () => {
    const { installNativePrebuild } = await import('../../src/native/prebuilds.js');
    const project = mk();
    fs.mkdirSync(path.join(project, 'src'));
    fs.mkdirSync(path.join(project, 'node_modules', 'x'), { recursive: true });
    fs.writeFileSync(path.join(project, 'src', 'a.js'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(project, 'src', 'b.py'), 'x = 1\n');
    fs.writeFileSync(path.join(project, 'node_modules', 'x', 'i.js'), 'skip\n');
    fs.writeFileSync(path.join(project, 'README.md'), '# hi\n');
    const res = await installNativePrebuild({ packageRoot: ROOT, projectRoot: project });
    expect(res.status).toBe('installed');
    const nativeDir = path.join(project, '.claude', 'ukit', 'native');
    expect(resolveNativeBackend({ env: {}, nativeDir }).ok).toBe(true);

    const core = await import('../../template_project/.claude/ukit/index/lib/index-core.mjs');
    const norm = (files) => files.map((f) => [path.relative(project, f.absolutePath).split(path.sep).join('/'), f.size, f.sha256]).sort((x, y) => x[0].localeCompare(y[0]));
    const prevBin = process.env.UKIT_NATIVE_BIN;
    const prevToggle = process.env.UKIT_NATIVE;
    try {
      process.env.UKIT_NATIVE = '0'; process.env.UKIT_NATIVE_BIN = '';
      resetNativeBackendCache();
      const js = norm(await core.discoverProjectFiles(project));
      process.env.UKIT_NATIVE = ''; process.env.UKIT_NATIVE_BIN = path.join(nativeDir, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
      resetNativeBackendCache();
      const nat = norm(await core.discoverProjectFiles(project));
      expect(nat.length).toBeGreaterThan(0);
      expect(nat).toEqual(js);
    } finally {
      process.env.UKIT_NATIVE = prevToggle ?? ''; if (prevBin === undefined) delete process.env.UKIT_NATIVE_BIN; else process.env.UKIT_NATIVE_BIN = prevBin;
      if (prevToggle === undefined) delete process.env.UKIT_NATIVE;
    }
    expect(typeof runNativeOp).toBe('function');
  }, 60000);
});
