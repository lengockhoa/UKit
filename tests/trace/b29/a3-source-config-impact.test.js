// @test-size medium
// b29 lane A3 — V5-10:120: legitimate custom settings and ownership protections stay effective along
// source, dirty inputs, configuration and dependency impact — as a distinct case from the fusion row:
// real source is parsed and queried, a dirty edit flows through the incremental rebuild, the owner's
// tsconfig path mapping drives alias resolution and with it the import-graph (dependency impact)
// boost, and dropping the mapping drops the boost, and the ownership half: unsafe changedFiles
// hints (absolute / '..' / NUL) are rejected to safe full discovery and a root-escaping symlink
// never pulls external content into the index. 4 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildCodeIndex,
  queryCodeIndex,
  clearIndexArtifactCache,
} from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';

let root;
const write = (rel, content) => {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
};
const paths = (results) => results.map((x) => x.filePath);
const reasonFor = (results, filePath) => results.find((x) => x.filePath === filePath)?.reasons ?? [];

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29a3-impact-')));
  write('src/billing/invoice.js',
    'export function invoiceTotal(items) {\n  return items.reduce((sum, i) => sum + i.price, 0);\n}\n');
  write('src/app/checkout.js',
    'import { invoiceTotal } from "@billing/invoice.js";\n\nexport function checkoutTotal(cart) {\n  return invoiceTotal(cart.items);\n}\n');
});
afterEach(() => {
  clearIndexArtifactCache(root);
  fs.rmSync(root, { recursive: true, force: true });
});

