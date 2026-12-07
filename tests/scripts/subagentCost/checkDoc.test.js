import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';

const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const script = path.join(REPO_ROOT_DIR, 'scripts/audit/subagent-cost/check-doc.mjs');
const keys = ['subShare', 'subUncachedShare', 'contextAmplification', 'duplicateContextRatio', 'avgCallsPerTask'];
const headings = Array.from({ length: 17 }, (_, i) => `## ${i + 1}. Section ${i + 1}`).join('\n');
const values = { subShare: 0.6, subUncachedShare: 0.7, contextAmplification: 1.2, duplicateContextRatio: 0.3, avgCallsPerTask: 2 };
const docFor = (headline = values, headingText = headings) => `${headingText}\n\n${Array.from({ length: 16 }, (_, i) => `Q${i + 1}`).join(' ')}\n\n<!-- HEADLINE ${JSON.stringify(headline)} -->\n`;

let dir;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

async function setup(docText, reportValues = values) {
  dir = await mkdtemp(path.join(os.tmpdir(), 'check-doc-'));
  const doc = path.join(dir, 'audit.md');
  const report = path.join(dir, 'report.json');
  await writeFile(doc, docText);
  await writeFile(report, JSON.stringify({ headline: reportValues }));
  return { doc, report };
}

function run(doc, report) {
  return spawnSync(process.execPath, [script, '--doc', doc, '--report', report], { encoding: 'utf8' });
}

describe('check-doc CLI', () => {
  it('accepts a matching headline, all required headings, and Q1..Q16', async () => {
    const paths = await setup(docFor());
    const result = run(paths.doc, paths.report);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('match');
  });

  it('rejects a headline mismatch beyond tolerance and names the key', async () => {
    const report = { ...values, subShare: values.subShare + 0.01 };
    const paths = await setup(docFor(), report);
    const result = run(paths.doc, paths.report);
    expect(result.status).toBe(1);
    expect(`${result.stdout}\n${result.stderr}`).toContain('subShare');
  });

  it('returns 2 for a missing marker or nonexistent input file', async () => {
    const paths = await setup(headings);
    expect(run(paths.doc, paths.report).status).toBe(2);
    expect(run(path.join(dir, 'missing.md'), paths.report).status).toBe(2);
  });

  it('accepts null headline values and reports a missing required heading', async () => {
    const nulls = Object.fromEntries(keys.map((key) => [key, null]));
    const paths = await setup(docFor(nulls), nulls);
    expect(run(paths.doc, paths.report).status).toBe(0);

    const withoutSectionNine = headings.replace('## 9. Section 9\n', '');
    await writeFile(paths.doc, docFor(nulls, withoutSectionNine));
    const result = run(paths.doc, paths.report);
    expect(result.status).toBe(1);
    expect(`${result.stdout}\n${result.stderr}`).toContain('## 9.');
  });

  it('fails loudly (exit 2) when run through a symlink with a missing doc', async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'check-doc-link-'));
    const link = path.join(dir, 'check-doc-link.mjs');
    await symlink(script, link);
    const result = spawnSync(process.execPath, [link, '--doc', path.join(dir, 'missing.md'), '--report', path.join(dir, 'missing.json')], { encoding: 'utf8' });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('check-doc:');
  });
});
