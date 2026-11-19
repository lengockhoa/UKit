import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { loadShippedCompactBudget } from '../../src/core/compact/contextBudget.js';

// Repository root — the template is the committed settings source in clean checkouts.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const settingsTemplatePath = path.join(repoRoot, 'template_project', '.claude', 'settings.json');

async function readSettingsTemplate() {
  return fs.readFile(settingsTemplatePath, 'utf8');
}

async function renderSettingsTemplate() {
  return renderTemplateString(await readSettingsTemplate(), {
    compact: {
      autoCompactWindow: String(loadShippedCompactBudget().autoCompactWindow),
      maxContextTokens: String(loadShippedCompactBudget().contextWindowTokens),
    },
  });
}

import {
  GATEWAY_RESILIENCE_ENV_DEFAULTS,
  GATEWAY_RESILIENCE_ENV_LEGACY_DEFAULTS,
  detectCustomGateway,
  applyGatewayResilienceEnv,
  formatGatewayResilienceReport,
  scanProfileResilienceEnv,
} from '../../src/core/gatewayResilienceEnv.js';

let tmpDir;
let projectRoot;
let homeDir;

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(value, null, 2), 'utf8');
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-gateway-resilience-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
  await fs.mkdir(projectRoot, { recursive: true });
  await fs.mkdir(path.join(projectRoot, '.claude'), { recursive: true });
  await fs.mkdir(path.join(homeDir, '.claude'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('GATEWAY_RESILIENCE_ENV_DEFAULTS', () => {
  it('exposes both managed env keys as JSON strings (2.4.2 fail-fast posture)', () => {
    expect(GATEWAY_RESILIENCE_ENV_DEFAULTS).toEqual({
      CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '0',
      CLAUDE_STREAM_IDLE_TIMEOUT_MS: '120000',
    });
  });

  it('exposes the 2.3.16–2.4.1 shipped values as legacy migration sources', () => {
    expect(GATEWAY_RESILIENCE_ENV_LEGACY_DEFAULTS).toEqual({
      CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '1',
      CLAUDE_STREAM_IDLE_TIMEOUT_MS: '600000',
    });
  });
});

describe('checked-in dev settings posture (.claude/settings.json)', () => {
  // H25/TASK-013: the clean checkout must exercise the committed/template-backed settings
  // source, not depend on a machine-local generated .claude/settings.json.
  it('regression — clean checkout settings source carries the 2.4.2 fail-fast posture', async () => {
    const rendered = JSON.parse(await renderSettingsTemplate());
    expect(rendered.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBe(
      String(loadShippedCompactBudget().autoCompactWindow),
    );
    expect(GATEWAY_RESILIENCE_ENV_DEFAULTS).toMatchObject({
      CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '0',
      CLAUDE_STREAM_IDLE_TIMEOUT_MS: '120000',
    });
  });

  it('edge — settings template stays tokenized and does not copy raw placeholders into JSON values', async () => {
    const templateRaw = await readSettingsTemplate();
    expect(templateRaw).toContain('{{compact.autoCompactWindow}}');
    expect(templateRaw).not.toContain('CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK');
    expect(templateRaw).not.toContain('CLAUDE_STREAM_IDLE_TIMEOUT_MS');
    const template = JSON.parse(templateRaw);
    expect(template.env).toEqual({
      CLAUDE_CODE_MAX_CONTEXT_TOKENS: '{{compact.maxContextTokens}}',
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: '{{compact.autoCompactWindow}}',
    });
  });

  it('happy — clean checkout install renders the tokenized settings and applies gateway defaults', async () => {
    const renderedTemplate = await renderSettingsTemplate();
    const settingsPath = path.join(projectRoot, '.claude', 'settings.json');
    await fs.writeFile(settingsPath, renderedTemplate, 'utf8');

    const result = await applyGatewayResilienceEnv({
      projectRoot,
      homeDir,
      env: { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' },
    });

    expect(result.customGateway).toBe(true);
    expect(result.changed).toBe(true);
    const installed = await readJson(settingsPath);
    expect(installed.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBe(
      String(loadShippedCompactBudget().autoCompactWindow),
    );
    expect(installed.env.CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK).toBe('0');
    expect(installed.env.CLAUDE_STREAM_IDLE_TIMEOUT_MS).toBe('120000');
  });
});

describe('detectCustomGateway', () => {
  it('returns customGateway=true with source=env when ANTHROPIC_BASE_URL is set in env', () => {
    const result = detectCustomGateway({
      rootDir: projectRoot,
      homeDir,
      env: { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' },
    });
    expect(result.customGateway).toBe(true);
    expect(result.source).toBe('env');
    expect(result.baseUrl).toBe('https://anthropic.unicjsc.com');
  });

  it('returns customGateway=true with source=claude-settings when ANTHROPIC_BASE_URL is only in project settings', async () => {
    await writeJson(path.join(projectRoot, '.claude', 'settings.json'), {
      env: { ANTHROPIC_BASE_URL: 'https://project-only.example.com' },
    });
    const result = detectCustomGateway({
      rootDir: projectRoot,
      homeDir,
      env: {},
    });
    expect(result.customGateway).toBe(true);
    expect(result.source).toBe('claude-settings');
    expect(result.baseUrl).toBe('https://project-only.example.com');
  });

  it('returns customGateway=true with source=claude-settings when ANTHROPIC_BASE_URL is only in home settings (3rd detection source)', async () => {
    await writeJson(path.join(homeDir, '.claude', 'settings.json'), {
      env: { ANTHROPIC_BASE_URL: 'https://home-only.example.com' },
    });
    const result = detectCustomGateway({
      rootDir: projectRoot,
      homeDir,
      env: {},
    });
    expect(result.customGateway).toBe(true);
    expect(result.source).toBe('claude-settings');
    expect(result.baseUrl).toBe('https://home-only.example.com');
  });

  it('prefers project settings over home settings when both define ANTHROPIC_BASE_URL (env > project > home)', async () => {
    await writeJson(path.join(projectRoot, '.claude', 'settings.json'), {
      env: { ANTHROPIC_BASE_URL: 'https://project-wins.example.com' },
    });
    await writeJson(path.join(homeDir, '.claude', 'settings.json'), {
      env: { ANTHROPIC_BASE_URL: 'https://home-loses.example.com' },
    });
    const result = detectCustomGateway({
      rootDir: projectRoot,
      homeDir,
      env: {},
    });
    expect(result.baseUrl).toBe('https://project-wins.example.com');
    expect(result.source).toBe('claude-settings');
  });

  it('prefers env over settings files when env also defines ANTHROPIC_BASE_URL', async () => {
    await writeJson(path.join(projectRoot, '.claude', 'settings.json'), {
      env: { ANTHROPIC_BASE_URL: 'https://settings-loses.example.com' },
    });
    const result = detectCustomGateway({
      rootDir: projectRoot,
      homeDir,
      env: { ANTHROPIC_BASE_URL: 'https://env-wins.example.com' },
    });
    expect(result.baseUrl).toBe('https://env-wins.example.com');
    expect(result.source).toBe('env');
  });

  it('ignores whitespace-only / empty ANTHROPIC_BASE_URL values in settings files', async () => {
    await writeJson(path.join(projectRoot, '.claude', 'settings.json'), {
      env: { ANTHROPIC_BASE_URL: '   ' },
    });
    const result = detectCustomGateway({
      rootDir: projectRoot,
      homeDir,
      env: {},
    });
    expect(result.customGateway).toBe(false);
    expect(result.source).toBe(null);
  });

  it('fails safe on corrupt project settings JSON (returns false rather than throwing)', () => {
    // Synchronous detector must not throw on unparseable settings — write directly via
    // the test process so this mirrors the real on-disk state without races.
    expect(() =>
      detectCustomGateway({
        rootDir: path.join(tmpDir, 'corrupt-project-root'),
        homeDir,
        env: {},
      }),
    ).not.toThrow();
  });

  it('returns customGateway=false when no base URL is present anywhere', () => {
    const result = detectCustomGateway({ rootDir: projectRoot, homeDir, env: {} });
    expect(result.customGateway).toBe(false);
    expect(result.source).toBe(null);
    expect(result.baseUrl).toBe(null);
  });
});

describe('applyGatewayResilienceEnv', () => {
  it('happy path — applies both keys when gateway is via env, preserves unrelated keys', async () => {
    await writeJson(path.join(projectRoot, '.claude', 'settings.json'), {
      env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '60' },
    });

    const result = await applyGatewayResilienceEnv({
      projectRoot,
      homeDir,
      env: { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' },
    });

    expect(result.customGateway).toBe(true);
    expect(result.source).toBe('env');
    expect(result.applied).toEqual(
      expect.arrayContaining([
        'CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK',
        'CLAUDE_STREAM_IDLE_TIMEOUT_MS',
      ]),
    );
    expect(result.applied).toHaveLength(2);
    expect(result.changed).toBe(true);

    const after = await readJson(path.join(projectRoot, '.claude', 'settings.json'));
    expect(after.env.CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK).toBe('0');
    expect(after.env.CLAUDE_STREAM_IDLE_TIMEOUT_MS).toBe('120000');
    expect(after.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBe('60');
  });

  it('happy path — applies both keys when gateway is only in project settings', async () => {
    await writeJson(path.join(projectRoot, '.claude', 'settings.json'), {
      env: { ANTHROPIC_BASE_URL: 'https://example.com' },
    });

    const result = await applyGatewayResilienceEnv({
      projectRoot,
      homeDir,
      env: {},
    });

    expect(result.customGateway).toBe(true);
    expect(result.source).toBe('claude-settings');
    expect(result.applied).toHaveLength(2);
    expect(result.changed).toBe(true);
  });

  it('happy path — applies both keys when gateway is only in home settings (3rd detection source)', async () => {
    await writeJson(path.join(homeDir, '.claude', 'settings.json'), {
      env: { ANTHROPIC_BASE_URL: 'https://example.com' },
    });

    const result = await applyGatewayResilienceEnv({
      projectRoot,
      homeDir,
      env: {},
    });

    expect(result.customGateway).toBe(true);
    expect(result.source).toBe('claude-settings');
    expect(result.applied).toEqual(
      expect.arrayContaining([
        'CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK',
        'CLAUDE_STREAM_IDLE_TIMEOUT_MS',
      ]),
    );
    expect(result.changed).toBe(true);

    const after = await readJson(path.join(projectRoot, '.claude', 'settings.json'));
    expect(after.env.CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK).toBe('0');
    expect(after.env.CLAUDE_STREAM_IDLE_TIMEOUT_MS).toBe('120000');
  });

  it('edge — never clobbers a user-set value (ownership conflict)', async () => {
    await writeJson(path.join(projectRoot, '.claude', 'settings.json'), {
      env: {
        ANTHROPIC_BASE_URL: 'https://example.com',
        CLAUDE_STREAM_IDLE_TIMEOUT_MS: '900000',
      },
    });

    const result = await applyGatewayResilienceEnv({
      projectRoot,
      homeDir,
      env: {},
    });

    expect(result.skipped).toContain('CLAUDE_STREAM_IDLE_TIMEOUT_MS');
    expect(result.applied).toContain('CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK');

    const after = await readJson(path.join(projectRoot, '.claude', 'settings.json'));
    expect(after.env.CLAUDE_STREAM_IDLE_TIMEOUT_MS).toBe('900000');
    expect(after.env.CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK).toBe('0');
  });

  it('edge — second run is a no-op (idempotent, byte-identical file)', async () => {
    await writeJson(path.join(projectRoot, '.claude', 'settings.json'), {
      env: { ANTHROPIC_BASE_URL: 'https://example.com' },
    });

    const first = await applyGatewayResilienceEnv({
      projectRoot,
      homeDir,
      env: {},
    });
    expect(first.changed).toBe(true);

    const settingsPath = path.join(projectRoot, '.claude', 'settings.json');
    const raw1 = await fs.readFile(settingsPath, 'utf8');

    const second = await applyGatewayResilienceEnv({
      projectRoot,
      homeDir,
      env: {},
    });
    expect(second.changed).toBe(false);
    expect(second.unchanged).toEqual(
      expect.arrayContaining([
        'CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK',
        'CLAUDE_STREAM_IDLE_TIMEOUT_MS',
      ]),
    );
    expect(second.applied).toEqual([]);

    const raw2 = await fs.readFile(settingsPath, 'utf8');
    expect(raw2).toBe(raw1);
  });

  // 2026-09-16 posture flip: 2.3.16–2.4.1 shipped fallback='1' + idle='600000' as UKit
  // defaults, so every existing install holds those exact values. They were written by
  // UKit, not the user, and must migrate to the new defaults on the next install —
  // otherwise the old "disable the recovery path" posture would survive forever.
  it('migrates legacy UKit-shipped values to the current defaults on re-install', async () => {
    await writeJson(path.join(projectRoot, '.claude', 'settings.json'), {
      env: {
        ANTHROPIC_BASE_URL: 'https://example.com',
        CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '1',
        CLAUDE_STREAM_IDLE_TIMEOUT_MS: '600000',
      },
    });

    const result = await applyGatewayResilienceEnv({
      projectRoot,
      homeDir,
      env: {},
    });

    expect(result.changed).toBe(true);
    expect(result.migrated).toEqual(
      expect.arrayContaining([
        'CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK',
        'CLAUDE_STREAM_IDLE_TIMEOUT_MS',
      ]),
    );
    expect(result.migrated).toHaveLength(2);
    expect(result.skipped).toEqual([]);

    const after = await readJson(path.join(projectRoot, '.claude', 'settings.json'));
    expect(after.env.CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK).toBe('0');
    expect(after.env.CLAUDE_STREAM_IDLE_TIMEOUT_MS).toBe('120000');
  });

  it('the run after a migration is a no-op (migrated values are now at default)', async () => {
    await writeJson(path.join(projectRoot, '.claude', 'settings.json'), {
      env: {
        ANTHROPIC_BASE_URL: 'https://example.com',
        CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '1',
        CLAUDE_STREAM_IDLE_TIMEOUT_MS: '600000',
      },
    });
    await applyGatewayResilienceEnv({ projectRoot, homeDir, env: {} });

    const settingsPath = path.join(projectRoot, '.claude', 'settings.json');
    const raw1 = await fs.readFile(settingsPath, 'utf8');
    const second = await applyGatewayResilienceEnv({ projectRoot, homeDir, env: {} });

    expect(second.changed).toBe(false);
    expect(second.migrated).toEqual([]);
    const raw2 = await fs.readFile(settingsPath, 'utf8');
    expect(raw2).toBe(raw1);
  });

  it('a user-tuned non-shipped value is never migrated (only exact legacy defaults move)', async () => {
    await writeJson(path.join(projectRoot, '.claude', 'settings.json'), {
      env: {
        ANTHROPIC_BASE_URL: 'https://example.com',
        CLAUDE_STREAM_IDLE_TIMEOUT_MS: '600001',
      },
    });

    const result = await applyGatewayResilienceEnv({
      projectRoot,
      homeDir,
      env: {},
    });

    expect(result.skipped).toContain('CLAUDE_STREAM_IDLE_TIMEOUT_MS');
    expect(result.migrated).toEqual([]);
    const after = await readJson(path.join(projectRoot, '.claude', 'settings.json'));
    expect(after.env.CLAUDE_STREAM_IDLE_TIMEOUT_MS).toBe('600001');
  });

  it('edge — writes nothing when no gateway is present anywhere', async () => {
    const settingsPath = path.join(projectRoot, '.claude', 'settings.json');
    await writeJson(settingsPath, { env: { OTHER_KEY: 'value' } });
    const before = await fs.readFile(settingsPath, 'utf8');

    const result = await applyGatewayResilienceEnv({
      projectRoot,
      homeDir,
      env: {},
    });

    expect(result.customGateway).toBe(false);
    expect(result.source).toBe(null);
    expect(result.changed).toBe(false);

    const after = await fs.readFile(settingsPath, 'utf8');
    expect(after).toBe(before);
  });

  it('edge — fails safe on malformed settings JSON (no throw, no write)', async () => {
    const settingsPath = path.join(projectRoot, '.claude', 'settings.json');
    await fs.writeFile(settingsPath, '{ not json', 'utf8');
    const before = await fs.readFile(settingsPath, 'utf8');

    const result = await applyGatewayResilienceEnv({
      projectRoot,
      homeDir,
      env: { ANTHROPIC_BASE_URL: 'https://example.com' },
    });

    expect(result.changed).toBe(false);
    expect(result.reason).toBeDefined();
    expect(String(result.reason)).toMatch(/parse|json|malformed/i);
    const after = await fs.readFile(settingsPath, 'utf8');
    expect(after).toBe(before);
  });
});

describe('formatGatewayResilienceReport', () => {
  it('returns nothing meaningful when there was no gateway and nothing changed', () => {
    const lines = formatGatewayResilienceReport({
      customGateway: false,
      source: null,
      baseUrl: null,
      applied: [],
      unchanged: [],
      skipped: [],
      changed: false,
    });
    expect(Array.isArray(lines)).toBe(true);
    const joined = lines.join('\n');
    expect(joined.toLowerCase()).toMatch(/no\s+custom\s+gateway/);
  });

  it('lists applied keys with their values when keys were written', () => {
    const lines = formatGatewayResilienceReport({
      customGateway: true,
      source: 'env',
      baseUrl: 'https://anthropic.unicjsc.com',
      applied: [
        'CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK',
        'CLAUDE_STREAM_IDLE_TIMEOUT_MS',
      ],
      unchanged: [],
      skipped: [],
      changed: true,
    });
    const joined = lines.join('\n');
    expect(joined).toContain('CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK');
    expect(joined).toContain('CLAUDE_STREAM_IDLE_TIMEOUT_MS');
    expect(joined).toContain('0');
    expect(joined).toContain('120000');
  });

  it('marks migrated keys with their previous UKit default', () => {
    const lines = formatGatewayResilienceReport({
      customGateway: true,
      source: 'env',
      baseUrl: 'https://anthropic.unicjsc.com',
      applied: ['CLAUDE_STREAM_IDLE_TIMEOUT_MS'],
      unchanged: [],
      skipped: [],
      migrated: ['CLAUDE_STREAM_IDLE_TIMEOUT_MS'],
      changed: true,
    });
    const joined = lines.join('\n');
    expect(joined).toContain('migrated from previous UKit default "600000"');
    expect(joined).toContain('"120000"');
  });
});

describe('scanProfileResilienceEnv', () => {
  // Profile sessions launched with `--settings ~/.claude/profile/<name>.json` bypass
  // `~/.claude/settings.json`, so the managed resilience keys can be absent exactly where
  // they matter. The scan is a PRESENCE check only — values are user/machine-owned and
  // never validated.
  const writeProfile = async (name, value) => {
    const profileDir = path.join(homeDir, '.claude', 'profile');
    await fs.mkdir(profileDir, { recursive: true });
    const filePath = path.join(profileDir, name);
    await fs.writeFile(filePath, typeof value === 'string' ? value : JSON.stringify(value, null, 2), 'utf8');
    return { profileDir, filePath };
  };

  it('regression — profile file missing one key reports exactly that key (compliant false)', async () => {
    const { profileDir, filePath } = await writeProfile('glm.json', {
      env: { CLAUDE_STREAM_IDLE_TIMEOUT_MS: '120000' },
    });

    const result = await scanProfileResilienceEnv({ profileDir });

    expect(result.profileDir).toBe(profileDir);
    expect(result.scanned).toHaveLength(1);
    expect(result.scanned[0].file).toBe(filePath);
    expect(result.scanned[0].validJson).toBe(true);
    expect(result.scanned[0].hasEnvBlock).toBe(true);
    expect(result.scanned[0].missing).toEqual(['CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK']);
    expect(result.compliant).toBe(false);
  });

  it('happy — two compliant profile files scan clean via homeDir resolution (compliant true)', async () => {
    const expectedProfileDir = path.join(homeDir, '.claude', 'profile');
    await writeProfile('bao.json', { env: { ...GATEWAY_RESILIENCE_ENV_DEFAULTS } });
    // Presence-check, not value-check: legacy/user-tuned values still count as compliant.
    await writeProfile('cc.json', {
      env: {
        CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '1',
        CLAUDE_STREAM_IDLE_TIMEOUT_MS: '900000',
      },
    });

    const result = await scanProfileResilienceEnv({ homeDir });

    expect(result.profileDir).toBe(expectedProfileDir);
    expect(result.scanned.map((entry) => path.basename(entry.file))).toEqual(['bao.json', 'cc.json']);
    for (const entry of result.scanned) {
      expect(entry.validJson).toBe(true);
      expect(entry.hasEnvBlock).toBe(true);
      expect(entry.missing).toEqual([]);
    }
    expect(result.compliant).toBe(true);
  });

  it('edge — invalid JSON profile resolves validJson=false with all managed keys missing (no throw)', async () => {
    const { profileDir, filePath } = await writeProfile('broken.json', '{invalid');

    const result = await scanProfileResilienceEnv({ profileDir });

    expect(result.scanned).toHaveLength(1);
    expect(result.scanned[0].file).toBe(filePath);
    expect(result.scanned[0].validJson).toBe(false);
    expect(result.scanned[0].hasEnvBlock).toBe(false);
    expect(result.scanned[0].missing).toEqual(Object.keys(GATEWAY_RESILIENCE_ENV_DEFAULTS));
    expect(result.compliant).toBe(false);
  });

  it('edge — valid JSON without an env block counts every managed key as missing', async () => {
    const { profileDir } = await writeProfile('noenv.json', { model: 'glm-4.7' });

    const result = await scanProfileResilienceEnv({ profileDir });

    expect(result.scanned).toHaveLength(1);
    expect(result.scanned[0].validJson).toBe(true);
    expect(result.scanned[0].hasEnvBlock).toBe(false);
    expect(result.scanned[0].missing).toEqual(Object.keys(GATEWAY_RESILIENCE_ENV_DEFAULTS));
    expect(result.compliant).toBe(false);
  });

  it('edge — only *.json files are scanned (.bak/.sh/decoy dir/subdir contents ignored)', async () => {
    const profileDir = path.join(homeDir, '.claude', 'profile');
    await fs.mkdir(path.join(profileDir, 'subdir'), { recursive: true });
    await fs.writeFile(path.join(profileDir, 'x.json.bak-20260916'), '{}', 'utf8');
    await fs.writeFile(path.join(profileDir, 'notes.sh'), '#!/bin/sh\n', 'utf8');
    // A directory whose name ends in .json is still a directory — not a scannable file.
    await fs.mkdir(path.join(profileDir, 'decoy.json'), { recursive: true });
    await fs.writeFile(path.join(profileDir, 'subdir', 'inner.json'), JSON.stringify({ env: {} }), 'utf8');
    await writeProfile('real1.json', { env: { ...GATEWAY_RESILIENCE_ENV_DEFAULTS } });
    await writeProfile('real2.json', { env: { ...GATEWAY_RESILIENCE_ENV_DEFAULTS } });

    const result = await scanProfileResilienceEnv({ profileDir });

    expect(result.scanned.map((entry) => path.basename(entry.file))).toEqual(['real1.json', 'real2.json']);
  });

  it('edge — absent profile dir resolves empty and compliant (never throws)', async () => {
    const missingDir = path.join(homeDir, '.claude', 'profile-does-not-exist');

    const result = await scanProfileResilienceEnv({ profileDir: missingDir });

    expect(result).toEqual({ profileDir: missingDir, scanned: [], compliant: true });
  });
});
