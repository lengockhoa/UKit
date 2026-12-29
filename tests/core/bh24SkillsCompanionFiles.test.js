// A skill the manifest installs must arrive with the files its SKILL.md points to (bug hunt 24).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = fs.readFileSync(path.join(ROOT, 'manifests/platform.full.yaml'), 'utf8');
const sources = [...manifest.matchAll(/^\s+sourceTemplate:\s*(\S+)/gm)].map((m) => m[1]);
const SKILLS = path.join(ROOT, 'template_project/.claude/skills');

const filesOf = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  if (entry.name === '__pycache__' || entry.name === '.DS_Store') return [];
  const full = path.join(dir, entry.name);
  return entry.isDirectory() ? filesOf(full) : [full];
});

describe('manifest skill files', () => {
  it('installs every file of each skill it installs', () => {
    const missing = fs.readdirSync(SKILLS)
      .filter((name) => sources.some((source) => `${source}/`.startsWith(`.claude/skills/${name}/`)))
      .flatMap((name) => filesOf(path.join(SKILLS, name)))
      .map((file) => path.relative(path.join(ROOT, 'template_project'), file).split(path.sep).join('/'))
      .filter((file) => !sources.some((source) => file === source || file.startsWith(`${source}/`)));
    expect(missing).toEqual([]);
  });
});
