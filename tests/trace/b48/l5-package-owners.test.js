// @test-size large
// b48 lane 5: every file the package ships and every file an install writes is traced to the one source that owns it.
// The package is packed from this checkout and installed for real; nothing here is a hand-picked sample (V5-13).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import YAML from 'yaml';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkBase, packPrefix, project, readJson, REPO, sha256, ukit } from './l5-installed.js';
import { ledger, tree } from './l5-update.js';

let base; let prefix; let root; let items;
beforeAll(() => {
  base = mkBase('owners'); prefix = packPrefix(base);
  root = project(base, 'app', { 'package.json': '{"name":"app","type":"module"}\n', 'src/a.js': 'export const alphaOne = () => 1;\n', '.gitignore': 'node_modules\n' }, prefix);
  items = YAML.parse(fs.readFileSync(path.join(prefix.pkg, 'manifests/platform.full.yaml'), 'utf8')).items;
}, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

const files = (dir, rel = '') => fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? files(dir, `${rel}${e.name}/`) : [`${rel}${e.name}`]));
const HOLE = /\{\{\s*[\w.]+\s*\}\}/;
/** `rendered` is the template with nothing but its declared holes filled in: every fixed part is there, in order. */
function renders(template, rendered) {
  const parts = template.split(new RegExp(HOLE, 'g')); let at = parts[0].length;
  if (!rendered.startsWith(parts[0])) return false;
  for (const part of parts.slice(1, -1)) { const i = rendered.indexOf(part, at); if (i < 0 || i - at > 2000) return false; at = i + part.length; }
  const tail = rendered.length - parts.at(-1).length;
  return rendered.endsWith(parts.at(-1)) && tail >= at && tail - at <= 2000;
}

/** Which source owns an installed path, and whether the installed file is what that source produces. */
function ownerOf(entry) {
  const file = path.join(root, entry.p);
  if (entry.t === 'link') {
    const to = path.relative(root, fs.realpathSync(file)).split(path.sep).join('/');
    return to.startsWith('.claude/') && to !== entry.p ? { kind: 'link', source: to, ok: true } : { kind: null };
  }
  const item = items.filter((i) => i.targetPath === entry.p);
  if (item.length > 1) return { kind: null, why: `${item.length} items` };
  if (item.length === 1) {
    const source = path.join(prefix.pkg, 'template_project', item[0].sourceTemplate); const text = fs.readFileSync(source, 'utf8');
    if (sha256(source) === sha256(file)) return { kind: 'copied', source: item[0].sourceTemplate, ok: true };
    return { kind: 'rendered', source: item[0].sourceTemplate, ok: HOLE.test(text) && renders(text, fs.readFileSync(file, 'utf8')) };
  }
  const dir = items.find((i) => entry.p.startsWith(`${i.targetPath}/`));
  if (dir) { const source = path.join(prefix.pkg, 'template_project', dir.sourceTemplate, entry.p.slice(dir.targetPath.length + 1)); return { kind: 'copied', source: path.relative(path.join(prefix.pkg, 'template_project'), source), ok: fs.existsSync(source) && sha256(source) === sha256(file) }; }
  return { kind: 'unlisted' };
}

describe('b48 l5: package and install contents by owner', () => {
  it('V5-13:285 every file in the package is a tracked source of this commit, byte for byte, and nothing else is packed', () => {
    const listed = spawnSync('git', ['ls-files'], { cwd: REPO, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).stdout.trim().split('\n');
    const tracked = new Set(listed); const packed = files(prefix.pkg);
    expect(packed.length).toBeGreaterThan(500);
    expect(packed.filter((f) => !tracked.has(f))).toEqual([]);
    expect(packed.filter((f) => sha256(path.join(prefix.pkg, f)) !== sha256(path.join(REPO, f)))).toEqual([]);
    // the other direction: what install, hooks and commands need is all in the package
    const need = listed.filter((f) => /^(bin|template_project|manifests)\//.test(f) && fs.existsSync(path.join(REPO, f)));
    // kept back on purpose: this repository's own document registry, the pack filter itself, and what CLAUDE.md, AGENTS.md and RULES.md are rendered from (the rendered files ship)
    expect(need.filter((f) => !packed.includes(f))).toEqual(['manifests/documentation.yaml', 'manifests/instructionRules.yaml', 'template_project/.npmignore', ...listed.filter((f) => f.startsWith('template_project/instructions/'))]);
    expect(items.filter((i) => !fs.existsSync(path.join(prefix.pkg, 'template_project', i.sourceTemplate))).map((i) => i.id)).toEqual([]);
  }, 60_000);

  it('V5-13:182 every installed file on the ledger has one owner, and each generated one is what its owner generates', () => {
    const rows = ledger(root).files.map((e) => ({ p: e.p, ...ownerOf(e) }));
    expect(rows.length).toBeGreaterThan(400);
    expect(rows.filter((r) => r.kind === null || r.ok === false).map((r) => `${r.p} <- ${r.source ?? r.why}`)).toEqual([]);
    const by = (kind) => rows.filter((r) => r.kind === kind).map((r) => r.p).sort();
    expect(by('rendered')).toEqual(expect.arrayContaining(['.claude/skills/delivery/SKILL.md', '.codex/settings.json', '.omp/config.yml']));
    expect(by('link')).toEqual(expect.arrayContaining(['.codex/skills', '.codex/agents']));
    // the native binary is owned by the package's prebuild manifest: the installed copy is the shipped file it names
    const native = by('unlisted'); expect(native.filter((f) => !/^\.claude\/ukit\/native\/(manifest\.json|ukit-native(\.exe)?)$/.test(f))).toEqual([]);
    const shas = new Set(files(path.join(prefix.pkg, 'prebuilds')).map((f) => sha256(path.join(prefix.pkg, 'prebuilds', f))));
    for (const f of native.filter((n) => !n.endsWith('.json'))) { expect(shas.has(sha256(path.join(root, f)))).toBe(true); expect(fs.readFileSync(path.join(prefix.pkg, 'prebuilds/manifest.json'), 'utf8')).toContain(sha256(path.join(root, f))); }
  }, 60_000);

  it('V5-13:181 pack, install, reinstall and update produce the same generated tree, and a damaged generated file is made again from its source', () => {
    const before = tree(root); const native = `${process.platform}-${process.arch}`;
    expect(ukit(prefix, root, ['install']).status).toBe(0); expect(tree(root)).toEqual(before);
    fs.writeFileSync(path.join(root, '.claude/ukit/index/route-task.mjs'), 'broken\n');
    fs.rmSync(path.join(root, '.claude/skills/delivery/SKILL.md'));
    expect(ukit(prefix, root, ['install']).status).toBe(0); expect(tree(root)).toEqual(before);
    const bin = Object.keys(before).find((f) => /^\.claude\/ukit\/native\/ukit-native(\.exe)?$/.test(f));
    const shipped = files(path.join(prefix.pkg, 'prebuilds')).find((f) => f.startsWith(native) && /ukit-native(\.exe)?$/.test(f));
    expect(Boolean(bin)).toBe(Boolean(shipped));
    if (shipped) expect(before[bin]).toBe(sha256(path.join(prefix.pkg, 'prebuilds', shipped)));
    expect(readJson(path.join(prefix.pkg, 'package.json')).version).toBe(ledger(root).version);
  }, 180_000);
});
