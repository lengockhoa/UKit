// Bug hunt 5.2.93 lane 9: two crates of a workspace each have src/lib.rs; their results must stay apart.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ADAPTERS } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

let root;
afterEach(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); root = null; });

describe('cargo results in a workspace', () => {
  it('names each result by its path from the project root', () => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l9-cargo-')));
    const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
    put('Cargo.toml', '[workspace]\nmembers = ["crates/*"]\n');
    for (const name of ['alpha', 'beta']) {
      put(`crates/${name}/Cargo.toml`, `[package]\nname = "${name}"\n`);
      put(`crates/${name}/src/lib.rs`, '#[test]\nfn works() {}\n');
    }
    const block = (bin, state) => `Running unittests src/lib.rs (target/debug/deps/${bin}-1a2b)\nrunning 1 test\ntest works ... ${state}\n`;
    put('report.txt', block('alpha', 'ok') + block('beta', 'FAILED'));
    const files = ['crates/alpha/src/lib.rs', 'crates/beta/src/lib.rs'];
    const { results } = ADAPTERS.cargo.parseReport({ root }, files, path.join(root, 'report.txt'));
    expect(results.map((r) => [r.id, r.outcome])).toEqual([
      ['crates/alpha/src/lib.rs::works', 'passed'],
      ['crates/beta/src/lib.rs::works', 'failed'],
    ]);
  });
});
