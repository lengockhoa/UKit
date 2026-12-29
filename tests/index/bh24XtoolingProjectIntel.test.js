import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, test } from 'vitest';
import { collectFacts, deriveComponents, extractDependencies, extractRefs, planUpdate, semanticDiff } from '../../template_project/.claude/ukit/index/project-intel.mjs';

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

  test('lists both names of a renamed file as changed, so sections citing the old one are not reused', () => {
    const root = project({ 'src/old.js': 'export const a = 1;\nexport const b = 2;\n' });
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' });
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'one');
    const baseline = path.join(project({}), 'baseline.md');
    fs.writeFileSync(baseline, `---\ncommit: ${git('rev-parse', 'HEAD').trim()}\n---\n`);
    git('mv', 'src/old.js', 'src/new.js');
    git('commit', '-qm', 'two');
    const plan = planUpdate(baseline, { root });
    expect(plan.changedSample.sort()).toEqual(['src/new.js', 'src/old.js']);
    // one file moved, one file in the tree: the move counts once
    expect(plan.reasons).toContain('100% of files changed — scope changed materially');
  });
});

describe('project-intel readers and ids', () => {
  test.each([
    ['a comment banner and an array that never closes', `[project]\ndependencies = [\n  ${'#'.repeat(79)}\n  "a>=1",\n\n[tool.x]\ny = 1\n`, ['a >=1']],
    ['an inline table inside the array', '[tool.x]\ndependencies = [\n  "z>=2", { name = "a" },\n  "b",\n]\n', ['z >=2', 'b ']],
  ])('reads a pyproject array with %s', (_label, toml, expected) => {
    expect(specs(project({ 'pyproject.toml': toml }), ['pyproject.toml'])).toEqual(expected);
  });

  test('keeps the component id the previous document chose', () => {
    const root = project({ 'src/auth/index.js': 'export const a = 1;\n' });
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' });
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'one');
    const first = collectFacts(root);
    const previous = { ...first, components: first.components.map((c) => ({ ...c, id: 'identity-service' })) };
    expect(collectFacts(root, { previous }).components.map((c) => c.id)).toEqual(['identity-service']);
    fs.appendFileSync(path.join(root, 'src/auth/index.js'), 'export const b = 2;\n');
    expect(collectFacts(root, { previous }).components.map((c) => c.id)).toEqual(['identity-service']);
  });
});
