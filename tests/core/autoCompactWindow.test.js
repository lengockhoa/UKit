import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

import { compactContextBlock } from '../../src/core/compact/index.js';
import { compressLine, estimateTokenCount } from '../../src/core/token/index.js';
import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { loadShippedCompactBudget, deriveCompactBudget } from '../../src/core/compact/contextBudget.js';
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
    compact: {
      autoCompactWindow: String(budget.autoCompactWindow),
      maxContextTokens: String(budget.contextWindowTokens),
    },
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

  // The window is rendered from compact.hostAutoCompactTokens (UKit-owned, decoupled from
  // the model window); the tiers themselves live in compact.*Tokens.
  it('renders the window from compact.hostAutoCompactTokens rather than hardcoding it', () => {
    const { hostAutoCompactTokens } = readJson(CONFIG).compact;
    expect(fs.readFileSync(SETTINGS, 'utf8')).toContain('{{compact.autoCompactWindow}}');
    expect(renderedWindow()).toBe(hostAutoCompactTokens);
  });

  // Compaction is always automatic: the host must fire inside the 150k-200k band, strictly
  // before the stop tier blocks new work (a blocked session stops growing, so a window above
  // stopTokens could never be reached).
  it('fires host auto-compact inside the 150k-200k band and strictly BEFORE the stop tier', () => {
    const { okTokens, mandatoryTokens, stopTokens } = readJson(CONFIG).compact;
    expect(renderedWindow()).toBeGreaterThanOrEqual(okTokens);
    expect(renderedWindow()).toBeLessThanOrEqual(mandatoryTokens);
    expect(renderedWindow()).toBeLessThan(stopTokens);
  });

  it('keeps auto-compact enabled and never disables it', () => {
    const raw = fs.readFileSync(SETTINGS, 'utf8');
    expect(readJson(SETTINGS).autoCompactEnabled).toBe(true);
    expect(readMirror().autoCompactEnabled).toBe(true);
    expect(raw).not.toMatch(/DISABLE_AUTO_COMPACT/);
    expect(JSON.stringify(readMirror())).not.toMatch(/DISABLE_AUTO_COMPACT/);
  });

  it('omp compaction threshold sits inside the band and at or below the host window', () => {
    const { okTokens, mandatoryTokens } = readJson(CONFIG).compact;
    expect(budget.ompCompactionThresholdTokens).toBeGreaterThanOrEqual(okTokens);
    expect(budget.ompCompactionThresholdTokens).toBeLessThanOrEqual(mandatoryTokens);
    expect(budget.ompCompactionThresholdTokens).toBeLessThanOrEqual(budget.autoCompactWindow);
  });

  it('a smaller contextWindowTokens scales the tiers and the host window down', () => {
    expect(deriveCompactBudget({ contextWindowTokens: 120_000 })).toMatchObject({
      autoCompactWindow: 103_000, stopTokens: 120_000, mandatoryTokens: 105_000,
    });
    expect(deriveCompactBudget({ hardCapTokens: 185_000, tokenThreshold: 115_000 })).toMatchObject({
      stopTokens: 185_000, bestTokens: 115_000,
    });
  });

  // compact.contextWindowTokens is the operator ceiling for the model window: gateway aliases
  // (unic-opus) are unknown to Claude Code, which otherwise assumes 200k or 1M on its own.
  it('renders CLAUDE_CODE_MAX_CONTEXT_TOKENS from compact.contextWindowTokens', () => {
    const { contextWindowTokens } = readJson(CONFIG).compact;
    expect(fs.readFileSync(SETTINGS, 'utf8')).toContain('{{compact.maxContextTokens}}');
    const rendered = Number(JSON.parse(renderSettings()).env.CLAUDE_CODE_MAX_CONTEXT_TOKENS);
    expect(rendered).toBe(contextWindowTokens);
    expect(contextWindowTokens).toBeLessThanOrEqual(240_000);
    expect(renderedWindow()).toBeLessThanOrEqual(rendered);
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

    // `model` is the owner's session-model choice (host /model or a manual pin) — not part of
    // this contract, so an owner pin on the dogfood mirror must not fail the auto-compact check.
    const { env: renderedEnv = {}, model: _rm, ...restRendered } = rendered;
    const { env: installedEnv = {}, model: _im, ...restInstalled } = installed;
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

// ── C92-H-03 — compactContextBlock must never silently drop forced anchors ──
// Hard-phase compaction runs at ~190 tokens of budget against six anchors; when the
// anchors cannot fit, the old code dropped the tail anchors (memory-bridge and
// ask-before-drop — the user-safety lines) and still reported 'forced-anchors'.
describe('compactContextBlock forced-anchor honesty (C92-H-03)', () => {
  const realHardBudget = { maxTokens: 190, maxLines: 8 };
  const verboseAnchor = (label) => `- ${label}: ${'word '.repeat(160)}`;
  // Same shape and order buildThresholdCompactPlan passes: guardrail anchors
  // (ask-before-drop, memory-bridge) lead so they are never the tail casualty.
  const anchors = [
    verboseAnchor('Threshold compact'),
    '- Ask-before-drop: if older decisions, rules, or unresolved failures still matter, confirm with the user before removing them.',
    verboseAnchor('Memory bridge'),
    verboseAnchor('Recent routed lane'),
    verboseAnchor('Previous context'),
    verboseAnchor('Recent command output'),
  ];

  it('never emits forced-anchors with anchors missing (C92-H-03)', () => {
    const result = compactContextBlock(['filler one', 'filler two'], {
      ...realHardBudget,
      anchorLines: anchors,
      maxAnchors: 6,
    });

    // Presence is judged the same way compactContextBlock's own anchor contract
    // judges it: the compressed form of the line must appear in the block.
    const missing = anchors.filter(
      (anchor) => !result.text.toLowerCase().includes(compressLine(anchor).toLowerCase()),
    );
    if (result.validationMode === 'forced-anchors') {
      expect(missing).toEqual([]);
    } else {
      // The shortfall must be reported to the caller, not hidden. Anchors are
      // stored trimmed by the resolver, so compare trimmed forms.
      expect(result.missingAnchors).toBeInstanceOf(Array);
      const reported = result.missingAnchors.map((line) => line.trim());
      for (const line of missing) {
        expect(reported).toContain(line.trim());
      }
    }
    // The guardrail anchor must survive: it is the only line that tells the model to
    // ask the user before dropping context.
    expect(result.text).toContain('Ask-before-drop');
    expect(estimateTokenCount(result.text)).toBeLessThanOrEqual(190 * 2);
  });

  it('reports the shortfall when a single anchor exceeds the whole budget', () => {
    const huge = `- Lone anchor: ${'word '.repeat(1000)}`;
    const result = compactContextBlock(['small line'], {
      ...realHardBudget,
      anchorLines: [huge],
      maxAnchors: 1,
    });

    if (!result.text.includes(compressLine(huge))) {
      expect(result.validationMode).not.toBe('forced-anchors');
      expect(result.missingAnchors.map((line) => line.trim())).toContain(huge.trim());
    }
  });
});
