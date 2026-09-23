import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { loadShippedCompactBudget } from '../../src/core/compact/contextBudget.js';
import { GATEWAY_RESILIENCE_ENV_DEFAULTS } from '../../src/core/gatewayResilienceEnv.js';

const PROJECT_ROOT = path.resolve(process.cwd());
const SETTINGS = path.join(PROJECT_ROOT, 'template_project', '.claude', 'settings.json');
const MIRROR = path.join(PROJECT_ROOT, '.claude', 'settings.json');
const CONFIG = path.join(PROJECT_ROOT, 'template_project', 'ukit', 'storage', 'config.json');

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

const readMirror = () => {
  if (!fs.existsSync(MIRROR)) return JSON.parse(renderSettings());
  return readJson(MIRROR);
};

// The template carries a {{compact.autoCompactWindow}} placeholder, not a literal, so every
// assertion below has to look at what install actually writes.
const budget = loadShippedCompactBudget();
const renderSettings = () =>
  renderTemplateString(fs.readFileSync(SETTINGS, 'utf8'), {
    compact: { autoCompactWindow: String(budget.autoCompactWindow) },
  });
const renderedWindow = () => Number(JSON.parse(renderSettings()).env.CLAUDE_CODE_AUTO_COMPACT_WINDOW);

describe('auto-compact window vs hard cap', () => {
  it('ships auto-compact enabled', () => {
    expect(readJson(SETTINGS).autoCompactEnabled).toBe(true);
  });

  it('sets CLAUDE_CODE_AUTO_COMPACT_WINDOW as a numeric string', () => {
    const raw = JSON.parse(renderSettings()).env?.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
    expect(typeof raw).toBe('string');
    expect(raw).toMatch(/^\d+$/);
  });

  // The whole point of the placeholder: compact.hardCapTokens in config.json is the only
  // number a maintainer edits, and the window follows it without a second hand-edit.
  it('derives the window from compact.hardCapTokens rather than hardcoding it', () => {
    const { hardCapTokens, autoCompactWindowRatio } = readJson(CONFIG).compact;
    expect(fs.readFileSync(SETTINGS, 'utf8')).toContain('{{compact.autoCompactWindow}}');
    expect(renderedWindow()).toBe(Math.round(hardCapTokens * autoCompactWindowRatio));
  });

  // The deadlock this pins: context-hardcap-gate.sh refuses Edit/Write/Bash at
  // hardCapTokens, which stops the transcript from growing, so a higher auto-compact
  // threshold can never be reached and the only exit is a manual /compact.
  it('fires auto-compact strictly BEFORE the hard-cap gate blocks tools', () => {
    expect(renderedWindow()).toBeLessThan(readJson(CONFIG).compact.hardCapTokens);
  });

  it('keeps the window inside the range Claude Code accepts', () => {
    expect(renderedWindow()).toBeGreaterThanOrEqual(100000);
    expect(renderedWindow()).toBeLessThanOrEqual(1000000);
  });

  it('installed mirror matches what the template renders to (plus only the managed gateway env keys)', () => {
    // merge_env_overwrite_with_backup (TASK-011) legitimately adds the UKit-managed
    // gateway env defaults (GATEWAY_RESILIENCE_ENV_DEFAULTS) to the installed mirror on
    // gateway-configured machines, so raw-text equality with the bare render is wrong.
    // Everything outside `env` must match exactly; inside `env`, the rendered keys must
    // match and every EXTRA key must be a UKit-managed default with its managed value.
    const rendered = JSON.parse(renderSettings());
    const installed = readMirror();

    const { env: renderedEnv = {}, ...restRendered } = rendered;
    const { env: installedEnv = {}, ...restInstalled } = installed;
    expect(restInstalled).toEqual(restRendered);
    for (const [key, value] of Object.entries(renderedEnv)) {
      expect(installedEnv[key]).toBe(value);
    }
    const managed = GATEWAY_RESILIENCE_ENV_DEFAULTS;
    const extraEntries = Object.entries(installedEnv).filter(([key]) => !(key in renderedEnv));
    for (const [key, value] of extraEntries) {
      expect(managed[key]).toBeDefined();
      expect(value).toBe(managed[key]);
    }
  });

  it('reinstalls the settings file so existing installs pick the fix up', () => {
    const manifest = fs.readFileSync(path.join(PROJECT_ROOT, 'manifests', 'platform.full.yaml'), 'utf8');
    const entry = manifest.slice(manifest.indexOf('- id: claude-settings-json'));
    // Both `overwrite_with_backup` and `merge_env_overwrite_with_backup` (TASK-011) reinstall
    // when the template changes — the latter carves out only the UKit-managed gateway keys
    // so the post-apply merge does not produce a spurious "update" on every reinstall.
    expect(entry.slice(0, entry.indexOf('- id: claude-settings-local'))).toMatch(
      /overwrite_with_backup/,
    );
  });
});
