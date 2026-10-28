import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';

const root = fileURLToPath(new URL('../../', import.meta.url));
const canonicalPath = path.join(root, 'template_project/.claude/ukit/index/publication-intent.mjs');
const hookPath = path.join(root, 'template_project/.claude/hooks/skill-router.sh');
const start = '// BEGIN GENERATED SEMANTIC ENGINE';
const end = '// END GENERATED SEMANTIC ENGINE';
const current = fs.readFileSync(canonicalPath, 'utf8');
const versionPattern = /export const SEMANTIC_ENGINE_VERSION = 'round4-semantic-1(?::[a-f0-9]{64})?';/;
if (!versionPattern.test(current)) throw new Error('Semantic engine version anchor missing');
const normalized = current.replace(versionPattern, "export const SEMANTIC_ENGINE_VERSION = 'round4-semantic-1:CONTENT_HASH';");
const contentHash = crypto.createHash('sha256').update(normalized).digest('hex');
const canonical = current.replace(versionPattern, `export const SEMANTIC_ENGINE_VERSION = 'round4-semantic-1:${contentHash}';`);
const hash = crypto.createHash('sha256').update(canonical).digest('hex');
const imports = [...canonical.matchAll(/^import (.+) from '([^']+)';$/gm)];
if (imports.some((match) => match[1] !== 'crypto' || match[2] !== 'node:crypto')) throw new Error('Unregistered semantic engine dependency');
const body = canonical.replace(/^import crypto from 'node:crypto';\n/m, '').replace(/^export /gm, '').trimEnd();
const generated = `${start} sha256=${hash}\n${body}\n${end}`;
const hook = fs.readFileSync(hookPath, 'utf8');
const a = hook.indexOf(start);
const b = hook.indexOf(end, a);
if (a < 0 || b < a) throw new Error('Semantic engine generation anchors missing');
const next = hook.slice(0, a) + generated + hook.slice(b + end.length);
if (process.argv.includes('--check')) {
  if (canonical !== current || next !== hook) {
    process.stderr.write('Generated semantic engine drift: run node scripts/install/generate-semantic-engine.mjs\n');
    process.exitCode = 1;
  }
} else {
  if (canonical !== current) fs.writeFileSync(canonicalPath, canonical);
  if (next !== hook) fs.writeFileSync(hookPath, next);
}
