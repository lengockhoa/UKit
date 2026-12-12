// @test-size medium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resetVerificationPlanCache, deriveVerificationPlan } from '../../template_project/.claude/ukit/index/verification-plan.mjs';

let base; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w171c-'))); });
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
  'crates/core/src/lib.rs': 'pub mod parser;\n',
  'crates/core/src/parser.rs': 'pub fn parse() {}\n',
};
const args = (dir) => ({ rootDir: dir, targetFile: 'crates/core/src/parser.rs', taskType: 'simple', uvePlan: undefined, resolveContext: async () => ({ taskType: 'simple', relatedTests: [] }) });

describe('V5-06 cargo plan reuse follows unchanged evidence', () => {
  // supporting V5-06 cargo evidence (not a ledger claim)
  it('unchanged cargo inputs reuse the derived plan, a changed input derives a new one', async () => {
    const dir = fixture(FILES);
    const first = await deriveVerificationPlan(args(dir));
    const again = await deriveVerificationPlan(args(dir));
    expect(again).toBe(first);
    fs.writeFileSync(path.join(dir, 'Cargo.lock'), '# lock\n');
    const changed = await deriveVerificationPlan(args(dir));
    expect(changed).not.toBe(first);
    expect(changed.commands.join('\n')).toMatch(/--locked/);
    expect(first.commands.join('\n')).not.toMatch(/--locked/);
  });
});
