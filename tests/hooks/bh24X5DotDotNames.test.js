import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { isSourceTarget } from '../../template_project/.claude/hooks/delegation-gate.mjs';

describe('a name that only begins with two dots is inside the project', () => {
  const projectRoot = path.resolve('/tmp/bh24-x5-project');

  it('counts ..notes.ts as a source file of the project and ../ as outside', () => {
    expect(['..notes.ts', 'src/..cache/a.ts', '../outside.ts', '..'].map((file) => isSourceTarget(file, { projectRoot })))
      .toEqual([true, true, false, false]);
  });
});
