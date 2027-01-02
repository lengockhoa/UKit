// Cap23 guards (requirements 049, 103-108, 114-119, 536): Code Mode never writes gateway endpoint/auth/model-routing config,
// holds no network client, and turning it on or off touches neither routing nor credentials. Static scans plus a real enable/disable.
// Cases: 9
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectNativeCodeMode } from '../../src/core/codeModeRegistration.js';
import { runCodeMode } from '../../src/cli/commands/codemode.js';
import { cleanTemp, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const TEMPLATE = path.resolve('template_project/.claude/ukit/codemode');
const SOURCES = [
  ...fs.readdirSync(TEMPLATE).filter((n) => n.endsWith('.mjs')).map((n) => path.join(TEMPLATE, n)),
  path.resolve('native/crates/ukit-codemode/src/prelude.js'),
  path.resolve('src/core/codeModeRegistration.js'),
  path.resolve('src/cli/commands/codemode.js'),
];
const code = (f) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const NETWORK_MODULE = /from\s+['"](?:node:)?(?:https?|http2|net|tls|dns(?:\/promises)?|dgram|undici|axios|node-fetch|got|ws|socket\.io-client)['"]|require\(\s*['"](?:node:)?(?:https?|net|tls|dns|dgram)['"]/;
const NETWORK_CALL = /\bfetch\s*\(|XMLHttpRequest|\bWebSocket\b|\bEventSource\b|\bnavigator\.sendBeacon\b/;
const GATEWAY = /UKIT_DECISION_BASE_URL|OPENAI_BASE_URL|ANTHROPIC_BASE_URL|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_API_KEY|OPENAI_API_KEY|9router|unic-(?:smart|code|lite|decision)|openai\.unicjsc/i;
// host credential stores; tools.mjs lists .netrc/.env etc. only as names its walker must SKIP, which protects them
const CREDENTIAL_FILE = /\.credentials\.json|\.claude\.json|(?<![\w-])auth\.json|keychain/i;

describe('Code Mode holds no network client (114-119)', () => {
  it('no runtime module, the sandbox prelude, the registration or the CLI imports a network module or calls fetch/WebSocket', () => {
    for (const f of SOURCES) {
      const src = code(f);
      expect(NETWORK_MODULE.test(src), `${path.basename(f)} imports a network module`).toBe(false);
      expect(NETWORK_CALL.test(src), `${path.basename(f)} opens a network call`).toBe(false);
    }
  });

  it('the native crate depends on no HTTP or socket crate', () => {
    const toml = fs.readFileSync(path.resolve('native/crates/ukit-codemode/Cargo.toml'), 'utf8');
    const deps = toml.slice(toml.indexOf('[dependencies]'));
    expect(deps).not.toMatch(/\b(?:reqwest|hyper|ureq|curl|isahc|surf|attohttpc|tokio|mio|socket2|openssl|rustls|native-tls|tungstenite)\b/);
  });

  it('no module names a gateway endpoint, gateway credential variable or logical model alias (103-108, 115-118)', () => {
    for (const f of SOURCES) expect(GATEWAY.test(code(f)), `${path.basename(f)} names gateway configuration`).toBe(false);
  });

  it('no module names a credential file (536)', () => {
    for (const f of SOURCES) expect(CREDENTIAL_FILE.test(code(f)), `${path.basename(f)} names a credential file`).toBe(false);
  });
});

const ROUTING = {
  models: { 'unic-smart': 'claude-opus', 'unic-code': 'claude-sonnet', 'unic-lite': 'claude-haiku' },
  subagents: { smallTaskModel: 'unic-lite' },
  solReview: { reviewerModel: 'sol-alias' },
  decision: { baseUrl: 'https://gateway.example.test', model: 'unic-decision' },
  orchestration: { bindInheritingDispatch: true },
};
const SETTINGS = { env: { ANTHROPIC_BASE_URL: 'https://gw.example.test', ANTHROPIC_AUTH_TOKEN: 'secret-token-123', ANTHROPIC_MODEL: 'unic-code' }, model: 'unic-code' };
const AGENT = '---\nname: x\nmodel: unic-smart\n---\nbody\n';

function installedProject(extra = {}) {
  const p = mkProject({
    '.ukit/storage/config.json': JSON.stringify(ROUTING),
    '.claude/settings.json': JSON.stringify(SETTINGS),
    '.claude/agents/x.md': AGENT,
    '.claude/.credentials.json': '{"claudeAiOauth":{"accessToken":"tok-abc"}}',
    ...extra,
  });
  fs.mkdirSync(path.join(p.root, '.claude/ukit/runtime'), { recursive: true });
  fs.cpSync(TEMPLATE, path.join(p.root, '.claude/ukit/codemode'), { recursive: true });
  fs.copyFileSync(path.resolve('template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs'), path.join(p.root, '.claude/ukit/runtime/sensitive-value-scanner.mjs'));
  fs.mkdirSync(path.join(p.root, '.claude/ukit/runtime/mission'), { recursive: true });
  fs.copyFileSync(path.resolve('template_project/.claude/ukit/runtime/mission/hostproc.mjs'), path.join(p.root, '.claude/ukit/runtime/mission/hostproc.mjs')); // filelock.mjs imports it
  return p;
}
const snapshot = (root, rels) => Object.fromEntries(rels.map((r) => [r, fs.existsSync(path.join(root, r)) ? fs.readFileSync(path.join(root, r), 'utf8') : null]));
const PROTECTED = ['.claude/settings.json', '.claude/agents/x.md', '.claude/.credentials.json'];
const cli = (root, ...argv) => runCodeMode({ projectRoot: root, argv, log: () => {} });

describe('enable and disable leave routing and credentials alone (049, 103-108, 536)', () => {
  it('enable then disable keep every routing and auth value byte-equal; only the codeMode key of config.json changes', async () => {
    const { root } = installedProject();
    const before = snapshot(root, PROTECTED);
    await cli(root, 'enable');
    const during = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/config.json'), 'utf8'));
    expect(during.codeMode.enabled).toBe(true);
    const { codeMode: _on, ...restOn } = during;
    expect(restOn).toEqual(ROUTING);
    await cli(root, 'disable');
    const after = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/config.json'), 'utf8'));
    expect(after.codeMode.enabled).toBe(false);
    const { codeMode: _off, ...restOff } = after;
    expect(restOff).toEqual(ROUTING);
    expect(snapshot(root, PROTECTED)).toEqual(before);
  });

  it('the logical model names unic-smart, unic-code and unic-lite keep their routing across enable and disable (106-108)', async () => {
    const { root } = installedProject();
    await cli(root, 'enable');
    await cli(root, 'disable');
    const cfg = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/config.json'), 'utf8'));
    expect(cfg.models).toEqual(ROUTING.models);
    expect(cfg.subagents.smallTaskModel).toBe('unic-lite');
    expect(fs.readFileSync(path.join(root, '.claude/agents/x.md'), 'utf8')).toContain('model: unic-smart');
  });

  it('the only files enable touches are config.json, the codemode storage dir and the MCP registration files', async () => {
    const { root } = installedProject();
    const list = () => { const out = new Map(); const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out.set(path.relative(root, f).split(path.sep).join('/'), fs.readFileSync(f, 'utf8')); } }; walk(root); return out; };
    const before = list();
    await cli(root, 'enable');
    const after = list();
    const changed = [...after.keys()].filter((k) => before.get(k) !== after.get(k));
    for (const k of changed) expect(k, `${k} changed`).toMatch(/^(?:\.ukit\/storage\/|\.mcp\.json$|\.codex\/config\.toml$)/);
    for (const k of before.keys()) expect(after.has(k), `${k} removed`).toBe(true);
  });

  it('native Code Mode detection reads only flag names: it returns the variable name, never a credential value, and writes nothing (536)', async () => {
    const { root, home } = installedProject();
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    const settings = JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: 'tok-should-not-leak', CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' } });
    fs.writeFileSync(path.join(home, '.claude', 'settings.json'), settings);
    const r = await detectNativeCodeMode({ env: {}, home });
    expect(r).toEqual({ detected: true, source: 'settings', key: 'CLAUDE_CODE_EXPERIMENTAL_CODE_MODE' });
    expect(JSON.stringify(r)).not.toContain('tok-should-not-leak');
    expect(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8')).toBe(settings);
    expect(root).toBeTruthy();
  });

  it('enable and disable with auth variables in the environment never copy them into a file it writes (536)', async () => {
    const { root } = installedProject();
    const saved = { a: process.env.ANTHROPIC_AUTH_TOKEN, b: process.env.ANTHROPIC_API_KEY };
    process.env.ANTHROPIC_AUTH_TOKEN = 'env-secret-AAA'; process.env.ANTHROPIC_API_KEY = 'env-secret-BBB';
    try {
      await cli(root, 'enable');
      await cli(root, 'disable');
    } finally {
      for (const [k, v] of [['ANTHROPIC_AUTH_TOKEN', saved.a], ['ANTHROPIC_API_KEY', saved.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
    const written = ['.ukit/storage/config.json', '.mcp.json'].map((r) => (fs.existsSync(path.join(root, r)) ? fs.readFileSync(path.join(root, r), 'utf8') : '')).join('\n');
    const storage = path.join(root, '.ukit/storage/codemode');
    const stored = fs.existsSync(storage) ? fs.readdirSync(storage).map((n) => fs.readFileSync(path.join(storage, n), 'utf8')).join('\n') : '';
    expect(written + stored).not.toMatch(/env-secret-(?:AAA|BBB)/);
  });
});
