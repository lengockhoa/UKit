import { describe, expect, test } from 'vitest';
import { buildTemplateVariables } from '../../src/render/buildVariables.js';

const commands = (packageManager) => JSON.parse(buildTemplateVariables({
  projectContext: { project: { root: '/p', name: 'p' }, runtime: { packageManager }, scripts: { test: 'a', lint: 'b' } },
  stackContext: { detectedPacks: [], flags: {} },
  packageVersion: '0.0.0',
  providerContext: {},
}).verification.requiredBeforeCompletion);

describe('requiredBeforeCompletion', () => {
  test.each([
    ['npm', ['npm test', 'npm run lint']],
    ['bun', ['bun run test', 'bun run lint']],
    ['yarn', ['yarn test', 'yarn lint']],
    ['pnpm', ['pnpm test', 'pnpm lint']],
  ])('runs the package.json scripts under %s', (packageManager, expected) => {
    expect(commands(packageManager)).toEqual(expected);
  });
});
