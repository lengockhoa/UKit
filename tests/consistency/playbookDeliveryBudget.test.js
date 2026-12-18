import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PLAYBOOK_ROUTING_TABLE,
  PLAYBOOK_BODY_MAX_CHARS,
  SUB_PLAYBOOK_WORKGROUP,
  readPlaybookBody,
} from '../../src/index/playbookRegistry.js';
import { checkDeliveredBody, checkPlaybookReferences } from './helpers/playbookLint.js';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const dir = path.join(repoRoot, 'template_user/playbooks');
const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const routedIds = PLAYBOOK_ROUTING_TABLE.filter((r) => r.playbookId).map((r) => r.playbookId);

describe('(a) routed playbooks are delivered whole', () => {
  it.each(routedIds)('%s body keeps every step and Reply: with no truncation', async (id) => {
    const file = path.join(dir, `${id}.md`);
    const raw = fs.readFileSync(file, 'utf8');
    const body = await readPlaybookBody(file);
    expect(checkDeliveredBody({ file: `${id}.md`, raw, body, cap: PLAYBOOK_BODY_MAX_CHARS })).toEqual([]);
  });

  it('sub-playbooks are exempt: read by file, never routed', () => {
    for (const id of Object.keys(SUB_PLAYBOOK_WORKGROUP)) expect(routedIds).not.toContain(id);
  });

  it('lint catches a too-long body and accepts a short one', async () => {
    const steps = Array.from({ length: 30 }, (_, i) => `${i + 1}. ${'step text '.repeat(10)}`);
    const raw = `---\nid: x\nlanes: [local-fix]\n---\n${steps.join('\n')}\nReply: done\n`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-lint-'));
    const tmp = path.join(dir, 'x.md');
    fs.writeFileSync(tmp, raw);
    try {
      const body = await readPlaybookBody(tmp);
      const problems = checkDeliveredBody({ file: 'x.md', raw, body, cap: PLAYBOOK_BODY_MAX_CHARS });
      expect(problems.join('\n')).toMatch(/x\.md.*truncated.*vs cap 2400.*lost steps: 23\. /s);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    const ok = '1. a\nReply: b';
    expect(checkDeliveredBody({ file: 'ok.md', raw: ok, body: ok, cap: 2400 })).toEqual([]);
  });
});

describe('(b) playbook references resolve', () => {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  it.each(files)('%s references only existing paths and yarn scripts', (f) => {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    expect(checkPlaybookReferences({ file: f, text, repoRoot, scripts: pkg.scripts })).toEqual([]);
  });

  it('lint catches a stale path and an unknown yarn script, accepts legit ones', () => {
    const bad = 'see `src/core/experiments/deliberation.js` and `yarn nope:script`';
    const problems = checkPlaybookReferences({ file: 'p.md', text: bad, repoRoot, scripts: pkg.scripts });
    expect(problems).toHaveLength(2);
    expect(problems[0]).toBe('playbook p.md references src/core/experiments/deliberation.js which does not exist — fix the playbook or restore the producer');
    const good = 'see `src/core/experiments/scorecard.js`, `yarn test`, `yarn audit:instructions inventory`';
    expect(checkPlaybookReferences({ file: 'p.md', text: good, repoRoot, scripts: pkg.scripts })).toEqual([]);
  });
});
