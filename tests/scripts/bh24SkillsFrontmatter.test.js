// Regression for skill frontmatter (bug hunt 24): a host with a strict YAML parser skips a skill it cannot parse.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills');

describe('shipped SKILL.md frontmatter', () => {
  it.each(['duraone', 'pdf-processing-pro'])('%s parses as YAML', (id) => {
    const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(fs.readFileSync(path.join(root, id, 'SKILL.md'), 'utf8'))[1];
    expect(YAML.parse(head).name).toBe(id);
  });
});
