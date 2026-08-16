import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const PROJECT_ROOT = path.resolve(process.cwd());
const SETTINGS = path.join(PROJECT_ROOT, 'templates', '.claude', 'settings.json');
const MIRROR = path.join(PROJECT_ROOT, '.claude', 'settings.json');
const CONFIG = path.join(PROJECT_ROOT, 'templates', 'ukit', 'storage', 'config.json');

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

describe('auto-compact window vs hard cap', () => {
  it('ships auto-compact enabled', () => {
    expect(readJson(SETTINGS).autoCompactEnabled).toBe(true);
  });

  it('sets CLAUDE_CODE_AUTO_COMPACT_WINDOW as a numeric string', () => {
    const raw = readJson(SETTINGS).env?.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
    expect(typeof raw).toBe('string');
    expect(raw).toMatch(/^\d+$/);
  });

  // The deadlock this pins: context-hardcap-gate.sh refuses Edit/Write/Bash at
  // hardCapTokens, which stops the transcript from growing, so a higher auto-compact
  // threshold can never be reached and the only exit is a manual /compact.
  it('fires auto-compact strictly BEFORE the hard-cap gate blocks tools', () => {
    const autoCompactWindow = Number(readJson(SETTINGS).env.CLAUDE_CODE_AUTO_COMPACT_WINDOW);
    const hardCapTokens = readJson(CONFIG).compact.hardCapTokens;
    expect(autoCompactWindow).toBeLessThan(hardCapTokens);
  });

  it('keeps the window inside the range Claude Code accepts', () => {
    const autoCompactWindow = Number(readJson(SETTINGS).env.CLAUDE_CODE_AUTO_COMPACT_WINDOW);
    expect(autoCompactWindow).toBeGreaterThanOrEqual(100000);
    expect(autoCompactWindow).toBeLessThanOrEqual(1000000);
  });

  it('template and installed mirror stay byte-identical', () => {
    expect(fs.readFileSync(MIRROR, 'utf8')).toBe(fs.readFileSync(SETTINGS, 'utf8'));
  });

  it('reinstalls the settings file so existing installs pick the fix up', () => {
    const manifest = fs.readFileSync(path.join(PROJECT_ROOT, 'manifests', 'platform.full.yaml'), 'utf8');
    const entry = manifest.slice(manifest.indexOf('- id: claude-settings-json'));
    expect(entry.slice(0, entry.indexOf('- id: claude-settings-local'))).toMatch(
      /mergeStrategy: overwrite_with_backup/,
    );
  });
});
