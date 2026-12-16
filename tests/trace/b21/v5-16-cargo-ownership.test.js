// b21 lane 5: target-specific and feature-dependent ownership of a Rust library change.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deriveCargoCommands } from '../../../template_project/.claude/ukit/index/verification-plan.mjs';

let base; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b21l5-cargo-'))); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
function fixture(files) {
  const dir = path.join(base, `fx${n++}`);
  for (const [rel, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), body); }
  return dir;
}
const pkg = (name, extra = '') => `[package]\nname = "${name}"\nversion = "0.1.0"\n${extra}`;

describe('target-specific and feature-dependent ownership', () => {
  it('[V5-16:044] crates that use the edited library only on some targets or only behind a feature are verified as dependents; a registry dependency is not', async () => {
    const dir = fixture({
      'Cargo.toml': '[workspace]\nmembers = ["c/*"]\n',
      'c/core/Cargo.toml': pkg('core-lib'), 'c/core/src/lexer.rs': 'pub fn lex() {}\n',
      // target-specific: cfg() predicate in single quotes, in double quotes, and a target triple; a sub-table form too.
      'c/unixonly/Cargo.toml': pkg('unixonly', "[target.'cfg(unix)'.dependencies]\ncore-lib = { path = \"../core\" }\n"),
      'c/winonly/Cargo.toml': pkg('winonly', "[target.\"cfg(windows)\".dev-dependencies.core-lib]\npath = \"../core\"\n"),
      'c/triple/Cargo.toml': pkg('triple', '[target.x86_64-unknown-linux-gnu.build-dependencies]\ncore-lib = { path = "../core" }\n'),
      // feature-dependent: an optional path dependency enabled by a feature.
      'c/feat/Cargo.toml': pkg('feat', '[dependencies]\ncore-lib = { path = "../core", optional = true }\n[features]\nfast = ["dep:core-lib"]\n'),
      // not an owner of this source: the same name from the registry, even under a target table.
      'c/registry/Cargo.toml': pkg('registry', "[target.'cfg(unix)'.dependencies]\ncore-lib = \"1.0\"\n"),
    });
    const { commands, omittedDependents = [] } = await deriveCargoCommands({ rootDir: dir, targets: ['c/core/src/lexer.rs'] });
    expect(commands[0]).toBe('cargo test -p core-lib lexer');
    // dependents beyond the per-plan budget are still named (omittedDependents) so they run before release.
    const owners = [...commands.slice(1).map((c) => / -p (\S+)/.exec(c)[1]), ...omittedDependents].sort();
    expect(owners).toEqual(['feat', 'triple', 'unixonly', 'winonly']);
    expect([...commands, ...omittedDependents].join(' ')).not.toMatch(/registry/);
  });
});
