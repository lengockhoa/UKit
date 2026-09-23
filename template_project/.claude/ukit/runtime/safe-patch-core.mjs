import fs from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_SAFE_PATCH_CONFIG = {
  enabled: true,
  strictSharedRisk: true,
  advisoryOnly: false,
  largeFileLineThreshold: 800,
  largeFileByteThreshold: 200_000,
  backupEnabled: true,
  backupRetentionDays: 30,
  deltaMaxChangedLines: 120,
  deltaMaxHunks: 3,
  deltaMaxDiffCells: 2_000_000,
};

// When advisoryOnly is true (via config or env UKIT_SAFE_PATCH_ADVISORY=1),
// safe-patch hooks downgrade exit 2 (block) to exit 0 + WARNING. This keeps
// Claude/Codex from stalling mid-task on stale/ambiguous spec or delta-budget
// trips without losing the diagnostic message.
export function isSafePatchAdvisoryOnly(config = DEFAULT_SAFE_PATCH_CONFIG) {
  if (process.env.UKIT_SAFE_PATCH_ADVISORY === '1') return true;
  return Boolean(config?.advisoryOnly);
}

const SHARED_RISK_PATTERNS = [
  /^\.claude\/hooks\//,
  /^\.claude\/ukit\//,
  /^\.codex\//,
  /^template_project\/\.claude\/hooks\//,
  /^template_project\/\.claude\/ukit\//,
  /^src\/index\//,
  /^src\/core\/(runInstallPipeline|applyPlan|buildPlan|diffPlan|metadata|migrateLegacy|uninstall|runtimeConfig|runtimePaths)\.js$/,
  /^src\/core\/(output|token|compact)\//,
  /^manifests\/platform\.full\.yaml$/,
  // Intentional for UKit development: template edits become installed runtime behavior after `ukit install`,
  // so templates stay in the strict shared-risk lane rather than being treated as ordinary docs/assets.
  /^template_project\//,
  /^scripts\//,
  /(^|\/)(AGENTS|CLAUDE)\.md$/,
];

export function parseJsonInput(raw, fallback = {}) {
  try {
    return JSON.parse(String(raw || '').trim() || '{}');
  } catch {
    return fallback;
  }
}

export async function readRuntimeSafePatchConfig(projectRoot) {
  const configPath = path.join(projectRoot, '.ukit', 'storage', 'config.json');
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    const config = JSON.parse(raw);
    return { ...DEFAULT_SAFE_PATCH_CONFIG, ...(config.safePatch && typeof config.safePatch === 'object' ? config.safePatch : {}) };
  } catch {
    return { ...DEFAULT_SAFE_PATCH_CONFIG };
  }
}

export function normalizeRelativePath(value) {
  return String(value || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

export function resolveProjectFile(projectRoot, filePath) {
  const root = path.resolve(projectRoot || process.cwd());
  const raw = String(filePath || '').trim();
  if (!raw) return null;
  const absolute = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(root, raw);
  const relative = path.relative(root, absolute);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Path escapes project root: ${filePath}`);
  }
  return {
    absolute,
    relative: normalizeRelativePath(relative),
  };
}

export async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export function classifySafePatchRisk(relativePath, profile = null, config = DEFAULT_SAFE_PATCH_CONFIG) {
  const normalized = normalizeRelativePath(relativePath);
  const labels = [];
  if (SHARED_RISK_PATTERNS.some((pattern) => pattern.test(normalized))) {
    labels.push('shared-risk');
  }
  if (profile?.size > Number(config.largeFileByteThreshold || DEFAULT_SAFE_PATCH_CONFIG.largeFileByteThreshold)) {
    labels.push('large-file');
  }
  if (profile?.text) {
    const lines = profile.text.split(/\r\n|\n|\r/).length;
    if (lines > Number(config.largeFileLineThreshold || DEFAULT_SAFE_PATCH_CONFIG.largeFileLineThreshold)) {
      labels.push('large-file');
    }
  }
  if (profile?.hasBom) labels.push('bom-sensitive');
  if (profile?.newline === 'CRLF' || profile?.newline === 'CR' || profile?.newline === 'mixed') labels.push('newline-sensitive');
  if (profile?.text && /[^\x00-\x7f]/.test(profile.text)) labels.push('multilingual-text');
  if (profile?.shebangHasBom) labels.push('shebang-bom');
  if (profile?.binaryLike || profile?.utf8Valid === false) labels.push('non-text');

  return {
    labels: [...new Set(labels)],
    strict: labels.includes('shared-risk') || labels.includes('large-file') || labels.includes('shebang-bom'),
  };
}

export function countOccurrences(text, needle) {
  const haystack = String(text ?? '');
  const query = String(needle ?? '');
  if (!query) return { count: 0, indexes: [] };
  const indexes = [];
  let start = 0;
  while (start <= haystack.length) {
    const index = haystack.indexOf(query, start);
    if (index === -1) break;
    indexes.push(index);
    start = index + Math.max(query.length, 1);
  }
  return { count: indexes.length, indexes };
}

export function lineNumberForIndex(text, index) {
  return String(text ?? '').slice(0, Math.max(0, index)).split(/\n/).length;
}

export function buildLineWindow(text, line, contextLines = 3) {
  const lines = String(text ?? '').split(/\r\n|\n|\r/);
  const startLine = Math.max(1, Number(line || 1) - contextLines);
  const endLine = Math.min(lines.length, Number(line || 1) + contextLines);
  return {
    startLine,
    endLine,
    text: lines.slice(startLine - 1, endLine).join('\n'),
  };
}

export function summarizeSnippet(value, max = 240) {
  const compact = String(value || '').replace(/\s+/g, ' ').trim();
  return compact.length > max ? `${compact.slice(0, max - 3)}...` : compact;
}
