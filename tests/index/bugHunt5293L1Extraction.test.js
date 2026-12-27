import { describe, expect, it } from 'vitest';
import { extractImports, extractScriptContent, extractSymbols } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const names = (file, content) => extractSymbols(file, content).map((s) => (s.parent ? `${s.parent}.` : '') + s.name);
const has = (file, content, ...want) => expect(names(file, content)).toEqual(expect.arrayContaining(want));

describe('bug hunt 5.2.93 lane 1: extraction', () => {
  it('a PHP hash comment does not unbalance braces', () => {
    has('a.php', '<?php\nclass A {\n  # TODO {\n  function one() {}\n  function two() {}\n}\n', 'A.one', 'A.two');
  });

  it('a Java text block does not unbalance braces', () => {
    has('A.java', 'class A {\n  String s = """\n    { "\n  """;\n  void after() {}\n}\n', 'A.after');
  });

  it('export type * is a re-export edge', () => {
    const i = extractImports('a.ts', 'export type * from \'./t\';\nexport type * as ns from \'./u\';\n').map((x) => x.to); expect(i).toEqual(['./t', './u']);
  });

  it('bracketed SQL Server names are objects', () => {
    has('a.sql', 'CREATE TABLE [dbo].[Users] (\n  [Id] INT\n);\nGO\nCREATE OR ALTER PROCEDURE dbo.GetUsers AS SELECT 1;\n', 'Users', 'GetUsers');
  });

  it('SQL comments produce no columns or tables', () => {
    const got = names('a.sql', 'CREATE TABLE u (\n  id INT, -- primary, unique id\n  /* legacy, old */ name TEXT\n);\n-- CREATE TABLE ghost (x int);\n'); expect(got).toEqual(['u', 'u.id', 'u.name']);
  });

  it('temporary and unlogged tables are objects', () => {
    has('a.sql', 'CREATE TEMP TABLE t1 (a int);\nCREATE TEMPORARY TABLE t2 (a int);\nCREATE UNLOGGED TABLE t3 (a int);\n', 't1', 't2', 't3');
  });

  it('commented-out code is not a symbol', () => {
    const got = names('a.js', '/*\nfunction ghost() {}\nclass Phantom {}\n*/\nfunction real() {}\n'); expect(got).not.toContain('ghost');
        expect(got).not.toContain('Phantom');
  });

  it('a paren inside a default value does not hide an arrow', () => {
    has('a.js', 'export const f = (sep = \')\') => sep;\n', 'f');
  });

  it('a comma inside a quoted SQL default does not add a column', () => {
    expect(names('a.sql', "CREATE TABLE u (\n  note TEXT DEFAULT 'a, b',\n  id INT\n);\n")).toEqual(['u', 'u.note', 'u.id']);
  });

  it('type-annotated arrows are symbols', () => {
    has('a.ts', 'export const handler: Handler = async (e) => {};\nconst App: React.FC<Props> = () => null;\n', 'handler', 'App');
  });

  it('generic arrows are symbols', () => {
    has('a.tsx', 'export const useX = <T,>(x: T) => x;\nconst pick = <K extends string>(k: K) => k;\n', 'useX', 'pick');
  });

  it('unclosed type parameters do not slow the scan down', () => {
    const started = Date.now();
    extractSymbols('a.ts', `${'const a = <'.repeat(24_000)}=> class {`); // took 2.7 s
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('non-ASCII identifiers are kept whole', () => {
    has('a.js', 'export function tínhTổng(a) {}\nclass ĐơnHàng {}\n', 'tínhTổng', 'ĐơnHàng'); has('a.py', 'def tính_tổng(a):\n  pass\nclass Đơn:\n  pass\n', 'tính_tổng', 'Đơn');
  });

  it('a byte-order mark does not hide the first declaration', () => {
    has('a.go', '\uFEFFfunc First() {}\n', 'First'); has('a.py', '\uFEFFdef first():\n  pass\n', 'first'); has('a.js', '\uFEFFfunction first() {}\n', 'first');
  });

  it('a quote in a regex literal does not drop a Vue script', () => {
    const c = extractScriptContent('a.vue', '<template><p/></template>\n<script>\nexport function esc(s) { return s.replace(/\'/g, "x"); }\n</script>\n'); expect(c).toMatch(/function esc/);
  });

  it('a quote in a regex literal does not hide class methods', () => {
    has('a.js', 'class A {\n  esc(s) { return s.replace(/\'/g, "x"); }\n  next() { return 1; }\n}\n', 'A.esc', 'A.next');
  });

  it('typed TypeScript methods are symbols', () => {
    has('a.ts', 'class S {\n  async find(id: string): Promise<User> {\n    return null;\n  }\n  private map<T>(x: T) {\n    return x;\n  }\n  public run(cb: () => void) {\n    cb();\n  }\n}\n', 'S.find', 'S.map', 'S.run');
  });

  it('generic and implementing classes keep their methods', () => {
    has('a.ts', 'export class R extends Base<User> implements X {\n  go() { return 1; }\n}\nclass G<T> {\n  get2() { return 1; }\n}\n', 'R.go', 'G.get2');
  });

  it('a triple quote inside a Python string or comment opens no docstring', () => {
    has('a.py', 'x = "a \'\'\' b"\ndef after():\n  pass\n', 'after'); has('b.py', '# don\'t """\ndef after2():\n  pass\n', 'after2');
  });
  it('control statements inside a Vue methods block are not methods', () => {
    const got = names('a.vue', '<script>\nexport default {\n  methods: {\n    save(x) {\n      if (x) {\n        for (const a of x) {}\n      }\n    },\n  },\n};\n</script>\n');
    expect(got).toContain('save');
    expect(got).not.toContain('if');
    expect(got).not.toContain('for');
  });

  it('a C# verbatim string opening with an escaped quote is not a raw string', () => {
    has('A.cs', 'class Runner {\n  void Go() {\n    var a = $@\"\"\"{p}\"\" /quiet\";\n  }\n  void Stop() {}\n}\n', 'Runner.Go', 'Runner.Stop');
  });

  it('an escaped quote inside a SQL string does not swallow the next columns', () => {
    expect(names('a.sql', "CREATE TABLE u (\n  nick VARCHAR(50) COMMENT 'the user\\'s nick',\n  email TEXT,\n  age INT\n);\n")).toEqual(['u', 'u.nick', 'u.email', 'u.age']);
  });

  it('a template literal line starting with a comment opener hides no declaration', () => {
    has('a.js', 'const ignore = `\n/*\n!/keep\n`;\nfunction setup() {}\n/* real comment about class use */\nfunction run() {}\n', 'setup', 'run');
  });

  it('a regex after an arrow does not hide later methods', () => {
    has('a.js', 'class A {\n  one(rows) { return rows.filter((l) => /one of/i.test(l)).map((x) => ({ y: x.map((z) => /two of/.test(z)) })); }\n  next() { return 1; }\n}\n', 'A.one', 'A.next');
  });

  it('a CSS id selector in inline HTML of a PHP class is not a comment', () => {
    has('a.php', '<?php\nclass P {\n  function show() { ?>\n<style>\n#header {\n  color: red;\n}\n</style>\n<?php }\n  # note {\n  function save() {}\n}\n', 'P.show', 'P.save');
  });

  it('an escaped triple quote does not end a Java text block', () => {
    has('A.java', 'class A {\n  String s = \"\"\"\n    \\\"\"\" {\n    \"\"\";\n  void after() {}\n}\n', 'A.after');
  });
});
