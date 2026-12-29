import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const hook = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/hooks/context-window-guard.sh');

describe('an empty field in RUN.md', () => {
  it('is not filled from the next line', () => {
    const files = ['context-window-guard.sh', 'record-execution.mjs', 'handoff-model-guard.sh', '../ukit/runtime/loop-state.mjs'];
    for (const file of files) {
      expect(fs.readFileSync(path.resolve(path.dirname(hook), file), 'utf8')).not.toMatch(/\^(?:Phase|Cursor|Cycle|\$\{n\}):\\{1,2}s\*\(\.\+\)/);
    }
  });

  it('keeps the value on its own line with CRLF endings', () => {
    const text = 'Cycle: 4\r\nPhase:\r\nNext: review\r\n';
    expect(text.match(/^Cycle:[^\S\r\n]*(.*)$/m)[1]).toBe('4');
    expect(text.match(/^Phase:[^\S\r\n]*(.*)$/m)[1]).toBe('');
  });
});
