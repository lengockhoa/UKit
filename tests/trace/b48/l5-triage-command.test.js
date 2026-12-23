// The test command that bug triage suggests names a test of the project, never a sample project, a mock or a helper that only lies
// in the test tree. Seen on UKit itself: "saved preference …" led to `yarn test tests/fixtures/…/repo/src/text.js`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildCodeIndex, triageBug } from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l5-triage-'))); let n = 0;
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
async function suggested(tests) {
  const root = path.join(base, `p${n += 1}`);
  const files = { 'package.json': '{"name":"web","version":"1.0.0","scripts":{"test":"vitest"}}\n', 'src/invoiceText.js': 'export function invoiceText(v) { return String(v).trim(); }\n', ...Object.fromEntries(tests.map((f) => [f, 'export const invoiceText = 1;\n'])) };
  for (const [rel, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), body); }
  await buildCodeIndex({ rootDir: root });
  return (await triageBug({ rootDir: root, signature: 'invoiceText returns the wrong text' })).recommendedTestCommand.split(' ').at(-1);
}

describe('the test command of bug triage', () => {
  it('V5-13:030 names the real test although a sample project, a mock or a helper has the closer name', async () => {
    const real = 'tests/invoiceText.output.test.js';
    for (const other of ['tests/fixtures/shop/src/invoiceText.js', 'tests/__mocks__/invoiceText.js', 'tests/helpers/invoiceText.js', 'tests/support/invoiceText.js']) expect(await suggested([other, real]), other).toBe(real);
  }, 60_000);

  it('V5-13:030 suggests no file when only such files exist, and still names tests without a .test suffix or in a support directory', async () => {
    expect(await suggested(['tests/fixtures/shop/src/invoiceText.js'])).toBe('<target-test-file>');
    expect(await suggested(['test/invoiceText.js'])).toBe('test/invoiceText.js');
    expect(await suggested(['tests/support/invoiceText.test.js'])).toBe('tests/support/invoiceText.test.js');
  }, 60_000);
});
