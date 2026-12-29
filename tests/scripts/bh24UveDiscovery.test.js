import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ADAPTERS, discoverCargoTargets } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';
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

  const listed = (sources) => Object.keys(jvmTests(Object.fromEntries(Object.entries(sources).map(([file, text]) => [file, jvmTypes(text)]))));

  it('lists ArchUnit, jqwik and Theories classes named by their imports', () => {
    expect(listed({
      'ArchTest.java': 'import com.tngtech.archunit.junit.ArchTest; class ArchTest { @ArchTest static final ArchRule r = null; }',
      'PropTest.java': 'import net.jqwik.api.*; class PropTest { @Property void p(int x) {} }',
      'FullTest.java': 'class FullTest { @net.jqwik.api.Property void p(int x) {} }',
      'TheoryTest.java': 'import org.junit.experimental.theories.Theory; public class TheoryTest { @Theory public void a(int x) {} }',
    })).toEqual(['ArchTest.java', 'PropTest.java', 'FullTest.java', 'TheoryTest.java']);
  });

  it("counts a project's own annotation whatever its name, and renamed, selected and package imports", () => {
    expect(listed({
      'Theory.java': 'import org.junit.jupiter.api.Test; @Test public @interface Theory {}',
      'OwnTest.java': 'class OwnTest { @Theory void a() {} }',
      'AliasTest.kt': 'import net.jqwik.api.Property as Prop\nclass AliasTest {\n @Prop fun p() = true\n}',
      'StarTest.kt': 'import org.springframework.data.neo4j.core.schema.Property as Col\nimport net.jqwik.api.*\nclass StarTest {\n @Property fun p() = true\n}',
      'QuotedTest.kt': 'import net.jqwik.api.`Property`\nclass QuotedTest {\n @Property fun p() = true\n}',
      'SelectorTest.scala': 'import net.jqwik.api.{Property, ForAll}\nclass SelectorTest { @Property def p(): Boolean = true }',
      'PackageTest.scala': 'import net.jqwik.api\nclass PackageTest { @api.Property def p(): Boolean = true }',
      'ExampleTest.java': 'import net.jqwik.api.*; class ExampleTest { @Example void e() {} }',
    })).toEqual(['OwnTest.java', 'AliasTest.kt', 'StarTest.kt', 'QuotedTest.kt', 'SelectorTest.scala', 'PackageTest.scala', 'ExampleTest.java']);
  });

  it('leaves mapping annotations that share a test annotation name out', () => {
    expect(listed({
      'Node.java': 'import org.springframework.data.neo4j.core.schema.*; public class Node { @Property("n") String n; }',
      'Stub.java': 'import net.jqwik.api.*; import io.micronaut.context.annotation.Property; class Stub { @Property(name = "x") String v; }',
      'Runner.java': '@RunWith(Cucumber.class) public class Runner {}',
      'Helper.java': 'class Helper { void help() {} }',
    })).toEqual([]);
  });

  it('names the failing file of a renamed binary and the gated binary that did not run', () => {
    const dir = fixture({
      'Cargo.toml': '[package]\nname = "demo"\n[[bin]]\nname = "renamed"\npath = "src/main.rs"\n[[bin]]\nname = "gui"\npath = "src/bin/gui.rs"\nrequired-features = ["ui"]\n',
      'src/lib.rs': 'pub fn x() {}\n', 'src/main.rs': 'fn main() {}\n#[test]\nfn bad() {}\n',
      'src/bin/gui.rs': 'fn main() {}\n#[test]\nfn g() {}\n',
      'report.txt': 'Running unittests src/main.rs (target/debug/deps/renamed-0a)\nrunning 1 test\ntest bad ... FAILED\ntest result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out\n',
    });
    const parsed = ADAPTERS.cargo.parseReport({ root: dir }, ['src/bin/gui.rs', 'src/main.rs'], path.join(dir, 'report.txt'));
    expect(parsed.results.map((r) => r.file)).toEqual(['src/main.rs']);
    expect(parsed.notes).toEqual([expect.stringContaining('src/bin/gui.rs')]);
  });

  it('names a gated binary of a package without a library', () => {
    const dir = fixture({
      'Cargo.toml': '[package]\nname = "demo"\n[[bin]]\nname = "gui"\npath = "src/bin/gui.rs"\nrequired-features = ["ui"]\n',
      'src/bin/gui.rs': 'fn main() {}\n#[test]\nfn g() {}\n',
      'report.txt': '',
    });
    const parsed = ADAPTERS.cargo.parseReport({ root: dir }, ['src/main.rs'], path.join(dir, 'report.txt'));
    expect(parsed.notes).toEqual([expect.stringContaining('src/bin/gui.rs')]);
  });

  it('names a gated integration test that did not run', () => {
    const dir = fixture({
      'Cargo.toml': '[package]\nname = "demo"\n[[test]]\nname = "it"\nrequired-features = ["ui"]\n',
      'src/lib.rs': '#[test]\nfn a() {}\n',
      'tests/it.rs': '#[test]\nfn g() {}\n',
      'report.txt': 'Running unittests src/lib.rs (target/debug/deps/demo-0a)\nrunning 1 test\ntest a ... ok\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out\n',
    });
    const parsed = ADAPTERS.cargo.parseReport({ root: dir }, ['src/lib.rs', 'tests/it.rs'], path.join(dir, 'report.txt'));
    expect(parsed.notes).toEqual([expect.stringContaining('tests/it.rs')]);
  });
});
