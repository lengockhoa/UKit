// A template code file must never carry a render token the installer would substitute (C9):
// buildPlan renders every non-binary template file, so such a token silently changes shipped code.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildTemplateVariables } from '../../src/render/buildVariables.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = path.join(ROOT, 'template_project');
const CODE_EXT = /\.(mjs|js|cjs|sh|py)$/;
// Code files whose tokens are intentionally rendered at install time.
const RENDERED_ON_PURPOSE = new Set(['scripts/init-project-docs.sh']);

function flatten(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out.push(key);
  }
  return out;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (CODE_EXT.test(e.name)) out.push(p);
  }
  return out;
}

describe('template code files carry no unintended render tokens', () => {
  const vars = buildTemplateVariables({
    projectContext: { project: { name: 'n', root: '/r' }, runtime: { packageManager: 'yarn', os: 'darwin', nodeVersion: 'v22' }, scripts: {} },
    stackContext: { detectedPacks: ['core'], flags: {} },
    packageVersion: '0.0.0',
    providerContext: { unicProvider: false },
    runtimeConfig: {},
  });
  const known = flatten(vars);

  it('derives a non-trivial known-token list from buildTemplateVariables', () => {
    expect(known).toEqual(expect.arrayContaining(['project.name', 'ukit.version', 'runtime.os']));
  });

  it('no template .mjs/.js/.cjs/.sh/.py file contains a known token outside the allowlist', () => {
    const re = new RegExp(`\\{\\{\\s*(${known.map((k) => k.replace(/\./g, '\\.')).join('|')})\\s*\\}\\}`);
    const offenders = walk(TEMPLATE)
      .map((f) => path.relative(TEMPLATE, f).split(path.sep).join('/'))
      .filter((rel) => !RENDERED_ON_PURPOSE.has(rel))
      .filter((rel) => re.test(fs.readFileSync(path.join(TEMPLATE, rel), 'utf8')));
    expect(offenders).toEqual([]);
  });
});
