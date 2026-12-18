import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';

// Embeds canonical runtime modules into skill-router-core.mjs as generated blocks, so the hook's
// fallback copies are byte-derived from one source (v4 M1: no hand-kept twins).
const root = fileURLToPath(new URL('../../', import.meta.url));
const hookPath = path.join(root, 'template_project/.claude/ukit/runtime/skill-router-core.mjs');
const hook = fs.readFileSync(hookPath, 'utf8');
let next = hook;
const canonicalWrites = [];

// The semantic engine is imported by the hook (no embedded copy); only its content-bound version hash is stamped.
function stampSemanticVersion(file, version) {
  const canonicalPath = path.join(root, file);
  const current = fs.readFileSync(canonicalPath, 'utf8');
  if (!version.test(current)) throw new Error(`${file}: version anchor missing`);
  const normalized = current.replace(version, "export const SEMANTIC_ENGINE_VERSION = 'round4-semantic-1:CONTENT_HASH';");
  const contentHash = crypto.createHash('sha256').update(normalized).digest('hex');
  const canonical = current.replace(version, `export const SEMANTIC_ENGINE_VERSION = 'round4-semantic-1:${contentHash}';`);
  if (canonical !== current) canonicalWrites.push([canonicalPath, canonical]);
}

function embed({ file, start, end, allowedImports, version }) {
  const canonicalPath = path.join(root, file);
  const current = fs.readFileSync(canonicalPath, 'utf8');
  let canonical = current;
  if (version) {
    if (!version.test(current)) throw new Error(`${file}: version anchor missing`);
    const normalized = current.replace(version, "export const SEMANTIC_ENGINE_VERSION = 'round4-semantic-1:CONTENT_HASH';");
    const contentHash = crypto.createHash('sha256').update(normalized).digest('hex');
    canonical = current.replace(version, `export const SEMANTIC_ENGINE_VERSION = 'round4-semantic-1:${contentHash}';`);
  }
  const hash = crypto.createHash('sha256').update(canonical).digest('hex');
  const imports = [...canonical.matchAll(/^import (.+) from '([^']+)';$/gm)];
  if (imports.some((match) => !allowedImports.some(([name, spec]) => match[1] === name && match[2] === spec))) {
    throw new Error(`${file}: unregistered dependency`);
  }
  let body = canonical;
  for (const [name, spec] of allowedImports) body = body.replace(new RegExp(`^import ${name} from '${spec}';\\n`, 'm'), '');
  body = body.replace(/^export /gm, '').trimEnd();
  const generated = `${start} sha256=${hash}\n${body}\n${end}`;
  const a = next.indexOf(start);
  const b = next.indexOf(end, a);
  if (a < 0 || b < a) throw new Error(`${file}: generation anchors missing`);
  next = next.slice(0, a) + generated + next.slice(b + end.length);
  if (canonical !== current) canonicalWrites.push([canonicalPath, canonical]);
}

stampSemanticVersion('template_project/.claude/ukit/index/publication-intent.mjs',
  /export const SEMANTIC_ENGINE_VERSION = 'round4-semantic-1(?::[a-f0-9]{64})?';/);
embed({
  file: 'template_project/.claude/ukit/index/execution-contracts.mjs',
  start: '// BEGIN GENERATED EXECUTION CONTRACTS',
  end: '// END GENERATED EXECUTION CONTRACTS',
  allowedImports: [],
});

if (process.argv.includes('--check')) {
  if (canonicalWrites.length || next !== hook) {
    process.stderr.write('Generated hook block drift: run node scripts/install/generate-semantic-engine.mjs\n');
    process.exitCode = 1;
  }
} else {
  for (const [p, content] of canonicalWrites) fs.writeFileSync(p, content);
  if (next !== hook) fs.writeFileSync(hookPath, next);
}
