import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { extractDependencies, extractRefs, semanticDiff } from '../../template_project/.claude/ukit/index/project-intel.mjs';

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
});
