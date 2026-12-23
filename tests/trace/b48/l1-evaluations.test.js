// UVE:056, UVE:623, UVE:624 — the evaluation of nextest, Pants, Bazel and DICE: complete, with reasons, and each statement about UKit tied to a test and to the shipped manifests.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ADAPTERS, adapterManifest } from '../../../template_project/.claude/ukit/index/test-batches-adapters.mjs';
import { isolationPolicy } from '../../../template_project/.claude/ukit/index/test-batches.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const doc = fs.readFileSync(path.join(ROOT, 'docs/release/uve-isolation.md'), 'utf8');
const section = doc.slice(doc.indexOf('## Designs of other systems')).split('\n## ')[0];
const rows = section.split('\n').filter((l) => /^\| (?!Design|-)/.test(l) && !l.startsWith('|---')).map((l) => { const [design, principle, inUve, why, heldBy] = l.slice(1, -1).split('|').map((c) => c.trim()); return { design, principle, inUve, why, heldBy }; });
const of = (design) => rows.filter((r) => r.design === design);
const holds = (list) => { for (const r of list) {
  expect(r.inUve, r.principle).toMatch(/^(taken|partly|not taken)/); expect(r.why.length, r.principle).toBeGreaterThan(20);
  const [name, title] = r.heldBy.split('#'); const file = fs.readFileSync(path.join(import.meta.dirname, `${name}.test.js`), 'utf8');
  expect(file.includes(`('${title}`), `${r.heldBy} is a test`).toBe(true);
} };

describe('techniques of other build and test systems', () => {
  it('UVE:056 four systems were weighed principle by principle: some taken, some not, and none of them is a dependency', () => {
    expect([...new Set(rows.map((r) => r.design))]).toEqual(['nextest', 'Pants', 'Bazel', 'Buck2 DICE']); holds(rows);
    const kinds = rows.map((r) => r.inUve.match(/^(taken|partly|not taken)/)[0]); for (const k of ['taken', 'partly', 'not taken']) expect(kinds.filter((x) => x === k).length, k).toBeGreaterThan(2);
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const used = [JSON.stringify([pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies]), ...fs.readdirSync(path.join(ROOT, 'native/crates')).map((c) => path.join(ROOT, 'native/crates', c, 'Cargo.toml')).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8'))].join('\n');
    expect(used).not.toMatch(/nextest|pantsbuild|bazel|\bdice\b|\bsalsa\b/i);
  });
  it('UVE:623 nextest: own process, crash and timeout, listing and shared limits are judged, and the manifests say the same', () => {
    expect(of('nextest')).toHaveLength(4); holds(of('nextest')); expect(section).toContain('nexte.st');
    expect(adapterManifest('cargo').isolation.reason).toContain('nextest-style process-per-test is not used');
    for (const n of Object.keys(ADAPTERS)) { expect(adapterManifest(n).isolation.default, n).toBe('process-per-batch'); expect(isolationPolicy(n).mode, n).toBe('fresh-process-batch'); }
    expect(doc).toMatch(/cargo-nextest [\d.]+: not adopted/);
  });
  it('UVE:624 Pants: file as unit, compatibility tag, unknown compatibility and the batch as cache entry are judged for pytest', () => {
    expect(of('Pants')).toHaveLength(4); holds(of('Pants')); expect(section).toContain('pantsbuild.org');
    expect(adapterManifest('pytest').isolation).toMatchObject({ fileIsolation: 'none', reuseSafe: false }); // the case the tag exists for
    expect(isolationPolicy('no-such-runner').mode).toBe('fresh-process-batch');
  });
});
