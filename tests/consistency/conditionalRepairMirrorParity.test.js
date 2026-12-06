import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 4.0.1: the classifier is ONE canonical engine (publication-intent.mjs). The hook imports it
// (no embedded twin) and src/core/executionContracts.js + route-resolver.mjs only re-export it,
// so the conditional repair constants must exist in the canonical engine and nowhere else.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CANONICAL = 'template_project/.claude/ukit/index/publication-intent.mjs';
const NON_OWNERS = [
  'template_project/.claude/hooks/skill-router.sh',
  'src/core/executionContracts.js',
  'template_project/.claude/ukit/index/route-resolver.mjs',
];
const NAMES = ['VERIFICATION_GOAL', 'CONDITIONAL_BRANCH', 'GOAL_LABEL', 'DISPOSABLE_SETUP'];

function constantLine(source, name) {
  const line = source.split('\n').find((entry) => entry.startsWith(`const ${name} =`) || entry.startsWith(`const ${name}=`));
  return line === undefined ? null : line.trim();
}

describe('conditional repair constants have exactly one definition', () => {
  it('the canonical engine defines every constant', () => {
    const source = fs.readFileSync(path.join(ROOT, CANONICAL), 'utf8');
    for (const name of NAMES) expect(constantLine(source, name), name).not.toBeNull();
  });
  for (const file of NON_OWNERS) {
    it(`${file} carries no private copy of the constants`, () => {
      const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
      for (const name of NAMES) expect(constantLine(source, name), `${name} duplicated in ${file}`).toBeNull();
    });
  }
});
