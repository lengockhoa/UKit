import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { discoverCargoTargets } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';
import { jvmTests, jvmTypes } from '../../template_project/.claude/ukit/index/test-batches-junit.mjs';

const made = [];
function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-uve-disc-'));
  made.push(root);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}
afterEach(() => { for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const targets = (dir) => discoverCargoTargets(dir, { dir, name: 'demo' }).map((t) => `${t.kind}:${t.file}`).sort();

describe('test discovery leaves no test target out', () => {
  it('lists the binaries that hold tests beside a library', () => {
    const dir = fixture({
      'src/lib.rs': '#[test]\nfn a() {}\n',
      'src/main.rs': 'mod cli;\nfn main() {}\n',
      'src/cli.rs': '#[test]\nfn c() {}\n',
      'src/bin/tool.rs': 'fn main() {}\n#[test]\nfn t() {}\n',
      'src/bin/quiet.rs': 'fn main() {}\n',
    });
    expect(targets(dir)).toEqual(['bin:src/bin/tool.rs', 'bin:src/main.rs', 'lib:src/lib.rs']);
  });

  it('lists integration tests written with test macros', () => {
    const dir = fixture({
      'tests/a.rs': '#[rstest]\nfn a() {}\n',
      'tests/b.rs': '#[test_case(1; "one")]\nfn b(x: u8) {}\n',
      'tests/c.rs': 'proptest! {\n  fn c(x in 0..1) {}\n}\n',
      'tests/helper.rs': 'pub fn h() {}\n',
    });
    expect(targets(dir)).toEqual(['test:tests/a.rs', 'test:tests/b.rs', 'test:tests/c.rs']);
  });

  it('lists ArchUnit, jqwik and Cucumber runner classes', () => {
    const sources = {
      'ArchTest.java': 'class ArchTest { @ArchTest static final ArchRule r = null; }',
      'PropTest.java': 'class PropTest { @Property void p(int x) {} }',
      'RunCukeTest.java': '@RunWith(Cucumber.class) public class RunCukeTest {}',
      'Helper.java': 'class Helper { void help() {} }',
    };
    const found = jvmTests(Object.fromEntries(Object.entries(sources).map(([file, text]) => [file, jvmTypes(text)])));
    expect(Object.keys(found)).toEqual(['ArchTest.java', 'PropTest.java', 'RunCukeTest.java']);
  });
});
