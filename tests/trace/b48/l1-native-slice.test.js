// V5-16 record of the native slice: the accepted text, what the applied changes were for, which callers they moved and what they
// retired, checked against the history and the tree. Plan: 5 cases, no fixture; reads committed files and the history only.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NATIVE_TARGETS } from '../../../src/native/prebuilds.js';
import { reproducible } from './l1-repro.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const json = (f) => JSON.parse(text(f));
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 }).trim();
const s = json('docs/release/evidence/v5-b48-l1-native-slice.json');
const builds = json('docs/release/evidence/v5-b48-l1-reproducible-build.json');
const PRODUCT = ['src', 'bin', 'template_project', 'native', 'scripts'];

describe('V5-16 native slice', () => {
  it('V5-16:024 the accepted text is the one the ledger was made from, and every acceptance case that names V5-16 is applied by a test', () => {
    expect(json(`docs/release/v5-trace/${s.master.row}.json`).sources[0]).toMatchObject({ ref: s.master.source, sha256: s.master.sha256, requirements: s.master.requirements });
    const named = text('docs/release/v5-acceptance-cases.md').split('\n').filter((l) => /^\| A\d+ /.test(l) && /\bV5-16\b/.test(l.split('|').at(-2))).map((l) => /^\| (A\d+) /.exec(l)[1]);
    expect(Object.keys(s.acceptance).sort()).toEqual(named.sort());
    for (const [id, a] of Object.entries(s.acceptance)) { expect(a.applied.length, id).toBeGreaterThan(40); expect(text(a.test), id).toMatch(/^\s*it(?:\.\w+)?\(/m); }
  });

  it('V5-16:159 each change keeps its requirements and its scope: the callers it moved, the code it retired, and nothing outside', () => {
    for (const c of s.changes) {
      const message = git('show', '-s', '--format=%B', c.commit, ...(c.referencesIn ? [c.referencesIn] : []));
      for (const id of c.requirements) expect(message, c.commit).toContain(id);
      const files = git('show', '--format=', '--name-only', c.commit, '--', ...PRODUCT).split('\n');
      if (c.files) expect(files.sort()).toEqual([...c.files].sort()); else expect(files).toEqual(expect.arrayContaining(c.nativeFiles));
      const diff = git('show', '--format=', '-U0', c.commit, '--', ...PRODUCT).split('\n');
      const has = (sign, part) => diff.some((l) => l.startsWith(sign) && l.includes(part));
      for (const r of c.rewired) { expect([has('-', r.from), has('+', r.to)], r.from).toEqual([true, true]); expect(text(r.file)).toContain(r.to); expect(text(r.file)).not.toContain(r.from); }
      for (const r of c.retired) { expect(has('-', r.text), r.what).toBe(true); expect(text(r.file), r.what).not.toContain(r.text); }
      expect(text(c.test)).toMatch(/^\s*it(?:\.\w+)?\(/m);
    }
    expect(s.changes.flatMap((c) => c.rewired).length).toBeGreaterThan(3); expect(s.changes.flatMap((c) => c.retired).length).toBeGreaterThan(2);
  });

  it('V5-16:161 the state of the prebuilt matrix before the change was recorded for every target, with the effect expected of it', () => {
    const before = JSON.parse(git('show', `${s.matrix.baseline.commit}:docs/release/evidence/v5-b48-l5-platform-cells.json`)); // as it was then: it is recorded again for every package
    expect(s.matrix.baseline).toMatchObject({ release: before.version, targets: NATIVE_TARGETS.length }); expect(JSON.parse(git('show', `${s.matrix.baseline.commit}:package.json`)).engines.node).toBe(s.matrix.baseline.node);
    expect(Object.keys(JSON.parse(git('show', `${s.matrix.baseline.commit}:prebuilds/manifest.json`)).targets).sort()).toEqual(NATIVE_TARGETS.map((t) => t.key).sort());
    // the state written down is the one the builds without the settings still show: only the Linux programs are the same from two folders
    expect(reproducible(builds.builds, 'without').same.every((t) => /linux/.test(t))).toBe(true); expect(reproducible(builds.builds, 'without').different.every((t) => /apple|windows/.test(t))).toBe(true);
    expect(git('log', '--diff-filter=A', '--format=%H', '--', s.matrix.expectationWrittenIn)).toBe(s.changes.find((c) => c.requirements.includes('V5-16:163')).commit);
  });

  it('V5-16:163 the committed source gives the same bytes from two folders for all eight targets', () => {
    const triples = NATIVE_TARGETS.map((t) => t.triple).sort(); const r = reproducible(builds.builds, 'with');
    expect(r).toEqual({ same: triples, different: [], incomplete: [] });
    // the settings are read by the builds that are published: cargo looks for them from the native folder, where the workflow builds
    expect(git('diff', '--stat', builds.commit, 'HEAD', '--', 'native/crates', 'native/Cargo.toml', 'native/Cargo.lock', 'native/.cargo')).toBe('');
    const flow = text('.github/workflows/native-prebuilds.yml'); expect(flow.match(/working-directory: native/g)).toHaveLength(flow.match(/cargo (?:zig)?build --release --locked -p ukit-native/g).length); expect(flow).not.toMatch(/RUSTFLAGS/);
    expect(reproducible([...builds.builds.filter((b) => b.config === 'with').slice(1), { ...builds.builds.find((b) => b.config === 'with'), sha256: 'other' }], 'with').different).toHaveLength(1);
  });

  it('V5-16:174 each linker setting is needed for its target and the change holds nothing else', () => {
    const lines = text('native/.cargo/config.toml').split('\n').filter((l) => l.trim() && !l.startsWith('#')); const sections = lines.filter((l) => l.startsWith('[')); expect(sections).toHaveLength(3);
    // the third came later and is no linker setting: the processor instructions one target is built with
    expect(lines.slice(lines.indexOf(sections[2]))).toEqual(['[target.aarch64-pc-windows-msvc]', 'rustflags = ["-C", "target-feature=+sha2"]']);
    expect(lines.join('\n').match(/link-arg=[^"]+/g)).toEqual(['link-arg=-Wl,-S', 'link-arg=/Brepro', 'link-arg=/DEBUG:NONE']);
    const without = reproducible(builds.builds, 'without'); expect(without.different.sort()).toEqual(NATIVE_TARGETS.map((t) => t.triple).filter((t) => /apple|windows/.test(t)).sort());
    // either Windows setting alone still leaves different bytes
    for (const one of ['brepro-only', 'debug-none-only']) expect(reproducible(builds.builds, one).different, one).toEqual(['x86_64-pc-windows-msvc']);
  });
});
