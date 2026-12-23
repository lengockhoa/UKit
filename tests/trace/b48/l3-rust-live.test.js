// Live Rust fixes on the installed candidate (standalone, workspace, mixed, JavaScript control), paired with the shipped route and cargo plan.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deriveCargoCommands } from '../../../src/index/verificationPlan.js';
import { ROUTE_CATALOG } from '../../../src/index/routeCatalog.js';

const load = (n) => JSON.parse(fs.readFileSync(new URL(`../../../docs/release/evidence/v5-b48-l3-${n}.json`, import.meta.url), 'utf8'));
const live = load('rust-live');
const installed = load('rust-installed');
const expected = load('rust-expect');
const RUST = ['standalone', 'workspace', 'mixed'];
const SKILL = '.claude/skills/rust/SKILL.md';
const NEG = 'parser::tests::parses_negative';
const byId = (id) => live.cases.find((c) => c.id === id);
const record = (id) => live.records.find((r) => r.id === id);
const tests = (out) => Object.fromEntries([...out.matchAll(/^test (\S+) \.\.\. (\w+)$/gm)].map((m) => [m[1], m[2]]));
const changed = (c) => [...c.diff.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]);
const cargoRuns = (c) => c.steps.filter((s) => s.tool === 'Bash' && /cargo test/.test(s.input));
const signalFor = (prompt) => ROUTE_CATALOG.find((r) => r.id === 'rust').signals.some((s) => s.type === 'prompt' && s.regex.test(prompt));
const FILE = { standalone: 'src/parser.rs', workspace: 'crates/core/src/parser.rs', mixed: 'native/src/parser.rs', 'js-control': 'src/parser.js' };

