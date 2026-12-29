import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADAPTERS } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

// cargo 1.100.1 refuses the whole command when `--test <name>` names a target behind required-features.
const FAKE_CARGO = `#!/usr/bin/env node
const argv = process.argv.slice(2);
if (argv[0] === '--version') { console.log('cargo 1.100.1'); process.exit(0); }
const refusal = '\\x1b[91merror\\x1b[0m: target \`it\` in package \`g\` requires the features: \`ui\`';
if (!argv.includes('ui') && argv.some((a, i) => a === 'it' && argv[i - 1] === '--test')) { console.error(refusal); process.exit(101); }
const quiet = argv.includes('-q');
const block = (file) => { if (!quiet) console.error('     Running ' + file + ' (target/debug/deps/x-1)'); console.log('\\nrunning 1 test\\ntest a ... ok\\n\\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\\n'); };
if (argv.includes('--lib')) block('unittests src/lib.rs');
if (argv.includes('it')) block('tests/it.rs');
// A test whose own child prints the refusal, and a selection of the user's that fails.
if (argv.includes('--echo')) { console.error(refusal); process.exit(101); }
if (argv.includes('--test=smoke')) { block('tests/smoke.rs'); process.exit(101); }
`;

const made = [];
afterEach(() => { for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

function project(more = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cargo-gated-'));
  made.push(root);
  const files = {
    'Cargo.toml': '[package]\nname = "g"\n\n[[test]]\nname = "it"\nrequired-features = ["ui"]\n',
    'src/lib.rs': '#[test]\nfn a() {}\n',
    'tests/it.rs': '#[test]\nfn a() {}\n',
    'bin/cargo': FAKE_CARGO,
    ...more,
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text, { mode: 0o755 });
  }
  return { root, PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH}` };
}

function run(selected, extra = [], more = {}) {
  const { root, PATH } = project(more);
  const ctx = { root, extra };
  const report = path.join(root, 'report');
  const command = ADAPTERS.cargo.batchCommand(ctx, selected, report);
  const env = { ...process.env, PATH, ...command.env };
  const { status } = spawnSync(command.cmd, command.args, { cwd: root, env, encoding: 'utf8', timeout: 20000 });
  const parsed = ADAPTERS.cargo.parseReport(ctx, selected, report);
  return { status, ran: [...new Set(parsed.results.map((r) => r.file))], notes: parsed.notes ?? [], refused: Boolean(parsed.refused) };
}

const NOTE = 'tests/it.rs: its tests did not run, the integration test needs features (required-features: ui) that were not enabled';

describe.skipIf(process.platform === 'win32')('cargo integration test behind required-features', () => {
  it('is left out by name while the rest of the batch runs', () => {
    expect(run(['src/lib.rs', 'tests/it.rs'])).toEqual({ status: 0, ran: ['src/lib.rs'], notes: [NOTE], refused: true });
  });

  it('does not make cargo run every target when it is the only one selected', () => {
    expect(run(['tests/it.rs'])).toEqual({ status: 0, ran: [], notes: [NOTE], refused: true });
  });

  it('runs when the cargo arguments enable the feature', () => {
    expect(run(['src/lib.rs', 'tests/it.rs'], ['--features', 'ui'])).toEqual({ status: 0, ran: ['src/lib.rs', 'tests/it.rs'], notes: [], refused: false });
  });

  it('stays a failure when the cargo arguments ask for it by name', () => {
    expect(run(['src/lib.rs', 'tests/it.rs'], ['--test', 'it'])).toEqual({ status: 1, ran: [], notes: [NOTE], refused: false });
  });

  it('stays a failure when two packages of the batch hold a test of that name', () => {
    const member = (name) => ({ [`${name}/Cargo.toml`]: `[package]\nname = "${name}"\n\n[[test]]\nname = "it"\nrequired-features = ["ui"]\n`, [`${name}/tests/it.rs`]: '#[test]\nfn a() {}\n' });
    expect(run(['a/tests/it.rs', 'b/tests/it.rs'], ['--features', 'b/ui'], { ...member('a'), ...member('b') }).status).toBe(1);
  });

  it('keeps the failure when the refusal names another package than the batch test', () => {
    // a's `it` is enabled; cargo refuses the `it` of package g, which this batch only has a library of.
    const more = { 'a/Cargo.toml': '[package]\nname = "a"\n\n[[test]]\nname = "it"\nrequired-features = ["ui"]\n', 'a/tests/it.rs': '#[test]\nfn a() {}\n' };
    expect(run(['a/tests/it.rs', 'src/lib.rs'], ['--features', 'a/ui'], more)).toMatchObject({ status: 1, notes: [], refused: false });
  });

  it('says nothing was left out when cargo prints no target headers', () => {
    expect(run(['tests/it.rs'], ['--features', 'ui', '-q'])).toMatchObject({ status: 0, notes: [], refused: false });
  });

  it('runs what the cargo arguments select when the gated file leaves the batch with no target', () => {
    expect(run(['tests/it.rs'], ['--test=smoke']).status).toBe(1);
  });

  it('keeps the failure of a run that had started a target', () => {
    expect(run(['src/lib.rs', 'tests/it.rs'], ['--features', 'ui', '--', '--echo']).status).toBe(1);
  });

  it('names the features of a list written over several lines, without its comments', () => {
    const manifest = '[package]\nname = "g"\n\n[[test]]\nname = "it"\nrequired-features = [\n  # "off" ]\n  "ui", # why\n]\n';
    expect(run(['src/lib.rs', 'tests/it.rs'], [], { 'Cargo.toml': manifest }).notes).toEqual([NOTE]);
  });

  it.each([
    ['is not a pass when the gated file was all there was', { 'src/lib.rs': 'pub fn a() {}\n' }, 'INCOMPLETE'],
    ['is a pass when other tests ran', {}, 'PASS'],
  ])('a full run %s', (_, more, verdict) => {
    const { root, PATH } = project(more);
    const cli = fileURLToPath(new URL('../../template_project/.claude/ukit/index/test-batches.mjs', import.meta.url));
    const { stdout } = spawnSync(process.execPath, [cli, 'run', '--framework', 'cargo', '--json', '--root', root], { env: { ...process.env, PATH }, encoding: 'utf8', timeout: 60000 });
    expect(JSON.parse(stdout.slice(stdout.indexOf('{'))).verdict).toBe(verdict);
  }, 90000);
});
