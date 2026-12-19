// @test-size small — honest resource profile: the rows drive the REAL native entry points
// (src/native/prebuilds.js installNativePrebuild + the installed loader
// template_project/.claude/ukit/index/lib/native.mjs resolveNativeBackend) over real fixture
// files in os.tmpdir. In-process fs operations only — no child processes, no network, no timers.
//
// b36 lane 2 (pool-plan §Lane 2): rows V5-18:171, 173, 176 — measured Rust inspector choice
// pinned on the repository's real schema and entry points, reassessment without authority
// expansion, and exact evidence retained for another session. Every it() title carries the item
// id prefix and the exact master sentence; the identity bar (sha16(sentence) === ledger textSha,
// flip-safe gap tie) is asserted in-test via expectRowIdentity.
//
// Clause coverage per row (every clause of the exact master sentence):
//   171 real schema + entry points: the real prebuilds schema (NATIVE_PROTOCOL, prebuildKeyFor,
//       manifest targets checksum) and the real install entry point produce the installed
//       artifact, and the real loader entry point (resolveNativeBackend) chooses it where its
//       semantics are sufficient.
//   173 reassessment: the owner's own config (UKIT_NATIVE=0) flips the choice to disabled
//       without expanding authority, a checksum-mismatch payload is refused (supported behavior
//       not expanded), an override binary is chosen as 'override', and a dryRun changes nothing
//       on disk.
//   176 exact evidence: the installed manifest.json retains the exact fields (protocol, target,
//       sha256, size, version, source) and lastStatus + a cold-cache re-resolution in a fresh
//       "session" re-derives the same choice from that evidence alone.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { installNativePrebuild, NATIVE_PROTOCOL, prebuildKeyFor } from '../../../src/native/prebuilds.js';
import { resolveNativeBackend, getLastNativeStatus, resetNativeBackendCache, runNativeOp } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { LEDGER_WS, expectRowIdentity, expectEntryPoints, makePrebuildFixture, makeTmpTracker } from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(() => {
  resetNativeBackendCache();
  teardown();
});

const hostKey = () => prebuildKeyFor({});
const nativeDirOf = (projectRoot) => path.join(projectRoot, '.claude/ukit/native');

