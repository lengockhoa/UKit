// V5-06: every shipped playbook is structurally sound: id, consecutive steps, Reply present (19 cases).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditPlaybook } from '../../template_project/.claude/ukit/runtime/playbook-reply.mjs';

const DIR = path.resolve('template_user/playbooks');
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.md'));
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');

describe('shipped catalog audit', () => {
  it.each(files)('%s has no structural audit issue', (f) => {
    const issues = auditPlaybook(read(f), f).issues.filter((i) => !i.startsWith('reply-not-in-steps'));
    expect(issues).toEqual([]);
  });
});
