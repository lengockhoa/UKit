import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Relative specifiers that legitimately do not resolve inside the tarball: the file is a sibling
// only in the INSTALLED runtime layout (recallEngine.js is mirrored into .claude/ukit/runtime/),
// and the import is guarded by try/catch. Keep this list minimal and exact.
const KNOWN_UNRESOLVED = new Set([
  'src/core/memory/recallEngine.js -> ./observability-emit.mjs',
]);

const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

/** Packed files whose literal relative imports point at a file that is NOT in the packed set. */
function findBrokenImports(packedSet) {
  const broken = [];
  for (const file of packedSet) {
    if (!/\.(m?js|cjs)$/.test(file) && file !== 'bin/ukit') continue;
    const abs = path.join(repoRoot, file);
    if (!fs.existsSync(abs)) continue;
    const text = fs.readFileSync(abs, 'utf8');
    for (const m of text.matchAll(IMPORT_RE)) {
      const spec = m[1];
      if (!spec.startsWith('.')) continue;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec.split('?')[0]));
      const candidates = [target, `${target}.js`, `${target}.mjs`, `${target}/index.js`];
      if (candidates.some((c) => packedSet.has(c))) continue;
      const key = `${file} -> ${spec}`;
      if (!KNOWN_UNRESOLVED.has(key)) broken.push(key);
    }
  }
  return broken;
}

function packedFileList() {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000, maxBuffer: 64 * 1024 * 1024,
  });
  return new Set(JSON.parse(out)[0].files.map((f) => f.path));
}

describe('packed files never import a file excluded from the npm package', () => {
  const packed = packedFileList();

  it('every literal relative import of a packed JS file resolves inside the tarball', () => {
    expect(findBrokenImports(packed)).toEqual([]);
  });

  it('detection works: dropping a genuinely imported module from the packed set is reported', () => {
    // bin/ukit imports src/cli/deadline.js; removing it from the packed set must be flagged.
    const mutated = new Set(packed);
    expect(mutated.has('src/cli/deadline.js')).toBe(true);
    mutated.delete('src/cli/deadline.js');
    expect(findBrokenImports(mutated)).toContain('bin/ukit -> ../src/cli/deadline.js');
  });
});
