import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The conditional repair/verification-purpose constants are hand-synced into three classifier copies
// (canonical src + installed resolver mirror + hook-embedded copy). This pins them to identical text.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILES = [
  'src/core/executionContracts.js',
  'template_project/.claude/ukit/index/route-resolver.mjs',
  'template_project/.claude/hooks/skill-router.sh',
];
const NAMES = ['VERIFICATION_GOAL', 'CONDITIONAL_BRANCH', 'GOAL_LABEL', 'DISPOSABLE_SETUP'];

function constantLine(source, name) {
  const line = source.split('\n').find((entry) => entry.startsWith(`const ${name} =`) || entry.startsWith(`const ${name}=`));
  return line === undefined ? null : line.replace(/\s+/g, ' ').trim();
}

describe('conditional repair constants stay identical across the three classifier copies', () => {
  for (const name of NAMES) {
    it(`${name} has the same text in every copy`, () => {
      const lines = FILES.map((file) => constantLine(fs.readFileSync(path.join(ROOT, file), 'utf8'), name));
      expect(lines[0], `${name} missing in ${FILES[0]}`).not.toBeNull();
      for (let i = 1; i < FILES.length; i += 1) expect(lines[i], `${name} differs in ${FILES[i]}`).toBe(lines[0]);
    });
  }
});
