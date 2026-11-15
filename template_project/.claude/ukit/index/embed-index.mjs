#!/usr/bin/env node
// Explicit, opt-in step: embed one short descriptor per indexed file through UKIT_INDEX_EMBED_URL
// (OpenAI-compatible /v1/embeddings). PRIVACY: this sends file text (path, symbol names, leading
// comment; at most ~240 characters per file) to that endpoint. Never part of index build/refresh
// and never run from a hook. Usage: node .claude/ukit/index/embed-index.mjs [--dims N] [--root DIR]
import path from 'node:path';
import { buildSemanticVectors, embedConfig } from './lib/semantic-lane.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
try {
  const cfg = embedConfig();
  if (cfg) console.log(`[ukit:index:embed] sending file descriptors (path, symbols, leading comment) to ${new URL(cfg.url).host}`);
  const started = Date.now();
  const result = await buildSemanticVectors({
    rootDir: path.resolve(flag('--root', process.cwd())),
    dims: Number.parseInt(flag('--dims', '0'), 10) || 0,
  });
  console.log(`[ukit:index:embed] ${result.embedded} embedded, ${result.reused} reused, ${result.files} files, dims=${result.dims}, ${result.bytes} bytes, ${Date.now() - started} ms`);
} catch (error) {
  console.error(`[ukit:index:embed] ${error && error.message ? error.message : error}`);
  process.exitCode = 1;
}
