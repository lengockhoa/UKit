// Which packages a test uses, in every language whose tests the runner knows: real projects, the shipped CLI, the stored test index.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { project } from './l1-kit.js';

let p;
afterEach(() => { p?.cleanup(); p = null; });
const has = (cmd, ...args) => spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;
async function packages(framework, files) {
  p = await project(files); p.config({ framework });
  const r = await p.json(['plan']); expect(r.body?.verdict, r.stdout + r.stderr).not.toBe('INCOMPLETE');
  const index = JSON.parse(fs.readFileSync(path.join(p.storage, `test-index-${framework}.json`), 'utf8'));
  return Object.fromEntries(Object.entries(index.files).map(([f, e]) => [f, [e.package, e.dependencies.packages]]));
}

describe('test to package', () => {
  it('UVE:146 JavaScript: the package a test belongs to and the ones it imports', async () => {
    const got = await packages('vitest', { 'packages/one/package.json': '{"name":"@x/one"}\n', 'packages/one/one.test.js': "import { expect, it } from 'vitest';\nimport { parseAst } from 'rollup/parseAst';\nit('a', () => expect(parseAst('1')).toBeTruthy());\n" });
    expect(got['packages/one/one.test.js']).toEqual(['@x/one', ['rollup/parseAst', 'vitest']]);
  }, 90_000);

  it.skipIf(!has('pytest', '--version') && !process.env.UKIT_TEST_VENV)('UVE:146 Python: imports of the test, of its modules and of conftest.py, without the project\'s own', async () => {
    const got = await packages('pytest', { 'pyproject.toml': '[project]\nname = "shop"\n', 'conftest.py': 'import pytest\n', 'shop/__init__.py': '', 'shop/price.py': 'import decimal, json\n\ndef price():\n    return decimal.Decimal(1)\n',
      'tests/test_price.py': 'from shop.price import price\n\ndef test_price():\n    assert price() == 1\n', 'tests/test_plain.py': 'def test_plain():\n    assert True\n' });
    expect(got).toEqual({ 'tests/test_price.py': ['shop', ['decimal', 'json', 'pytest']], 'tests/test_plain.py': ['shop', ['pytest']] });
  }, 90_000);

  it.skipIf(!has('cargo', '--version'))('UVE:146 Rust: the crate of a test and the declared crates it names, also under their own spelling', async () => {
    const lib = (n) => ({ [`${n}/Cargo.toml`]: `[package]\nname = "${n}"\nversion = "0.1.0"\nedition = "2021"\n`, [`${n}/src/lib.rs`]: 'pub fn one() -> i32 { 1 }\n' });
    const got = await packages('cargo', { 'Cargo.toml': '[package]\nname = "shop"\nversion = "0.1.0"\nedition = "2021"\n\n[workspace]\n\n[dependencies]\nmy-math = { path = "my-math" }\n\n[dev-dependencies.unused-one]\npath = "unused-one"\n',
      ...lib('my-math'), ...lib('unused-one'), 'src/lib.rs': 'pub fn two() -> i32 { my_math::one() + 1 }\n', 'tests/two.rs': 'use my_math::one;\n\n#[test]\nfn two() { assert_eq!(shop::two(), one() + 1); }\n' });
    expect(got['tests/two.rs']).toEqual(['shop', ['my-math']]);
  }, 120_000);

  it.skipIf(!has('go', 'version'))('UVE:146 Go: the required modules a test file imports', async () => {
    const got = await packages('go', { 'go.mod': 'module fx\n\ngo 1.21\n\nrequire (\n\texample.com/math v1.0.0\n\texample.com/other v1.0.0\n)\n\nreplace example.com/math => ./math\n\nreplace example.com/other => ./other\n', 'math/go.mod': 'module example.com/math\n\ngo 1.21\n', 'math/m.go': 'package math\n\nfunc One() int { return 1 }\n', 'other/go.mod': 'module example.com/other\n\ngo 1.21\n', 'other/o.go': 'package other\n',
      'fx.go': 'package fx\n', 'a_test.go': 'package fx\n\nimport (\n\t"testing"\n\n\t"example.com/math"\n)\n\nfunc TestOne(t *testing.T) {\n\tif math.One() != 1 {\n\t\tt.Fatal("one")\n\t}\n}\n' });
    expect(got['a_test.go'][1]).toEqual(['example.com/math']);
    expect(got['a_test.go'][0]).toBe('fx');
  }, 90_000);
});
