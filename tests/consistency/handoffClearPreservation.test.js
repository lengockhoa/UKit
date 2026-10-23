import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const command = fs.readFileSync('template_project/.claude/commands/ukit/handoff-clear.md', 'utf8');
describe('handoff-clear preserves unfinished work', () => {
  it('never deletes all task records or prunes history', () => {
    expect(command).not.toMatch(/delete all|delete oldest|> 3 files/);
    expect(command).toContain('unfinished work remains open');
  });
  it('separates cancellation from successful completion', () => {
    expect(command).toContain('Paused: yes');
    expect(command).toContain('not completion');
    expect(command).toContain('ARCHIVE/cycle-');
    expect(command).toContain('pending-release');
  });
  it('does not unstage unrelated owner changes', () => {
    expect(command).not.toContain('git restore --staged .');
  });
  it('CONTRACT: fullstack finalization preserves open work and history too', () => {
    const fullstack = fs.readFileSync('template_project/.claude/commands/ukit/handoff-fullstack.md', 'utf8');
    const finalization = fullstack.slice(fullstack.indexOf('### F1 —'), fullstack.indexOf('### F4 —'));
    expect(finalization).not.toMatch(/remove it|remove `tasks\/TASK-\*\.md`/);
    expect(finalization).toContain('ARCHIVE/cycle-');
    expect(finalization).toContain('pending-release');
    expect(finalization).toContain('frozen assigned scope');
    expect(finalization).toContain('SOURCE.md');
    expect(finalization).toContain('snapshot failure');
  });
});
