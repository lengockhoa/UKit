import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { detectFrameworks, chooseFramework } from '../../template_project/.claude/ukit/index/test-batches.mjs';
import { ADAPTERS, parseCargoTestOutput, discoverCargoTargets, parseCargoPackageName } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

const SAMPLE = `   Compiling demo v0.1.0
     Running unittests src/lib.rs (target/debug/deps/demo-abc)

running 3 tests
test parser::tests::parses ... ok
test parser::tests::rejects ... FAILED
test parser::tests::slow ... ignored

test result: FAILED. 1 passed; 1 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.00s

     Running tests/api.rs (target/debug/deps/api-def)

running 1 test
test works ... ok

test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s

   Doc-tests demo

running 0 tests

test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
`;

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cargo-tb-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const write = (rel, body) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), body); };

describe('cargo test-batches adapter', () => {
  it('is registered with the adapter contract', () => {
    for (const fn of ['discover', 'batchCommand', 'parseReport']) expect(typeof ADAPTERS.cargo[fn]).toBe('function');
  });

  it('parses libtest rows and summaries per target', () => {
    const { results, summaries } = parseCargoTestOutput(SAMPLE);
    expect(results).toEqual([
      { id: 'src/lib.rs::parser::tests::parses', file: 'src/lib.rs', outcome: 'passed' },
      { id: 'src/lib.rs::parser::tests::rejects', file: 'src/lib.rs', outcome: 'failed' },
      { id: 'src/lib.rs::parser::tests::slow', file: 'src/lib.rs', outcome: 'skipped' },
      { id: 'tests/api.rs::works', file: 'tests/api.rs', outcome: 'passed' },
    ]);
    expect(summaries.map((s) => [s.passed, s.failed])).toEqual([[1, 1], [1, 0], [0, 0]]);
  });

  it('turns a summary failure with no FAILED row into a failed result', () => {
    const out = 'Running tests/x.rs (a)\ntest result: FAILED. 0 passed; 2 failed; 0 ignored; 0 measured\n';
    const { results } = parseCargoTestOutput(out);
    expect(results.filter((r) => r.outcome === 'failed')).toHaveLength(2);
  });

  it('parseReport reads the tee file and rejects a compile failure', () => {
    const ok = path.join(root, 'ok.txt'); fs.writeFileSync(ok, SAMPLE);
    expect(ADAPTERS.cargo.parseReport({}, [], ok).results).toHaveLength(4);
    const bad = path.join(root, 'bad.txt'); fs.writeFileSync(bad, 'error: could not compile `demo` due to 1 previous error\n');
    expect(ADAPTERS.cargo.parseReport({}, [], bad).ok).toBe(false);
    expect(ADAPTERS.cargo.parseReport({}, [], path.join(root, 'none')).ok).toBe(false);
  });

  it('detects Cargo.toml and discovers #[test] targets under tests/ and src/', () => {
    write('Cargo.toml', '[package]\nname = "demo"\n');
    write('src/lib.rs', 'pub fn a() {}\n');
    write('src/parser.rs', '#[cfg(test)]\nmod t { #[test]\n fn p() {} }\n');
    write('tests/api.rs', '#[test]\nfn works() {}\n');
    write('tests/common.rs', 'pub fn helper() {}\n');
    write('target/debug/x.rs', '#[test]\nfn nope() {}\n');
    expect(detectFrameworks(root)).toEqual(['cargo']);
    expect(chooseFramework(root).framework).toBe('cargo');
    const crate = { dir: root, name: parseCargoPackageName(fs.readFileSync(path.join(root, 'Cargo.toml'), 'utf8')) };
    expect(discoverCargoTargets(root, crate).map((t) => `${t.kind}:${t.file}`).sort()).toEqual(['lib:src/lib.rs', 'test:tests/api.rs']);
    const d = ADAPTERS.cargo.discover({ root });
    expect(d.files).toEqual(['src/lib.rs', 'tests/api.rs']);
    expect(d.tests).toBeNull();
  });

  it('builds a scoped cargo command for the batch files', () => {
    write('Cargo.toml', '[package]\nname = "demo"\n');
    write('src/lib.rs', '#[test]\nfn a() {}\n');
    write('tests/api.rs', '#[test]\nfn b() {}\n');
    const cmd = ADAPTERS.cargo.batchCommand({ root, extra: [] }, ['src/lib.rs', 'tests/api.rs'], path.join(root, 'r.txt'));
    const args = cmd.args.slice(cmd.args.indexOf(path.join(root, 'r.txt')) + 1);
    expect(args).toEqual(['test', '--no-fail-fast', '-p', 'demo', '--test', 'api', '--lib']);
  });
});
