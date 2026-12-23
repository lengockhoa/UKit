import { it, expect, vi, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// V5-16 S35 audit: the CLI triage (src/bug/triageBug.js) runs the triage of index-core — a throw from the cargo
// command helper falls back to the package-manager command instead of failing `ukit index triage`.
vi.mock('../../template_project/.claude/ukit/index/verification-plan.mjs', async (importOriginal) => ({
  ...(await importOriginal()),
  cargoTestCommandFor: async () => { throw new Error('cargo plan exploded'); },
}));

const { buildCodeIndex } = await import('../../src/index/buildIndex.js');
const { triageBug } = await import('../../src/bug/triageBug.js');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-s35throw-')));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

it('CLI triage falls back when the cargo command helper throws', async () => {
  const files = {
    'Cargo.toml': '[package]\nname = "ledger-core"\nversion = "0.1.0"\nedition = "2021"\n',
    'src/lib.rs': 'pub mod parser;\n',
    'src/parser.rs': 'pub fn parse_amount(s: &str) -> Option<i64> { s.trim().parse().ok() }\n',
  };
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  await buildCodeIndex({ rootDir: dir });
  const r = await triageBug({ rootDir: dir, signature: 'error[E0308]: mismatched types\n --> src/parser.rs:1:60' });
  expect(r.suspectFiles[0]).toBe('src/parser.rs');
  expect(typeof r.recommendedTestCommand).toBe('string');
  expect(r.recommendedTestCommand.startsWith('cargo ')).toBe(false);
});
