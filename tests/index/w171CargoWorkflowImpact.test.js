// @test-size medium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resetVerificationPlanCache, deriveVerificationPlan, nestedCargoFingerprintEntries } from '../../template_project/.claude/ukit/index/verification-plan.mjs';

let base; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w171i-'))); });
beforeEach(() => resetVerificationPlanCache());
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
function fixture(files) {
  const dir = path.join(base, `fx${n++}`);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  return dir;
}
const FILES = {
  'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
  'crates/core/Cargo.toml': '[package]\nname = "core-lib"\nversion = "0.1.0"\n',
  'crates/core/src/parser.rs': 'pub fn parse() {}\n',
  'crates/core/target/debug/Cargo.toml': 'ignored',
};
const run = (dir) => deriveVerificationPlan({ rootDir: dir, targetFile: 'crates/core/src/parser.rs', taskType: 'simple', uvePlan: undefined, resolveContext: async () => ({ taskType: 'simple', relatedTests: [] }) });

describe('V5-06 caching is kept only where it has real rust workflow impact', () => {
  // supporting V5-06 cargo evidence (not a ledger claim)
  it('the cache key sees nested crate inputs, skips build output, and a renamed crate re-derives the command', async () => {
    const dir = fixture(FILES);
    const entries = await nestedCargoFingerprintEntries(dir);
    expect(entries.map((e) => e.filePath)).toEqual(['crates/core/Cargo.toml']);
    const before = await run(dir);
    expect(before.commands).toContain('cargo test -p core-lib parser');
    // rename the member crate (size changes, so the fingerprint changes without relying on mtime granularity)
    fs.writeFileSync(path.join(dir, 'crates/core/Cargo.toml'), '[package]\nname = "core-renamed"\nversion = "0.1.0"\n');
    const after = await run(dir);
    expect(after).not.toBe(before);
    expect(after.commands).toContain('cargo test -p core-renamed parser');
    expect(after.commands.join('\n')).not.toContain('core-lib');
  });
});
