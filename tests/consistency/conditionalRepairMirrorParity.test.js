import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Round4 migration (disclosed): the classifier is now ONE canonical engine (publication-intent.mjs);
// src/core/executionContracts.js and route-resolver.mjs only re-export it, and the hook-embedded copy is
// generated from it. The conditional repair/verification-purpose constants must stay identical text in
// the canonical engine and the embedded copy (re-exports must carry no private copy that could drift).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILES = [
  'template_project/.claude/ukit/index/publication-intent.mjs',
  'template_project/.claude/hooks/skill-router.sh',
];
const REEXPORTS = ['src/core/executionContracts.js', 'template_project/.claude/ukit/index/route-resolver.mjs'];
const NAMES = ['VERIFICATION_GOAL', 'CONDITIONAL_BRANCH', 'GOAL_LABEL', 'DISPOSABLE_SETUP'];

function constantLine(source, name) {
  const line = source.split('\n').find((entry) => entry.startsWith(`const ${name} =`) || entry.startsWith(`const ${name}=`));
  return line === undefined ? null : line.replace(/\s+/g, ' ').trim();
}

describe('conditional repair constants stay identical across the canonical engine and its embedded copy', () => {
  for (const name of NAMES) {
    it(`${name} has the same text in every copy`, () => {
      const lines = FILES.map((file) => constantLine(fs.readFileSync(path.join(ROOT, file), 'utf8'), name));
      expect(lines[0], `${name} missing in ${FILES[0]}`).not.toBeNull();
      for (let i = 1; i < FILES.length; i += 1) expect(lines[i], `${name} differs in ${FILES[i]}`).toBe(lines[0]);
    });
  }
  for (const file of REEXPORTS) {
    it(`${file} carries no private copy of the constants`, () => {
      const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
      for (const name of NAMES) expect(constantLine(source, name), `${name} duplicated in ${file}`).toBeNull();
    });
  }
});
