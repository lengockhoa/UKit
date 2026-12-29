import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';

let rootDir;
beforeAll(() => { rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-tail-')); });
afterAll(() => { fs.rmSync(rootDir, { recursive: true, force: true }); });

// the routing code exists three times; each has its own copy of the question strip
const strip = (file) => {
  const source = fs.readFileSync(fileURLToPath(new URL(`../../${file}`, import.meta.url)), 'utf8');
  return /function withoutAskedTail\(text\) \{[\s\S]*?\n +\}\r?\n/.exec(source)?.[0].replace(/\r?\n\s*/g, '\n');
};

describe('a closing question is not an order to change something', () => {
  it.each([
    ['cập nhật README à?', 'informational'],
    ['xóa file cũ à?', 'informational'],
    // the strip stops at punctuation and after 80 characters
    ['cập nhật README, xong à?', 'local-fix'],
    [`cập nhật README ${'x '.repeat(50)}à?`, 'local-fix'],
  ])('%s is %s', async (promptText, mode) => {
    const route = await deriveTaskRoute({ rootDir, promptText });
    expect(route.routingContext.executionMode).toBe(mode);
  });

  it('is the same in all three copies', () => {
    const source = strip('src/index/taskRouting.js');
    expect(source).toContain('text.slice(0, from)');
    expect(strip('template_project/.claude/ukit/index/route-task.mjs')).toBe(source);
    expect(strip('template_project/.claude/ukit/runtime/skill-router-core.mjs')).toBe(source);
  });
});
