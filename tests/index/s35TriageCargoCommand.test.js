// V5-16 S35 regression: bug triage in a Rust project must recommend a cargo test command for the suspect crate,
// not `npm test -- <target-test-file>`. Both triage paths are covered: the installed runtime helper
// (.claude/ukit/index/triage.mjs -> index-core) and the CLI `ukit index triage` (src/bug/triageBug.js).
// A JavaScript control project keeps its package-manager command.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildCodeIndex as runtimeBuild, triageBug as runtimeTriage } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { buildCodeIndex as srcBuild } from '../../src/index/buildIndex.js';
import { triageBug as srcTriage } from '../../src/bug/triageBug.js';

let base; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-s35t-'))); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

function fixture(files) {
  const dir = path.join(base, `fx${n++}`);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  return dir;
}

const CRATE = {
  'Cargo.toml': '[package]\nname = "ledger-core"\nversion = "0.1.0"\nedition = "2021"\n',
  'src/lib.rs': 'pub mod parser;\npub fn total(v: &[i64]) -> i64 { v.iter().sum() }\n',
  'src/parser.rs': 'pub fn parse_amount(s: &str) -> Option<i64> { s.trim().parse().ok() }\n',
};
const RUST_ERROR = 'error[E0308]: mismatched types\n --> src/parser.rs:1:60\n  | pub fn parse_amount(s: &str) -> Option<i64>';
const JS = {
  'package.json': '{"name":"web","version":"1.0.0","scripts":{"test":"vitest"}}\n',
  'src/report.js': 'export function buildReport(rows) { return rows.length; }\n',
};

const variants = [['runtime index-core', runtimeBuild, runtimeTriage], ['CLI src/bug', srcBuild, srcTriage]];

describe.each(variants)('%s triage test command', (_label, build, triage) => {
  it('recommends cargo test for the owning crate of a Rust suspect', async () => {
    const dir = fixture(CRATE);
    await build({ rootDir: dir });
    const r = await triage({ rootDir: dir, signature: RUST_ERROR });
    expect(r.suspectFiles[0]).toBe('src/parser.rs');
    expect(r.recommendedTestCommand).toBe('cargo test -p ledger-core parser');
  });

  it('keeps the package-manager command for a JavaScript project', async () => {
    const dir = fixture(JS);
    await build({ rootDir: dir });
    const r = await triage({ rootDir: dir, signature: 'TypeError in buildReport src/report.js' });
    expect(r.recommendedTestCommand.startsWith('npm test -- ')).toBe(true);
  });
});

// Hooks and tests stage partial index mirrors (index-core + its static deps only). index-core must stay loadable
// without verification-plan.mjs and triage must degrade to its package-manager command, not throw.
it('runtime index-core loads and triages from a staged mirror without verification-plan.mjs', async () => {
  const tpl = path.resolve(import.meta.dirname, '..', '..', 'template_project', '.claude', 'ukit');
  const ukit = path.join(base, 'staged', '.claude', 'ukit');
  fs.mkdirSync(path.join(ukit, 'index', 'lib'), { recursive: true });
  fs.cpSync(path.join(tpl, 'runtime'), path.join(ukit, 'runtime'), { recursive: true });
  for (const f of ['index-core.mjs', 'kit.mjs', 'polyglot-imports.mjs', 'file-facts.mjs', 'semantic-lane.mjs']) fs.copyFileSync(path.join(tpl, 'index', 'lib', f), path.join(ukit, 'index', 'lib', f));
  expect(fs.existsSync(path.join(ukit, 'index', 'verification-plan.mjs'))).toBe(false);
  const core = await import(path.join(ukit, 'index', 'lib', 'index-core.mjs'));
  const dir = fixture(CRATE);
  await core.buildCodeIndex({ rootDir: dir });
  const r = await core.triageBug({ rootDir: dir, signature: RUST_ERROR });
  expect(r.suspectFiles[0]).toBe('src/parser.rs');
  expect(typeof r.recommendedTestCommand).toBe('string');
  expect(r.recommendedTestCommand.startsWith('cargo ')).toBe(false);
});
