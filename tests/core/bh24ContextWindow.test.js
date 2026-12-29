// An owner's compact.contextWindowTokens: what scales with it and what stays the owner's.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deriveHostBudget, describeIgnoredWindow, loadShippedCompactBudget } from '../../src/core/compact/contextBudget.js';
import { applyCodexWindow, formatContextWindowReport, mergeCodexWindow, removeCodexWindow } from '../../src/core/codexWindowConfig.js';
import { loadRuntimeConfig, readUserWindow } from '../../src/core/runtimeConfig.js';
import { SHIPPED_WINDOW, resolveContextTiers, windowOverrides } from '../../template_project/.claude/ukit/runtime/context-capacity.mjs';

const shipped = JSON.parse(fs.readFileSync(new URL('../../template_project/ukit/storage/config.json', import.meta.url), 'utf8')).compact;
const withWindow = (tokens, over = {}) => ({ ...shipped, contextWindowTokens: tokens, ...over });

describe('the numbers', () => {
  it('SHIPPED_WINDOW repeats the shipped config.json', () => {
    for (const [key, value] of Object.entries(SHIPPED_WINDOW)) expect(shipped[key], key).toBe(value);
  });
  it('the defaults did not change', () => {
    for (const compact of [undefined, null, {}, shipped]) {
      expect(deriveHostBudget(compact)).toMatchObject({ contextWindowTokens: 240_000, autoCompactWindow: 220_000, ompCompactionThresholdTokens: 200_000, stopTokens: 240_000 });
    }
    expect(deriveHostBudget(shipped)).toEqual(loadShippedCompactBudget());
    expect(resolveContextTiers({ compact: shipped })).toEqual({ bestTokens: 150_000, okTokens: 180_000, mandatoryTokens: 210_000, stopTokens: 240_000 });
  });
  it.each([
    [400_000, [250_000, 300_000, 350_000, 400_000], 376_000, 333_333],
    [1_000_000, [625_000, 750_000, 875_000, 1_000_000], 961_000, 833_333],
    [170_000, [106_250, 127_500, 148_750, 170_000], 151_750, 141_667],
    [150_000, [93_750, 112_500, 131_250, 150_000], 132_250, 125_000],
    [100_000, [62_500, 75_000, 87_500, 100_000], 100_000, 83_333],
  ])('a window of %i scales the tiers and both host numbers', (tokens, tiers, host, omp) => {
    expect(Object.values(resolveContextTiers({ compact: withWindow(tokens) }))).toEqual(tiers);
    expect(deriveHostBudget(withWindow(tokens))).toMatchObject({ contextWindowTokens: tokens, autoCompactWindow: host, ompCompactionThresholdTokens: omp });
    expect(deriveHostBudget({ contextWindowTokens: tokens })).toMatchObject({ autoCompactWindow: host });
  });
  it('a number the owner changed stays; the others scale', () => {
    const compact = withWindow(400_000, { stopTokens: 380_000, hostAutoCompactTokens: 300_000 });
    expect(resolveContextTiers({ compact })).toMatchObject({ bestTokens: 250_000, stopTokens: 380_000, mandatoryTokens: 350_000 });
    expect(deriveHostBudget(compact)).toMatchObject({ autoCompactWindow: 300_000, ompCompactionThresholdTokens: 300_000 });
  });
  it('a number the owner changed is still limited to a smaller window, and stays one under its stop (window 150k = stop 150k)', () => {
    expect(deriveHostBudget(withWindow(150_000, { hostAutoCompactTokens: 160_000 }))).toMatchObject({ autoCompactWindow: 149_999, ompCompactionThresholdTokens: 125_000 });
  });
  it.each(['400000', 400_000.5, true])('a window that is not a whole number is not used and the owner is told: %j', (tokens) => {
    expect(deriveHostBudget(withWindow(tokens))).toEqual(loadShippedCompactBudget());
    expect(describeIgnoredWindow(withWindow(tokens))).toContain('is not a whole number');
  });
  it('nothing goes past a window of 1,000,000', () => {
    expect(deriveHostBudget(withWindow(2_000_000))).toEqual(deriveHostBudget(withWindow(1_000_000)));
  });
  it.each([
    [{ hardCapTokens: 185_000, tokenThreshold: 115_000, autoCompactWindowRatio: 0.8 }],
    [{ contextWindowTokens: 250_000, hardCapTokens: 235_000 }],
    [{ hardCapTokens: 500_000, tokenThreshold: 150_000, autoCompactWindowRatio: 0.7 }],
    [{ contextWindowTokens: 250_000, hardCapTokens: 500_000, tokenThreshold: 150_000, autoCompactWindowRatio: 0.7 }],
    [{ contextWindowTokens: 250_000, hardCapTokens: 300_000 }],
  ])('a number an older version shipped is not an owner\'s choice: %j', (pins) => {
    expect(deriveHostBudget({ ...shipped, ...pins })).toMatchObject({ contextWindowTokens: 240_000, autoCompactWindow: 220_000, ompCompactionThresholdTokens: 200_000 });
  });
  it('250,000 without the older keys is the owner\'s', () => {
    expect(deriveHostBudget(withWindow(250_000))).toMatchObject({ contextWindowTokens: 250_000 });
    expect(describeIgnoredWindow(withWindow(250_000))).toBeNull();
  });
  it('a window under 100,000 is not used and the owner is told', () => {
    for (const tokens of [1_000, 99_999, 0, -5]) {
      expect(deriveHostBudget(withWindow(tokens))).toEqual(loadShippedCompactBudget());
      expect(describeIgnoredWindow(withWindow(tokens))).toContain('is below 100,000');
    }
    expect(deriveHostBudget(withWindow(100_000))).toMatchObject({ contextWindowTokens: 100_000 });
    expect(describeIgnoredWindow(withWindow(100_000))).toBeNull();
  });
  it('a window an older version wrote is named together with the way to really use it', () => {
    const ignored = describeIgnoredWindow(withWindow(250_000, { hardCapTokens: 500_000 }));
    expect(ignored).toContain('came from an older UKit version');
    expect(formatContextWindowReport({ budget: loadShippedCompactBudget(), codex: { status: 'unchanged', kept: [] }, overrides: [], ignored })).toEqual([ignored]);
  });
  it('the older numbers every user file holds do not hide the project\'s window', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-user-layer-'));
    try {
      const put = (root, value) => { fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true }); fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify(value)); };
      put(path.join(dir, 'home'), JSON.parse(fs.readFileSync(new URL('../../template_user/storage/config.json', import.meta.url), 'utf8')));
      put(path.join(dir, 'project'), { compact: withWindow(250_000) });
      const { compact } = await loadRuntimeConfig(path.join(dir, 'project'), { homeDir: path.join(dir, 'home') });
      expect(describeIgnoredWindow(compact, await readUserWindow(path.join(dir, 'home')))).toBeNull();
      expect(deriveHostBudget(compact)).toMatchObject({ contextWindowTokens: 250_000 });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

it.each([[250_000, { hardCapTokens: 235_000 }], [50_000, {}], [400_000, {}], ['400000', {}]])('a window in the user file is not used and the owner is told: %j %j', async (tokens, pins) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-user-window-'));
  try {
    const home = path.join(dir, 'home');
    fs.mkdirSync(path.join(home, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(home, '.ukit', 'storage', 'config.json'), JSON.stringify({ compact: { contextWindowTokens: tokens, ...pins } }));
    const { compact } = await loadRuntimeConfig(path.join(dir, 'project'), { homeDir: home });
    expect(deriveHostBudget(compact)).toEqual(loadShippedCompactBudget());
    expect(describeIgnoredWindow(compact, await readUserWindow(home))).toContain('in ~/.ukit/storage/config.json is not used');
    expect(describeIgnoredWindow(shipped, 240_000)).toBeNull();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('next to a window of the project, the one in the user file should go', () => {
  const told = describeIgnoredWindow(withWindow(300_000), 400_000);
  expect(told).toContain('UKit uses 300,000. Remove it from ~/.ukit');
  expect(told).not.toContain('Set it there');
});

describe('.codex/config.toml', () => {
  const budget = deriveHostBudget(withWindow(400_000));
  it('the block goes before the first table, and taking it out gives the owner\'s bytes back', () => {
    for (const own of ['', 'model = "x"\n\n[a]\nb = 1\n', '\uFEFFmodel = "x"\r\n[a]\r\n', 'no_newline = 1']) {
      const { text, kept } = mergeCodexWindow(own, budget);
      expect(kept).toEqual([]);
      expect(text.indexOf('model_context_window = 400000')).toBeGreaterThan(0);
      expect(text).toContain('model_auto_compact_token_limit = 333333');
      if (own.includes('[a]')) expect(text.indexOf('model_context_window')).toBeLessThan(text.indexOf('[a]'));
      expect(text.startsWith('\uFEFF')).toBe(own.startsWith('\uFEFF'));
      if (own.includes('\r\n')) expect(text.replaceAll('\r\n', '')).not.toContain('\n');
      expect(mergeCodexWindow(text, budget).text).toBe(text);
      expect(mergeCodexWindow(text, null).text).toBe(own);
    }
  });
  it.each(['model_context_window = 5\n', '"model_context_window"=5\n', '[profiles.a]\n  model_context_window = 5\n'])('a key the owner set is never written twice: %j', (own) => {
    const { text, kept } = mergeCodexWindow(own, budget);
    expect(kept).toEqual(['model_context_window']);
    expect(text.match(/model_context_window/g)).toHaveLength(1);
    expect(text).toContain('model_auto_compact_token_limit = 333333');
  });

  let dir;
  let file;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-window-')); file = path.join(dir, '.codex', 'config.toml'); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  it('nothing is created without Codex or with the shipped window', async () => {
    expect((await applyCodexWindow({ projectRoot: dir, budget })).status).toBe('no-codex');
    fs.mkdirSync(path.dirname(file));
    expect((await applyCodexWindow({ projectRoot: dir, budget: loadShippedCompactBudget() })).status).toBe('unchanged');
    // Other compact numbers of the owner are not a window for Codex.
    expect((await applyCodexWindow({ projectRoot: dir, budget: deriveHostBudget({ ...shipped, stopTokens: 150_000, mandatoryTokens: 140_000 }) })).status).toBe('unchanged');
    expect(fs.existsSync(file)).toBe(false);
  });
  it('written once, changed with the window, gone with the last of UKit\'s lines', async () => {
    fs.mkdirSync(path.dirname(file));
    expect((await applyCodexWindow({ projectRoot: dir, budget })).status).toBe('written');
    expect((await applyCodexWindow({ projectRoot: dir, budget })).status).toBe('unchanged');
    await applyCodexWindow({ projectRoot: dir, budget: deriveHostBudget(withWindow(300_000)) });
    expect(fs.readFileSync(file, 'utf8')).toContain('model_context_window = 300000');
    expect((await removeCodexWindow(dir)).status).toBe('removed');
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe('settings that keep the window from working', () => {
  let dir;
  let home;
  const put = (root, name, env) => { fs.mkdirSync(path.join(root, '.claude'), { recursive: true }); fs.writeFileSync(path.join(root, '.claude', name), JSON.stringify({ env })); };
  const found = (over = {}) => windowOverrides({ projectRoot: dir, homeDir: home, env: {}, windowTokens: 400_000, ...over });
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-over-')); home = path.join(dir, 'home'); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('names the key and the file, never the value', () => {
    put(home, 'settings.json', { CLAUDE_CODE_DISABLE_1M_CONTEXT: 'VALUE-7', OTHER: 'x' });
    expect(found()).toEqual([{ key: 'CLAUDE_CODE_DISABLE_1M_CONTEXT', where: ['~', '.claude/settings.json'].join('/') }]);
    const lines = formatContextWindowReport({ budget: deriveHostBudget(withWindow(400_000)), codex: { status: 'unchanged', kept: [] }, overrides: found() });
    expect(lines.join()).toContain('CLAUDE_CODE_DISABLE_1M_CONTEXT is set in ~/.claude/settings.json');
    expect(lines.join()).not.toContain('VALUE-7');
  });
  it('is quiet when the key is off, or the window is the shipped one', () => {
    put(home, 'settings.json', { CLAUDE_CODE_DISABLE_1M_CONTEXT: '0' });
    expect(found()).toEqual([]);
    put(home, 'settings.json', { CLAUDE_CODE_DISABLE_1M_CONTEXT: '1' });
    expect(found({ windowTokens: 200_000 })).toEqual([]);
    expect(found({ windowTokens: 240_000 })).toHaveLength(1);
    expect(found({ env: { CLAUDE_CODE_DISABLE_1M_CONTEXT: '1' }, homeDir: '/nowhere' })).toHaveLength(1);
  });
  it('settings.local.json with another window is named', () => {
    put(dir, 'settings.json', { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '360000' });
    put(dir, 'settings.local.json', { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '230000' });
    expect(found()).toEqual([{ key: 'CLAUDE_CODE_AUTO_COMPACT_WINDOW', where: '.claude/settings.local.json' }]);
    put(dir, 'settings.local.json', { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '360000' });
    expect(found()).toEqual([]);
  });
});
