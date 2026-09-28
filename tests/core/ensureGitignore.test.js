import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ensureGitignore, removeGitignoreBlock } from '../../src/core/ensureGitignore.js';

const UKIT_ENTRIES = [
  '/.cache/',
  '/.antigravity/',
  '/.claude/',
  '/.codex/',
  '/.omp/',
  '/.ukit/',
  '/opencode.json',
  '/AGENTS.md',
  '/CLAUDE.md',
  '.claude/ukit/.ukit/',
  '.claude/ukit/permission-usage.json',
  '.claude/ukit/permission-audit.log',
  '.codex/settings.local.json',
];

/** Split on either line ending so assertions are eol-agnostic. */
function splitLines(content) {
  return content.split(/\r\n|\n/);
}

/** Count EXACT marker lines (not substring matches). */
function markerCounts(content) {
  const lines = splitLines(content);
  return {
    start: lines.filter((l) => l === '# UKit generated (do not edit)').length,
    end: lines.filter((l) => l === '# /UKit').length,
  };
}

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-gitignore-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function readGitignore() {
  return fs.readFile(path.join(tmpDir, '.gitignore'), 'utf8');
}

describe('ensureGitignore', () => {
  // Regression (C13): the block's dir entries used to be written UNANCHORED
  // (`.claude/`), which also ignores SAME-NAMED dirs at ANY depth — hiding
  // template_project/.claude and template_project/.omp from git (the C12 trap, re-proven
  // live when `ukit install` re-added the unanchored block after the manual
  // C12 anchoring). The writer must emit root-anchored forms.
  const UNANCHORED_DIR_ENTRIES = [
    '.cache/',
    '.antigravity/',
    '.claude/',
    '.codex/',
    '.omp/',
    '.ukit/',
    'opencode.json',
    'AGENTS.md',
    'CLAUDE.md',
  ];

  function hasUnanchoredDirEntry(content) {
    return splitLines(content).some((line) => UNANCHORED_DIR_ENTRIES.includes(line));
  }

  it('writes root-anchored entries so subdirectory dirs (template_project/.claude) stay trackable', async () => {
    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(true);

    const content = await readGitignore();
    expect(content).toContain('/.cache/');
    expect(content).toContain('/.antigravity/');
    expect(content).toContain('/.claude/');
    expect(content).toContain('/.codex/');
    expect(content).toContain('/.omp/');
    expect(content).toContain('/.ukit/');
    expect(content).toContain('/opencode.json');
    expect(content).toContain('/AGENTS.md');
    expect(content).toContain('/CLAUDE.md');
    expect(hasUnanchoredDirEntry(content)).toBe(false);
  });

  it('upgrades a legacy unanchored UKit block in place (converges, no duplicate append)', async () => {
    const legacy = [
      'node_modules/',
      '# UKit generated (do not edit)',
      '.cache/',
      '.antigravity/',
      '.claude/',
      '.codex/',
      '.omp/',
      '.ukit/',
      'opencode.json',
      'AGENTS.md',
      'CLAUDE.md',
      '.claude/ukit/.ukit/',
      '.claude/ukit/permission-usage.json',
      '.claude/ukit/permission-audit.log',
      '.codex/settings.local.json',
      '# /UKit',
      '',
    ].join('\n');
    await fs.writeFile(path.join(tmpDir, '.gitignore'), legacy);

    await ensureGitignore(tmpDir);
    const content = await readGitignore();

    expect(hasUnanchoredDirEntry(content)).toBe(false);
    expect(content).toContain('/.claude/');
    // Convergence: a second run must be a no-op (markerCounts stays 1/1).
    const secondChanged = await ensureGitignore(tmpDir);
    expect(secondChanged).toBe(false);
    const counts = markerCounts(await readGitignore());
    expect(counts).toEqual({ start: 1, end: 1 });
  });

  it('creates .gitignore with UKit block when none exists', async () => {
    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(true);

    const content = await readGitignore();
    expect(content).toContain('# UKit generated (do not edit)');
    expect(content).toContain('.cache/');
    expect(content).toContain('.antigravity/');
    expect(content).toContain('.claude/');
    expect(content).toContain('.codex/');
    expect(content).toContain('.ukit/');
    expect(content).toContain('opencode.json');
    expect(content).toContain('AGENTS.md');
    expect(content).toContain('CLAUDE.md');
    expect(content).toContain('.claude/ukit/.ukit/');
    expect(content).toContain('.claude/ukit/permission-usage.json');
    expect(content).toContain('.claude/ukit/permission-audit.log');
    expect(content).toContain('.codex/settings.local.json');
    expect(content).toContain('# /UKit');
  });

  it('appends UKit block to existing .gitignore without one', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# User entries\nnode_modules/\n',
    );

    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(true);

    const content = await readGitignore();
    expect(content).toContain('node_modules/');
    expect(content).toContain('# UKit generated (do not edit)');
  });

  it('preserves existing user content above UKit block', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# My project\ndist/\n.env\n',
    );

    await ensureGitignore(tmpDir);
    const content = await readGitignore();

    expect(content).toContain('dist/');
    expect(content).toContain('.env');
    expect(content).toContain('# UKit generated (do not edit)');
  });

  it('is idempotent — second call returns false and does not duplicate block', async () => {
    await ensureGitignore(tmpDir);
    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(false);

    const content = await readGitignore();
    const count = (content.match(/# UKit generated/g) ?? []).length;
    expect(count).toBe(1);
  });

  it('returns false when .gitignore already contains the UKit entries inline (no marker)', async () => {
    // Pre-seeded with template gitignore entries (no marker block) — anchored
    // forms, matching the writer contract since the C13 root-anchor fix.
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# UKit entries\n/.cache/\n/.antigravity/\n/.claude/\n/.codex/\n/.omp/\n/.ukit/\n/opencode.json\n/AGENTS.md\n/CLAUDE.md\n.claude/ukit/.ukit/\n.claude/ukit/permission-usage.json\n.claude/ukit/permission-audit.log\n.codex/settings.local.json\n',
    );

    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(false);
  });

  it('adds block when required entries only appear as similar paths', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      ['.claude-backup/', 'docs/STATUS.md.bak', 'docs/TASKS.md.bak', '.claude/ukit/.ukit-backup/', ''].join('\n'),
    );

    const changed = await ensureGitignore(tmpDir);

    expect(changed).toBe(true);
    const content = await readGitignore();
    expect(content).toContain('.claude/');
    expect(content).toContain('.claude/ukit/.ukit/');
  });


  it('P1: adds block when entry only appears in a comment (false-negative fix)', async () => {
    // The entry appears only as part of a comment — should NOT be treated as active
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# placeholder .claude/ukit/.ukit/\nnode_modules/\n',
    );

    const changed = await ensureGitignore(tmpDir);

    // Must detect the entry is not active and add the UKit block
    expect(changed).toBe(true);
    const content = await readGitignore();
    expect(content).toContain('# UKit generated (do not edit)');
    expect(content).toContain('.cache/');
    expect(content).toContain('.antigravity/');
    expect(content).toContain('.claude/');
    expect(content).toContain('.codex/');
    expect(content).toContain('.ukit/');
    expect(content).toContain('opencode.json');
    expect(content).toContain('AGENTS.md');
    expect(content).toContain('CLAUDE.md');
    expect(content).toContain('.claude/ukit/.ukit/');
    expect(content).toContain('.claude/ukit/permission-usage.json');
    expect(content).toContain('.claude/ukit/permission-audit.log');
    expect(content).toContain('.codex/settings.local.json');
  });

  it('replaces existing UKit block when entries have changed', async () => {
    // Write a stale UKit block with a different/extra entry
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# UKit generated (do not edit)\nold-entry/\n# /UKit\n',
    );

    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(true);

    const content = await readGitignore();
    expect(content).not.toContain('old-entry/');
    expect(content).toContain('.cache/');
    expect(content).toContain('.antigravity/');
    expect(content).toContain('.claude/');
    expect(content).toContain('.codex/');
    expect(content).toContain('.ukit/');
    expect(content).toContain('opencode.json');
    expect(content).toContain('AGENTS.md');
    expect(content).toContain('CLAUDE.md');
    expect(content).toContain('.claude/ukit/.ukit/');
    expect(content).toContain('.claude/ukit/permission-usage.json');
    expect(content).toContain('.claude/ukit/permission-audit.log');
    expect(content).toContain('.codex/settings.local.json');
    // Only one marker block
    const count = (content.match(/# UKit generated/g) ?? []).length;
    expect(count).toBe(1);
  });

  it('does not alter user content outside the UKit block on update', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# My rules\ndist/\n# UKit generated (do not edit)\nold-entry/\n# /UKit\n# More rules\nlogs/\n',
    );

    await ensureGitignore(tmpDir);
    const content = await readGitignore();

    expect(content).toContain('dist/');
    expect(content).toContain('logs/');
    expect(content).not.toContain('old-entry/');
  });
});

