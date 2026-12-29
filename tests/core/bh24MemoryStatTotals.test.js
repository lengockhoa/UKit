import { describe, expect, it } from 'vitest';
import { compressToolOutput } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';

const many = (count, make) => Array.from({ length: count }, (_, i) => make(i));
const hash = (i) => `${String(i).padStart(2, '0')}abcde${'f'.repeat(33)}`;
const files = (i) => many(6, (j) => ` src/dir${i}/file${j}.js | ${j + 1} +++`);

describe('totals of listings survive compression', () => {
  it('keeps the total of every commit in git log --stat', () => {
    const stdout = many(30, (i) => [`commit ${hash(i)}`, 'Author: A <a@b.c>', '', `    change ${i}`, '', ...files(i),
      ` 6 files changed, ${100 + i} insertions(+)`, ''].join('\n')).join('\n');
    const { summary } = compressToolOutput({ command: 'git log --stat -30', stdout });
    many(30, (i) => `${hash(i).slice(0, 9)}: 6 files changed, ${100 + i} insertions(+)`)
      .forEach((row) => expect(summary).toContain(row));
  });

  it('keeps the total of git diff --stat', () => {
    const stdout = [...many(80, (i) => ` src/dir/file${i}.js | 3 +++`), ' 80 files changed, 240 insertions(+)'].join('\n');
    const { summary } = compressToolOutput({ command: 'git diff HEAD~40 --stat', stdout });
    expect(summary).toContain('80 files changed, 240 insertions(+)');
  });

  it('keeps the totals of npm pack', () => {
    const stderr = [...many(300, (i) => `npm notice 5.5kB src/file${i}.js`), 'npm notice Tarball Details',
      'npm notice package size: 9.1 MB', 'npm notice unpacked size: 30.2 MB', 'npm notice total files: 941', 'npm notice'].join('\n');
    const { summary } = compressToolOutput({ command: 'npm pack --dry-run', stderr });
    for (const total of ['package size: 9.1 MB', 'unpacked size: 30.2 MB', 'total files: 941']) expect(summary).toContain(total);
  });
});
