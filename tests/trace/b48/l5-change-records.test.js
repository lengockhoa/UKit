// b48 lane 5: four real changes of shipped Rust/native code whose retained record names the requirement and the scope.
// The records were read from git into docs/release/evidence/v5-b48-l5-change-records.json. Each case checks that the record names the
// requirement, that no changed file falls outside the named scope, that docs/release/v5-acceptance-matrix.md still carries the record,
// and that the shipped code still does what the record says was changed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { ROUTE_CATALOG } from '../../../src/index/routeCatalog.js';
import { ROUTE_CATALOG as SHIPPED } from '../../../template_project/.claude/ukit/index/route-catalog.mjs';
import { NATIVE_TARGETS, binaryNameFor, detectLibc, installNativePrebuild, prebuildKeyFor } from '../../../src/native/prebuilds.js';
import { discoverCargoTargets, parseCargoTestOutput } from '../../../template_project/.claude/ukit/index/test-batches-adapters.mjs';
import { deriveCargoCommands } from '../../../template_project/.claude/ukit/index/verification-plan.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const EVIDENCE = JSON.parse(read('docs/release/evidence/v5-b48-l5-change-records.json'));
const LEDGER = JSON.parse(read('docs/release/v5-trace/V5-16.json')).requirements.map((r) => r.id);
const MATRIX = read('docs/release/v5-acceptance-matrix.md').split('\n').find((l) => l.startsWith('| V5-16 '));
const record = (item) => EVIDENCE.records.find((r) => r.item === item);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'l5-records-')); afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const text = (r) => [r.subject, ...(r.matrix?.added ?? [])].join('\n');
// What is wrong with a record: no requirement, an unknown requirement, or a changed file the record does not account for.
// `scope` is [file pattern, words of the record that name it]; tests and the record's own file belong to every change.
const problems = (r, scope) => {
  const out = []; if (!/V5-16/.test(r.subject)) out.push('no requirement named');
  for (const [, a, b] of r.subject.matchAll(/L(\d{3})(?:-L(\d{3}))?/g)) for (let n = Number(a); n <= Number(b ?? a); n += 1) if (!LEDGER.includes(String(n).padStart(3, '0'))) out.push(`unknown requirement ${n}`);
  for (const { file } of r.files) {
    if (/^tests\/|v5-acceptance-matrix\.md$/.test(file)) continue;
    const hit = scope.find(([re]) => re.test(file)); if (!hit || !hit[1].test(text(r))) out.push(`outside the named scope: ${file}`);
  }
  return out;
};
// A clone that still has the commit must agree with the evidence; a checkout without history skips this extra comparison.
const sameAsGit = (r) => {
  const show = spawnSync('git', ['show', '--numstat', '--format=%s', r.commit], { cwd: REPO, encoding: 'utf8' }); if (show.status !== 0) return true;
  const [subject, , ...rows] = show.stdout.trim().split('\n'); expect(subject).toBe(r.subject); expect(rows.map((l) => l.split('\t')[2])).toEqual(r.files.map((f) => f.file)); return true;
};
const check = (item, scope) => {
  const r = record(item); expect(problems(r, scope)).toEqual([]); expect(sameAsGit(r)).toBe(true);
  // The check itself: a record without the requirement, or with one more changed file, is refused.
  expect(problems({ ...r, subject: 'tidy up', matrix: r.matrix }, scope)).toContain('no requirement named');
  expect(problems({ ...r, files: [...r.files, { file: 'src/cli/commands/update.js' }] }, scope)).toEqual(['outside the named scope: src/cli/commands/update.js']);
  return r;
};

