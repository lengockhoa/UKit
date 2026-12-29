import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildAdvisorContext } from '../../template_project/.claude/ukit/runtime/sol-advisor.mjs';

let proj;
beforeAll(() => {
  proj = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-x5-advisor-'));
  fs.writeFileSync(path.join(proj, '..notes.ts'), 'export const marker = 1;\n');
});
afterAll(() => { fs.rmSync(proj, { recursive: true, force: true }); });

describe('sol advisor: a file whose name begins with two dots', () => {
  it('is handed over like any file of the project', async () => {
    const { text } = await buildAdvisorContext({ projectRoot: proj, sessionId: 'default', stage: 'review', question: 'ok?', files: ['..notes.ts'] });
    expect(text).toContain('### ..notes.ts');
  });
});
