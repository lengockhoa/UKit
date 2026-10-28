import fs from 'node:fs';
import { createRequire } from 'node:module';

// Execute the shipped embedded classifier with its actual publication dependencies.
export function loadHookClassifier() {
  const source = fs.readFileSync(new URL('../../template_project/.claude/hooks/skill-router.sh', import.meta.url), 'utf8');
  const start = source.indexOf('// BEGIN GENERATED SEMANTIC ENGINE');
  const end = source.indexOf('// END GENERATED SEMANTIC ENGINE', start);
  if (start < 0 || end <= start) throw new Error('Embedded classifier boundaries changed');
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', `const crypto = require('node:crypto');\n${source.slice(start, end)}\nmodule.exports={classifyTaskSemantics,applyTaskSemantics};`)(mod, mod.exports, createRequire(import.meta.url));
  return mod.exports;
}
