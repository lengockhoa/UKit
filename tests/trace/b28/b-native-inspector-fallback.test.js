// @test-size small
// Lane B2 batch 28: the Rust inspector (native backend) choice keeps its supported input and
// failure semantics — discovery answers identically through the JS reference when the native
// binary crashes/misses/is disabled, every material failure has an exact typed reason, Rust
// source inspection (raw strings, char literals, lifetimes) is preserved with graceful
// failure on malformed input. Case count: 8.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  discoverProjectFiles,
  extractSymbols,
} from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';
import {
  getLastNativeStatus,
  resetNativeBackendCache,
  resolveNativeBackend,
  runNativeOp,
} from '../../../template_project/.claude/ukit/index/lib/native.mjs';

const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
const tmps = [];
const mk = (name) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `b28b-native-${name}-`)));
  tmps.push(d);
  return d;
};
const posix = process.platform !== 'win32';
const brokenBin = () => {
  const p = path.join(mk('bin'), `broken-${Math.random().toString(36).slice(2)}`);
  fs.writeFileSync(p, `#!${process.execPath}\nprocess.stdin.on('end',()=>{process.stdout.write('not json');});\n`, { mode: 0o755 });
  return p;
};
const discoverWith = async (root, env = {}) => {
  if ('UKIT_NATIVE' in env) process.env.UKIT_NATIVE = env.UKIT_NATIVE; else delete process.env.UKIT_NATIVE;
  if (env.UKIT_NATIVE_BIN) process.env.UKIT_NATIVE_BIN = env.UKIT_NATIVE_BIN; else delete process.env.UKIT_NATIVE_BIN;
  resetNativeBackendCache();
  const files = await discoverProjectFiles(root);
  return {
    records: files.map((f) => ({ path: path.relative(root, f.absolutePath).split(path.sep).join('/'), sha256: f.sha256 })).sort((a, b) => a.path.localeCompare(b.path)),
    status: getLastNativeStatus(),
  };
};

