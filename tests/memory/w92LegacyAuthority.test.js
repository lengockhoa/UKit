// @test-size medium
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { makeSandbox } from './w92Harness.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';

let sb;
afterEach(() => { sb?.cleanup(); sb = null; });
async function fixture() {
  sb = makeSandbox('w92-legacy-');
  const root = sb.project('a');
  const memory = path.join(root, '.ukit/storage/memory');
  fs.mkdirSync(path.join(memory, 'projects'), { recursive: true });
  fs.writeFileSync(path.join(memory, 'projects/app.json'), JSON.stringify({ id: 'app', conventions: ['walrus invoices use rounding'], decisions: [{ what: 'walrus export uses quokka queue', why: 'ordering' }], updatedAt: 1 }));
  await resolveProjectIdentity(root, { homeDir: sb.home });
  return { root, memory };
}

// V5-17 #381
it('migrated legacy convention reaches both search and compact context', async () => {
  const { root } = await fixture();
  expect(await sb.cli(root, ['search', 'walrus', 'invoices'])).toContain('walrus invoices use rounding');
  expect(sb.precompact(root, 'walrus invoices rounding').previous).toContain('walrus invoices use rounding');
});

// V5-17 #491
it('forget after migration prevents the legacy source from resurrecting the decision in compact context', async () => {
  const { root } = await fixture();
  const out = await sb.cli(root, ['search', 'walrus', 'quokka']);
  const id = out.match(/v1-[a-f0-9]+/)[0];
  expect(sb.precompact(root, 'walrus export quokka').previous).toContain('quokka queue');
  await sb.cli(root, ['forget', id]);
  expect(await sb.cli(root, ['search', 'walrus', 'quokka'])).not.toContain('quokka queue');
  expect(sb.precompact(root, 'walrus export quokka').previous).not.toContain('quokka queue');
  expect(sb.precompact(root, 'walrus invoices rounding').previous).toContain('walrus invoices use rounding');
});

// V5-17 #118
it('corrupt or unsupported v2 store never falls back to legacy source content', async () => {
  const { root, memory } = await fixture();
  await sb.cli(root, ['search', 'walrus', 'quokka']);
  const store = path.join(memory, 'v2', 'records.json');
  const original = fs.readFileSync(store, 'utf8');
  for (const replacement of ['{bad', JSON.stringify({ schemaVersion: 999, records: JSON.parse(original).records })]) {
    fs.writeFileSync(store, replacement);
    expect(sb.precompact(root, 'walrus export quokka').previous).toBe('');
  }
  fs.writeFileSync(store, original);
  expect(sb.precompact(root, 'walrus export quokka').previous).toContain('quokka queue');
});
