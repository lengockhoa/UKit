import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dropMissingFiles, mineReedits, parseGitLog } from '../../src/learning/reeditMiner.js';

describe('dropMissingFiles', () => {
  it('keeps files that exist, drops deleted paths, directories and path escapes', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-reedit-'));
    try {
      await fs.mkdir(path.join(dir, 'src', 'sub'), { recursive: true });
      await fs.writeFile(path.join(dir, 'src', 'alive.js'), 'x');
      const out = await dropMissingFiles(dir, [
        { file: 'src/alive.js' }, { file: 'templates/.claude/gone.sh' },
        { file: 'src/sub' }, { file: '../outside.js' }, { file: '' }, null,
      ]);
      expect(out.map((r) => r.file)).toEqual(['src/alive.js']);
      expect(await dropMissingFiles(dir, null)).toEqual([]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

const DAY = 86400;
function commit(sha, day, subject, files) {
  return { sha, ts: 1_700_000_000 + day * DAY, subject, files };
}

describe('mineReedits', () => {
  it('flags a file touched by >=3 fix commits and names the latest fixing sha', () => {
    const commits = [
      commit('aaaaaaa1', 1, 'fix: a', ['src/a.js', 'src/b.js']),
      commit('bbbbbbb2', 5, 'fix(core): b', ['src/a.js']),
      commit('ccccccc3', 9, 'Fix crash', ['src/a.js']),
      commit('ddddddd4', 10, 'feat: new', ['src/a.js']),
    ];
    const out = mineReedits(commits, { minFixes: 3 });
    expect(out).toHaveLength(1);
    expect(out[0].file).toBe('src/a.js');
    expect(out[0].fixes).toBe(3);
    expect(out[0].sha).toBe('ccccccc3');
  });

  it('ignores docs, lockfiles, package.json and bulk commits', () => {
    const many = Array.from({ length: 40 }, (_, i) => `src/m${i}.js`);
    const commits = [1, 2, 3].flatMap((d) => [
      commit(`e00000${d}`, d, 'fix: x', ['CHANGELOG.md', 'package.json', 'yarn.lock', 'docs/STATUS.md']),
      commit(`f00000${d}`, d + 10, 'fix: bulk', many),
    ]);
    expect(mineReedits(commits, { minFixes: 3 })).toEqual([]);
  });

  it('ignores test files, manifests and live mirror dirs (they co-change with a source file)', () => {
    const commits = [1, 2, 3].map((d) => commit(`a00000${d}`, d, 'fix: x', [
      'tests/hooks/a.test.js', 'src/a.spec.ts', 'manifests/documentation.yaml', '.omp/hooks/x.js', 'src/real.js',
    ]));
    expect(mineReedits(commits, { minFixes: 3 }).map((r) => r.file)).toEqual(['src/real.js']);
  });

  it('returns nothing below the threshold and for empty input', () => {
    expect(mineReedits([commit('aaaaaaa1', 1, 'fix: a', ['src/a.js'])], { minFixes: 3 })).toEqual([]);
    expect(mineReedits([], {})).toEqual([]);
    expect(mineReedits(null, {})).toEqual([]);
  });
});

describe('parseGitLog', () => {
  it('parses sha, timestamp, subject and files', () => {
    const raw = 'C\u0001abc1234\u00011700000000\u0001fix: x\nsrc/a.js\nsrc/b.js\n\nC\u0001def5678\u00011700000100\u0001feat: y\nsrc/c.js\n';
    const parsed = parseGitLog(raw);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({ sha: 'abc1234', ts: 1700000000, subject: 'fix: x', files: ['src/a.js', 'src/b.js'] });
    expect(parsed[1].files).toEqual(['src/c.js']);
  });
});
