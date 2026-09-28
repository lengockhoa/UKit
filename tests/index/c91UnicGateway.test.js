// TASK-C91-021 (W3-UG1/W3-UG2): `unic-gateway.mjs` decides UNIC mode by host.
// W3-UG1 — a bare substring match admitted spoofed hosts like
// `unicjsc.com.evil.example`; the probe must match the URL hostname exactly
// (`unicjsc.com` or a `*.unicjsc.com` subdomain). W3-UG2 — the outer catch in
// `detectUnicGateway` forced `aliasAvailable: false`, turning transport
// silence into a denial of the vision lane, contrary to the 2026-09-11
// "silence must not deny the vision lane" contract: silence maps to
// `aliasAvailable: true` + `catalogListed: null` ("unverified"), never false.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const loadModule = () => import('../../template_project/.claude/ukit/index/unic-gateway.mjs');

let workRoot;
let homeDir;
let savedBaseUrl;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c91gw-root-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c91gw-home-'));
  savedBaseUrl = process.env.ANTHROPIC_BASE_URL;
  delete process.env.ANTHROPIC_BASE_URL;
});

afterEach(async () => {
  if (savedBaseUrl === undefined) delete process.env.ANTHROPIC_BASE_URL;
  else process.env.ANTHROPIC_BASE_URL = savedBaseUrl;
  await fs.rm(workRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

async function writeClaudeBaseUrl(baseDir, baseUrl) {
  const settingsPath = path.join(baseDir, '.claude', 'settings.json');
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  await fs.writeFile(
    settingsPath,
    JSON.stringify({ env: { ANTHROPIC_BASE_URL: baseUrl } }),
    'utf8',
  );
}

describe('unic-gateway.mjs host match (W3-UG1)', () => {
  it('spoofed superdomain host https://unicjsc.com.evil.example/v1 is NOT a hit', async () => {
    process.env.ANTHROPIC_BASE_URL = 'https://unicjsc.com.evil.example/v1';
    const mod = await loadModule();
    const out = mod.detectUnicGateway({ rootDir: workRoot, homeDir });
    expect(out.unicMode).toBe(false);
    expect(out.sources).toHaveLength(0);
  });

  it('token parked in a URL path does not trip the probe', async () => {
    process.env.ANTHROPIC_BASE_URL = 'http://localhost:8080/unicjsc.com/v1';
    const mod = await loadModule();
    const out = mod.detectUnicGateway({ rootDir: workRoot, homeDir });
    expect(out.unicMode).toBe(false);
  });

  it('token in the userinfo position does not trip the probe', async () => {
    process.env.ANTHROPIC_BASE_URL = 'https://unicjsc.com@evil.example/v1';
    const mod = await loadModule();
    const out = mod.detectUnicGateway({ rootDir: workRoot, homeDir });
    expect(out.unicMode).toBe(false);
  });

  it('unicjsc.com-looking project settings URL is rejected too', async () => {
    await writeClaudeBaseUrl(workRoot, 'https://unicjsc.com.evil.example/v1');
    const mod = await loadModule();
    const out = mod.detectUnicGateway({ rootDir: workRoot, homeDir });
    expect(out.unicMode).toBe(false);
  });

  it('real subdomain host anthropic.unicjsc.com still enables unicMode', async () => {
    process.env.ANTHROPIC_BASE_URL = 'https://anthropic.unicjsc.com';
    const mod = await loadModule();
    const out = mod.detectUnicGateway({ rootDir: workRoot, homeDir });
    expect(out.unicMode).toBe(true);
    expect(out.source).toBe('env');
  });

  it('bare apex host unicjsc.com enables unicMode', async () => {
    process.env.ANTHROPIC_BASE_URL = 'https://unicjsc.com/v1';
    const mod = await loadModule();
    const out = mod.detectUnicGateway({ rootDir: workRoot, homeDir });
    expect(out.unicMode).toBe(true);
    expect(out.source).toBe('env');
  });

  it('project settings with a real host still count', async () => {
    await writeClaudeBaseUrl(workRoot, 'https://openai.unicjsc.com/v1');
    const mod = await loadModule();
    const out = mod.detectUnicGateway({ rootDir: workRoot, homeDir });
    expect(out.unicMode).toBe(true);
    expect(out.source).toBe('claude-settings');
  });
});

describe('unic-gateway.mjs vision-lane silence contract (W3-UG2)', () => {
  it('probe transport failure → aliasAvailable stays true, catalogListed null', async () => {
    const mod = await loadModule();
    // A non-string homeDir makes path.join throw inside detectUnicGateway's
    // catalog probe, forcing the outer catch — transport silence, not a real
    // probe answer. Silence must never deny the vision lane.
    const out = mod.detectUnicGateway({ rootDir: workRoot, homeDir: Symbol('dead') });
    expect(out.aliasAvailable).toBe(true);
    expect(out.catalogListed).toBeNull();
  });

  it('missing catalog (unverified) → aliasAvailable true, catalogListed null', async () => {
    const mod = await loadModule();
    const out = mod.detectUnicGateway({ rootDir: workRoot, homeDir });
    expect(out.aliasAvailable).toBe(true);
    expect(out.catalogListed).toBeNull();
  });
});
