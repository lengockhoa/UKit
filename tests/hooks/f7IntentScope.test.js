import { describe, it, expect } from 'vitest';
import { analyzeTaskIntent } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

// F-7: review-only prompts that merely mention publish/deploy/update/fix must stay READ_ONLY,
// while real implementation / mixed orders keep their classification.
const kind = (p) => analyzeTaskIntent({ promptText: p }).semantic.taskKind;

describe('F-7 intent scope', () => {
  it.each([
    'Review how the publish and deploy flow works; do not change anything.',
    'Please do not deploy. Just review the update logic for bugs.',
    'Explain why the deploy and update steps failed last time.',
    'Please review the update logic for bugs.',
    'Audit what the publish and release scripts do.',
  ])('READ_ONLY: %s', (p) => expect(kind(p)).toBe('READ_ONLY'));

  it.each([
    ['Fix the login bug and publish to npm.', 'MIXED'],
    ['Review the diff and fix any issues you find.', 'CODE_IMPLEMENTATION'],
    ['Publish the package to npm.', 'OPERATIONAL'],
    ['Review the code, then deploy to production.', 'OPERATIONAL'],
    ['Update the parser source in src/a.js.', 'CODE_IMPLEMENTATION'],
    ['Review how this works and then deploy to production.', 'OPERATIONAL'],
    ['Review whether it is safe, then publish to npm.', 'OPERATIONAL'],
    ['Review how this works and push the fix.', 'OPERATIONAL'],
    ['Explain why update failed and publish it.', 'OPERATIONAL'],
    ['Explain why it fails and fix it.', 'CODE_IMPLEMENTATION'],
    ['Review what changed, then commit and push.', 'OPERATIONAL'],
    ['Review how it works and deploy.', 'OPERATIONAL'],
    ['Review how it works, deploy.', 'OPERATIONAL'],
    ['Review how it works, and publish v2.', 'OPERATIONAL'],
    ['Review how it works and also deploy.', 'OPERATIONAL'],
    ['Review how it works and git push.', 'OPERATIONAL'],
    ['Review how it works and finally deploy.', 'OPERATIONAL'],
    ['Review how it works and after that deploy.', 'OPERATIONAL'],
    ['Explain why and restart the server.', 'OPERATIONAL'],
    ['Analyze whether it is safe and fix the bug.', 'CODE_IMPLEMENTATION'],
    ['Review how it works and publish.', 'CODE_IMPLEMENTATION'] /* HEAD parity: never READ_ONLY */,
    ['Review how it works and run the migration.', 'CODE_IMPLEMENTATION'],
    ['Review how it works and update the config.', 'CONFIGURATION'],
    ['Review how it works and refactor the module.', 'CODE_IMPLEMENTATION'],
    ['Review how it works and implement retries.', 'CODE_IMPLEMENTATION'],
    ['Review how it works and add a test.', 'CODE_IMPLEMENTATION'],
    ['Explain how auth works and build the feature.', 'CODE_IMPLEMENTATION'],
  ])('keeps order: %s', (p, expected) => expect(kind(p)).toBe(expected));
});
