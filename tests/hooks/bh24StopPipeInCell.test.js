import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const claude = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude');

describe('an escaped pipe in a task table cell', () => {
  it.each(['ukit/runtime/stop-coordinator.mjs', 'ukit/index/ready-gate.mjs', 'hooks/handoff-model-guard.sh'])('is not a column break in %s', (file) => {
    const source = fs.readFileSync(path.join(claude, file), 'utf8');
    expect(source).not.toMatch(/\b(?:row|line)\.split\('\|'\)/);
  });

  it('keeps the status column', () => {
    const row = '| TASK-001 | parse a \\| b | S | - | done |';
    expect(row.split(/(?<!\\)\|/)[5].trim()).toBe('done');
  });
});
