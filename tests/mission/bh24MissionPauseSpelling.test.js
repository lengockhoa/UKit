import { describe, expect, it } from 'vitest';

import { runCursorPaused } from '../../template_project/.claude/ukit/runtime/handoff-intent.mjs';

// RUN.md is edited by hand; the Stop gate's own `Paused:` checks already ignore letter case.
describe('a hand-written pause line is honoured whatever its letter case', () => {
  it('reads paused: yes, PAUSED: YES and phase: paused as paused', () => {
    for (const line of ['paused: yes', 'PAUSED: YES', 'phase: paused']) {
      expect(runCursorPaused(`Next: TASK-001\r\n${line}\r\n`)).toBe(true);
    }
  });

  it('reads a yes on any Paused line, after a note or an older no', () => {
    expect(runCursorPaused('paused: no longer needed\nPhase: implement\nPaused: yes\n')).toBe(true);
    expect(runCursorPaused('paused: no\nPaused: yes\n')).toBe(true);
  });

  it('still reads paused: no as running', () => {
    expect(runCursorPaused('Phase: implement\npaused: no\nnext: go on\n')).toBe(false);
  });
});

describe('a pause line written as markdown is honoured', () => {
  it.each(['- Paused: yes', '   Paused: yes', '**Paused:** yes', '**Paused**: yes', 'Paused : yes', '* **Paused:** YES'])('%s', (line) => {
    expect(runCursorPaused(`Phase: implement\n${line}\nNext: TASK-001\n`)).toBe(true);
  });

  it.each(['- Paused: yes from 10:00 to 11:00, lifted', '- Paused: yes means the run waits', '  - Paused: 1 time so far, resumed'])('a note after Paused: no is not a pause: %s', (note) => {
    expect(runCursorPaused(`Phase: implement\nPaused: no\n${note}\n`)).toBe(false);
  });

  it('does not read a no, or a sentence that only mentions the line, as paused', () => {
    for (const line of ['- Paused: no', '**Paused:** no', 'Set `Paused: yes` to stop the run.']) {
      expect(runCursorPaused(`Phase: implement\n${line}\n`)).toBe(false);
    }
  });
});
