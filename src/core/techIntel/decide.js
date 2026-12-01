// decide.js — deterministic value gate. No LLM. Pure given its inputs.
const CRITICALITY = { acceptance: 4, architecture: 3, plan: 2, curiosity: 1 };
const LARGE_BYTES = 128 * 1024 * 1024;
const BUNDLE_SIGNAL = /(^|[\\/])(dist|build|out|bundle)([\\/]|$)|\.asar$|\.min\.js$|\.map$|app\.asar\.unpacked|node_modules[\\/][^\\/]+[\\/]dist/i;

export function looksLikeBundle(target) { return BUNDLE_SIGNAL.test(String(target ?? '')); }

/**
 * decideTechIntel({question,target,gap,gapKind,sourceAvailable,knowledgeHit,cacheHit,targetBytes,config,forceStatic})
 *  -> {action: none|use-knowledge|source-first|use-cache|skip:low-value|recon, op?, reason, cost}
 */
export function decideTechIntel({ question, target, gap, gapKind = 'plan', sourceAvailable, knowledgeHit = false, cacheHit = false, targetBytes = 0, config = {}, forceStatic = false, targetKind = 'directory' } = {}) {
  const cost = { targetBytes, expectedMs: Math.round(150 + targetBytes / 200_000), baselineMb: 60 };
  const done = (action, reason, extra = {}) => ({ action, reason, cost, ...extra });
  if (config.enabled === false) return done('none', 'disabled');
  if (!target || !String(gap ?? '').trim()) return done('none', 'no target or no gap');
  if (knowledgeHit) return done('use-knowledge', 'verified knowledge for the same digest');
  const bundle = looksLikeBundle(target) || targetKind === 'asar' || targetKind === 'file';
  const src = sourceAvailable ?? (!bundle && targetKind === 'directory');
  if (src && !forceStatic) return done('source-first', 'readable source answers the question; read it first (use --force-static to override)');
  if (cacheHit) return done('use-cache', 'valid cached result for identical inputs');
  const crit = CRITICALITY[gapKind] ?? CRITICALITY.plan;
  if (crit <= 1 && targetBytes > LARGE_BYTES) return done('skip:low-value', 'low-criticality gap on a large target');
  void question;
  return done('recon', 'bounded static recon addresses the gap', { op: 'recon' });
}