describe('b36 lane 2 — native inspector choice pins (V5-18)', () => {
  it('entry points: the real native entry points are present and the schema is protocol-pinned', () => {
    expect(expectEntryPoints(), 'every named real entry point is present').toBe(true);
    expect(NATIVE_PROTOCOL, 'the prebuilds schema is protocol 1').toBe(1);
    expect(hostKey(), 'the host prebuild key names the real platform-arch').toBe(`${process.platform}-${process.arch}`);
  });

  it('[V5-18:171] "Use the repository’s real schema and entry points for measured Rust inspector choice where their semantics are sufficient." — real prebuilds schema + install entry point produce the artifact and the real loader chooses it', async () => {
    expect(expect.getState().currentTestName, '171 the it() title carries the item id prefix').toContain('[V5-18:171]');
    expect(expect.getState().currentTestName, '171 the it() title byte-contains the master sentence').toContain('Use the repository’s real schema and entry points for measured Rust inspector choice where their semantics are sufficient.');
    expectRowIdentity(LEDGER_WS, '171');
    const fixture = makePrebuildFixture(tmp('ukit-b36-l2-native171-'), { key: hostKey() });
    // the real install entry point, over the real prebuilds schema fixture
    const res = await installNativePrebuild({ packageRoot: fixture.packageRoot, projectRoot: fixture.projectRoot });
    expect(res.status, '171 the real install entry point installed the prebuild').toBe('installed');
    expect(res.key, '171 the install keyed the artifact to the real host schema').toBe(hostKey());
    const dir = nativeDirOf(fixture.projectRoot);
    expect(fs.existsSync(path.join(dir, 'ukit-native')), '171 the real binary landed in the installed native dir').toBe(true);
    expect(fs.readFileSync(path.join(dir, 'ukit-native')).equals(fs.readFileSync(fixture.bin)), '171 the installed bytes are the verified payload').toBe(true);
    // the real loader entry point chooses the installed backend where its semantics suffice
    resetNativeBackendCache();
    const choice = resolveNativeBackend({ nativeDir: dir });
    expect(choice.ok, '171 the loader chose the installed backend').toBe(true);
    expect(choice.source, '171 the choice names its source (installed artifact)').toBe('installed');
    expect(choice.bin, '171 the choice points at the real installed binary').toBe(path.join(dir, 'ukit-native'));
    expect(choice.version, '171 the choice carries the artifact version from the schema').toBe('0.0.0-b36-probe');
    // the semantics that made the choice sufficient: protocol, platform and checksum all verify
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.protocol, '171 the manifest protocol matches the loader schema').toBe(1);
    expect(manifest.platform, '171 the manifest platform matches the host').toBe(`${process.platform}-${process.arch}`);
    expect(manifest.sha256, '171 the manifest checksum matches the installed bytes').toBe(fixture.sha);
  }, 30_000);

  it('[V5-18:173] "Reassess the chosen change for measured Rust inspector choice if it expands affected callers, supported behavior, or owner authority." — config flip to disabled, checksum refusal, override source, dryRun writes nothing', async () => {
    expect(expect.getState().currentTestName, '173 the it() title carries the item id prefix').toContain('[V5-18:173]');
    expect(expect.getState().currentTestName, '173 the it() title byte-contains the master sentence').toContain('Reassess the chosen change for measured Rust inspector choice if it expands affected callers, supported behavior, or owner authority.');
    expectRowIdentity(LEDGER_WS, '173');
    const fixture = makePrebuildFixture(tmp('ukit-b36-l2-native173-'), { key: hostKey() });
    const dir = nativeDirOf(fixture.projectRoot);
    // owner authority stays with the owner's config: the off setting flips the choice to disabled
    resetNativeBackendCache();
    const disabled = resolveNativeBackend({ env: { ...process.env, UKIT_NATIVE: '0' }, nativeDir: dir });
    expect(disabled, '173 the owner config disables the backend without installing anything').toEqual({ ok: false, reason: 'disabled' });
    expect(fs.existsSync(dir), '173 the disabled choice created no native dir').toBe(false);
    // supported behavior is not expanded: a checksum-mismatch payload is refused, nothing installed
    const bad = makePrebuildFixture(tmp('ukit-b36-l2-native173bad-'), { key: hostKey(), shaOverride: '0'.repeat(64) });
    const refused = await installNativePrebuild({ packageRoot: bad.packageRoot, projectRoot: bad.projectRoot });
    expect(refused.status, '173 the mismatched payload is refused').toBe('skipped');
    expect(refused.reason, '173 the refusal names the checksum gate').toBe('checksum-mismatch');
    expect(fs.existsSync(nativeDirOf(bad.projectRoot)), '173 the refused payload wrote no artifact').toBe(false);
    // an explicit owner override is honored as its own source (not silently re-labeled installed)
    const overrideBin = path.join(fixture.projectRoot, 'override-bin');
    fs.writeFileSync(overrideBin, Buffer.from('override payload'));
    resetNativeBackendCache();
    const override = resolveNativeBackend({ env: { ...process.env, UKIT_NATIVE_BIN: overrideBin }, nativeDir: dir });
    expect(override.ok, '173 the override binary is chosen').toBe(true);
    expect(override.source, '173 the override choice names the override source (no authority expansion)').toBe('override');
    // a dryRun assesses without performing: it reports the outcome but writes nothing
    const dry = await installNativePrebuild({ packageRoot: fixture.packageRoot, projectRoot: fixture.projectRoot, dryRun: true });
    expect(dry.status, '173 the dryRun reports the would-be outcome').toBe('installed');
    expect(dry.files.length, '173 the dryRun names the files it would write').toBeGreaterThan(0);
    expect(fs.existsSync(dir), '173 the dryRun still wrote nothing to disk').toBe(false);
    // after reassessment the real install still lands (the owner can re-enable the choice)
    const real = await installNativePrebuild({ packageRoot: fixture.packageRoot, projectRoot: fixture.projectRoot });
    expect(real.status, '173 the real install after reassessment lands').toBe('installed');
    expect(fs.existsSync(path.join(dir, 'ukit-native')), '173 the re-enabled choice produced the artifact').toBe(true);
  }, 30_000);

  it('[V5-18:176] "Keep enough exact evidence for another authorized session to continue measured Rust inspector choice from current state." — the manifest retains exact fields and a cold-cache re-resolution re-derives the same choice', async () => {
    expect(expect.getState().currentTestName, '176 the it() title carries the item id prefix').toContain('[V5-18:176]');
    expect(expect.getState().currentTestName, '176 the it() title byte-contains the master sentence').toContain('Keep enough exact evidence for another authorized session to continue measured Rust inspector choice from current state.');
    expectRowIdentity(LEDGER_WS, '176');
    const fixture = makePrebuildFixture(tmp('ukit-b36-l2-native176-'), { key: hostKey() });
    const dir = nativeDirOf(fixture.projectRoot);
    const res = await installNativePrebuild({ packageRoot: fixture.packageRoot, projectRoot: fixture.projectRoot });
    expect(res.status, '176 the install landed').toBe('installed');
    // exact evidence on disk: every field another session needs, byte-exact
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest, '176 the manifest retains the exact evidence fields').toEqual({
      protocol: 1,
      platform: `${process.platform}-${process.arch}`,
      target: hostKey(),
      sha256: fixture.sha,
      size: fs.readFileSync(path.join(dir, 'ukit-native')).length,
      version: '0.0.0-b36-probe',
      source: 'ukit-prebuilds',
    });
    // the recorded status names the exact op/backend/reason evidence too (runNativeOp records
    // the fallback without ever spawning a backend when the choice is disabled)
    resetNativeBackendCache();
    const disabledOp = await runNativeOp('b36-evidence-probe', {}, { env: { ...process.env, UKIT_NATIVE: '0' }, nativeDir: dir });
    expect(disabledOp, '176 the disabled op hands the next session the exact refusal').toEqual({ ok: false, reason: 'disabled' });
    const status = getLastNativeStatus();
    expect(status, '176 the last status retains the exact op/backend/reason evidence').toEqual({ op: 'b36-evidence-probe', backend: 'js', reason: 'disabled', detail: null });
    // another authorized session continues from current state: cold cache + fresh re-derivation
    // from the on-disk evidence alone reproduces the exact same choice
    resetNativeBackendCache();
    const choice = resolveNativeBackend({ nativeDir: dir });
    expect(choice, '176 the cold re-derivation reproduces the installed choice from the manifest evidence').toEqual({ ok: true, bin: path.join(dir, 'ukit-native'), source: 'installed', version: '0.0.0-b36-probe' });
    // and the evidence is tampering-sensitive: a mutated byte flips the re-derivation to refusal
    fs.appendFileSync(path.join(dir, 'ukit-native'), 'tamper');
    resetNativeBackendCache();
    const tampered = resolveNativeBackend({ nativeDir: dir });
    expect(tampered, '176 the retained checksum evidence refuses tampered bytes').toEqual({ ok: false, reason: 'checksum-mismatch' });
  }, 30_000);
});