describe('V5-10:120 custom settings along source, dirty inputs, configuration and dependency impact', () => {
  it('[A3-V510120-dirty] a dirty source edit flows through the incremental rebuild and the query sees the new symbol', async () => {
    write('tsconfig.json', JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@billing/*': ['src/billing/*'] } } }));
    await buildCodeIndex({ rootDir: root });
    const before = await queryCodeIndex({ rootDir: root, query: 'invoiceTotal reduce items price', limit: 5 });
    expect(paths(before)).toContain('src/billing/invoice.js');

    // dirty input: the owner edits the source, the incremental rebuild parses exactly that file
    const edited = path.join(root, 'src/billing/invoice.js');
    fs.writeFileSync(edited,
      'export function invoiceTotal(items) {\n  return items.reduce((sum, i) => sum + i.price, 0);\n}\n\nexport function invoiceTax(total, rate) {\n  return Math.round(total * rate);\n}\n');
    const summary = await buildCodeIndex({ rootDir: root, changedFiles: ['src/billing/invoice.js'] });
    expect(summary.mode).toBe('incremental');
    expect(summary.parsedFiles).toContain('src/billing/invoice.js');

    clearIndexArtifactCache(root);
    const after = await queryCodeIndex({ rootDir: root, query: 'invoiceTax total rate round', limit: 5 });
    expect(paths(after)).toContain('src/billing/invoice.js');
  });

  it('[A3-V510120-config] the tsconfig path mapping drives alias resolution and with it the dependency-impact boost', async () => {
    write('tsconfig.json', JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@billing/*': ['src/billing/*'] } } }));
    await buildCodeIndex({ rootDir: root });
    clearIndexArtifactCache(root);
    const mapped = await queryCodeIndex({ rootDir: root, query: 'invoiceTotal reduce items price', limit: 5 });
    // dependency impact: the importer of the matched source is boosted and says why
    expect(paths(mapped)).toContain('src/app/checkout.js');
    expect(reasonFor(mapped, 'src/app/checkout.js').join(' ')).toContain('imports_match:src/billing/invoice.js');

    // the owner's mapping removed: the alias no longer resolves, so the import edge and its boost go
    fs.rmSync(path.join(root, 'tsconfig.json'));
    await buildCodeIndex({ rootDir: root });
    clearIndexArtifactCache(root);
    const unmapped = await queryCodeIndex({ rootDir: root, query: 'invoiceTotal reduce items price', limit: 5 });
    expect(reasonFor(unmapped, 'src/app/checkout.js').join(' ')).not.toContain('imports_match:src/billing/invoice.js');

    // restore the mapping: the dependency-impact boost holds again.
    write('tsconfig.json', JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@billing/*': ['src/billing/*'] } } }));
    await buildCodeIndex({ rootDir: root });
    clearIndexArtifactCache(root);
    const restored = await queryCodeIndex({ rootDir: root, query: 'invoiceTotal reduce items price', limit: 5 });
    expect(reasonFor(restored, 'src/app/checkout.js').join(' ')).toContain('imports_match:src/billing/invoice.js');
  });

  it('[A3-V510120-source] the query answers from real indexed source, not from a fallback scan, when the source exists', async () => {
    await buildCodeIndex({ rootDir: root });
    clearIndexArtifactCache(root);
    const results = await queryCodeIndex({ rootDir: root, query: 'invoiceTotal reduce items price', limit: 5 });
    expect(results.length).toBeGreaterThan(0);
    expect(paths(results)[0]).toBe('src/billing/invoice.js');
    expect(results[0].score).toBeGreaterThan(0);
  });

  it('[A3-V510120-ownership] unsafe changedFiles hints are rejected to the safe-discovery fallback and a root-escaping symlink never pulls external content into the index', async () => {
    // a real file OUTSIDE the project root, reachable only through an unsafe hint or symlink
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29a3-outside-')));
    try {
      fs.mkdirSync(path.join(outside, 'secrets'), { recursive: true });
      fs.writeFileSync(path.join(outside, 'secrets', 'vault.js'),
        'export const OUTSIDESecretVaultToken9817 = "external-only-content";\n');

      await buildCodeIndex({ rootDir: root });

      // ownership protection 1: hint forms that cannot describe a contained project-relative
      // path (absolute, '..' segment, NUL byte) reject the whole hint set — the product falls
      // back to its own safe full discovery instead of trusting the caller's paths
      for (const [label, unsafeHint] of [
        ['absolute', path.join(root, 'src/billing/invoice.js')],
        ['dotdot', 'src/billing/../../secrets/vault.js'],
        ['nul', 'src/billing/invoi\0ce.js'],
      ]) {
        const summary = await buildCodeIndex({ rootDir: root, changedFiles: [unsafeHint] });
        expect(summary.mode, `${label} hint must not take the incremental path`).toBe('full');
        expect(summary.incrementalFallbackReason, `${label} hint must name the rejection`).toBe('unsafe-changed-file-hints');
      }

      // ownership protection 2: a lexically-safe hint whose realpath resolves OUTSIDE the root
      // is refused by the realpath-inside-root gate (fs.stat/readFile follow symlinks) — the
      // refresh falls back to full discovery, and discovery itself excludes the escaping link
      fs.symlinkSync(path.join(outside, 'secrets', 'vault.js'), path.join(root, 'src', 'escape.js'), 'file');
      const clean = await buildCodeIndex({ rootDir: root });
      expect(clean.mode).toBe('full');
      expect(clean.parsedFiles).not.toContain('src/escape.js');
      const hinted = await buildCodeIndex({ rootDir: root, changedFiles: ['src/escape.js'] });
      expect(hinted.mode, 'escaping symlink hint must not take the incremental path').toBe('full');
      expect(hinted.incrementalFallbackReason).toBe('changed-hints-unresolvable');

      // neither the hinted link nor its external content ever entered the index
      clearIndexArtifactCache(root);
      const leak = await queryCodeIndex({ rootDir: root, query: 'OUTSIDESecretVaultToken9817 external-only-content', limit: 5 });
      expect(paths(leak)).not.toContain('src/escape.js');
      expect(leak.every((r) => !String(r.filePath ?? '').includes('escape'))).toBe(true);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});
