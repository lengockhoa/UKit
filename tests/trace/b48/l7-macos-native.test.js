// The native engine on macOS: installed with the right permissions, runnable under the signing rules, and careful where the
// file system does not tell two spellings of a name apart or refuses a file.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { installNativePrebuild } from '../../../src/native/prebuilds.js';
import { resolveNativeBackend, runNativeOpV2 } from '../../../template_project/.claude/ukit/index/lib/native.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const temps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l7-mac-'))); temps.push(d); return d; };
afterEach(() => { while (temps.length) fs.rmSync(temps.pop(), { recursive: true, force: true }); });
const run = (cmd, ...args) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 20_000 });

/** The shipped files as an unpacker may leave them (no execute bit), installed into a project the way `ukit install` does. */
async function installed() {
  const pkg = mk(), project = mk();
  fs.cpSync(path.join(ROOT, 'prebuilds'), path.join(pkg, 'prebuilds'), { recursive: true });
  for (const k of ['darwin-arm64', 'darwin-x64']) fs.chmodSync(path.join(pkg, 'prebuilds', k, 'ukit-native'), 0o644);
  const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project }); expect(r.status).toBe('installed');
  const dir = path.join(project, '.claude/ukit/native');
  return { dir, bin: path.join(dir, 'ukit-native') };
}

/** A project of three sources with one test each, asked about through the real engine. */
function project(bin) {
  const root = mk(), at = (f) => path.join(root, f);
  for (const n of ['a', 'café', 'z']) for (const f of [`src/${n}.js`, `tests/${n}.test.js`]) { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), n); }
  const edges = ['a', 'café', 'z'].map((n) => ({ from: `tests/${n}.test.js`, to: `../src/${n}.js`, kind: 'import' }));
  const files = () => ['src', 'tests'].flatMap((d) => fs.readdirSync(at(d)).map((f) => `${d}/${f}`));
  const ask = async () => {
    const r = await runNativeOpV2('impact', { root, projectId: 'p', stateDir: at('.state'), edges, files: files() }, { candidateId: 'c', projectId: 'p', env: { UKIT_NATIVE_BIN: bin, UKIT_NATIVE: '' } });
    expect(r.ok, JSON.stringify(r).slice(0, 300)).toBe(true); return { sure: !r.payload.uncertain, reasons: r.payload.reasons, tests: r.payload.plan.affectedTests, full: r.payload.plan.fullRequired };
  };
  return { at, ask };
}

describe.runIf(process.platform === 'darwin')('the native engine on macOS', () => {
  it('UVE:075 the installed file can be executed, its signature holds, and the system has not set it aside', async () => {
    const { dir, bin } = await installed();
    expect(fs.statSync(bin).mode & 0o111).toBe(0o111); expect(fs.statSync(bin).mode & 0o022).toBe(0);
    expect(resolveNativeBackend({ env: {}, nativeDir: dir })).toMatchObject({ ok: true, source: 'installed' });
    expect(run(bin, '--handshake').status).toBe(0);
    expect(run('/usr/bin/xattr', bin).stdout).not.toContain('com.apple.quarantine');
    if (process.arch === 'arm64') expect(run('/usr/bin/codesign', '--verify', '--strict', bin).status).toBe(0); // Apple silicon refuses unsigned code; Intel does not ask
  });

  it('UVE:075 a name that differs only in case or in its accents never hides a change', async () => {
    const { bin } = await installed(), p = project(bin);
    await p.ask(); expect(await p.ask()).toMatchObject({ sure: true, tests: [] });
    fs.writeFileSync(p.at('src/z.js'), 'z2'); expect(await p.ask()).toMatchObject({ sure: true, tests: ['tests/z.test.js'] }); // the ordinary case is precise
    fs.renameSync(p.at('src/a.js'), p.at('src/tmp.js')); fs.renameSync(p.at('src/tmp.js'), p.at('src/A.js'));
    expect((await p.ask()).sure).toBe(false);
    await p.ask(); fs.writeFileSync(p.at('src/A.js'), 'a2');
    const edited = await p.ask(); expect(edited.tests.includes('tests/a.test.js') || edited.full).toBe(true);
    for (const form of ['NFD', 'NFC']) { // the same letter in one code point or two
      await p.ask(); fs.writeFileSync(p.at('src/café.js'.normalize(form)), form);
      const r = await p.ask(); expect(r.full || r.tests.some((t) => t.normalize() === 'tests/café.test.js'), form).toBe(true);
    }
  });

  it('UVE:075 a file the user may not read makes the answer uncertain instead of "unchanged"', async () => {
    const { bin } = await installed(), p = project(bin);
    await p.ask(); await p.ask(); fs.chmodSync(p.at('src/z.js'), 0);
    expect(await p.ask()).toMatchObject({ sure: false, full: true, reasons: ['unreadable-path:src/z.js'], tests: ['tests/z.test.js'] });
    fs.chmodSync(p.at('src/z.js'), 0o644); expect((await p.ask()).tests).toEqual(['tests/z.test.js']); // read again, so its test runs once more
  });
});
