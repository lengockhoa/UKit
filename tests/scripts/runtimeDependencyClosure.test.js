import { it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { copyModuleClosureSync, validateModuleClosureSync } from '../../scripts/install/module-dependency-closure.mjs';
import { fileURLToPath } from 'node:url';

const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

it('rejects install plans that omit or misrelocate a declared runtime dependency', () => {
  const source = path.join(REPO_ROOT_DIR, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');
  expect(() => validateModuleClosureSync([{ sourcePath: source, targetPath: '/consumer/runtime/execution-ledger.mjs' }]))
    .toThrow(/dependency.*missing/i);
});

it('copies a relocated runtime entry with its transitive relative imports, not optional authorization fallbacks', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-closure-'));
  try {
    const destination = path.join(root, 'runtime/execution-ledger.mjs');
    copyModuleClosureSync(path.join(REPO_ROOT_DIR, 'template_project/.claude/ukit/runtime/execution-ledger.mjs'), destination);
    expect(fs.existsSync(path.join(root, 'index/publication-intent.mjs'))).toBe(true);
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `const m=await import(${JSON.stringify(destination)}); console.log(typeof m.evaluateCompletion);`], { encoding: 'utf8' });
    expect(output.trim()).toBe('function');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

it('follows URL-resolved dynamic imports (new URL(rel, import.meta.url)) as dependencies', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-closure-url-'));
  try {
    const src = path.join(root, 'src');
    fs.mkdirSync(path.join(src, 'runtime'), { recursive: true });
    fs.mkdirSync(path.join(src, 'index'), { recursive: true });
    fs.writeFileSync(path.join(src, 'runtime/entry.mjs'), "export const load = () => import(new URL('../index/late.mjs', import.meta.url).href);\n");
    fs.writeFileSync(path.join(src, 'index/late.mjs'), "export const late = 1;\n");
    const out = path.join(root, 'out/runtime/entry.mjs');
    copyModuleClosureSync(path.join(src, 'runtime/entry.mjs'), out);
    expect(fs.existsSync(path.join(root, 'out/index/late.mjs'))).toBe(true);
    expect(() => validateModuleClosureSync([{ sourcePath: path.join(src, 'runtime/entry.mjs'), targetPath: out }])).toThrow(/dependency.*missing/i);
    // Controls: a URL to a non-module asset or a computed specifier is not a module edge.
    fs.writeFileSync(path.join(src, 'runtime/entry.mjs'), "const n = 'x';\nexport const a = new URL('../data.json', import.meta.url);\nexport const b = new URL(`../${n}.mjs`, import.meta.url);\n");
    expect(() => validateModuleClosureSync([{ sourcePath: path.join(src, 'runtime/entry.mjs'), targetPath: out }])).not.toThrow();
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

it('the shipped runtime has no URL-resolved module reference that fails to exist', () => {
  const missing = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(file); continue; }
      if (!/\.[cm]?js$/.test(entry.name)) continue;
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/new\s+URL\(\s*['"](\.{1,2}\/[^'"\n]+\.[cm]?js)['"]\s*,\s*import\.meta\.url/g)) {
        if (!fs.existsSync(path.resolve(path.dirname(file), m[1]))) missing.push(`${file} -> ${m[1]}`);
      }
    }
  };
  walk(path.join(REPO_ROOT_DIR, 'template_project/.claude'));
  expect(missing).toEqual([]);
});

it('every module/script a shipped shell hook names under .claude/ exists in the template (shell-script reference closure)', () => {
  const dir = path.join(REPO_ROOT_DIR, 'template_project/.claude/hooks');
  const missing = [];
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.sh'))) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    for (const ref of new Set(text.match(/\.claude\/(?:ukit|hooks)\/[A-Za-z0-9_./-]+?\.(?:mjs|cjs|sh)\b/g) || [])) {
      if (!fs.existsSync(path.join(REPO_ROOT_DIR, 'template_project', ref))) missing.push(`${name} -> ${ref}`);
    }
  }
  expect(missing).toEqual([]);
});
