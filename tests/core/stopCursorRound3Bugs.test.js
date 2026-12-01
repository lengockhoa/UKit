import { describe, it, expect } from 'vitest';
import * as sc from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
describe('stop-coordinator parseRunCursor: an empty field never swallows the next line', () => {
  it('`Phase:` with no value stays empty instead of reading `Cursor: TASK-002`', () => {
    const c = sc.parseRunCursor('# RUN\nPhase:\nCursor: TASK-002\nNext: implement\n');
    expect(c.phase).toBe('');
    expect(c.cursor).toBe('TASK-002');
  });
  it('`Next:` empty under CRLF does not take the following field', () => {
    const c = sc.parseRunCursor('Phase: implement\r\nNext:\r\nGoal: ship\r\n');
    expect(c.next).toBe('');
    expect(c.goal).toBe('ship');
  });
});
