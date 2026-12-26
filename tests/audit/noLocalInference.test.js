// Guard: UKit never ships or calls a local inference runtime; all model calls go to the configured gateway.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDecisionClient } from '../../src/decision/client.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SELF = fileURLToPath(import.meta.url);

describe('no local inference runtime', () => {
  it('package.json declares no local-inference dependency', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const banned = /^(ollama|node-llama-cpp|onnxruntime.*|@xenova\/.*|@huggingface\/transformers|mlx.*|llamaindex.*|llama-node|@llama-node\/.*)$/i;
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      expect(Object.keys(pkg[field] ?? {}).filter((n) => banned.test(n)), field).toEqual([]);
    }
  });

  it('source trees reference no local inference endpoint or runtime', () => {
    const patterns = [/localhost:11434/, /127\.0\.0\.1:11434/, /\bollama\b/i, /onnxruntime/, /@xenova/, /llama\.cpp/, /mlx_lm/];
    const files = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === '.git') continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(js|mjs|sh)$/.test(e.name) && p !== SELF) files.push(p);
      }
    };
    for (const d of ['src', 'bin', 'template_project/.claude/ukit']) {
      const abs = path.join(ROOT, d);
      if (fs.existsSync(abs)) walk(abs);
    }
    expect(files.length).toBeGreaterThan(50);
    // Reviewed exemptions: a detection pattern that names a runtime to inventory it in the scanned
    // project (never connects to it) is not a local-inference reference.
    const EXEMPT = { 'template_project/.claude/ukit/security/discover.mjs': [String(/\bollama\b/i)] };
    const hits = [];
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      const rel = path.relative(ROOT, f).split(path.sep).join('/');
      for (const re of patterns) if (re.test(text) && !(EXEMPT[rel] ?? []).includes(String(re))) hits.push(`${rel} ~ ${re}`);
    }
    expect(hits).toEqual([]);
  });

  // Zero-local-inference allowlist: every shipped/source file that can open an outbound connection
  // is listed here with its reason. A new call site fails this test until it is reviewed (remote
  // gateway only, consent/secret gates applied) and added on purpose.
  it('outbound network call sites are exactly the reviewed allowlist', () => {
    const ALLOW = {
      'src/decision/client.js': 'unic-decision -> configured gateway /v1/chat/completions',
      'template_project/.claude/ukit/index/unic-decision.mjs': 'installed mirror of the decision client',
      'template_project/.claude/ukit/index/lib/semantic-lane.mjs': 'unic-embedding -> configured gateway /v1/embeddings (consent + secret gates)',
      'src/core/gatewayProbe.js': 'gateway reachability probe (doctor/status)',
      'template_project/.claude/ukit/runtime/update-notice.mjs': 'UKit update reminder: one GET of registry.npmjs.org/@ngockhoale/ukit/latest per intervalHours in a detached child (no project data sent; CI/test runs skip)',
      'scripts/bench/decision-prompt-eval.mjs': 'maintainer eval against the configured gateway',
      'scripts/e2e/v5-four-cases-installed.mjs': 'maintainer V5-14 installed observation: loopback-only (127.0.0.1) stand-in npm registry for the publish case (not packaged)',
      'scripts/e2e/v5-goal22-cases.mjs': 'maintainer G22 live cases: `http.createServer` and a loopback URL appear only inside the text of a fixture project; the driver opens no connection of its own (not packaged)',
      'scripts/e2e/packed-registry.mjs': 'maintainer registry check of a packed release: loopback-only (127.0.0.1) registry serving the packed file, public metadata read once from npm (not packaged)',
      'scripts/e2e/v5-recommend-installed.mjs': 'maintainer V5-14 installed observation: loopback-only (127.0.0.1) replay gateway answering the decision request (not packaged)',
      'scripts/e2e/v5-scanfix-installed.mjs': 'maintainer V5-14 installed observation: loopback-only (127.0.0.1) advisory service stand-in for the security scan (not packaged)',
      'scripts/e2e/v5-update-installed.mjs': 'maintainer V5 update-from-predecessor evidence: loopback-only (127.0.0.1) local registry serving the candidate tarball for the @ngockhoale scope (not packaged)',
      'scripts/measure-decision-gateway.mjs': 'maintainer measurement (not packaged)',
      'scripts/e2e/real-v3-upgrade.mjs': 'maintainer v3->v4 upgrade e2e: loopback-only (127.0.0.1) local registry (not packaged)',
      'scripts/e2e/v5-director-playbook-live.mjs': 'maintainer V5-05/06 installed observation: loopback-only (127.0.0.1) registry proxy serving the candidate tarball as latest, everything else proxied to registry.npmjs.org (not packaged)',
      'scripts/e2e/lib/update-world.mjs': 'maintainer V5-11/17/19 journey world: loopback-only (127.0.0.1) registry stand-in for isolated HOME runs (not packaged)',
      'scripts/release/migration-check.mjs': 'maintainer predecessor->candidate migration check: loopback-only (127.0.0.1) local registry serving the candidate tarball (not packaged)',
      'scripts/release/migration-e2e.mjs': 'maintainer v3->v4 migration harness: loopback-only (127.0.0.1) local registry serving the packed checkout (not packaged)',
      'template_project/.claude/skills/canvas-design/scripts/fetch-fonts.mjs': 'skill asset: font download on explicit use',
      'template_project/.claude/skills/frontend-vue/composables/useRequest.js': 'skill example code for user apps',
      'template_project/.claude/ukit/security/intel.mjs': '/ukit:security public advisory feeds (OSV/NVD/KEV/EPSS/endoflife): package coordinates only, never source; --offline + cache',
      'template_project/.claude/ukit/security/acquire.mjs': '/ukit:security pinned scanner download from the registry URL, sha256-verified, allowNetwork gate',
      'template_project/.claude/ukit/security/runtime-probe.mjs': '/ukit:security owner-approved target only (scope allowlist, redirect/request/byte caps)',
      'template_project/.claude/ukit/security/security.mjs': '/ukit:security CLI injects fetch into intel/acquire/probe (no call of its own)',
      'template_project/.claude/ukit/index/uve-preflight.mjs': 'connect-and-close reachability check of the services the project itself declares in .ukit/storage/test-batches.json (requires.services); sends no data',
      'scripts/e2e/v5-uve-director-live.mjs': 'maintainer UVE installed observation: loopback-only (127.0.0.1) registry serving the candidate tarball to ukit update (not packaged)',
      'scripts/e2e/v5-uve-node10k-installed.mjs': 'maintainer UVE measurement: one connection attempt that proves the sandbox denies the network, sends no data (not packaged)',
      'scripts/bench/uve-semantic-live.mjs': 'maintainer measurement: wraps fetch to count the token usage of the configured gateway calls, makes no call of its own (not packaged)',
      'template_project/.claude/ukit/security/scope.mjs': 'node:net used only for isIP target classification; opens no socket',
    };
    const re = /globalThis\.fetch|\bfetch\(|from 'node:(?:https?|net|dgram)'|from '(?:https?|net|undici|axios|node-fetch)'|require\(['"](?:node:)?(?:https?|net)['"]\)/;
    const found = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === '.git' || e.name === '.ukit') continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(?:m?js|cjs|sh)$/.test(e.name) && p !== SELF && re.test(fs.readFileSync(p, 'utf8'))) found.push(path.relative(ROOT, p).split(path.sep).join('/'));
      }
    };
    for (const d of ['src', 'bin', 'scripts', 'template_project', 'template_user']) {
      const abs = path.join(ROOT, d);
      if (fs.existsSync(abs)) walk(abs);
    }
    expect(found.sort()).toEqual(Object.keys(ALLOW).sort());
  });

  it('a failing transport yields a typed fallback and only ever sees the configured base URL', async () => {
    const urls = [];
    const transport = async (url) => { urls.push(url); throw new Error('connect ECONNREFUSED'); };
    const client = createDecisionClient({
      config: { decisionPlane: { enabled: true, stage: 'shadow',
        checkpoints: { default: 'm', english: 'm', unknownLanguage: 'm' }, timeoutMs: 200,
        maxStateTokens: { multilingual: 1024, english: 512 }, circuitBreaker: { failureThreshold: 3, cooldownMs: 30000 } } },
      transport, projectRoot: ROOT, homeDir: path.join(ROOT, 'does-not-exist-home'),
      env: { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'token-abc' },
    });
    const result = await client.requestBatch({
      batchId: 'b1', boundary: 'preflight', statePacket: { stateVersion: 1, taskClass: 'fix' },
      questions: [{ decisionKey: 'route.intent-kind.v1', kind: 'choice', instruction: 'x', candidates: ['fix', 'docs'] }],
    });
    expect(result.status).not.toBe('accepted');
    expect(typeof result.fallbackCode === 'string' || result.answers?.every((a) => typeof a.fallbackCode === 'string')).toBe(true);
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u.startsWith('https://unic.example.test/')).toBe(true);
  });
});
