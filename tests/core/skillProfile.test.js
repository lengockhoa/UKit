import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { profileSkills } from '../../src/core/skillProfile.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-skillprofile-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeSkill(name, wordCount, { frontmatter = true } = {}) {
  const dir = path.join(tmpDir, name);
  await fs.mkdir(dir, { recursive: true });
  const body = Array.from({ length: wordCount }, () => 'word').join(' ');
  const content = frontmatter
    ? `---\nname: ${name}\ndescription: "x"\n---\n\n${body}\n`
    : `${body}\n`;
  await fs.writeFile(path.join(dir, 'SKILL.md'), content, 'utf8');
}

describe('profileSkills', () => {
  it('returns ok status for a skill under the word threshold', async () => {
    await writeSkill('short-skill', 100);

    const result = await profileSkills(tmpDir);

    expect(result).toEqual([{ name: 'short-skill', wordCount: 100, status: 'ok' }]);
  });

  it('returns over-budget status for a skill above the word threshold', async () => {
    await writeSkill('long-skill', 501);

    const result = await profileSkills(tmpDir);

    expect(result).toEqual([{ name: 'long-skill', wordCount: 501, status: 'over-budget' }]);
  });

  it('strips YAML frontmatter before counting words', async () => {
    await writeSkill('frontmatter-skill', 10);

    const result = await profileSkills(tmpDir);

    expect(result[0].wordCount).toBe(10);
  });

  it('sorts results by wordCount descending (worst offenders first)', async () => {
    await writeSkill('small', 50);
    await writeSkill('big', 800);
    await writeSkill('medium', 300);

    const result = await profileSkills(tmpDir);

    expect(result.map((r) => r.name)).toEqual(['big', 'medium', 'small']);
  });

  it('skips skill directories with no SKILL.md', async () => {
    await fs.mkdir(path.join(tmpDir, 'no-skill-file'), { recursive: true });
    await writeSkill('real-skill', 20);

    const result = await profileSkills(tmpDir);

    expect(result.map((r) => r.name)).toEqual(['real-skill']);
  });

  it('returns an empty array when the skills directory does not exist', async () => {
    const result = await profileSkills(path.join(tmpDir, 'does-not-exist'));

    expect(result).toEqual([]);
  });
});
