// A removed declaration that is still used only fails when that line runs. This reads every script the package ships and
// resolves each name through its scopes. Excused: the globals a script may rely on, and the Vue example files, which lean
// on the auto-imports of the project that copies them.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAst } from 'rollup/parseAst';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SHIPPED = ['bin', 'src', 'scripts', 'template_project', 'template_user'];
const scripts = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.name === 'node_modules') return [];
  const at = path.join(dir, e.name);
  return e.isDirectory() ? scripts(at) : /\.(mjs|cjs|js)$/.test(e.name) ? [at] : [];
});
// document and after: read by functions that a browser automation script sends into the page
const GLOBALS = new Set([...Object.getOwnPropertyNames(globalThis), ...'process Buffer console require module exports __dirname __filename document window getComputedStyle Node CSS getSelection localStorage'.split(' ')]);

function unresolved(source) {
  const missing = new Set();
  const uses = []; // [name, scope], checked once every declaration is known (hoisting)
  const scope = (parent, fn) => { const s = { names: new Set(), parent }; s.fn = fn ? s : parent.fn; return s; };
  const bind = (p, s, at) => {
    if (!p) return;
    if (p.type === 'Identifier') s.names.add(p.name);
    else if (p.type === 'RestElement') bind(p.argument, s, at);
    else if (p.type === 'AssignmentPattern') { bind(p.left, s, at); walk(p.right, at); }
    else if (p.type === 'ArrayPattern') for (const x of p.elements) bind(x, s, at);
    else if (p.type === 'ObjectPattern') for (const x of p.properties) { if (x.computed) walk(x.key, at); bind(x.type === 'RestElement' ? x : x.value, s, at); }
    else walk(p, at); // an assignment to a member, inside a pattern
  };
  function walk(n, s) {
    if (Array.isArray(n)) { for (const x of n) walk(x, s); return; }
    if (!n || typeof n.type !== 'string') return;
    const t = n.type;
    if (t === 'Identifier') uses.push([n.name, s]);
    else if (t === 'ImportDeclaration') for (const x of n.specifiers) s.names.add(x.local.name);
    else if (t === 'ExportNamedDeclaration') { if (n.declaration) walk(n.declaration, s); else if (!n.source) for (const x of n.specifiers) walk(x.local, s); }
    else if (t === 'ExportAllDeclaration' || t === 'MetaProperty' || t === 'BreakStatement' || t === 'ContinueStatement') return;
    else if (t === 'LabeledStatement') walk(n.body, s);
    else if (t === 'MemberExpression') { walk(n.object, s); if (n.computed) walk(n.property, s); }
    else if (t === 'Property' || t === 'MethodDefinition' || t === 'PropertyDefinition') { if (n.computed) walk(n.key, s); walk(n.value, s); }
    else if (t === 'VariableDeclaration') for (const d of n.declarations) { bind(d.id, n.kind === 'var' ? s.fn : s, s); walk(d.init, s); }
    else if (/^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(t)) {
      if (t === 'FunctionDeclaration' && n.id) s.names.add(n.id.name);
      const inner = scope(s, true); inner.names.add('arguments');
      if (t === 'FunctionExpression' && n.id) inner.names.add(n.id.name);
      for (const p of n.params) bind(p, inner, inner);
      if (n.body.type === 'BlockStatement') walk(n.body.body, inner); else walk(n.body, inner);
    } else if (t === 'ClassDeclaration' || t === 'ClassExpression') {
      const inner = scope(s);
      if (n.id) { if (t === 'ClassDeclaration') s.names.add(n.id.name); inner.names.add(n.id.name); }
      walk(n.superClass, inner); walk(n.body.body, inner);
    } else if (t === 'CatchClause') { const inner = scope(s); bind(n.param, inner, inner); walk(n.body.body, inner); }
    else if (t === 'BlockStatement' || t === 'StaticBlock') walk(n.body, scope(s, t === 'StaticBlock'));
    else if (t === 'ForStatement' || t === 'ForInStatement' || t === 'ForOfStatement' || t === 'SwitchStatement') {
      const inner = scope(s); for (const [k, v] of Object.entries(n)) if (k !== 'type') walk(v, inner);
    } else for (const [k, v] of Object.entries(n)) if (k !== 'type' && typeof v === 'object') walk(v, s);
  }
  const top = { names: new Set(), parent: null }; top.fn = top;
  walk(parseAst(source.replace(/^#!/, '//'), { allowReturnOutsideFunction: true }).body, top);
  for (const [name, from] of uses) {
    let s = from; while (s && !s.names.has(name)) s = s.parent;
    if (!s && !GLOBALS.has(name)) missing.add(name);
  }
  return [...missing];
}

describe('shipped scripts', () => {
  it('use no name they neither declare nor import', () => {
    const files = SHIPPED.flatMap((d) => scripts(path.join(ROOT, d))).filter((f) => !f.includes(path.join('skills', 'frontend-vue', 'composables')));
    expect(files.length).toBeGreaterThan(300);
    expect(files.flatMap((f) => unresolved(fs.readFileSync(f, 'utf8')).map((n) => `${path.relative(ROOT, f).split(path.sep).join('/')}: ${n}`))).toEqual([]);
  });
  it('are searched by scope: a name declared only elsewhere in the file is still missing', () => {
    expect(unresolved('function a() { const gone = 1; return gone; }\nexport const b = () => gone;')).toEqual(['gone']);
    expect(unresolved("import a, { b as c } from 'x'; const { d: [e = 1], ...g } = a; export { q } from 'y'; function f(h) { var v; for (const i of h) v = i; return h.k + c(e, g, v) + lost({ m: 1, absent }); } class Z { z() { return new Z(f); } }")).toEqual(['lost', 'absent']);
  });
});
