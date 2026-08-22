import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const read = (p) => fs.readFileSync(abs(p), 'utf8');

// The user-facing docs that advertise which tools UKit supports. Historical records
// (CHANGELOG entries below the top one, docs/plans, docs/research, AI_HANDOFF/archive)
// are deliberately absent — they describe what shipped at the time and are frozen.
const USER_DOCS = ['README.md', 'QUICK_START.md', 'docs/PROJECT.md', 'templates/docs/PROJECT.md'];

describe('omp docs + package metadata', () => {
  // case 1
  it('user docs advertise omp', () => {
    for (const doc of USER_DOCS) {
      expect(read(doc), `${doc} should mention omp`).toMatch(/\bomp\b/);
    }

    const readme = read('README.md');
    expect(readme).toContain('.omp/config.yml');
    expect(readme).toContain('ukit-bridge.js');
  });

  // case 2
  it('package metadata names omp, not antigravity', () => {
    const pkg = JSON.parse(read('package.json'));

    expect(pkg.keywords).toContain('omp');
    expect(pkg.keywords).toContain('oh-my-pi');
    expect(pkg.keywords).not.toContain('antigravity');

    expect(pkg.description).toContain('omp');
    expect(pkg.description).not.toMatch(/antigravity/i);
  });

  // case 3
  it('CHANGELOG has a new top entry describing both halves', () => {
    const changelog = read('CHANGELOG.md');
    const headings = [...changelog.matchAll(/^## (\d+\.\d+\.\d+) - /gm)];

    expect(headings.length).toBeGreaterThan(1);

    const [major, minor, patch] = headings[0][1].split('.').map(Number);
    // Newer than the 2.1.5 this cycle branched from.
    expect(major * 10_000 + minor * 100 + patch).toBeGreaterThan(2 * 10_000 + 1 * 100 + 5);

    const entry = changelog.slice(headings[0].index, headings[1].index);
    for (const token of ['omp', 'modelRoles', 'ukit-bridge', 'Antigravity', 'uninstall']) {
      expect(entry, `top CHANGELOG entry should mention ${token}`).toContain(token);
    }
  });

  // case 5 — the template is what lands in a user's project; a divergence here ships
  // one story to this repo and a different one to everyone else.
  it('PROJECT.md and its template agree on the adapter list', () => {
    const line = (doc) => {
      const found = read(doc).split('\n').find((l) => l.startsWith('- Shared adapters:'));
      expect(found, `${doc} should have a "Shared adapters:" line`).toBeTruthy();
      return found;
    };

    expect(line('docs/PROJECT.md')).toBe(line('templates/docs/PROJECT.md'));
  });

  // case 6
  it('no user-facing doc still offers Antigravity as installable', () => {
    for (const doc of USER_DOCS) {
      expect(read(doc), `${doc} should not mention Antigravity`).not.toMatch(/antigravity/i);
    }

    // CHANGELOG is different: the new top entry must say Antigravity was removed, and
    // every entry below it is frozen history that legitimately still names it.
    const changelog = read('CHANGELOG.md');
    const secondHeadingIdx = [...changelog.matchAll(/^## \d+\.\d+\.\d+ - /gm)][1].index;
    const topEntry = changelog.slice(0, secondHeadingIdx);
    expect(topEntry).toMatch(/antigravity/i);
  });

  // case 7 — every other adapter row advertises a skills symlink, so writing the omp
  // row the same way is the natural mistake. omp has none by design.
  it('docs do not promise symlinks the adapter never creates', () => {
    const readme = read('README.md');

    expect(readme).not.toContain('.omp/skills');
    expect(readme).not.toContain('.omp/commands');

    const ompRow = readme.split('\n').find((l) => l.startsWith('| omp (Oh My Pi)'));
    expect(ompRow, 'README should have an omp row in the Tool Support table').toBeTruthy();
    expect(ompRow).toContain('.claude/skills/');
    expect(ompRow).toContain('no symlink');
  });

  // case 4 — expressed here rather than left to the reviewer's eye. Comparing against
  // the cycle's base commit is what makes "frozen" checkable at all.
  it('historical records are untouched by this cycle', () => {
    const frozen = [
      'docs/AI_HANDOFF/archive',
      'docs/plans',
      'docs/_baseline',
      'docs/UKIT_CODEV_PRINCIPLES.md',
    ];

    // The cycle branched from the plan commit; anything before it is not ours to judge.
    const base = execFileSync('git', ['log', '--format=%H', '--grep=^handoff: plan', '-1'], {
      cwd: root,
      encoding: 'utf8',
    }).trim();

    if (!base) return; // Squashed or rewritten history — nothing to compare against.

    const changed = execFileSync('git', ['diff', '--name-only', `${base}^`, '--', ...frozen], {
      cwd: root,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean);

    expect(changed).toEqual([]);
  });
});
