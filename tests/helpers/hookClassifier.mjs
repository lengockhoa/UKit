import * as engine from '../../template_project/.claude/ukit/index/publication-intent.mjs';

// The hook no longer embeds a classifier copy: skill-router.sh imports this same module at runtime, so the
// "hook classifier" is the canonical module itself. Kept so parity tests still read as hook-vs-source checks.
export function loadHookClassifier() {
  return engine;
}