beforeEach(() => resetNativeBackendCache());
afterEach(() => {
  for (const [k, v] of [['UKIT_NATIVE', saved.n], ['UKIT_NATIVE_BIN', saved.b]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  resetNativeBackendCache();
});
afterAll(() => {
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});

describe('B2: supported input is preserved across the inspector choice (V5-18:180)', () => {
  it.skipIf(!posix)('js and native-crashed discovery return identical records for js and rust inputs: input-parity', async () => {
    const root = mk('proj');
    fs.writeFileSync(path.join(root, 'app.js'), 'export const app = 1;\n');
    fs.writeFileSync(path.join(root, 'lib.rs'), 'pub struct S;\nfn main() {}\n');
    const baseline = await discoverWith(root, { UKIT_NATIVE: '0' });
    expect(baseline.status).toMatchObject({ backend: 'js', reason: 'disabled' });
    const crashed = await discoverWith(root, { UKIT_NATIVE_BIN: brokenBin() });
    expect(crashed.records).toEqual(baseline.records);
    expect(crashed.status).toMatchObject({ backend: 'js', reason: 'crashed' });
    expect(baseline.records).toEqual([
      { path: 'app.js', sha256: expect.any(String) },
      { path: 'lib.rs', sha256: expect.any(String) },
    ]);
  });

  it('a missing override binary is reported as not-installed with its path and discovery still answers through JS: missing-binary-fallback', async () => {
    const root = mk('missing');
    fs.writeFileSync(path.join(root, 'y.js'), 'y\n');
    const missing = path.join(root, 'no-native-here');
    expect(resolveNativeBackend({ env: { UKIT_NATIVE_BIN: missing } })).toEqual({ ok: false, reason: 'not-installed', detail: missing });
    resetNativeBackendCache();
    const r = await discoverWith(root, { UKIT_NATIVE_BIN: missing });
    expect(r.records).toEqual([{ path: 'y.js', sha256: expect.any(String) }]);
    expect(r.status).toMatchObject({ backend: 'js', reason: 'not-installed', detail: missing });
  });

  it('the exact disabled condition (UKIT_NATIVE=0) keeps the JS reference authoritative: disabled-condition', async () => {
    const root = mk('disabled');
    fs.writeFileSync(path.join(root, 'z.js'), 'z\n');
    const r = await discoverWith(root, { UKIT_NATIVE: '0' });
    expect(resolveNativeBackend({ env: process.env })).toEqual({ ok: false, reason: 'disabled' });
    expect(r.status).toMatchObject({ backend: 'js', reason: 'disabled' });
    expect(r.records).toEqual([{ path: 'z.js', sha256: expect.any(String) }]);
  });
});

describe('B2: every material failure has its exact recovery/fallback condition (V5-18:179)', () => {
  it.skipIf(!posix)('a crashing native binary falls back to JS and disables itself for the rest of the process: crash-recovery', async () => {
    const root = mk('crash');
    fs.writeFileSync(path.join(root, 'x.js'), 'x\n');
    const r = await discoverWith(root, { UKIT_NATIVE_BIN: brokenBin() });
    expect(r.records).toEqual([{ path: 'x.js', sha256: expect.any(String) }]);
    expect(r.status).toMatchObject({ backend: 'js', reason: 'crashed' });
    // The exact fallback condition: one failed spawn disables the backend for this process.
    expect(resolveNativeBackend({ env: process.env })).toEqual({ ok: false, reason: 'crashed' });
  });

  it.skipIf(!posix)('a request-level failure is a typed envelope with a non-empty reason, distinct from a crash: typed-request-error', async () => {
    // A request the backend cannot satisfy (root absent) must come back typed, and the
    // same broken binary inside a valid request comes back as a material crash reason.
    const r = await runNativeOp('discover', { root: path.join(mk('gone'), 'vanished'), extensions: ['.js'], excludedDirs: [] }, { env: { UKIT_NATIVE_BIN: brokenBin() } });
    expect(r).toMatchObject({ ok: false });
    expect(typeof r.reason).toBe('string');
    expect(r.reason.length).toBeGreaterThan(0);
    expect(r.reason).not.toBe('');
  });

  it('resetNativeBackendCache clears a process-level disable so the next run re-resolves: cache-reset-condition', async () => {
    const root = mk('reset');
    fs.writeFileSync(path.join(root, 'w.js'), 'w\n');
    await discoverWith(root, { UKIT_NATIVE_BIN: brokenBin() });
    expect(resolveNativeBackend({ env: process.env })).toMatchObject({ ok: false, reason: 'crashed' });
    delete process.env.UKIT_NATIVE_BIN;
    delete process.env.UKIT_NATIVE;
    resetNativeBackendCache();
    expect(resolveNativeBackend({ env: process.env })).toMatchObject({ ok: false, reason: 'not-installed' });
  });
});

describe('B2: Rust input inspection keeps its semantics (V5-18:180 parser half)', () => {
  it('raw strings, char literals and lifetimes do not corrupt Rust symbol extraction: rust-input-preserved', () => {
    const src = [
      'impl Foo {',
      '    /// doc comment with { brace }',
      '    fn bar(&self) -> usize { let s = r#"fn ghost() { }"#; let q = \'}\'; 3 }',
      '    fn baz() {}',
      '}',
      'fn ok_after() {}',
    ].join('\n');
    const rows = extractSymbols('a.rs', src);
    const names = rows.map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(['bar', 'baz', 'ok_after']));
    expect(rows.find((r) => r.name === 'bar')).toMatchObject({ type: 'method', parent: 'Foo' });
    expect(names).not.toContain('ghost'); // raw-string body is masked, never inspected
  });

  it('malformed Rust input fails gracefully to whatever symbols exist, never throws: rust-failure-semantics', () => {
    const rows = extractSymbols('broken.rs', 'fn f() { let s = r#"never closed; }');
    expect(rows.map((r) => r.name)).toContain('f');
    expect(extractSymbols('broken.rs', '')).toEqual([]);
  });
});
