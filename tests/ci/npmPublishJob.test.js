import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { publishArgs, refusals, tarSum } from '../../.github/ci/npm-publish.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-publish-job-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const sum = 'a'.repeat(64);
const good = { tag: 'v5.2.87', version: '5.2.87', expected: sum, actual: sum, release: { isDraft: false } };

describe('publishing a released tag from GitHub Actions', () => {
  it('lets the verified package of a published release through and nothing else', () => {
    expect(refusals(good)).toEqual([]);
    for (const [change, says] of [[{ tag: 'v5.2.86' }, /holds version/], [{ expected: '' }, /no sha256/], [{ actual: 'b'.repeat(64) }, /not the verified one/], [{ release: null }, /no GitHub Release/], [{ release: { isDraft: true } }, /draft/]]) {
      const out = refusals({ ...good, ...change }); expect(out).toHaveLength(1); expect(out[0]).toMatch(says);
    }
  });
  it('compares the unpacked archive, so another compression of the same files is the same package', () => {
    const write = (n, text, level) => { const f = path.join(dir, n); fs.writeFileSync(f, zlib.gzipSync(text.repeat(500), { level })); return f; };
    const [a, b, c] = [write('a', 'one file ', 1), write('b', 'one file ', 9), write('c', 'two file ', 9)];
    expect(fs.readFileSync(a).equals(fs.readFileSync(b))).toBe(false); expect(tarSum(a)).toBe(tarSum(b)); expect(tarSum(c)).not.toBe(tarSum(a));
  });
  it('claims provenance only for the commit of the tag, and a dry run stays one', () => {
    const args = (o) => publishArgs({ file: 'x.tgz', tagCommit: 'c1', workflowCommit: 'c1', dryRun: false, ...o });
    expect(args({})).toEqual(['publish', 'x.tgz', '--access', 'public', '--ignore-scripts']);
    expect(args({ workflowCommit: 'c2' })).toContain('--provenance=false'); expect(args({ dryRun: true })).toContain('--dry-run');
  });
  it('only the publish job may ask for an identity, on the owner\'s own dispatch, without a stored secret', () => {
    const text = fs.readFileSync('.github/workflows/registry-consumer.yml', 'utf8'); const flow = YAML.parse(text);
    expect(Object.keys(flow.on)).toEqual(['workflow_dispatch']); expect(flow.permissions).toEqual({ contents: 'read' }); expect(text).not.toMatch(/secrets\./);
    expect(Object.entries(flow.jobs).filter(([, j]) => j.permissions).map(([n]) => n)).toEqual(['publish']);
    expect(flow.jobs.publish.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    expect(flow.jobs.publish.if).toBe("inputs.mode == 'publish' && github.actor == github.repository_owner");
    expect(flow.jobs.publish.steps.at(-1).env.DRY).toContain("inputs.dry && '--dry-run'");
  });
});
