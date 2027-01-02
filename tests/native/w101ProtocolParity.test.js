// @test-size medium
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { NATIVE_OPS, NATIVE_STATUSES, NATIVE_ERROR_CODES, MAX_V2_REQUEST_BYTES, NATIVE_PROTOCOL_VERSION, NATIVE_PROTOCOL_V2 } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { NATIVE_PROTOCOL } from '../../src/native/prebuilds.js';

const root = path.resolve(import.meta.dirname, '..', '..');
const rs = fs.readFileSync(path.join(root, 'native/crates/ukit-core/src/protocol.rs'), 'utf8');
const strList = (name) => {
  const m = rs.match(new RegExp(`pub const ${name}: &\\[&str\\] = &\\[([^\\]]*)\\]`));
  return m[1].match(/"([^"]+)"/g).map((s) => s.slice(1, -1));
};

describe('JS loader constants mirror the Rust protocol source', () => {
  // V5-16 #146
  it('V5-16 #146 NATIVE_OPS equals the Rust CAPABILITIES list in order', () => {
    // ukit-native appends the ukit-codemode op to ukit-core's list in its handshake (native/crates/ukit-native/src/main.rs).
    const codemode = /pub const CAPABILITY: &str = "([^"]+)"/.exec(fs.readFileSync(path.join(root, 'native/crates/ukit-codemode/src/lib.rs'), 'utf8'))[1];
    expect(fs.readFileSync(path.join(root, 'native/crates/ukit-native/src/main.rs'), 'utf8')).toContain('caps.push(cap)');
    expect([...NATIVE_OPS]).toEqual([...strList('CAPABILITIES'), codemode]);
  });

  // V5-16 #146
  it('V5-16 #146 every Rust capability is dispatched by a match arm in handle_request_ctx', () => {
    for (const op of strList('CAPABILITIES')) expect(rs, op).toContain(`"${op}" => match serde_json::from_slice`);
  });

  // V5-16 #146
  it('V5-16 #146 MAX_V2_REQUEST_BYTES equals the Rust MAX_REQUEST_BYTES', () => {
    const m = rs.match(/pub const MAX_REQUEST_BYTES: usize = (\d+) \* 1024 \* 1024;/);
    expect(MAX_V2_REQUEST_BYTES).toBe(Number(m[1]) * 1024 * 1024);
  });

  // V5-16 #146
  it('V5-16 #146 status vocabulary and error taxonomy match the Rust source', () => {
    expect([...NATIVE_STATUSES]).toEqual(strList('STATUSES'));
    expect([...NATIVE_ERROR_CODES]).toEqual(strList('ERROR_CODES'));
  });

  // V5-16 #146
  it('V5-16 #146 protocol versions agree across loader, prebuild packager and Rust', () => {
    const v = Number(rs.match(/pub const PROTOCOL_VERSION: u32 = (\d+);/)[1]);
    expect(NATIVE_PROTOCOL_VERSION).toBe(v);
    expect(NATIVE_PROTOCOL).toBe(v);
    const sup = rs.match(/SUPPORTED_PROTOCOLS: &\[u32\] = &\[([^\]]*)\]/)[1].split(',').map((s) => Number(s.trim()));
    expect(sup).toContain(NATIVE_PROTOCOL_V2);
    expect(sup).toContain(v);
  });

  // V5-16 #146
  it('V5-16 #146 the prebuilt CLI and the core share one workspace so the binary reuses ukit-core', () => {
    const ws = fs.readFileSync(path.join(root, 'native/Cargo.toml'), 'utf8');
    expect(ws).toContain('"crates/ukit-core"');
    expect(ws).toContain('"crates/ukit-native"');
    expect(fs.readFileSync(path.join(root, 'native/crates/ukit-native/Cargo.toml'), 'utf8')).toMatch(/ukit-core\s*=\s*\{\s*path\s*=\s*"\.\.\/ukit-core"/);
    const main = fs.readFileSync(path.join(root, 'native/crates/ukit-native/src/main.rs'), 'utf8');
    expect(main).toContain('ukit_core::handle_session');
    expect(main).toContain('ukit_core::protocol::handshake');
  });
});

describe('shipped binary agrees with the loader', () => {
  const key = `${process.platform}-${process.arch}`;
  const bin = path.join(root, 'prebuilds', key, 'ukit-native');
  const runnable = ['darwin-arm64', 'darwin-x64'].includes(key) && fs.existsSync(bin);

  // V5-16 #146
  it.skipIf(!runnable)('V5-16 #146 the shipped binary handshake reports the same ops, limit and protocols as the loader constants', () => {
    const r = spawnSync(bin, [], { input: '{"op":"handshake"}\n', encoding: 'utf8', timeout: 5000 });
    const h = JSON.parse(r.stdout);
    expect(h.capabilities).toEqual([...NATIVE_OPS]);
    expect(h.maxRequestBytes).toBe(MAX_V2_REQUEST_BYTES);
    expect(h.protocol).toBe(NATIVE_PROTOCOL_VERSION);
    expect(h.statuses).toEqual([...NATIVE_STATUSES]);
    expect(h.errorCodes).toEqual([...NATIVE_ERROR_CODES]);
  });

  // V5-16 #146
  it.skipIf(!runnable)('V5-16 #146 the shipped binary version matches the Cargo workspace version', () => {
    const r = spawnSync(bin, [], { input: '{"op":"handshake"}\n', encoding: 'utf8', timeout: 5000 });
    const ws = fs.readFileSync(path.join(root, 'native/Cargo.toml'), 'utf8');
    expect(JSON.parse(r.stdout).version).toBe(ws.match(/^version = "([^"]+)"/m)[1]);
  });
});
