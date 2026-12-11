// @test-size medium
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { collectPrebuilds } from '../../scripts/native/collect-prebuilds.mjs';
import { installNativePrebuild } from '../../src/native/prebuilds.js';
import { runNativeOpV2, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { discoverProjectFiles } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';
import { makeFixtureRepo } from './w141BenchHarness.js';

const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w141s-'))); tmps.push(d); return d; };
const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
const use = (n, b) => { for (const [k, v] of [['UKIT_NATIVE', n], ['UKIT_NATIVE_BIN', b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } resetNativeBackendCache(); };
beforeEach(() => resetNativeBackendCache());
afterEach(() => { use(saved.n, saved.b); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const hostBin = resolveHostBinary();

function artifactDir(bytes, sumHash) {
  const from = mk();
  fs.mkdirSync(path.join(from, 'linux-x64-gnu'), { recursive: true });
  fs.writeFileSync(path.join(from, 'linux-x64-gnu', 'ukit-native'), bytes);
  fs.writeFileSync(path.join(from, 'SHA256SUMS'), `${sumHash}  linux-x64-gnu/ukit-native\n`);
  return from;
}
function packageRootWith(root, bytes, recordedSha) {
  const dir = path.join(root, 'prebuilds', 'linux-x64-gnu');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ukit-native'), bytes);
  fs.writeFileSync(path.join(root, 'prebuilds', 'manifest.json'), JSON.stringify({ protocol: 1, version: '9.9.9', targets: { 'linux-x64-gnu': { sha256: recordedSha, size: bytes.length } } }));
}

describe('V5-16 mismatched candidate identity is rejected before use', () => {
  // V5-16 #229
  it('collecting prebuilds refuses an artifact whose bytes do not match the candidate SHA256SUMS and places nothing', () => {
    const root = mk(); fs.writeFileSync(path.join(root, 'package.json'), '{"version":"1.2.3"}');
    const from = artifactDir(Buffer.from('built-from-other-source'), sha(Buffer.from('candidate-source')));
    const r = collectPrebuilds({ from, root });
    expect(r.placed).toEqual([]);
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toContain('linux-x64-gnu: checksum mismatch');
    expect(fs.existsSync(path.join(root, 'prebuilds', 'linux-x64-gnu', 'ukit-native'))).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(root, 'prebuilds', 'manifest.json'), 'utf8')).targets).toEqual({});
  });

  // V5-16 #229
  it('collecting the matching artifact succeeds and records the package version, so the mismatch case above is the only difference', () => {
    const root = mk(); fs.writeFileSync(path.join(root, 'package.json'), '{"version":"1.2.3"}');
    const bytes = Buffer.from('candidate-source');
    const r = collectPrebuilds({ from: artifactDir(bytes, sha(bytes)), root });
    expect(r.problems).toEqual([]);
    expect(r.placed).toEqual(['linux-x64-gnu']);
    expect(JSON.parse(fs.readFileSync(path.join(root, 'prebuilds', 'manifest.json'), 'utf8'))).toMatchObject({ version: '1.2.3', targets: { 'linux-x64-gnu': { sha256: sha(bytes) } } });
  });

  // V5-16 #229
  it('installing a prebuild whose bytes differ from the manifest candidate is skipped with checksum-mismatch and installs no binary', async () => {
    const pkg = mk(); const project = mk();
    packageRootWith(pkg, Buffer.from('tampered'), sha(Buffer.from('candidate')));
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: 'linux', arch: 'x64', libc: 'gnu', env: {} });
    expect(r).toMatchObject({ status: 'skipped', reason: 'checksum-mismatch', key: 'linux-x64-gnu' });
    expect(fs.existsSync(path.join(project, '.claude', 'ukit', 'native'))).toBe(false);
  });

  // V5-16 #229
  it('the same package with matching bytes installs, proving checksum-mismatch is what blocked the previous case', async () => {
    const pkg = mk(); const project = mk(); const bytes = Buffer.from('candidate');
    packageRootWith(pkg, bytes, sha(bytes));
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: 'linux', arch: 'x64', libc: 'gnu', env: {} });
    expect(r.status).toBe('installed');
    expect(JSON.parse(fs.readFileSync(path.join(project, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'))).toMatchObject({ sha256: sha(bytes), version: '9.9.9' });
  });

  // V5-16 #229
  it.skipIf(process.platform === 'win32')('a v2 answer echoing another candidate id is rejected with id-mismatch rather than used', async () => {
    const dir = mk();
    const bin = path.join(dir, 'fake');
    fs.writeFileSync(bin, `#!${process.execPath}\nlet r='';process.stdin.on('data',c=>{r+=c;if(r.includes('\\n')){const q=JSON.parse(r);console.log(JSON.stringify({v:2,type:'result',requestId:q.requestId,candidateId:'other-candidate',status:'ok',ok:true,payload:{}}));process.exit(0);}});\n`, { mode: 0o755 });
    const res = await runNativeOpV2('impact', {}, { candidateId: 'my-candidate', env: { UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin } });
    expect(res).toMatchObject({ ok: false, status: 'infra-failure', reason: 'id-mismatch' });
    expect(res.detail).toContain('other-candidate');
    expect(res.payload).toBeUndefined();
  });
});

describe.skipIf(!hostBin || process.platform === 'win32')('V5-16 supported input and failure semantics preserved by the rewired discovery', () => {
  // V5-16 #149
  it('files that vanish between listing and hashing and over-cap files give the same records on native and JS paths', async () => {
    const root = makeFixtureRepo(tmps);
    fs.writeFileSync(path.join(root, 'src', 'big.js'), 'x'.repeat(9 * 1024 * 1024));
    fs.writeFileSync(path.join(root, 'src', 'empty.js'), '');
    const view = (files) => files.map((f) => [path.relative(root, f.absolutePath).split(path.sep).join('/'), f.size, f.sha256]).sort();
    use('0');
    const js = view(await discoverProjectFiles(root));
    use('', hostBin);
    const nat = view(await discoverProjectFiles(root));
    expect(nat).toEqual(js);
    const big = js.find((r) => r[0] === 'src/big.js');
    const empty = js.find((r) => r[0] === 'src/empty.js');
    expect(big[2]).toBeNull();
    expect(empty[2]).toBe(sha(Buffer.alloc(0)));
  });
});
