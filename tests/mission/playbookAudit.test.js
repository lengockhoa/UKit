// V5-06: every shipped playbook is structurally sound: id, consecutive steps, Reply present, every Reply item produced by a step (19 cases).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditPlaybook } from '../../template_project/.claude/ukit/runtime/playbook-reply.mjs';

const DIR = path.resolve('template_user/playbooks');
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.md'));
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');

describe('shipped catalog audit', () => {
  it.each(files)('%s has no structural audit issue', (f) => {
    // Every Reply item must be producible from a step (the three orphans were fixed in 5.0.6).
    expect(auditPlaybook(read(f), f).issues).toEqual([]);
  });
});
