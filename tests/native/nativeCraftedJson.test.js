// RUSTSEC-2026-0650: JSON text nested inside "$serde_json::private::RawValue" strings made serde_json recurse past its depth
// limit and overflow the stack. Only builds with its `raw_value` feature do that. The program reads requests from its caller,
// so every answer to such input has to be a JSON answer.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { resolveHostBinary } from './helpers/hostBinary.js';

const bin = resolveHostBinary();
const native = path.resolve(import.meta.dirname, '..', '..', 'native');
const layered = (layers) => { let s = '1'; for (let i = 0; i < layers; i += 1) s = `{"$serde_json::private::RawValue":"${`${'['.repeat(120)}${s}${']'.repeat(120)}`.replaceAll('\\', '\\u005c').replaceAll('"', '\\u0022')}"}`; return s; };
const ask = (input) => { const r = spawnSync(bin, [], { input, encoding: 'utf8', timeout: 60_000, maxBuffer: 1e8 }); expect(r.signal, r.stderr.slice(0, 200)).toBeNull(); return JSON.parse(r.stdout); };

describe('native program: input made to exhaust the JSON parser', () => {
  it.skipIf(!bin)('answers text nested 400 times inside raw-value keys with a JSON error', () => {
    const crafted = layered(400);
    expect(ask(crafted)).toMatchObject({ ok: false, error: { code: 'bad-request' } });
    expect(ask(`{"v":2,"requestId":"r","candidateId":"c","op":"no-such-op","payload":${crafted}}`)).toMatchObject({ ok: false, error: { code: 'unknown-op' } });
    expect(ask(`{"op":"hash","files":${crafted}}`)).toMatchObject({ ok: false, error: { code: 'bad-request' } });
    expect(ask(`{"op":"hash","files":${'['.repeat(5000)}${']'.repeat(5000)}}`)).toMatchObject({ ok: false, error: { code: 'bad-request' } });
  }, 60_000);

  it('is built from a corrected serde_json, without the feature the advisories are about', () => {
    const version = /name = "serde_json"\nversion = "(\d+)\.(\d+)\.(\d+)"/.exec(fs.readFileSync(path.join(native, 'Cargo.lock'), 'utf8')).slice(1).map(Number);
    expect(version[0] === 1 && (version[1] > 0 || version[2] >= 157), version.join('.')).toBe(true);
    for (const crate of ['ukit-core', 'ukit-native']) expect(fs.readFileSync(path.join(native, 'crates', crate, 'Cargo.toml'), 'utf8')).not.toMatch(/raw_value/);
  });
});