let root;
const crate = (name, deps = '') => `[package]\nname = "${name}"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\n${deps}`;
const put = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-rust-'));
  put('Cargo.toml', '[workspace]\nresolver = "2"\nmembers = ["crates/core", "crates/app", "crates/util"]\n');
  put('Cargo.lock', 'version = 3\n');
  put('crates/core/Cargo.toml', crate('core-lib')); put('crates/app/Cargo.toml', crate('app', 'core-lib = { path = "../core" }\n')); put('crates/util/Cargo.toml', crate('util'));
  put('crates/core/src/lib.rs', 'pub mod parser;\n'); put('crates/core/src/parser.rs', 'pub fn p() {}\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn t() {}\n}\n');
  put('crates/app/src/lib.rs', 'pub fn a() {}\n#[test]\nfn nets_out() { a() }\n'); put('crates/util/src/lib.rs', 'pub fn u() {}\n');
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('V5-06 Rust workflows on the installed candidate', () => {
  it('V5-06:381 standalone, workspace and mixed projects each go from a real failing cargo test to a real passing one', () => {
    for (const id of RUST) {
      const c = byId(id);
      expect(c.mode, id).toBe('live');
      expect(c.suiteBefore.exit, id).toBe(101);
      expect(c.suiteAfter.exit, id).toBe(0);
      expect(tests(c.suiteAfter.out)[NEG], id).toBe('ok');
      expect(changed(c), id).toEqual([FILE[id]]);
      expect(cargoRuns(c).some((s) => s.isError) && cargoRuns(c).some((s) => !s.isError), id).toBe(true);
    }
    for (const id of ['standalone', 'mixed']) expect(byId(id).suiteBefore.out, id).toContain(NEG);
    for (const t of ['-p app --lib', '-p core-lib --lib']) expect(byId('workspace').suiteBefore.out).toContain(`to rerun pass \`${t}\``);
    expect(tests(byId('workspace').suiteAfter.out)['tests::nets_out']).toBe('ok');
    expect(cargoRuns(byId('mixed')).every((s) => s.input.includes('--manifest-path native/Cargo.toml'))).toBe(true);
  });
  it('V5-06:386 the installed Rust Skill is routed, read by the model, and followed by cargo, not by the JavaScript runner', () => {
    for (const id of RUST) {
      const c = byId(id);
      expect(c.route, id).toContain(SKILL);
      expect(signalFor(c.prompt), id).toBe(true);
      const read = c.steps.findIndex((s) => s.tool === 'Read' && s.input.includes(SKILL));
      const ran = c.steps.findIndex((s) => /cargo test/.test(s.input) && /test result|exit|Compiling|Finished/.test(s.result));
      expect(read, id).toBeGreaterThan(-1);
      expect(c.steps[read].result, id).toContain('name: rust');
      expect(ran, id).toBeGreaterThan(read);
    }
    const js = byId('js-control');
    expect(js.route).not.toContain(SKILL);
    expect(signalFor(js.prompt)).toBe(false);
    expect(js.steps.some((s) => /\bcargo\b/.test(s.input))).toBe(false);
  });
  it('V5-06:387 the A26 Rust run records its exact environment beside the integrated result', () => {
    expect(live.environment).toMatchObject({ cargo: expect.stringMatching(/^cargo 1\.\d+\.\d+ \(/), rustc: expect.stringMatching(/^rustc 1\.\d+\.\d+ \(/), host: expect.stringMatching(/^\d+\.\d+\.\d+ \(Claude Code\)$/), node: expect.stringMatching(/^v22\./), platform: 'darwin arm64' });
    for (const c of live.cases) {
      expect(c.result.subtype, c.id).toBe('success');
      expect(c.exit, c.id).toBe(0);
      expect(c.suiteAfter.exit, c.id).toBe(0);
    }
    expect(live.acceptanceCase.meaning).toContain('standalone, workspace, and mixed cases');
    expect(live.cases.slice(0, 3).map((c) => c.id)).toEqual(RUST);
    expect(installed.toolchain).toEqual({ cargo: live.environment.cargo, rustc: live.environment.rustc });
  });
  it('V5-06:388 live model turns and controlled replay are labelled apart and never mixed', () => {
    expect(live.cases.map((c) => c.mode)).toEqual(['live', 'live', 'live', 'live']);
    for (const c of live.cases) expect(c.command, c.id).toMatch(/^claude -p .*--session-id /);
    const modes = new Set(installed.checks.map((c) => c.mode));
    expect(modes.has('live')).toBe(false);
    expect(installed.checks.find((c) => c.id === 'S35.rust-skill-route').mode).toBe('replay');
    expect(installed.limits.join(' ')).toMatch(/no live Claude Code, Codex or omp model turn/);
  });
  it('V5-06:389 the targeted plan is timed against the same workspace in full and claims no gain it did not show', () => {
    const med = (arm) => { const v = live.timing.rows.filter((r) => r.pair > 0 && r.arm === arm).map((r) => r.ms).sort((a, b) => a - b); expect(v).toHaveLength(6); return (v[2] + v[3]) / 2; };
    for (const r of live.timing.rows) for (const x of r.runs) expect(x.exit).toBe(0);
    const names = (arm) => new Set(live.timing.rows.filter((r) => r.arm === arm).flatMap((r) => r.runs.flatMap((x) => x.tests)));
    for (const t of names('planned')) expect(names('whole').has(t)).toBe(true);
    expect(live.timing.arms.planned).toEqual(live.baseline.rows.find((r) => r.case === 'workspace' && r.version.startsWith('6e8c7366')).plan.commands);
    expect(med('planned')).toBeGreaterThanOrEqual(med('whole'));
    expect(live.timing.conclusion).toMatch(/^No time improvement/);
  });
  it('V5-06:390 platform, mode, configuration and policy limits of the run are stated and match what ran', () => {
    expect(live.scope).toMatchObject({ platform: 'darwin arm64 only', host: 'Claude Code only', config: 'default UKit install settings' });
    expect(live.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux', 'omp model turns', 'Codex model turns']));
    expect(live.environment.platform).toBe('darwin arm64');
    for (const c of live.cases) expect(c.command).toContain('--permission-mode bypassPermissions');
  });
  it('V5-06:391 expectations written before the run are each judged against the recorded output', () => {
    expect(expected.cases.map((c) => c.id)).toEqual(live.cases.map((c) => c.id));
    expect(expected.candidateCommit).toBe(live.candidateCommit);
    const text = Object.fromEntries(expected.cases.map((c) => [c.id, c.expect]));
    expect(text.standalone).toContain(NEG);
    expect(text.workspace).toMatch(/util crate is not edited/);
    expect(changed(byId('workspace')).some((f) => f.includes('util'))).toBe(false);
    expect(text.mixed).toMatch(/JavaScript file is not edited/);
    expect(changed(byId('mixed')).some((f) => f.endsWith('.js'))).toBe(false);
    expect(text['js-control']).toMatch(/no rust Skill and runs no cargo command/);
    expect(byId('js-control').route).not.toContain(SKILL);
  });
  it('V5-06:392 behaviour that already worked still works after the fix, and the cargo plan equals the 5.2.63 plan', async () => {
    for (const id of ['standalone', 'mixed']) {
      const failing = cargoRuns(byId(id)).find((s) => s.isError);
      expect(tests(failing.result)['parser::tests::parses_plain'], id).toBe('ok');
      expect(tests(byId(id).suiteAfter.out)['parser::tests::parses_plain'], id).toBe('ok');
    }
    expect(tests(byId('workspace').suiteAfter.out)['tests::clamps']).toBe('ok');
    expect(byId('mixed').steps.some((s) => s.input.includes('npm test') && !s.isError)).toBe(true);
    const plan = (v, id) => live.baseline.rows.find((r) => r.version.startsWith(v) && r.case === id).plan;
    for (const id of [...RUST, 'js-control']) expect(plan('6e8c7366', id), id).toEqual(plan('5.2.63', id));
    expect((await deriveCargoCommands({ rootDir: root, targets: [FILE.workspace] })).commands).toEqual(plan('5.2.63', 'workspace').commands);
  });
  it('V5-06:394 the caller resolves inside the isolated prefix and the packed sources equal the installed ones', () => {
    expect(live.environment.ukitPath).toMatch(/runE\/prefix\/node_modules\/@ngockhoale\/ukit\/bin\/ukit$/);
    expect(live.environment.ukit).toBe('ukit 5.2.84');
    expect(live.tarballSha256).toMatch(/^[0-9a-f]{64}$/);
    for (const c of live.cases) expect(c.installExit, c.id).toBe(0);
    const same = installed.checks.find((c) => c.id === 'S35.source-package-installed-same');
    expect(same.ok).toBe(true);
    expect(same.observed.filter((o) => o.file.startsWith('template_project')).every((o) => o.headEqualsPackage && o.installedProjectCopyEqualsPackage === true)).toBe(true);
  });
  it('V5-06:395 each Rust check is tied to the requirement it proves and open dependencies stay listed', () => {
    for (const id of RUST) {
      const run = record(id).events[0].data;
      expect(run.expected.map((e) => e.ac), id).toEqual(['AC-1', 'AC-2']);
      expect(run.expected[0].text, id).toContain(FILE[id]);
      const audit = JSON.parse(record(id).closeCheck.out).audit;
      expect(audit.map((a) => [a.id, a.outcome, a.results[0].ref]), id).toEqual([['R-1', 'satisfied', run.command], ['R-2', 'satisfied', run.command]]);
    }
    expect(live.remaining.join(' ')).toMatch(/did not record acceptance evidence.*`mod` declarations are not indexed/);
    expect(installed.checks.find((c) => c.id === 'S35.index-mod-symbols').ok).toBe(false);
  });
  it('V5-06:397 cases the run cannot reach are recorded with the condition that excludes them', () => {
    expect(expected.inapplicable.map((x) => x.case)).toEqual(['crates.io dependencies', 'omp and Codex model turns']);
    for (const x of expected.inapplicable) expect(x.scope.length, x.case).toBeGreaterThan(40);
    expect(cargoRuns(byId('standalone')).some((s) => /Downloading|Updating crates\.io/.test(s.result))).toBe(false);
    expect(live.cases.every((c) => c.command.startsWith('claude '))).toBe(true);
  });
  it('V5-06:398 the task record keeps the cargo command, its evidence owner and its exact status for each project', () => {
    for (const id of RUST) {
      const [e] = record(id).events;
      expect(e.kind, id).toBe('verify.run');
      expect(e.data.command, id).toMatch(/^cargo test /);
      expect(record(id).verify.command, id).toContain(e.data.command);
      expect(e.data.evidenceOwner, id).toMatch(/^[0-9a-f]{12}$/);
      expect(e.data.status, id).toBe('passed');
      expect(e.data.observed, id).toMatchObject({ exitCode: 0, timedOut: false });
      expect(record(id).by).toBe('lane l3 implementer, after the model turn ended');
    }
  });
  it('V5-06:399 closure waits for a receipt: a finished edit alone is not closable, the matching cargo receipt is', () => {
    for (const id of RUST) {
      expect(byId(id).suiteAfter.exit, id).toBe(0);
      expect(JSON.parse(byId(id).closeCheck).verdict, id).toBe('not-closable');
      const after = JSON.parse(record(id).closeCheck.out);
      expect(after, id).toMatchObject({ verdict: 'closable', requirements: { total: 2, satisfied: 2 }, unverified: [] });
      expect(record(id).events[0].missionId, id).toBe(after.missionId);
    }
  });
  it('V5-06:400 every project capture points at the actual host session, tool call and output', () => {
    for (const id of RUST) {
      const c = byId(id);
      const session = /--session-id ([0-9a-f-]{36})/.exec(c.command)[1];
      expect(record(id).verify.command, id).toContain(session);
      for (const s of cargoRuns(c)) expect(s.id, id).toMatch(/^toolu_/);
      expect(Date.parse(c.at), id).toBeGreaterThan(Date.parse('2026-12-22T00:00:00Z'));
      expect(cargoRuns(c).some((s) => /test result: ok/.test(s.result)), id).toBe(true);
    }
  });
});