describe('ensureGitignore — damaged block repair', () => {
  it('repairs a block with a start marker but no end marker', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      'node_modules/\n# UKit generated (do not edit)\n.cache/\n',
    );

    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(true);

    const content = await readGitignore();
    const startCount = (content.match(/# UKit generated \(do not edit\)/g) ?? []).length;
    const endCount = (content.match(/# \/UKit/g) ?? []).length;
    expect(startCount).toBe(1);
    expect(endCount).toBe(1);
    expect(content).toContain('.cache/');
    expect(content).toContain('.antigravity/');
    expect(content).toContain('.claude/');
    expect(content).toContain('.codex/');
    expect(content).toContain('.ukit/');
    expect(content).toContain('opencode.json');
    expect(content).toContain('AGENTS.md');
    expect(content).toContain('CLAUDE.md');
    expect(content).toContain('.claude/ukit/.ukit/');
    expect(content).toContain('.claude/ukit/permission-usage.json');
    expect(content).toContain('.claude/ukit/permission-audit.log');
    expect(content).toContain('.codex/settings.local.json');
  });

  it('is idempotent after a repair', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      'node_modules/\n# UKit generated (do not edit)\n.cache/\n',
    );

    await ensureGitignore(tmpDir);
    const afterFirst = await readGitignore();

    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(false);

    const afterSecond = await readGitignore();
    expect(afterSecond).toBe(afterFirst);
    const startCount = (afterSecond.match(/# UKit generated \(do not edit\)/g) ?? []).length;
    const endCount = (afterSecond.match(/# \/UKit/g) ?? []).length;
    expect(startCount).toBe(1);
    expect(endCount).toBe(1);
  });

  it('preserves user lines that precede the damaged marker', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      'node_modules/\nmy-secret/\n# UKit generated (do not edit)\n.cache/',
    );

    await ensureGitignore(tmpDir);
    const content = await readGitignore();
    const lines = content.split('\n');
    const nodeModulesIdx = lines.indexOf('node_modules/');
    const mySecretIdx = lines.indexOf('my-secret/');
    expect(nodeModulesIdx).toBeGreaterThanOrEqual(0);
    expect(mySecretIdx).toBeGreaterThan(nodeModulesIdx);
  });

  it('repairs an orphan end marker that appears after the damaged block', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      'a/\n# UKit generated (do not edit)\n.cache/\nstray\n# /UKit\n# /UKit\n',
    );

    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(true);

    const content = await readGitignore();
    const endCount = (content.match(/# \/UKit/g) ?? []).length;
    expect(endCount).toBe(1);
    expect(content).not.toContain('stray');
    expect(content).toContain('a/');
  });

  it('still replaces a well-formed stale block in place', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      'before/\n# UKit generated (do not edit)\nOLD-ENTRY\n# /UKit\nafter/\n',
    );

    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(true);

    const content = await readGitignore();
    expect(content).not.toContain('OLD-ENTRY');
    const lines = content.split('\n');
    const beforeIdx = lines.indexOf('before/');
    const afterIdx = lines.indexOf('after/');
    const markerIdx = lines.indexOf('# UKit generated (do not edit)');
    expect(beforeIdx).toBeLessThan(markerIdx);
    expect(markerIdx).toBeLessThan(afterIdx);
  });

  it('still returns false when the block is already current', async () => {
    await ensureGitignore(tmpDir);
    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(false);
  });

  describe('reviewer regressions — round 2 fixes', () => {
    it('does not silently drop the last line when the marker only appears as a substring of a longer line', async () => {
      // "# UKit generated (do not edit) v2" contains MARKER_START as a substring
      // but is NOT an exact-line match — must be treated as ordinary user content,
      // not as a damaged block whose excision boundary swallows the next line.
      await fs.writeFile(
        path.join(tmpDir, '.gitignore'),
        '# UKit generated (do not edit) v2\nsecrets.env',
      );

      await ensureGitignore(tmpDir);
      const content = await readGitignore();

      expect(content).toContain('secrets.env');
      expect(content).toContain('# UKit generated (do not edit) v2');
    });

    it('preserves user lines between two separate well-formed UKit blocks', async () => {
      const content = [
        'node_modules/',
        '# UKit generated (do not edit)', 'blockA-entry', '# /UKit',
        'dist/', 'build/', 'my-secret/',
        '# UKit generated (do not edit)', 'blockB-entry', '# /UKit',
        '',
      ].join('\n');
      await fs.writeFile(path.join(tmpDir, '.gitignore'), content);

      const changed = await ensureGitignore(tmpDir);
      expect(changed).toBe(true);

      const out = await readGitignore();
      expect(out).toContain('dist/');
      expect(out).toContain('build/');
      expect(out).toContain('my-secret/');
      // Second block is untouched by the repair of the first.
      expect(out).toContain('blockB-entry');
    });

    it('repairs (not duplicates) a well-formed CRLF-authored block', async () => {
      const content = [
        'node_modules/', '# UKit generated (do not edit)', ...UKIT_ENTRIES, '# /UKit', '',
      ].join('\r\n');
      await fs.writeFile(path.join(tmpDir, '.gitignore'), content);

      await ensureGitignore(tmpDir);
      const out = await readGitignore();

      const startCount = (out.match(/# UKit generated \(do not edit\)/g) ?? []).length;
      const endCount = (out.match(/# \/UKit/g) ?? []).length;
      expect(startCount).toBe(1);
      expect(endCount).toBe(1);
    });
  });

  describe('reviewer regressions — round 3 (single detection helper)', () => {
    it('never treats a substring marker as a block, even on repeated calls', async () => {
      // Round-2 fix only moved the data loss to call 2: the fast-path regex was
      // still substring-anchored, so once the block had been appended the next
      // call matched from the "v2" line and deleted the user content.
      await fs.writeFile(
        path.join(tmpDir, '.gitignore'),
        '# UKit generated (do not edit) v2\nsecrets.env',
      );

      await ensureGitignore(tmpDir);
      const afterFirst = await readGitignore();
      const changedSecond = await ensureGitignore(tmpDir);
      const afterSecond = await readGitignore();

      expect(changedSecond).toBe(false);
      expect(afterSecond).toBe(afterFirst);
      expect(afterSecond).toContain('secrets.env');
      expect(afterSecond).toContain('# UKit generated (do not edit) v2');
      expect(markerCounts(afterSecond)).toEqual({ start: 1, end: 1 });
    });

    it('never treats a marker line with a trailing space as a block', async () => {
      await fs.writeFile(
        path.join(tmpDir, '.gitignore'),
        '# UKit generated (do not edit) \nsecrets.env\n',
      );

      await ensureGitignore(tmpDir);
      await ensureGitignore(tmpDir);
      const content = await readGitignore();

      expect(splitLines(content)).toContain('secrets.env');
      expect(splitLines(content)).toContain('# UKit generated (do not edit) ');
      expect(markerCounts(content)).toEqual({ start: 1, end: 1 });
    });

    it('CRLF round-trip: ensureGitignore writes a block removeGitignoreBlock can remove', async () => {
      await fs.writeFile(path.join(tmpDir, '.gitignore'), 'node_modules/\r\n');

      expect(await ensureGitignore(tmpDir)).toBe(true);
      const installed = await readGitignore();
      expect(splitLines(installed)).toContain('/.ukit/');
      // Single consistent line ending across the whole rewritten file.
      expect(installed).not.toMatch(/[^\r]\n/);

      expect(await removeGitignoreBlock(tmpDir)).toBe(true);
      const removed = await readGitignore();
      expect(removed).not.toContain('# UKit generated');
      expect(removed).not.toContain('# /UKit');
      expect(splitLines(removed)).not.toContain('/.ukit/');
      expect(splitLines(removed)).toContain('node_modules/');
    });

    it('CRLF round-trip through the uninstall flow leaves no UKit entries behind', async () => {
      const content = [
        'node_modules/', '# UKit generated (do not edit)', ...UKIT_ENTRIES, '# /UKit', '',
      ].join('\r\n');
      await fs.writeFile(path.join(tmpDir, '.gitignore'), content);

      const removed = await removeGitignoreBlock(tmpDir);
      const out = await readGitignore();

      expect(removed).toBe(true);
      expect(out).not.toContain('# UKit generated');
      expect(out).not.toContain('# /UKit');
      expect(splitLines(out)).toContain('node_modules/');
    });

    it('converges: a two-block file is a no-op on the second call', async () => {
      const block = ['# UKit generated (do not edit)', 'stale-entry', '# /UKit'];
      await fs.writeFile(
        path.join(tmpDir, '.gitignore'),
        ['a/', ...block, 'mid/', ...block, ''].join('\n'),
      );

      expect(await ensureGitignore(tmpDir)).toBe(true);
      const afterFirst = await readGitignore();
      expect(await ensureGitignore(tmpDir)).toBe(false);
      expect(await readGitignore()).toBe(afterFirst);

      // First block normalised, second block and the user line survive verbatim.
      expect(splitLines(afterFirst)).toContain('mid/');
      expect(splitLines(afterFirst)).toContain('stale-entry');
      expect(markerCounts(afterFirst)).toEqual({ start: 2, end: 2 });
    });

    it('converges: repairing an unterminated block is a no-op on the second call', async () => {
      await fs.writeFile(
        path.join(tmpDir, '.gitignore'),
        'node_modules/\n# UKit generated (do not edit)\n.cache/\n',
      );

      expect(await ensureGitignore(tmpDir)).toBe(true);
      const afterFirst = await readGitignore();
      expect(await ensureGitignore(tmpDir)).toBe(false);
      expect(await readGitignore()).toBe(afterFirst);
      expect(markerCounts(afterFirst)).toEqual({ start: 1, end: 1 });
    });
  });

  describe('edge cases — round 3', () => {
    it('an orphan end marker with no start marker is left as user content and converges', async () => {
      await fs.writeFile(path.join(tmpDir, '.gitignore'), 'a/\n# /UKit\nb/\n');

      expect(await ensureGitignore(tmpDir)).toBe(true);
      const afterFirst = await readGitignore();
      expect(await ensureGitignore(tmpDir)).toBe(false);
      expect(await readGitignore()).toBe(afterFirst);

      const lines = splitLines(afterFirst);
      expect(lines).toContain('a/');
      expect(lines).toContain('b/');
      expect(lines).toContain('/.ukit/');
      // The pre-existing orphan sits before the block and is not adopted.
      expect(lines.indexOf('# /UKit')).toBeLessThan(
        lines.indexOf('# UKit generated (do not edit)'),
      );
    });

    it('an empty .gitignore gets exactly one block and converges', async () => {
      await fs.writeFile(path.join(tmpDir, '.gitignore'), '');

      expect(await ensureGitignore(tmpDir)).toBe(true);
      const afterFirst = await readGitignore();
      expect(await ensureGitignore(tmpDir)).toBe(false);
      expect(await readGitignore()).toBe(afterFirst);

      expect(markerCounts(afterFirst)).toEqual({ start: 1, end: 1 });
      expect(splitLines(afterFirst)).toContain('/.ukit/');
    });

    it('two consecutive duplicate start markers: only the first is managed, user lines survive', async () => {
      await fs.writeFile(
        path.join(tmpDir, '.gitignore'),
        '# UKit generated (do not edit)\n# UKit generated (do not edit)\nkeep-me/\n',
      );

      expect(await ensureGitignore(tmpDir)).toBe(true);
      const afterFirst = await readGitignore();
      expect(await ensureGitignore(tmpDir)).toBe(false);
      expect(await readGitignore()).toBe(afterFirst);

      const lines = splitLines(afterFirst);
      expect(lines).toContain('keep-me/');
      expect(lines).toContain('/.ukit/');
      // One managed block; the duplicate start marker is treated as user content.
      expect(markerCounts(afterFirst)).toEqual({ start: 2, end: 1 });
    });

    it('mixed line endings normalise to the dominant ending on the write that changes content', async () => {
      // 3 bare LF vs 1 CRLF → LF dominates → whole file normalises to LF.
      await fs.writeFile(
        path.join(tmpDir, '.gitignore'),
        'a/\r\nb/\nc/\nd/\n',
      );

      expect(await ensureGitignore(tmpDir)).toBe(true);
      const afterFirst = await readGitignore();
      expect(afterFirst).not.toContain('\r');
      expect(splitLines(afterFirst)).toContain('a/');

      expect(await ensureGitignore(tmpDir)).toBe(false);
      expect(await readGitignore()).toBe(afterFirst);
    });

    it('mixed line endings with a CRLF majority normalise to CRLF', async () => {
      await fs.writeFile(
        path.join(tmpDir, '.gitignore'),
        'a/\r\nb/\r\nc/\r\nd/\n',
      );

      expect(await ensureGitignore(tmpDir)).toBe(true);
      const afterFirst = await readGitignore();
      expect(afterFirst).not.toMatch(/[^\r]\n/);

      expect(await ensureGitignore(tmpDir)).toBe(false);
      expect(await readGitignore()).toBe(afterFirst);
    });
  });

  describe('C92-C-01 — unterminated block must not excise user rules', () => {
    it('user rules below an unterminated UKit block survive regeneration', async () => {
      // Audit fixture B: start marker + a couple of canonical entries, then a
      // hand-written rules section — and no `# /UKit` anywhere.
      await fs.writeFile(
        path.join(tmpDir, '.gitignore'),
        [
          'node_modules/',
          '',
          '# UKit generated (do not edit)',
          '/.claude/',
          '/.ukit/',
          '',
          '# my team rules — added by hand',
          'coverage/',
          '.env.local',
          'dist/',
          '',
        ].join('\n'),
      );

      const changed = await ensureGitignore(tmpDir);
      expect(changed).toBe(true);

      const lines = splitLines(await readGitignore());
      for (const userLine of ['coverage/', '.env.local', 'dist/', '# my team rules — added by hand']) {
        expect(lines, `expected "${userLine}" to survive`).toContain(userLine);
      }
      expect(markerCounts(lines.join('\n'))).toEqual({ start: 1, end: 1 });
    });

    it('user rules immediately after the bare start marker survive', async () => {
      await fs.writeFile(
        path.join(tmpDir, '.gitignore'),
        '# UKit generated (do not edit)\ncoverage/\n.env.local\n',
      );

      await ensureGitignore(tmpDir);
      const lines = splitLines(await readGitignore());
      expect(lines).toContain('coverage/');
      expect(lines).toContain('.env.local');
      expect(markerCounts(lines.join('\n'))).toEqual({ start: 1, end: 1 });
    });

    it('a terminated block above user rules still loses no user line (audit fixture C)', async () => {
      await fs.writeFile(
        path.join(tmpDir, '.gitignore'),
        '# UKit generated (do not edit)\nSTALE-ENTRY\n# /UKit\ncoverage/\n.env.local\n',
      );

      await ensureGitignore(tmpDir);
      const lines = splitLines(await readGitignore());
      expect(lines).toContain('coverage/');
      expect(lines).toContain('.env.local');
      expect(lines).not.toContain('STALE-ENTRY');
    });

    it('a file with only user rules keeps every line and gains the canonical block', async () => {
      await fs.writeFile(path.join(tmpDir, '.gitignore'), 'node_modules/\n');

      expect(await ensureGitignore(tmpDir)).toBe(true);
      const lines = splitLines(await readGitignore());
      expect(lines).toContain('node_modules/');
      expect(markerCounts(lines.join('\n'))).toEqual({ start: 1, end: 1 });
      expect(lines).toContain('/.ukit/');
    });
  });

});

describe('removeGitignoreBlock', () => {
  it('removes the UKit block and its leading blank line', async () => {
    await ensureGitignore(tmpDir); // writes the block
    await removeGitignoreBlock(tmpDir);

    const content = await readGitignore();
    expect(content).not.toContain('# UKit generated');
    expect(content).not.toContain('.claude/ukit/.ukit/');
    expect(content).not.toContain('# /UKit');
  });

  it('preserves user content above and below the block', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      'node_modules/\ndist/\n\n# UKit generated (do not edit)\n.ukit/\n# /UKit\n\nlogs/\n',
    );

    await removeGitignoreBlock(tmpDir);
    const content = await readGitignore();

    expect(content).toContain('node_modules/');
    expect(content).toContain('dist/');
    expect(content).toContain('logs/');
    expect(content).not.toContain('# UKit generated');
  });

  it('returns true when block was found and removed', async () => {
    await ensureGitignore(tmpDir);
    const removed = await removeGitignoreBlock(tmpDir);
    expect(removed).toBe(true);
  });

  it('returns false when no UKit block is present', async () => {
    await fs.writeFile(path.join(tmpDir, '.gitignore'), 'node_modules/\n');
    const removed = await removeGitignoreBlock(tmpDir);
    expect(removed).toBe(false);
  });

  it('returns false when no .gitignore exists', async () => {
    const removed = await removeGitignoreBlock(tmpDir);
    expect(removed).toBe(false);
  });

  it('is idempotent — second call returns false', async () => {
    await ensureGitignore(tmpDir);
    await removeGitignoreBlock(tmpDir);
    const second = await removeGitignoreBlock(tmpDir);
    expect(second).toBe(false);
  });

  it('P2-5: remove → re-add cycle works correctly', async () => {
    await fs.writeFile(path.join(tmpDir, '.gitignore'), 'node_modules/\n');
    await ensureGitignore(tmpDir);
    await removeGitignoreBlock(tmpDir);
    await ensureGitignore(tmpDir);

    const content = await readGitignore();
    expect(content).toContain('node_modules/');
    expect(content).toContain('# UKit generated');
    expect(content).toContain('.ukit/');
    // Only one block
    const count = (content.match(/# UKit generated/g) ?? []).length;
    expect(count).toBe(1);
  });
});

describe('omp adapter — gitignore entries (TASK-007)', () => {
  // case 1: an installed .omp/ must be ignored the same way .claude/ and .codex/ are.
  it('adds .omp/ to a fresh .gitignore, in the same position as UKIT_ENTRIES', async () => {
    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(true);

    const lines = splitLines(await readGitignore());
    expect(lines).toContain('/.omp/');
    expect(lines.indexOf('/.omp/')).toBe(lines.indexOf('/.codex/') + 1);
    expect(lines.indexOf('/.omp/')).toBeLessThan(lines.indexOf('/.ukit/'));
  });

  // case 5: repeated installs must not grow the block.
  it('is idempotent for .omp/ across repeated calls', async () => {
    await ensureGitignore(tmpDir);
    await ensureGitignore(tmpDir);
    const twice = splitLines(await readGitignore()).filter((line) => line === '/.omp/');
    expect(twice).toHaveLength(1);
  });

  // A hand-added .omp/ outside the managed block DOES end up alongside the block's own
  // copy. That is pre-existing behavior for every UKIT_ENTRIES entry, not something omp
  // introduced — a hand-added '.claude/' duplicates identically — and a duplicate
  // gitignore line is a no-op. What matters is that the managed block stays singular.
  it('keeps a single managed block when .omp/ was already hand-added', async () => {
    await fs.writeFile(path.join(tmpDir, '.gitignore'), '.omp/\nnode_modules/\n');
    await ensureGitignore(tmpDir);

    const content = await readGitignore();
    expect(markerCounts(content)).toEqual({ start: 1, end: 1 });
    expect(content).toContain('node_modules/');
  });

  // The wave-1 trap: template_project/.gitignore ships `.omp/`, which would also hide
  // template_project/.omp/** from THIS repo unless those files are already tracked.
  it('template_project/.omp is fully tracked in git despite the shipped .omp/ ignore rule', async () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const tracked = execFileSync('git', ['ls-files', 'template_project/.omp/'], { cwd: repoRoot, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean)
      .sort();

    const onDisk = [];
    const walk = async (dir) => {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const entryPath = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(entryPath);
        else if (entry.isFile()) onDisk.push(path.relative(repoRoot, entryPath).replace(/\\/g, '/'));
      }
    };
    await walk(path.join(repoRoot, 'template_project', '.omp'));

    expect(tracked).toEqual(onDisk.sort());
  });
});
