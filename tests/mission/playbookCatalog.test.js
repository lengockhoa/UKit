// V5-06: every shipped playbook has a parseable Reply contract (19 cases).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseReplyContract } from '../../template_project/.claude/ukit/runtime/playbook-reply.mjs';

const DIR = path.resolve('template_user/playbooks');
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.md'));
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');

describe('shipped catalog', () => {
  it.each(files)('parses the Reply contract of %s', (f) => {
    const c = parseReplyContract(read(f));
    expect(c.ok).toBe(true);
    expect((c.alternatives ? c.alternatives.flatMap((a) => a.fields) : c.fields).length).toBeGreaterThanOrEqual(2);
  });
});
