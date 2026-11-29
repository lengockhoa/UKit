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
    const hits = [];
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      for (const re of patterns) if (re.test(text)) hits.push(`${path.relative(ROOT, f)} ~ ${re}`);
    }
    expect(hits).toEqual([]);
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
