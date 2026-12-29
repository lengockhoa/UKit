import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ADAPTERS } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

// cargo 1.100.1 refuses the whole command when `--test <name>` names a target behind required-features.
const FAKE_CARGO = `#!/usr/bin/env node
const argv = process.argv.slice(2);
if (!argv.some((a) => a.startsWith('--features')) && argv.some((a, i) => a === 'it' && argv[i - 1] === '--test')) {
  console.error('\\x1b[91merror\\x1b[0m: target \`it\` in package \`g\` requires the features: \`ui\`');
  process.exit(101);
}
const block = (file) => { console.error('     Running ' + file + ' (target/debug/deps/x-1)'); console.log('\\nrunning 1 test\\ntest a ... ok\\n\\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\\n'); };
if (argv.includes('--lib')) block('unittests src/lib.rs');
if (argv.includes('it')) block('tests/it.rs');
`;

const made = [];
afterEach(() => { for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

function run(selected, extra = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cargo-gated-'));
  made.push(root);
  const files = {
    'Cargo.toml': '[package]\nname = "g"\n\n[[test]]\nname = "it"\nrequired-features = ["ui"]\n',
    'src/lib.rs': '#[test]\nfn a() {}\n',
    'tests/it.rs': '#[test]\nfn a() {}\n',
    'bin/cargo': FAKE_CARGO,
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text, { mode: 0o755 });
  }
  const ctx = { root, extra };
  const report = path.join(root, 'report');
  const command = ADAPTERS.cargo.batchCommand(ctx, selected, report);
  const env = { ...process.env, PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH}`, ...command.env };
  const { status } = spawnSync(command.cmd, command.args, { cwd: root, env, encoding: 'utf8', timeout: 20000 });
  const parsed = ADAPTERS.cargo.parseReport(ctx, selected, report);
  return { status, ran: [...new Set(parsed.results.map((r) => r.file))], notes: parsed.notes ?? [] };
}

const NOTE = 'tests/it.rs: its tests did not run, the integration test needs features (required-features: ui) that were not enabled';

describe.skipIf(process.platform === 'win32')('cargo integration test behind required-features', () => {
  it('is left out by name while the rest of the batch runs', () => {
    expect(run(['src/lib.rs', 'tests/it.rs'])).toEqual({ status: 0, ran: ['src/lib.rs'], notes: [NOTE] });
  });

  it('does not make cargo run every target when it is the only one selected', () => {
    expect(run(['tests/it.rs'])).toEqual({ status: 0, ran: [], notes: [NOTE] });
  });

  it('runs when the cargo arguments enable the feature', () => {
    expect(run(['src/lib.rs', 'tests/it.rs'], ['--features', 'ui'])).toEqual({ status: 0, ran: ['src/lib.rs', 'tests/it.rs'], notes: [] });
  });

  it('stays a failure when the cargo arguments ask for it by name', () => {
    expect(run(['src/lib.rs', 'tests/it.rs'], ['--test', 'it'])).toEqual({ status: 1, ran: [], notes: [NOTE] });
  });
});