describe('changes that kept their requirement and scope references', () => {
  it('V5-16:098 the change that added the Rust skill names requirements 082 to 084, and the skill it registered is still the one routed', () => {
    const r = check('V5-16:098', [[/skills\/rust\/SKILL\.md$/, /rust skill/], [/routeCatalog\.js$|route-catalog\.mjs$/, /router/], [/^manifests\/platform\.full\.yaml$/, /manifest registration/]]);
    expect(r.subject).toContain('V5-16 L082-L084');
    for (const catalog of [ROUTE_CATALOG, SHIPPED]) {
      const entry = catalog.find((e) => e.id === 'rust'); expect(entry.path).toBe('.claude/skills/rust/SKILL.md');
      const hit = (type, s) => entry.signals.some((x) => x.type === type && x.regex.test(s)); expect([hit('file', 'crates/a/src/lib.rs'), hit('command', 'cargo test'), hit('file', 'src/app.ts')]).toEqual([true, true, false]);
    }
    expect(read('manifests/platform.full.yaml')).toMatch(/- id: rust-skill\n\s+type: skill\n\s+sourceTemplate: \.claude\/skills\/rust\/SKILL\.md/);
    const skill = read('template_project/.claude/skills/rust/SKILL.md'); // 083 Cargo workflow and target discovery, 084 precise inspection
    for (const part of ['cargo check', 'cargo metadata --format-version 1 --no-deps', 'rustup target list --installed', '## Source inspection']) expect(skill).toContain(part);
  });

  it('V5-16:128 the rebuild of the eight prebuilt programs names its workstream, and the retained row lists what was built, run and not run', () => {
    const r = check('V5-16:128', [[/^prebuilds\//, /shipped prebuilds rebuilt/]]);
    for (const key of ['5.0.14', 'NOT executed (no Windows host)', 'not CI-built']) { expect(text(r)).toContain(key); expect(MATRIX).toContain(key); }
    const bins = NATIVE_TARGETS.map((t) => `prebuilds/${t.key}/${binaryNameFor(t.platform)}`);
    expect(r.files.map((f) => f.file).filter((f) => /ukit-native/.test(f)).sort()).toEqual([...bins].sort()); // the record covers every shipped target, and only those
    const manifest = JSON.parse(read('prebuilds/manifest.json')); const listed = JSON.stringify(manifest);
    for (const b of bins) expect(listed).toContain(crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, b))).digest('hex'));
    const key = prebuildKeyFor({ libc: detectLibc() }); const host = key && NATIVE_TARGETS.find((t) => t.key === key);
    if (host) { const out = execFileSync(path.join(REPO, 'prebuilds', key, binaryNameFor(host.platform)), ['--handshake'], { encoding: 'utf8' }); for (const op of ['discover', 'hash', 'grep', 'strip']) expect(out).toContain(op); }
  });

  it('V5-16:189 the change of the install selector names its workstream and reasons, and those reasons are still what an operator gets', async () => {
    const r = check('V5-16:189', [[/native-rust-ci\.yml$/, /native-rust-ci\.yml/], [/^src\/core\/runInstallPipeline\.js$/, /install reports/], [/^src\/native\/prebuilds\.js$/, /specific native install reasons/]]);
    expect(r.matrix.added.join('\n')).toContain(`\`${r.commit.slice(0, 8)}\``); expect(MATRIX).toContain(r.commit.slice(0, 8));
    const file = path.join(tmp, 'a-file'); fs.writeFileSync(file, ''); const env = {};
    const got = [await installNativePrebuild({ projectRoot: tmp, env }), await installNativePrebuild({ packageRoot: REPO, env }), await installNativePrebuild({ packageRoot: path.join(tmp, 'gone'), projectRoot: tmp, env }), await installNativePrebuild({ packageRoot: file, projectRoot: tmp, env })];
    expect(got.map((x) => [x.status, x.reason])).toEqual([['skipped', 'package-root-missing'], ['skipped', 'project-root-missing'], ['skipped', 'package-root-invalid'], ['skipped', 'package-root-invalid']]);
    for (const x of got) { expect(x.detail).toBeTruthy(); expect(MATRIX).toContain(x.reason); }
  });

  it('V5-16:220 the change that taught the test runner Cargo names its workstream and task, and the runner still does the listed work', async () => {
    const r = check('V5-16:220', [[/verificationPlan\.js$/, /`verificationPlan` detects/], [/test-batches(-adapters)?\.mjs$/, /`test-batches` cargo adapter/], [/index-core\.mjs$/, /Rust extractor adds/]]);
    expect(text(r)).toContain('T16b'); expect(MATRIX).toContain('T16b: `verificationPlan` detects Cargo.toml');
    for (const f of ['src/lib.rs', 'src/parser.rs', 'tests/api.rs']) { fs.mkdirSync(path.dirname(path.join(tmp, 'c', f)), { recursive: true }); fs.writeFileSync(path.join(tmp, 'c', f), '#[test]\nfn works() {}\n'); }
    fs.writeFileSync(path.join(tmp, 'c/Cargo.toml'), '[package]\nname = "demo"\nversion = "0.1.0"\n');
    const plan = async (t) => (await deriveCargoCommands({ rootDir: path.join(tmp, 'c'), targets: [t] })).commands;
    expect(await plan('tests/api.rs')).toEqual(['cargo test -p demo --test api']); expect(await plan('src/parser.rs')).toEqual(['cargo test -p demo parser']);
    expect(JSON.stringify(discoverCargoTargets(path.join(tmp, 'c'), { dir: path.join(tmp, 'c'), name: 'demo' }))).toContain('api');
    const parsed = parseCargoTestOutput('     Running unittests src/lib.rs (target/debug/deps/demo-a)\n\nrunning 2 tests\ntest a::ok ... ok\ntest a::bad ... FAILED\n\ntest result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n');
    expect(parsed.results.map((x) => [x.id, x.outcome])).toEqual([['src/lib.rs::a::ok', 'passed'], ['src/lib.rs::a::bad', 'failed']]);
  });
});
