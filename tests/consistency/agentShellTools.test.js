// A subagent's `tools:` list is an allowlist. Claude Code docs (hooks, PowerShell hook input): "On Windows without
// Git Bash, the tool is enabled automatically and Claude Code doesn't register the Bash tool at all." A shipped
// agent that lists only `Bash` therefore has no shell there; it must list `PowerShell` as well.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const agentsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/agents');
const toolsOf = (file) => {
  const line = fs.readFileSync(path.join(agentsDir, file), 'utf8').match(/^tools:\s*(\[.*\])\s*$/m);
  return line ? JSON.parse(line[1]) : null;
};

describe('shipped Claude agents keep a shell on every platform', () => {
  const files = fs.readdirSync(agentsDir).filter((file) => file.endsWith('.md'));

  it('reads a tools list from every agent', () => {
    for (const file of files) expect(toolsOf(file), file).not.toBeNull();
  });

  it('lists PowerShell exactly where it lists Bash', () => {
    for (const file of files) {
      const tools = toolsOf(file);
      expect(tools.includes('PowerShell'), file).toBe(tools.includes('Bash'));
    }
  });
});
