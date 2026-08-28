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

  // The omp adapter shipped in 2.2.1, and cases 3 and 6 below were written that day against
  // "the top CHANGELOG entry" — true then, and false the moment any later version is released.
  // 2.2.2 displaced it on 2026-08-22 and both cases broke without anything being wrong. They are
  // re-anchored to the entry that actually made the claims, found by version rather than by
  // position, so the protection survives every future release instead of expiring at the next one.
  const OMP_RELEASE = '2.2.1';

  const changelogEntries = () => {
    const changelog = read('CHANGELOG.md');
    const headings = [...changelog.matchAll(/^## (\d+\.\d+\.\d+) - /gm)];
    return headings.map((h, i) => ({
      version: h[1],
      text: changelog.slice(h.index, headings[i + 1]?.index ?? changelog.length),
    }));
  };

  const ompReleaseEntry = () => {
    const entries = changelogEntries();
    const found = entries.find((e) => e.version === OMP_RELEASE);
    expect(found, `CHANGELOG should still carry the ${OMP_RELEASE} omp-adapter entry`).toBeTruthy();
    return found.text;
  };

  // case 3
  it('the omp release entry describes both halves, and nothing older leads the file', () => {
    const entries = changelogEntries();
    expect(entries.length).toBeGreaterThan(1);

    const rank = (v) => {
      const [major, minor, patch] = v.split('.').map(Number);
      return major * 10_000 + minor * 100 + patch;
    };

    // The file still leads with the newest release, and it is at least the omp one.
    expect(rank(entries[0].version)).toBeGreaterThanOrEqual(rank(OMP_RELEASE));

    const entry = ompReleaseEntry();
    for (const token of ['omp', 'modelRoles', 'ukit-bridge', 'Antigravity', 'uninstall']) {
      expect(entry, `the ${OMP_RELEASE} CHANGELOG entry should mention ${token}`).toContain(token);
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

    // CHANGELOG is different: the entry for the release that removed Antigravity must say so,
    // and every entry below it is frozen history that legitimately still names it.
    expect(ompReleaseEntry()).toMatch(/antigravity/i);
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

    // Squashed, rewritten, or shallow-cloned history — nothing to compare against. Note this
    // makes the case pass vacuously rather than fail: a `git fetch --depth=1` CI job would
    // silently disable this net. Acceptable while the check runs locally on a full clone.
    if (!base) return;

    // --diff-filter=MDR: "untouched" means nothing here was rewritten, deleted or renamed.
    // Additions are not tampering — docs/plans/ is exactly where later cycles write their own
    // plan docs, so counting them made this case fail permanently on the first one (2.2.8's
    // signature-outline plan) rather than catching anything.
    const changed = execFileSync('git', ['diff', '--name-only', '--diff-filter=MDR', `${base}^`, '--', ...frozen], {
      cwd: root,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean);

    expect(changed).toEqual([]);
  });
});

// PLAN.md §4 last row / §6: a file-SET assertion, deliberately not an occurrence count.
// D5 retains the Antigravity legacy-cleanup path, so several source files must keep a live
// `antigravity` reference. Counting mentions would assert a number no correct implementation
// can hit, and the easy way to make such a test green is to delete the retention D5 requires
// — the opposite of the intent. This pins WHICH files may mention it, not how many times.
describe('Antigravity removal is complete where it must be, retained where D5 says it must be', () => {
  // Each entry is a retention site with a reason. Adding one is a deliberate act; the plan
  // says to update this list and explain, never to delete a retention site to go green.
  const ALLOWED = {
    'src/cli/adapters.js': 'the --tools=antigravity rejection message',
    'src/core/applyPlan.js': 'TCC protection for a stale .antigravity/ directory',
    'src/core/ensureGitignore.js': 'keeps leftovers ignored',
    'src/core/runInstallPipeline.js':
      'AUTO_PRUNE_OBSOLETE_PREFIXES — prunes stale links on re-install',
    'src/core/runtimeConfig.js': 'legacy agent key stays valid for old configs',
    'src/core/status.js': 'legacy detection',
    'src/core/uninstall.js': 'uninstall still cleans a legacy install',
    'src/index/routeCatalog.js': 'routing still scores the legacy path',
    'templates/.claude/ukit/index/route-catalog.mjs': 'byte-identical mirror of the file above',
    'templates/.claude/ukit/index/route-task.mjs':
      '--adapter antigravity stays accepted for legacy invocations',
    'templates/.gitignore': 'keeps leftovers ignored in user projects',
  };

  // Walked here rather than shelled out to grep on purpose. A ripgrep-backed `grep` skips
  // dot-directories by default, which hides templates/.claude/ and templates/.codex/ —
  // exactly where the stale "Antigravity when installed" copy was still shipping to users.
  function grepFilesContaining(term, dirs) {
    const out = [];
    const visit = (dir) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          visit(full);
          continue;
        }
        let content;
        try {
          content = fs.readFileSync(full, 'utf8');
        } catch {
          continue; // binary or unreadable — grep -I would skip it too
        }
        if (content.toLowerCase().includes(term)) {
          out.push(path.relative(root, full).replace(/\\/g, '/'));
        }
      }
    };
    for (const dir of dirs) visit(abs(dir));
    return out.sort();
  }

  it('only the allowlisted legacy-retention files still mention antigravity', () => {
    const found = grepFilesContaining('antigravity', ['src', 'manifests', 'templates']);
    expect(found).toEqual(Object.keys(ALLOWED).sort());
  });

  it('the adapter surface itself is gone', () => {
    // Asserted positively and separately: these must have ZERO matches, and a file-set
    // equality check alone would not say which absence broke if the list ever grew.
    for (const file of [
      'manifests/platform.full.yaml',
      'src/cli/index.js',
      'src/manifest/selectItems.js',
      'templates/docs/PROJECT.md',
    ]) {
      expect(read(file).toLowerCase(), `${file} should not mention antigravity`).not.toContain(
        'antigravity',
      );
    }

    expect(fs.existsSync(abs('templates/.antigravity'))).toBe(false);
    expect(fs.existsSync(abs('templates/adapter-presets/antigravity'))).toBe(false);
  });
});
