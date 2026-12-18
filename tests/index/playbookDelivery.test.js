import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// Playbook delivery (2026-11-18 telemetry eval): the router used to name a
// playbook id/path only, and no transcript ever Read one. The body now rides
// with the route; the reader strips frontmatter and caps the size.
import { readPlaybookBody, PLAYBOOK_BODY_MAX_CHARS } from '../../src/index/playbookRegistry.js';
import { readPlaybookBody as readMirrorBody } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-pb-delivery-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('readPlaybookBody', () => {
  for (const [label, read] of [['src', readPlaybookBody], ['mirror', readMirrorBody]]) {
    it(`${label}: strips frontmatter and CRLF, keeps the numbered steps`, async () => {
      const file = path.join(tmpDir, 'bug-fix.md');
      await fs.writeFile(file, '---\r\nid: bug-fix\r\nlanes: [debug]\r\n---\r\n# Bug fix\r\n1. Reproduce\r\n2. Fix\r\n');
      const body = await read(file);
      expect(body).toBe('# Bug fix\n1. Reproduce\n2. Fix');
    });

    it(`${label}: truncates long bodies and points at the full file`, async () => {
      const file = path.join(tmpDir, 'long.md');
      await fs.writeFile(file, `# Long\n${'x'.repeat(PLAYBOOK_BODY_MAX_CHARS * 2)}`);
      const body = await read(file);
      expect(body.length).toBeLessThan(PLAYBOOK_BODY_MAX_CHARS + 200);
      expect(body).toContain(file);
    });

    it(`${label}: missing or empty file degrades to null`, async () => {
      expect(await read(path.join(tmpDir, 'nope.md'))).toBeNull();
      const empty = path.join(tmpDir, 'empty.md');
      await fs.writeFile(empty, '---\nid: empty\n---\n');
      expect(await read(empty)).toBeNull();
    });
  }
});

// 3.5.9: a Vietnamese question clause closed mid-prompt ("… vậy.", "… không,")
// is an ask, not an order — it used to route small-feature off "thêm"/"cải tiến".
describe('question clauses do not mint build playbooks', async () => {
  const { resolvePlaybookId } = await import('../../src/index/playbookRegistry.js');
  const builtinDir = path.join(process.cwd(), 'template_user', 'playbooks');
  const resolve = (promptText) => resolvePlaybookId({ promptText, projectRoot: '/nonexistent', homeDir: '/nonexistent', builtinDir });

  it('a multi-clause Vietnamese question routes investigation', async () => {
    const r = await resolve('lần này mình học hỏi gì thêm từ pstack vậy. apply có tốt hơn không, cải tiến hơn về hiệu quả công việc thế nào');
    expect(r.playbookId).toBe('investigation');
  });

  it('long unbroken prompt resolves fast (no quadratic scan)', async () => {
    // Warm-up (playbook file reads, regex compile), then the best of 3 trials. A quadratic scan of 100k chars is ~1e10
    // steps (minutes) on every trial; linear resolution is ~20 ms idle but was observed at 319/636/786 ms while four
    // release-gate lanes ran in parallel. 2000 ms still separates the two by orders of magnitude without flaking.
    const LIMIT_MS = 2000;
    await resolve('warm up');
    let ms = Infinity;
    for (let trial = 0; trial < 3 && ms >= LIMIT_MS; trial += 1) {
      const t0 = performance.now();
      await resolve('fix lỗi ' + 'x'.repeat(100000));
      await resolve('fix không' + ' '.repeat(100000) + 'x');
      await resolve('a' + ' '.repeat(100000) + 'b');
      ms = Math.min(ms, performance.now() - t0);
    }
    expect(ms).toBeLessThan(LIMIT_MS);
  });

  it.each([
    ['thêm nút Save vào form login', 'small-feature'],
    ['tạo file config mới cho tôi', 'small-feature'],
    ['fix X rồi, chạy test', 'bug-fix'],
    ['sửa lỗi crash khi lưu file rồi, chạy test', 'bug-fix'],
    ['giúp tôi thêm nút Save vào form', 'small-feature'],
    ['tạo file config, thêm test cho nó', 'small-feature'],
    ['viết thêm test cho parser', 'small-feature'],
  ])('order "%s" keeps %s', async (prompt, expected) => {
    expect((await resolve(prompt)).playbookId).toBe(expected);
  });
});

// "thêm" = more/additional (adverb) is not the order "add".
describe('adverbial "thêm" is not a create order', async () => {
  const { resolvePlaybookId } = await import('../../src/index/playbookRegistry.js');
  const builtinDir = path.join(process.cwd(), 'template_user', 'playbooks');
  it.each([
    'thêm cũng có nghĩa là more, hay additional',
    'ngoại trừ playbook mình có thể tích hợp thêm ý tưởng nào không',
  ])('"%s" mints no build playbook', async (promptText) => {
    const r = await resolvePlaybookId({ promptText, projectRoot: '/nonexistent', homeDir: '/nonexistent', builtinDir });
    expect(['small-feature', 'feature-implementation']).not.toContain(r.playbookId);
  });
});
