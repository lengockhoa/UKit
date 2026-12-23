// @test-size small
// A26 "Rust workflow" on a standalone crate, a multi-crate workspace and a mixed-language project. The live sessions are recorded in
// docs/release/evidence/v5-b48-l3-rust-live.json (package from 6e8c7366, Claude Code, macOS arm64). The commands UKit plans are derived
// again here by the shipped source for the same project shapes and must be the ones that were really run and timed. Cases: 4
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deriveCargoCommands } from '../../../src/index/verificationPlan.js';

const live = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/v5-b48-l3-rust-live.json', import.meta.url), 'utf8'));
const by = (id) => live.cases.find((c) => c.id === id);
const IDS = ['standalone', 'workspace', 'mixed'];
const FILE = { standalone: 'src/parser.rs', workspace: 'crates/core/src/parser.rs', mixed: 'native/src/parser.rs' };
const FIXED = 's.trim().parse::<i64>().ok()\n';
const roots = {};
const crate = (name, deps = '') => `[package]\nname = "${name}"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\n${deps}`;
const PARSER = `pub fn parse_amount(s: &str) -> Option<i64> {\n    ${FIXED}}\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn t() {}\n}\n`;
const TREES = {
  standalone: { 'Cargo.toml': crate('ledger-core'), 'Cargo.lock': 'version = 3\n', 'src/lib.rs': 'pub mod parser;\n', 'src/parser.rs': PARSER },
  workspace: { 'Cargo.toml': '[workspace]\nresolver = "2"\nmembers = ["crates/core", "crates/app", "crates/util"]\n', 'Cargo.lock': 'version = 3\n', 'crates/core/Cargo.toml': crate('core-lib'), 'crates/app/Cargo.toml': crate('app', 'core-lib = { path = "../core" }\n'), 'crates/util/Cargo.toml': crate('util'), 'crates/core/src/lib.rs': 'pub mod parser;\n', 'crates/core/src/parser.rs': PARSER, 'crates/app/src/lib.rs': 'pub fn a() {}\n#[test]\nfn nets_out() { a() }\n', 'crates/util/src/lib.rs': 'pub fn u() {}\n' },
  mixed: { 'package.json': '{"name":"web","private":true,"scripts":{"test":"node test.js"}}\n', 'src/app.js': 'exports.a = 1;\n', 'native/Cargo.toml': crate('fastcore'), 'native/Cargo.lock': 'version = 3\n', 'native/src/lib.rs': 'pub mod parser;\n', 'native/src/parser.rs': PARSER },
};
beforeAll(() => { for (const id of IDS) { roots[id] = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-a26-')); for (const [f, t] of Object.entries(TREES[id])) { const p = path.join(roots[id], f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); } } });
afterAll(() => { for (const r of Object.values(roots)) fs.rmSync(r, { recursive: true, force: true }); });
const plan = async (id, file = FILE[id]) => (await deriveCargoCommands({ rootDir: roots[id], targets: [file], rootManifest: fs.existsSync(path.join(roots[id], 'Cargo.toml')) })).commands;
const timed = (arm) => live.timing.rows.filter((r) => r.pair > 0 && r.arm === arm);

describe('A26 Rust workflow', () => {
  it('V5-06:427 A26 the plan names the changed package, adds only the crate that depends on it, and stays in the Rust part of a mixed project', async () => {
    expect(await plan('standalone')).toEqual(['cargo test -p ledger-core --locked parser']);
    expect(await plan('workspace')).toEqual(['cargo test -p core-lib --locked parser', 'cargo test -p app --locked']); // util does not depend on core-lib
    expect(await plan('workspace', 'crates/util/src/lib.rs')).toEqual([expect.stringMatching(/^cargo test -p util\b/)]); // nothing depends on util
    const mixed = await plan('mixed'); expect(mixed).toHaveLength(1); expect(mixed[0]).toMatch(/^cargo test\b.*-p fastcore\b/);
  });
  it('V5-06:427 A26 those package and dependent checks were really run, are complete for the change, and took about a second', async () => {
    expect(live.timing.arms.planned).toEqual(await plan('workspace')); const rows = timed('planned'); expect(rows).toHaveLength(6);
    for (const r of rows) {
      expect(r.runs.map((x) => x.exit)).toEqual([0, 0]); expect(r.ms).toBeLessThan(2000);
      expect([...r.runs[0].tests].sort()).toEqual(['parser::tests::parses_negative=ok', 'parser::tests::parses_plain=ok']); expect(r.runs[1].tests).toEqual(['tests::nets_out=ok']);
    }
    // Quick is the only claim: on this tiny workspace the plan is not faster than the whole workspace, and the capture says so.
    expect(live.timing.conclusion).toMatch(/^No time improvement/);
  });
  it('V5-06:427 A26 in every live session the last cargo run is the integrated one, comes after the last edit and passes', () => {
    const scope = { standalone: /cargo test --locked"/, workspace: /cargo test --workspace --locked/, mixed: /cargo test --locked --manifest-path native\/Cargo\.toml/ };
    for (const id of IDS) {
      const s = by(id).steps; const edit = s.findLastIndex((x) => x.tool === 'Edit' || x.tool === 'Write'); const run = s.findLastIndex((x) => x.tool === 'Bash' && /cargo test/.test(x.input));
      expect(s[edit].input, id).toContain(`${FILE[id]}"`); expect(run, id).toBeGreaterThan(edit); expect(s[run].isError, id).toBe(false);
      expect(s[run].input, id).toMatch(scope[id]); expect(s[run].result, id).toMatch(/test result: ok\./); expect(s[run].result, id).not.toMatch(/FAILED/);
    }
    expect(by('mixed').steps.some((x) => /"npm test"/.test(x.input) && !x.isError && /\nok/.test(x.result))).toBe(true); // the JavaScript half was checked too
  });
  it('V5-06:427 A26 the runner repeats the integrated suite on the source the session left, which failed before the fix', () => {
    for (const id of IDS) {
      const c = by(id); expect(c.suiteBefore.exit, id).toBe(101); expect(c.suiteAfter.exit, id).toBe(0); expect(c.suiteAfter.out, id).toContain('parser::tests::parses_negative ... ok');
      expect([...c.diff.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]), id).toEqual([FILE[id]]); expect(c.diff, id).toContain(`+    ${FIXED}`);
    }
    expect(by('workspace').suiteAfter.out).toContain('tests::nets_out ... ok'); // the dependent crate
  });
});
