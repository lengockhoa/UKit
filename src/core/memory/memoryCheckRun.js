// memoryCheckRun.js — `ukit memory check [--json] [--file <rel>]...` runner (3.5.4).
// Binds the shared checker (memoryCheck.js) to the real engine, secret scanner and config.
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { loadSensitiveAllowlist, scanText } from '../sensitiveValueScanner.js';
import { checkMemorySources } from './memoryCheck.js';
import { expandMemorySources, normalizeMemorySources, parseMarkdownBullets, tokenize } from './recallEngine.js';

export async function runMemoryCheck(projectRoot, args = []) {
  const json = args.includes('--json');
  const files = [];
  for (let i = 0; i < args.length; i += 1) if (args[i] === '--file' && args[i + 1]) files.push(args[i + 1]);
  const config = await loadRuntimeConfig(projectRoot).catch(() => ({}));
  const allowlistHashes = loadSensitiveAllowlist(config);
  const res = await checkMemorySources(projectRoot, {
    sources: await expandMemorySources(projectRoot, normalizeMemorySources(config)),
    engine: { tokenize, parseMarkdownBullets },
    scan: (text) => scanText(text, { allowlistHashes }),
    files: files.length > 0 ? files : null,
  });
  if (json) return { ok: res.ok, output: JSON.stringify(res, null, 2) };
  const rows = [
    `[UKit] memory check: ${res.ok ? 'OK' : 'VIOLATIONS'} — ${res.stats.files} file(s), ${res.stats.bullets} note(s), core ${res.stats.coreLines} lines / ${res.stats.coreBytes} bytes`,
    ...res.violations.map((v) => `  violation ${v.file}:${v.line} ${v.code} — ${v.message}`),
  ];
  if (res.warnings.length > 0) rows.push(`  ${res.warnings.length} warning(s) (notes naming no existing file); \`--json\` lists them`);
  return { ok: res.ok, output: rows.join('\n') };
}
