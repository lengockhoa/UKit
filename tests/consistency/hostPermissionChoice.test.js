import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderInstructionsFromDisk } from '../../src/render/instructionRenderer.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// Instruction/config contracts, not an execution of the extension's mode selector.
describe('host permission choice is not a UKit workflow phase', () => {
  it('does not select bypass for a user who never selected a host mode', () => {
    const settings = JSON.parse(read('template_project/.claude/settings.json'));
    expect(settings.permissions).not.toHaveProperty('defaultMode');
  });

  it('renders mode ownership and planning boundaries for Claude, Codex and omp', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    for (const target of ['template_project/CLAUDE.md', 'template_project/AGENTS.md']) {
      const text = rendered.get(target);
      expect(text, target).toContain('host permission mode remains user-owned');
      expect(text, target).toContain('not a request to enter host Plan Mode');
      expect(text, target).toContain('never restore an older mode over a newer user choice');
      expect(text, target).toContain('subagent mode must not change the parent or another session');
    }
  });
});
