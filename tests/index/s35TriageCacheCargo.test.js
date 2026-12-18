import { it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// V5-16 S35 audit: the installed triage.mjs caches by (index generation, signature) only. A cargo recommendation also
// depends on Cargo.lock / rust-toolchain, which never touch that key — a cached cargo command went stale after them.
const triageScript = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/ukit/index/triage.mjs');
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-s35cache-')));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const write = (rel, body) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), body);
};
const triageTest = () => {
  const out = execFileSync(process.execPath, [triageScript, '--root', dir, 'error[E0308]: mismatched types --> src/parser.rs:1:60'], { cwd: dir, encoding: 'utf8' });
  return /^test: (.*)$/m.exec(out)?.[1];
};

it('a cached cargo triage recommendation follows a Cargo.lock change', () => {
  write('Cargo.toml', '[package]\nname = "ledger-core"\nversion = "0.1.0"\nedition = "2021"\n');
  write('src/lib.rs', 'pub mod parser;\n');
  write('src/parser.rs', 'pub fn parse_amount(s: &str) -> Option<i64> { s.trim().parse().ok() }\n');
  const first = triageTest();
  expect(first).toMatch(/^cargo test\b/);
  expect(first).not.toContain('--locked');
  write('Cargo.lock', '# generated\nversion = 3\n\n[[package]]\nname = "ledger-core"\nversion = "0.1.0"\n');
  const second = triageTest();
  expect(second).toContain('--locked');
  expect(second).toBe(first.replace(/^cargo test -p ledger-core /, 'cargo test -p ledger-core --locked '));
}, 60_000);
