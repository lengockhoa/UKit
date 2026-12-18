// @test-size medium
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { discoverProjectFiles } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { deriveCargoCommands } from '../../template_project/.claude/ukit/index/verification-plan.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';
import { makeFixtureRepo } from './w141BenchHarness.js';

const hostBin = resolveHostBinary();
const tmps = [];
const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
const use = (n, b) => { for (const [k, v] of [['UKIT_NATIVE', n], ['UKIT_NATIVE_BIN', b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } resetNativeBackendCache(); };
beforeEach(() => resetNativeBackendCache());
afterEach(() => { use(saved.n, saved.b); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

const records = (root, files) => files.map((f) => [path.relative(root, f.absolutePath).split(path.sep).join('/'), f.sha256]).sort();

// A fake backend that logs every op it receives; `caps` is what its handshake advertises.
function fakeBackend(dir, caps) {
  const log = path.join(dir, 'ops.log');
  const bin = path.join(dir, 'fake-native');
  fs.writeFileSync(bin, `#!${process.execPath}
const fs=require('fs');let raw='';process.stdin.on('data',c=>raw+=c);process.stdin.on('end',()=>{
const op=JSON.parse(raw||'{}').op;fs.appendFileSync(${JSON.stringify(log)},op+'\\n');
if(op==='handshake'){console.log(JSON.stringify({ok:true,protocol:1,capabilities:${JSON.stringify(caps)}}));return;}
console.log(JSON.stringify({ok:false,protocol:1,error:{code:'unknown-op',message:op}}));});
`, { mode: 0o755 });
  return { bin, ops: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []) };
}

describe.skipIf(process.platform === 'win32')('V5-16 rewired discovery caller across capability variations', () => {
  // V5-16 #350
  it('a backend that advertises no hash capability is never sent hash and the caller yields the same records as the pure JS path', async () => {
    const root = makeFixtureRepo(tmps);
    use('0');
    const reference = records(root, await discoverProjectFiles(root));
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w141f-'))); tmps.push(dir);
    const fake = fakeBackend(dir, ['discover']);
    use('', fake.bin);
    const got = records(root, await discoverProjectFiles(root));
    expect(fake.ops()).toContain('discover');
    expect(fake.ops()).toContain('handshake');
    expect(fake.ops()).not.toContain('hash');
    expect(got).toEqual(reference);
    expect(got.length).toBeGreaterThan(0);
  });

  // V5-16 #350
  it.skipIf(!hostBin)('a backend that advertises hash is sent hash when discover is unavailable, with identical digests to the JS path', async () => {
    const root = makeFixtureRepo(tmps);
    use('0');
    const reference = records(root, await discoverProjectFiles(root));
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w141g-'))); tmps.push(dir);
    const fake = fakeBackend(dir, ['hash']);
    use('', fake.bin);
    await discoverProjectFiles(root);
    expect(fake.ops()).toContain('hash'); // capability variation changed the route the caller took
    use('', hostBin);
    expect(records(root, await discoverProjectFiles(root))).toEqual(reference);
  });
});

describe('V5-16 Cargo support is independent of native performance migration', () => {
  // V5-16 #222
  it('cargo verification commands are identical with native disabled, and with a missing native binary', async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w141c-'))); tmps.push(dir);
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'Cargo.toml'), '[package]\nname = "solo"\nversion = "0.1.0"\n');
    fs.writeFileSync(path.join(dir, 'src', 'lib.rs'), 'pub mod parser;\n');
    fs.writeFileSync(path.join(dir, 'src', 'parser.rs'), '');
    const ask = () => deriveCargoCommands({ rootDir: dir, targets: ['src/parser.rs'] });
    use('0');
    const disabled = await ask();
    use('', path.join(dir, 'missing-native'));
    const missing = await ask();
    expect(disabled.commands).toEqual(['cargo test -p solo parser']);
    expect(missing).toEqual(disabled);
    if (hostBin) {
      use('', hostBin);
      expect(await ask()).toEqual(disabled);
    }
  });
});
