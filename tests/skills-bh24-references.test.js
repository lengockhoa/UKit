// Shipped skills must only send the agent to skills, scripts and files that UKit ships (bug hunt 24).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const skills = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'template_project', '.claude', 'skills');
const read = (...parts) => fs.readFileSync(path.join(skills, ...parts), 'utf8');

describe('references inside shipped skills', () => {
  it.each(['executing-plans', 'subagent-driven-development', 'systematic-debugging', 'sharing-skills'])('%s names no skill that is not shipped', (name) => {
    expect(read(name, 'SKILL.md')).not.toMatch(/superpowers:|finishing-a-development-branch|writing-plans|writing-skills|requesting-code-review/);
  });

  it('pdf-processing-pro names only scripts that exist', () => {
    const dir = path.join(skills, 'pdf-processing-pro');
    const missing = [];
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md'))) {
      for (const [, script] of read('pdf-processing-pro', file).matchAll(/\bscripts\/([\w-]+\.py)\b/g)) {
        const shipped = [dir, path.join(skills, 'pdf')].some((root) => fs.existsSync(path.join(root, 'scripts', script)));
        if (!shipped) missing.push(`${file}: ${script}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
