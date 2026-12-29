import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCodeIndex, extractSymbols } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const names = (file, src) => extractSymbols(file, src).map((s) => (s.parent ? `${s.parent}.${s.name}` : s.name));

const cases = [
  ['pg index', 'a.sql', 'CREATE UNIQUE INDEX CONCURRENTLY idx_orders_code ON orders (code);\n', ['idx_orders_code'], ['CONCURRENTLY']],
  ['mssql index', 'a.sql', 'CREATE UNIQUE NONCLUSTERED INDEX [IX_Users_Email] ON [dbo].[Users] ([Email]);\n', ['IX_Users_Email'], []],
  ['index without a name', 'a.sql', 'CREATE INDEX ON orders (code);\n', [], ['ON']],
  ['quoted name with a space', 'a.sql', 'CREATE TABLE "Order Items" (\n  "Unit Price" int,\n  id int\n);\n', ['Order Items', 'Order Items.Unit Price', 'Order Items.id'], ['Order']],
  ['Vietnamese names', 'a.sql', 'CREATE TABLE khách_hàng (\n  mã_khách int,\n  tên text\n);\n', ['khách_hàng', 'khách_hàng.mã_khách', 'khách_hàng.tên'], ['kh']],
  ['three-part name', 'a.sql', 'CREATE TABLE [Shop].[dbo].[Users] (\n  [Id] INT\n);\n', ['Users', 'Users.Id'], ['dbo']],
  ['paren inside a default', 'a.sql', "CREATE TABLE t (\n  a text default ')',\n  b int\n);\n", ['t.a', 't.b'], []],
  ['quoted column named key', 'a.sql', 'CREATE TABLE settings (\n  `key` varchar(20),\n  `value` text,\n  PRIMARY KEY (`key`)\n);\n', ['settings.key', 'settings.value'], ['settings.PRIMARY']],
  ['view body', 'a.sql', 'CREATE VIEW v AS SELECT\n  a AS total,\n  b AS "Đơn giá"\nFROM t;\n', ['v', 'v.total', 'v.Đơn giá'], ['v.SELECT']],
  ['C# tuple return', 'A.cs', 'public class A\n{\n    private static (int, string) Pair()\n    {\n        return (1, "");\n    }\n    public async Task<(int Id, string Name)> GetAsync(int a)\n    {\n        return default;\n    }\n    public void Plain (int a, int b) where T : X\n    {\n    }\n    public A(int a, int b) : base(a, b)\n    {\n    }\n}\n', ['A.Pair', 'A.GetAsync', 'A.Plain', 'A.A'], ['A.static']],
  ['Go type group', 'a.go', 'package x\n\ntype (\n\tItem struct {\n\t\tName string\n\t}\n\n\t// Store keeps items.\n\tStore interface {\n\t\tGet(id int) error\n\t}\n\tID = int\n)\n\nfunc F() {}\n', ['Item', 'Store', 'ID', 'F'], ['Name', 'Get']],
  ['Java annotation', 'M.java', '@Retention(RetentionPolicy.RUNTIME)\npublic @interface Audited {\n  String value() default "";\n}\n', ['Audited', 'Audited.value'], []],
  ['CommonJS exports', 'c.js', 'exports.list = async (req, res) => {};\nmodule.exports.remove = function (id) {};\nexports.one = (x) => x;\nexports.limit = (3 + 4) * 2;\n', ['list', 'remove', 'one'], ['limit']],
  ['default class without a name', 'C.ts', 'export default class extends Vue {\n  save() {\n  }\n}\n', ['default'], ['extends']],
  ['Python def after a class, in a block', 'p.py', 'class A:\n    def a(self): pass\n\ntry:\n    import fast\nexcept ImportError:\n    def fallback(): pass\n\nclass B:\n    if X:\n        def own(self): pass\n', ['A.a', 'fallback', 'B.own'], ['A.fallback']],
  ['Vietnamese names in C#', 'A.cs', 'public class HóaĐơn\n{\n    public int TínhTổng(int a)\n    {\n        return a;\n    }\n    public KháchHàng Lấy()\n    {\n        return null;\n    }\n}\n', ['HóaĐơn', 'HóaĐơn.TínhTổng', 'HóaĐơn.Lấy'], ['H']],
  ['Vietnamese names in Java', 'A.java', 'public class ĐơnHàng {\n  public HóaĐơn tạoĐơn(int a) {\n    return null;\n  }\n}\n', ['ĐơnHàng', 'ĐơnHàng.tạoĐơn'], []],
  ['Vietnamese names in PHP', 'a.php', '<?php\nclass HóaĐơn {\n  public function tínhTổng() {\n  }\n}\nfunction xuấtFile() {\n}\n', ['HóaĐơn', 'HóaĐơn.tínhTổng', 'xuấtFile'], ['H', 'xu']],
  ['Vietnamese names in Rust', 'a.rs', 'pub struct HóaĐơn {\n}\nimpl HóaĐơn {\n    pub fn tính_tổng(&self) {\n    }\n}\npub trait Đếm {\n}\nimpl Đếm for HóaĐơn {\n    fn đếm(&self) {\n    }\n}\npub const THUẾ: i32 = 1;\n', ['HóaĐơn', 'HóaĐơn.tính_tổng', 'Đếm', 'HóaĐơn.đếm', 'THUẾ'], ['H']],
];

describe('declarations are indexed under their real names', () => {
  it.each(cases)('%s', (_label, file, src, want, not) => {
    const got = names(file, src);
    expect(got).toEqual(expect.arrayContaining(want));
    for (const name of not) expect(got).not.toContain(name);
  });
});

describe('index of a small repository', () => {
  let root;
  afterEach(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); root = null; });
  const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), t); };
  const read = (a) => JSON.parse(fs.readFileSync(path.join(root, '.cache/index', a), 'utf8')).items;

  it('a refresh told that .gitignore changed drops and adds the files the new rules name', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'x3-ignore-'));
    execFileSync('git', ['init', '-q', root]);
    put('.gitignore', '.cache/\nhidden/\n');
    put('src/a.js', 'export function a() {}\n');
    put('gen/b.js', 'export function b() {}\n');
    put('hidden/c.js', 'export function c() {}\n');
    await buildCodeIndex({ rootDir: root });
    put('.gitignore', '.cache/\ngen/\n');
    await buildCodeIndex({ rootDir: root, changedFiles: ['.gitignore'] });
    const files = read('files.json').map((f) => f.filePath);
    expect(files).toContain('hidden/c.js');
    expect(files).not.toContain('gen/b.js');
  });

  it('a SQL routine lists the tables and procedures it uses, not their schemas', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'x3-sqlcalls-'));
    put('db/p.sql', 'CREATE PROCEDURE dbo.sp_day AS\nBEGIN\n  EXEC dbo.sp_step;\n  SELECT 1 FROM [dbo].[Users] u JOIN "public"."orders" o ON 1=1 JOIN khách_hàng k ON 1=1;\nEND\n');
    await buildCodeIndex({ rootDir: root });
    const { calls } = read('calls.json').find((r) => r.filePath === 'db/p.sql');
    expect([...calls].sort()).toEqual(['Users', 'khách_hàng', 'orders', 'sp_step'].sort());
  });
});
