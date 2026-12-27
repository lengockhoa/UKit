#!/usr/bin/env node
// Embed one short descriptor per indexed file through the configured embedding endpoint
// (UKIT_INDEX_EMBED_URL or the unic-decision gateway; OpenAI-compatible /v1/embeddings).
// PRIVACY: this sends file text (path, symbol names, leading comment; at most ~240 characters per
// file; descriptors containing a secret value are skipped) to that endpoint. Running this script
// in the foreground IS the per-repo opt-in: the manifest is marked optIn and `ukit install` / the
// git-hook index refresh then keep it current with --background (UKIT_INDEX_EMBED_AUTO=0 disables
// that; index.semanticEmbed=true in .ukit/storage/config.json or UKIT_INDEX_EMBED_AUTO=1 also opt in).
// Never run inline in a hook.
// Usage: node .claude/ukit/index/embed-index.mjs [--dims N] [--root DIR] [--rebuild] [--background]
//   --rebuild:    ignore existing vectors and embed everything again.
//   --background: single-instance (lock in .cache/index/embed.lock), output appended to
//                 .cache/index/embed.log, exits quietly when the lane is off or a build is running
//                 (a start that finds a live holder leaves .cache/index/embed.pending; the holder
//                 runs one more pass). Skips runs that would embed more than UKIT_EMBEDDING_MAX_AUTO
//                 (default 3000) documents.
import fs from 'node:fs';
import path from 'node:path';
import {
  buildSemanticVectors, embedConfig, embedOptedIn, embedSourceLabel, acquireEmbedLock, releaseEmbedLock, SEMANTIC_PENDING,
} from './lib/semantic-lane.mjs';

const args = process.argv.slice(2);
// A foreground run is the opt-in and sends data: a command line this script does not understand (`--help`, a typo,
// `--root=DIR`, a flag without its value) must never start one.
const USAGE = 'Usage: node .claude/ukit/index/embed-index.mjs [--dims N] [--root DIR] [--rebuild] [--background]';
if (args.includes('--help') || args.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}
for (let i = 0; i < args.length; i += 1) {
  const takesValue = args[i] === '--dims' || args[i] === '--root';
  if (takesValue && args[i + 1] && !args[i + 1].startsWith('--')) i += 1;
  else if (args[i] !== '--rebuild' && args[i] !== '--background') {
    console.error(`[ukit:index:embed] ${takesValue ? `${args[i]} needs a value` : `unknown argument: ${args[i]}`}\n${USAGE}`);
    process.exit(2);
  }
}
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const background = args.includes('--background');
const rebuild = args.includes('--rebuild');
const rootDir = path.resolve(flag('--root', process.cwd()));
const indexDir = path.join(rootDir, '.cache', 'index');
const logPath = path.join(indexDir, 'embed.log');
const pendingPath = path.join(indexDir, SEMANTIC_PENDING);
const LOG_MAX_BYTES = 64 * 1024;
const maxAuto = Number.parseInt(process.env.UKIT_EMBEDDING_MAX_AUTO ?? '', 10);
const MAX_AUTO = Number.isInteger(maxAuto) && maxAuto >= 0 ? maxAuto : 3000;

function log(line, isError = false) {
  if (!background) { (isError ? console.error : console.log)(line); return; }
  try {
    try { if (fs.statSync(logPath).size > LOG_MAX_BYTES) fs.truncateSync(logPath, 0); } catch { /* no log yet */ }
    fs.appendFileSync(logPath, `${new Date().toISOString()} ${line}\n`);
  } catch { /* logging is best effort */ }
}

const cfg = embedConfig();
if (background && !cfg) process.exit(0);
// Same opt-in as spawnBackgroundEmbed (AUTO=0 wins): a direct --background run must not send data either.
if (background && !embedOptedIn(rootDir)) process.exit(0);
if (background && !fs.existsSync(path.join(indexDir, 'files.json'))) process.exit(0);
const token = acquireEmbedLock(indexDir);
if (!token) {
  // A live holder exists: ask it for one more pass instead of racing it.
  try { fs.mkdirSync(indexDir, { recursive: true }); fs.writeFileSync(pendingPath, String(Date.now())); } catch { /* best effort */ }
  if (!background) console.error('[ukit:index:embed] another embed build is running for this repo; it will re-run once when done');
  process.exit(background ? 0 : 1);
}

async function pass(allowRebuild) {
  const started = Date.now();
  const result = await buildSemanticVectors({
    rootDir,
    dims: Number.parseInt(flag('--dims', '0'), 10) || 0,
    rebuild: allowRebuild,
    optIn: !background,
    maxEmbed: background ? MAX_AUTO : 0,
    probeUnchanged: !background, // background no-change refresh: zero requests
  });
  if (result.overBudget) {
    log(`[ukit:index:embed] ${result.toEmbed} documents exceed UKIT_EMBEDDING_MAX_AUTO=${MAX_AUTO}; skipped (run \`node .claude/ukit/index/embed-index.mjs\` in the foreground to build)`);
  } else if (result.deferred) {
    log('[ukit:index:embed] another writer committed first; deferred to the next pass');
  } else {
    const note = result.rebuilt ? ' (embedding contract changed; store rebuilt)' : '';
    log(`[ukit:index:embed] ${result.embedded} embedded, ${result.reused} reused, ${result.files} files, dims=${result.dims}, ${result.bytes} bytes, ${Date.now() - started} ms${note}`);
  }
}

let failed = false;
try {
  if (cfg) log(`[ukit:index:embed] sending file descriptors (path, symbols, leading comment) to ${embedSourceLabel(cfg)}`);
  await pass(rebuild);
  if (fs.existsSync(pendingPath)) {
    // Exactly one follow-up pass.
    try { fs.rmSync(pendingPath, { force: true }); } catch { /* best effort */ }
    await pass(false);
  }
} catch (error) {
  failed = true;
  log(`[ukit:index:embed] ${error && error.message ? error.message : error}`, true);
  process.exitCode = 1;
} finally {
  releaseEmbedLock(indexDir, token);
}
// A marker written between the last check and the release would otherwise be lost: look once
// more after the release, take the lock again and run at most one late pass. Never after an
// error (no retry loop against a failing provider) and never more than once.
if (!failed && fs.existsSync(pendingPath)) {
  const late = acquireEmbedLock(indexDir);
  if (late) {
    try {
      try { fs.rmSync(pendingPath, { force: true }); } catch { /* best effort */ }
      await pass(false);
    } catch (error) {
      log(`[ukit:index:embed] ${error && error.message ? error.message : error}`, true);
      process.exitCode = 1;
    } finally {
      releaseEmbedLock(indexDir, late);
    }
  }
}
