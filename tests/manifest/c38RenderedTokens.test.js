import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTemplateVariables } from '../../src/render/buildVariables.js';
import { renderTemplateString } from '../../src/render/renderTemplate.js';

// TASK-002 / C38 — "no unresolved UKit tokens in rendered artifacts".
//
// Root cause of the live `.omp/config.yml:128` `{{compact.autoCompactWindow}}`
// literal: `renderTemplateString` emits unknown tokens verbatim. A version whose
// `buildTemplateVariables` lacked `compact.autoCompactWindow` rendered the raw
// placeholder into the file; once on disk, `mergeOmpConfig` reproduced the same
// text ('unchanged') so nothing ever healed or reported it.
//
// This test renders EVERY text template under template_project/ with the real variable
// builder and asserts no `{{<ukit-namespace>.*}}` token survives. Tokens that
// belong to downstream templating (Vue `{{ title }}`, Python f-string-adjacent
// `{{self.X}}`, docs-manager `{{PROJECT_NAME}}`) are outside UKit namespaces and
// are intentionally not flagged.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATES_ROOT = path.join(repoRoot, 'template_project');

const BINARY_EXTENSIONS = new Set([
  '.ttf', '.otf', '.woff', '.woff2', '.png', '.jpg', '.jpeg', '.gif', '.ico',
  '.webp', '.avif', '.mp3', '.mp4', '.mov', '.zip', '.gz', '.tgz', '.tar', '.pdf',
]);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    if (entry.isFile() && entry.name !== '.DS_Store') return [full];
    return [];
  });
}

function realVariables() {
  return buildTemplateVariables({
    projectContext: {
      project: { name: 'fixture', root: '/fixture' },
      runtime: { packageManager: 'yarn', os: 'darwin', nodeVersion: 'v22.0.0' },
    },
    stackContext: { detectedPacks: ['core'], flags: {} },
    packageVersion: '0.0.0-test',
    providerContext: {},
  });
}

// A token counts as "unresolved UKit token" only when its top-level namespace is
// one buildTemplateVariables actually owns — everything else belongs to another
// templating system and must never be rewritten or flagged.
function unresolvedUkitTokens(rendered, variables) {
  const namespaces = Object.keys(variables)
    .map((ns) => ns.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  const pattern = new RegExp(`\\{\\{\\s*(?:${ namespaces })(?:\\.[a-zA-Z0-9_.-]+)?\\s*\\}\\}`, 'g');
  return rendered.match(pattern) ?? [];
}

describe('C38 — rendered artifacts carry zero unresolved UKit tokens', () => {
  it('render output of full template_project/ tree has no {{ukit-namespace.*}} leftovers', () => {
    const variables = realVariables();
    const offenders = [];
    for (const filePath of walk(TEMPLATES_ROOT)) {
      if (BINARY_EXTENSIONS.has(path.extname(filePath).toLowerCase())) continue;
      const rendered = renderTemplateString(fs.readFileSync(filePath, 'utf8'), variables);
      const tokens = unresolvedUkitTokens(rendered, variables);
      if (tokens.length > 0) {
        offenders.push(`${path.relative(repoRoot, filePath)} -> ${[...new Set(tokens)].join(', ')}`);
      }
    }
    expect(offenders, `unresolved UKit tokens in rendered templates:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('.omp/config.yml renders compaction.thresholdTokens to a number', () => {
    const rendered = renderTemplateString(
      fs.readFileSync(path.join(TEMPLATES_ROOT, '.omp/config.yml'), 'utf8'),
      realVariables(),
    );
    const line = rendered.split('\n').find((l) => /^\s+thresholdTokens:/.test(l));
    expect(line).toBeDefined();
    expect(line).toMatch(/thresholdTokens:\s*\d+/);
    expect(rendered).not.toContain('{{');
  });
});
