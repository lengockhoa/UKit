// `ukit memory topic build <dir>... | list | show <dir> | check [--json]` (3.5.5).
// Thin CLI runner over topicPages.js: gathers the memory notes that name paths
// (markdown bullets + active records) and writes/reads docs/memory/topics pages.
import { typedPath } from '../projectRoot.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { loadSensitiveAllowlist, scanText } from '../sensitiveValueScanner.js';
import { loadRecords } from './storeV2.js';
import { loadMarkdownDocs, normalizeMemorySources } from './recallEngine.js';
import {
  checkTopics, listTopics, readTopicPage, topicRel, validTopicDir, writeTopicPage,
} from './topicPages.js';

async function gatherNotes(projectRoot, config) {
  const notes = [];
  try {
    for (const d of await loadMarkdownDocs(projectRoot, normalizeMemorySources(config), { config })) notes.push({ ref: d.provenance, text: d.text });
  } catch { /* no markdown notes */ }
  try {
    for (const r of await loadRecords(projectRoot)) {
      if (r?.superseded_by || r?.status === 'archived' || r?.type === 'episode') continue;
      notes.push({ ref: `record:${r.id}`, text: String(r.text ?? ''), type: r.type });
    }
  } catch { /* no records */ }
  return notes;
}

export async function runTopicCommand(projectRoot, args = [], { cwd = projectRoot } = {}) {
  const [action, ...rest] = args;
  const dirs = rest.filter((a) => !a.startsWith('--')).map((dir) => typedPath(dir, cwd, projectRoot));
  const json = rest.includes('--json');
  if (action === 'build') {
    if (dirs.length === 0) return { ok: false, output: 'Usage: ukit memory topic build <dir> [<dir>...]' };
    const config = await loadRuntimeConfig(projectRoot).catch(() => ({}));
    const notes = await gatherNotes(projectRoot, config);
    const rows = [];
    let ok = true;
    for (const dir of dirs) {
      if (!validTopicDir(dir)) { ok = false; rows.push(`[UKit] rejected: ${dir} is not a repo-relative directory`); continue; }
      try {
        const built = await writeTopicPage(projectRoot, dir, notes);
        rows.push(`[UKit] topic built: ${built.rel} (${built.count} files, ${built.bytes} bytes)`);
      } catch (error) {
        ok = false;
        rows.push(`[UKit] topic not built: ${error.message}`);
      }
    }
    return { ok, output: rows.join('\n') };
  }
  if (action === 'list') {
    const topics = await listTopics(projectRoot);
    if (json) return { ok: true, output: JSON.stringify(topics, null, 2) };
    if (topics.length === 0) return { ok: true, output: '[UKit] no topic pages. Build one with `ukit memory topic build <dir>`.' };
    return { ok: true, output: topics.map((t) => `${t.rel}  ${t.dir}  ${t.missing ? 'MISSING-DIR' : t.stale ? 'STALE' : 'current'}${t.filled ? '  agent-notes' : ''}  ${t.bytes}B`).join('\n') };
  }
  if (action === 'show') {
    if (dirs.length !== 1) return { ok: false, output: 'Usage: ukit memory topic show <dir>' };
    const page = await readTopicPage(projectRoot, topicRel(dirs[0]));
    if (!page) return { ok: false, output: `[UKit] no topic page for ${dirs[0]} (expected ${topicRel(dirs[0])})` };
    const label = page.missing
      ? '[UKit] STALE: the described directory no longer exists. Do not rely on this page.\n'
      : page.stale ? '[UKit] STALE: the directory changed since this page was built. Verify before relying on it; rebuild with `ukit memory topic build`.\n' : '';
    return { ok: true, output: `${label}${page.text}` };
  }
  if (action === 'check') {
    const config = await loadRuntimeConfig(projectRoot).catch(() => ({}));
    const allowlistHashes = loadSensitiveAllowlist(config);
    const res = await checkTopics(projectRoot, { scan: (text) => scanText(text, { allowlistHashes }) });
    const ok = res.violations.length === 0;
    if (json) return { ok, output: JSON.stringify({ ok, ...res }, null, 2) };
    const rows = [`[UKit] topic check: ${ok ? 'OK' : 'VIOLATIONS'} - ${res.pages} page(s), ${res.warnings.length} stale`,
      ...res.violations.map((v) => `  violation ${v.file}:${v.line} ${v.code} - ${v.message}`),
      ...res.warnings.map((v) => `  warning ${v.file} ${v.code} - ${v.message}`)];
    return { ok, output: rows.join('\n') };
  }
  return { ok: false, output: 'Usage: ukit memory topic build <dir>... | list [--json] | show <dir> | check [--json]' };
}
