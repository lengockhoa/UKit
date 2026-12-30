// memoryCheckRun.js — `ukit memory check [--json] [--file <rel>]...` runner (3.5.4).
// Binds the shared checker (memoryCheck.js) to the real engine, secret scanner and config.
import path from 'node:path';
import { typedPath } from '../projectRoot.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { loadSensitiveAllowlist, scanText } from '../sensitiveValueScanner.js';
import { checkMemorySources } from './memoryCheck.js';
import { checkTopics } from './topicPages.js';
import { expandMemorySources, normalizeMemorySources, parseMarkdownBullets, tokenize } from './recallEngine.js';

export async function runMemoryCheck(projectRoot, args = [], { cwd = projectRoot } = {}) {
  const json = args.includes('--json');
  const files = [];
  // `--file ./docs/MEMORY.md` or `docs\MEMORY.md` names the same source as `docs/MEMORY.md`: compare one spelling,
  // or the focus filter matches nothing and a file with violations reports OK.
  const spell = (p) => path.relative(path.resolve(projectRoot), path.resolve(projectRoot, p)).split(path.sep).join('/');
  for (let i = 0; i < args.length; i += 1) if (args[i] === '--file' && args[i + 1]) files.push(spell(typedPath(args[i + 1].replace(/\\/g, '/'), cwd, projectRoot)));
  const config = await loadRuntimeConfig(projectRoot).catch(() => ({}));
  const allowlistHashes = loadSensitiveAllowlist(config);
  const sources = await expandMemorySources(projectRoot, normalizeMemorySources(config));
  const res = await checkMemorySources(projectRoot, {
    sources,
    engine: { tokenize, parseMarkdownBullets },
    scan: (text) => scanText(text, { allowlistHashes }),
    files: files.length > 0 ? files : null,
  });
  // 3.5.5: topic pages (docs/memory/topics) share the check: size cap, line cap, secrets are
  // violations, a stale fingerprint is a warning. Skipped when the run is scoped with --file.
  if (files.length === 0) {
    const topics = await checkTopics(projectRoot, { scan: (text) => scanText(text, { allowlistHashes }) });
    res.violations.push(...topics.violations);
    res.warnings.push(...topics.warnings);
    res.stats.topicPages = topics.pages;
    if (topics.violations.length > 0) res.ok = false;
  }
  if (json) return { ok: res.ok, output: JSON.stringify(res, null, 2) };
  const rows = [
    `[UKit] memory check: ${res.ok ? 'OK' : 'VIOLATIONS'} — ${res.stats.files} file(s), ${res.stats.bullets} note(s), core ${res.stats.coreLines} lines / ${res.stats.coreBytes} bytes`,
    ...res.violations.map((v) => `  violation ${v.file}:${v.line} ${v.code} — ${v.message}`),
  ];
  for (const w of res.warnings.filter((x) => String(x.code).startsWith('topic-'))) rows.push(`  warning ${w.file} ${w.code} - ${w.message}`);
  const noteWarnings = res.warnings.filter((x) => !String(x.code).startsWith('topic-'));
  if (noteWarnings.length > 0) rows.push(`  ${noteWarnings.length} warning(s) (notes naming no existing file); \`--json\` lists them`);
  return { ok: res.ok, output: rows.join('\n') };
}
