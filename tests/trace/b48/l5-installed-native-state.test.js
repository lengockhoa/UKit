// @test-size large
// b48 lane 5: what an installed copy does when its native artifact is wrong, broken, old, stray or absent.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readJson, sha256 } from './l5-installed.js';
import { available, setup, teardown, base, prefix, root, bin, manifestFile, good, reference, key, NAME, NATIVE, source, content, index, status, setManifest, install, plantBroken } from './l5-installed-native.js';

describe.skipIf(!available)('b48 l5: installed native backend, damaged, replaced or missing', () => {
  beforeAll(setup, 240_000);
  afterAll(teardown);

  it('V5-13:394 the installed loader resolves its own directory and the packed version, and one binary only exists', () => {
    const s = status();
    expect(fs.realpathSync(s.dir)).toBe(fs.realpathSync(path.join(root, NATIVE)));
    expect(s.resolved).toMatchObject({ ok: true, source: 'installed', version: prefix.version });
    expect(path.dirname(fs.realpathSync(s.resolved.bin))).toBe(fs.realpathSync(path.join(root, NATIVE)));
    const found = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/^ukit-native/.test(e.name)) found.push(p); } };
    walk(root);
    expect(found).toEqual([bin]);
  });

  it('V5-16:348 a stray older binary beside or on PATH is never used in place of the validated one', () => {
    const stray = path.join(base, 'stray'); fs.mkdirSync(stray, { recursive: true });
    for (const f of [path.join(stray, NAME), path.join(root, '.claude/ukit/index', NAME)]) { fs.writeFileSync(f, '#!/bin/sh\nexit 0\n'); fs.chmodSync(f, 0o755); }
    const r = index('build-index.mjs', { env: { PATH: `${stray}${path.delimiter}${process.env.PATH}` } });
    fs.rmSync(path.join(root, '.claude/ukit/index', NAME));
    expect(new Set(r.log.filter((l) => l.start).map((l) => l.cmd))).toEqual(new Set([status().resolved.bin]));
    expect(status().resolved.version).toBe(readJson(path.join(prefix.pkg, 'package.json')).version);
    expect(r.content).toEqual(reference.content);
  });

  it('V5-13:168 a wrong checksum, protocol or platform is refused before use and a reinstall reconciles it', () => {
    for (const [patch, reason] of [[{ sha256: '0'.repeat(64) }, 'checksum-mismatch'], [{ protocol: 99 }, 'protocol-mismatch'], [{ platform: 'plan9-mips' }, 'platform-mismatch']]) {
      setManifest(patch);
      expect(status().resolved, reason).toMatchObject({ ok: false, reason });
      const r = index('build-index.mjs');
      expect([r.code, r.ops], reason).toEqual([0, []]); // never started
      expect(r.content, reason).toEqual(reference.content);
      install();
      expect(readJson(manifestFile), reason).toEqual(good);
      expect(index('build-index.mjs').ops, reason).toContain('strip');
    }
  }, 120_000);

  it('V5-13:179 a corrupt binary falls back to JS with the same index, and native returns once it is restored', () => {
    const bytes = fs.readFileSync(bin);
    fs.writeFileSync(bin, bytes.subarray(0, 4096)); // truncated by a broken copy
    const down = index('build-index.mjs');
    expect([down.code, down.ops]).toEqual([0, []]); // the build survives and the damaged file is never started
    expect(status().resolved).toMatchObject({ ok: false, reason: 'checksum-mismatch' });
    expect(down.content).toEqual(reference.content);
    install();
    expect(sha256(bin)).toBe(good.sha256);
    const up = index('build-index.mjs');
    expect(up.ops).toContain('strip');
    expect(up.content).toEqual(reference.content);
  }, 60_000);

  it.skipIf(process.platform === 'win32')('V5-13:209 a backend that passes the checks but crashes costs one start, then JS finishes the build', () => {
    plantBroken(); setManifest({ sha256: sha256(bin) });
    expect(status().resolved.ok).toBe(true); // the checks alone cannot see this failure
    const r = index('build-index.mjs');
    expect(r.code).toBe(0);
    expect(r.ops).toEqual(['discover']); // the exact fallback condition: first failure disables it for the process
    expect(r.log.find((l) => 'end' in l)).toMatchObject({ code: 3, ok: null });
    expect(r.content).toEqual(reference.content);
    install();
    expect(index('build-index.mjs').ops).toEqual(['discover', 'handshake', 'strip']);
  }, 60_000);

  it.skipIf(process.platform === 'win32')('V5-16:354 after an older artifact is replaced, only the current one runs', () => {
    fs.writeFileSync(bin, '#!/bin/sh\necho old >> "$L5_OBS.old"\nexit 0\n'); fs.chmodSync(bin, 0o755);
    setManifest({ sha256: sha256(bin), version: '5.0.0' });
    index('build-index.mjs');
    const mark = path.join(base, 'obs.jsonl.old');
    expect(fs.existsSync(mark)).toBe(true); // the older artifact was live before
    fs.rmSync(mark);
    install();
    const r = index('build-index.mjs');
    expect(fs.existsSync(mark)).toBe(false);
    expect(r.ops).toEqual(['discover', 'handshake', 'strip']);
    expect(r.log.filter((l) => 'end' in l).every((l) => l.ok)).toBe(true); // no JS step stood in
    expect(readJson(manifestFile)).toEqual(good);
  }, 60_000);

  it('V5-13:217 the installed copy says which native parts it has, what is not yet confirmed, and why there are none', () => {
    const on = status();
    expect(on.before).toMatchObject({ backend: 'native', reason: 'installed', handshake: false }); // not confirmed by the binary yet
    expect(on.after).toMatchObject({ backend: 'native', handshake: true });
    expect(on.after.ops.every((op) => on.list.includes(op))).toBe(true);
    expect(status({ UKIT_NATIVE: '0' }).after).toEqual({ backend: 'js-fallback', reason: 'disabled', ops: [], handshake: false });
    fs.renameSync(bin, `${bin}.away`);
    expect(status().after).toEqual({ backend: 'js-fallback', reason: 'not-installed', ops: [], handshake: false });
    fs.renameSync(`${bin}.away`, bin);
  });

  it('V5-16:137 candidate, requirement and environment changes invalidate the boundary in the packed installer and in the installed loader', async () => {
    const { installNativePrebuild } = await import(pathToFileURL(path.join(prefix.pkg, 'src/native/prebuilds.js')).href);
    const idx = path.join(prefix.pkg, 'prebuilds/manifest.json'); const kept = fs.readFileSync(idx, 'utf8');
    const src = path.join(prefix.pkg, 'prebuilds', key, NAME); const bytes = fs.readFileSync(src);
    const fresh = path.join(base, 'fresh'); fs.mkdirSync(fresh);
    const place = (o = {}) => installNativePrebuild({ packageRoot: prefix.pkg, projectRoot: fresh, env: {}, ...o });
    try {
      fs.writeFileSync(src, Buffer.concat([bytes, Buffer.from('x')])); // candidate changed after its record
      expect(await place()).toMatchObject({ status: 'skipped', reason: 'checksum-mismatch' });
      expect(install()).toContain('native backend: skipped (checksum-mismatch');
      fs.writeFileSync(src, bytes);
      fs.writeFileSync(idx, JSON.stringify({ ...JSON.parse(kept), protocol: 2 })); // requirement changed
      expect(await place()).toMatchObject({ status: 'skipped', reason: 'protocol-mismatch' });
      fs.writeFileSync(idx, kept);
      expect(await place({ platform: 'aix', arch: 'ppc64' })).toMatchObject({ status: 'skipped', reason: 'unsupported-platform' }); // environment changed
      expect(fs.readdirSync(fresh)).toEqual([]);
    } finally { fs.writeFileSync(src, bytes); fs.writeFileSync(idx, kept); }
    expect(await place()).toMatchObject({ status: 'installed', key });
    // the loader rejects the same three changes on what was installed
    const reasons = [{ sha256: 'x' }, { protocol: 2 }, { platform: 'aix-ppc64' }].map((p) => { setManifest(p); return status().resolved.reason; });
    setManifest({});
    expect(reasons).toEqual(['checksum-mismatch', 'protocol-mismatch', 'platform-mismatch']);
    expect(status().resolved.ok).toBe(true);
  }, 60_000);
});
