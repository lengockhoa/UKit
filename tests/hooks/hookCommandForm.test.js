import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mergeSettingsJson, ownerSettingsRemainder } from '../../src/core/diffPlan.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const template = fs.readFileSync(path.join(ROOT, 'template_project/.claude/settings.json'), 'utf8');
const commandsOf = (settings) => Object.values(settings.hooks).flat().flatMap((g) => g.hooks.map((h) => h.command));
const commands = commandsOf(JSON.parse(template));
const TAIL = '; exit $LastExitCode';
const previous = template.replace(/\$\{CLAUDE_PROJECT_DIR\}/g, '$CLAUDE_PROJECT_DIR').replaceAll(TAIL, '');
const own = 'node "$CLAUDE_PROJECT_DIR/tools/mine.mjs"';
const installed = () => {
  const settings = JSON.parse(previous);
  settings.hooks.PreToolUse.find((g) => g.matcher === 'Bash').hooks.push({ type: 'command', command: own });
  return JSON.stringify(settings);
};

describe('shipped hook command form', () => {
  it('braces every project path, keeps a step timeout inside its quotes and hands the exit code on', () => {
    expect(commands.length).toBeGreaterThan(10);
    for (const command of commands) {
      expect(command.endsWith(TAIL), command).toBe(true);
      expect(command, command).not.toMatch(/\$CLAUDE_PROJECT_DIR|":\d/);
    }
  });

  it.skipIf(process.platform === 'win32')('keeps the exit code in sh when LASTEXITCODE comes in from the environment', () => {
    for (const code of [0, 1, 2]) {
      const run = spawnSync('/bin/sh', ['-c', `(exit ${code})${TAIL}`], { env: { ...process.env, LASTEXITCODE: '0' } });
      expect(run.status).toBe(code);
    }
  });

  it('replaces the former spelling on update, once, and keeps the owner hook', () => {
    let merged = installed();
    for (let i = 0; i < 2; i += 1) merged = mergeSettingsJson(merged, template);
    const after = commandsOf(JSON.parse(merged));
    expect(after.filter((c) => c !== own).sort()).toEqual([...commands].sort());
    expect(after.filter((c) => c === own)).toHaveLength(1);
  });

  it('leaves only the owner hook of the former spelling at uninstall', () => {
    const rest = ownerSettingsRemainder(installed(), template);
    expect(JSON.stringify(rest)).toContain('tools/mine.mjs');
    expect(JSON.stringify(rest)).not.toContain('hook-chain-runner');
  });
});
