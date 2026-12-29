import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { deriveComponents, extractDependencies, extractRefs, semanticDiff } from '../../template_project/.claude/ukit/index/project-intel.mjs';

let dirs = [];
afterEach(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); dirs = []; });

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-pi-'));
  dirs.push(root);
  for (const [f, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), c);
  }
  return root;
}

const specs = (root, files) => extractDependencies(root, files).map((d) => `${d.name} ${d.version}`);

describe('project-intel facts', () => {
  test('keeps pinned dependencies of a CRLF requirements.txt', () => {
    const root = project({ 'requirements.txt': 'flask==2.0\r\nrequests>=2\r\n' });
    expect(specs(root, ['requirements.txt'])).toEqual(['flask ==2.0', 'requests >=2']);
  });

  test('reads a pyproject dependency array past extras, quotes and comments', () => {
    const root = project({ 'pyproject.toml': '[project]\ndependencies = [\n  "uvicorn[standard]>=0.20", # it\'s [here]\n  \'httpx>=0.27\',\n  "rich",\n]\n' });
    expect(specs(root, ['pyproject.toml'])).toEqual(['uvicorn >=0.20', 'httpx >=0.27', 'rich ']);
  });

  test('extracts references to framework route files and non-ASCII names', () => {
    const files = ['app/blog/[slug]/page.tsx', 'app/(shop)/cart.tsx', 'src/routes/+page.server.ts', 'app/routes/posts.$id.tsx', 'src/đơn.js'];
    const body = files.map((f) => `\`${f}:1\``).join(' ');
    expect(extractRefs(body).map((r) => r.file)).toEqual(files);
  });

  test('reports a version change hidden behind a second manifest of the same dependency', () => {
    const dep = (manifest, version) => ({ ecosystem: 'npm', manifest, scope: 'dependencies', name: 'react', version });
    const before = { dependencies: [dep('a/package.json', '^17'), dep('b/package.json', '^18')] };
    const after = { dependencies: [dep('a/package.json', '^19'), dep('b/package.json', '^18')] };
    expect(semanticDiff(before, after).dependencies.changed).toEqual([{ dep: 'npm:react:dependencies', from: '^17, ^18', to: '^18, ^19' }]);
  });

  test('does not count go.mod exclude, replace or retract lines as requirements', () => {
    const root = project({ 'go.mod': 'module m\r\n\r\nrequire (\r\n\tgithub.com/a/kept v1.0.0 // indirect\r\n)\r\nrequire github.com/a/single v1.1.0\r\nexclude (\r\n\tgithub.com/a/excluded v0.1.0\r\n)\r\nreplace (\r\n\tgithub.com/a/old v0.2.0 => ../old\r\n)\r\nexclude github.com/a/one v0.0.1\r\n' });
    expect(specs(root, ['go.mod'])).toEqual(['github.com/a/kept v1.0.0', 'github.com/a/single v1.1.0']);
  });

  test('gives every component its own id, whatever the script of its name', () => {
    const dirs_ = ['tài-liệu', 'tùi-liệu', '数据', '模型', 'a-b', 'a.b'];
    const found = deriveComponents(dirs_.map((d) => `${d}/main.go`), {});
    expect(new Set(found.map((c) => c.id)).size).toBe(dirs_.length);
    expect(found.find((c) => c.path === '数据').id).toBe('数据');
    expect(deriveComponents(['tài-liệu'.normalize('NFD') + '/main.go'], {})[0].id).toBe('tài-liệu'.normalize('NFC'));
  });
});
