import { describe, expect, test } from 'vitest';
import {
  classifyImpactRisk,
  findMirrorCounterparts,
  isSharedImpactFile,
} from '../../src/index/impactCatalog.js';

describe('impact catalog', () => {
  test('classifies source index files as shared impact', () => {
    expect(isSharedImpactFile('src/index/buildIndex.js')).toBe(true);
    expect(classifyImpactRisk(['src/index/buildIndex.js']).riskLabels).toContain('shared-index-runtime');
  });

  test('classifies installer pipeline files as shared install impact', () => {
    expect(isSharedImpactFile('src/core/runInstallPipeline.js')).toBe(true);
    expect(classifyImpactRisk(['src/core/runInstallPipeline.js']).riskLabels).toContain('shared-install-runtime');
  });

  test('finds mirror counterparts for source index core files', () => {
    expect(findMirrorCounterparts(['src/index/buildIndex.js'])).toEqual([
      {
        filePath: 'template_project/.claude/ukit/index/lib/index-core.mjs',
        reason: 'installed index-core mirror embeds source index behavior',
        source: 'src/index/buildIndex.js',
      },
    ]);
  });

  test('finds source counterparts for installed mirrors', () => {
    const mirrors = findMirrorCounterparts(['template_project/.claude/ukit/runtime/output-compression.mjs']);
    expect(mirrors).toContainEqual({
      filePath: 'src/core/output/index.js',
      reason: 'source output compression runtime should stay aligned with installed hook runtime',
      source: 'template_project/.claude/ukit/runtime/output-compression.mjs',
    });
  });

  test('does not classify ordinary docs as shared impact', () => {
    expect(isSharedImpactFile('docs/README.md')).toBe(false);
    expect(classifyImpactRisk(['docs/README.md']).requiresImpactCheck).toBe(false);
  });
});
