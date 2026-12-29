import { describe, expect, it } from 'vitest';
import { cronOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';

const proves = (response) => cronOperationReceipt('CronDelete', { id: 'abc12345' }, response, true, { sessionId: 's' }).success;

describe('CronDelete results', () => {
  it('counts what Claude Code returns for a cancelled job, and nothing looser', () => {
    for (const ok of [{ id: 'abc12345' }, 'Cancelled job abc12345', 'Cancelled abc12345']) expect(proves(ok)).toBe(true);
    for (const no of [{ id: 'ffff0000' }, { id: 'abc12345', error: 'x' }, {}, 'Cancelled job ffff0000', 'Not cancelled job abc12345']) expect(proves(no)).toBe(false);
  });
});
