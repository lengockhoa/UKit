// Round-2 guard bug regressions: scanner allowlist case, delegation-gate bash scan, safe-patch line numbers.
import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CLAUDE = path.join(process.cwd(), 'template_project', '.claude');
const load = (rel) => import(pathToFileURL(path.join(CLAUDE, rel)).href);
const CTX = { projectRoot: '/p', cwd: '/p' };

describe('sensitive-value-scanner allowlist hashes are case-insensitive', () => {
  const key = ['sk', '-proj-', 'a1B2c3D4e5F6g7H8i9J0kL'].join('');
  const digest = crypto.createHash('sha256').update(key).digest('hex');

  it('scanText honours an uppercase allowlist digest', async () => {
    const { scanText } = await load('ukit/runtime/sensitive-value-scanner.mjs');
    const out = scanText(key, { allowlistHashes: [digest.toUpperCase()] });
    expect(out.hasSecret).toBe(false);
    expect(out.allowed).toBe(true);
  });

  it('loadSensitiveAllowlist normalises digests to lowercase', async () => {
    const { loadSensitiveAllowlist } = await load('ukit/runtime/sensitive-value-scanner.mjs');
    const out = loadSensitiveAllowlist({ security: { allowlist: { values: [digest.toUpperCase()] } } });
    expect(out).toEqual([digest]);
  });
});

describe('delegation-gate scanBashMutations', () => {
  const scan = async (cmd) => (await load('hooks/delegation-gate.mjs')).scanBashMutations(cmd, CTX);

  it("sed -i '' does not treat the script as a file target", async () => {
    expect(await scan("sed -i '' 's/a/b/' docs/x.md")).toEqual([]);
  });

  it("sed -i '' still reports the real source file only", async () => {
    expect(await scan("sed -i '' 's/a/b/' src/a.js")).toEqual([{ kind: 'sed-inplace', target: 'src/a.js' }]);
  });

  it('tee to an exempt file with an input redirect is not a source write', async () => {
    expect(await scan('tee docs/o.md < src/a.js')).toEqual([]);
  });

  it('tee to an exempt file with a heredoc is not a source write', async () => {
    expect(await scan('tee docs/x.md <<EOF\nhi\nEOF')).toEqual([]);
  });

  it('tee to a source file with an input redirect reports only that file', async () => {
    expect(await scan('tee src/a.js < in.txt')).toEqual([{ kind: 'tee', target: 'src/a.js' }]);
  });

  it('interpreter fed by a bare heredoc is scanned for file writes', async () => {
    const hits = await scan("node <<'EOF'\nrequire('fs').writeFileSync('src/a.js','x')\nEOF");
    expect(hits).toEqual([{ kind: 'script-write', target: 'src/a.js' }]);
  });
});

describe('safe-patch-core lineNumberForIndex', () => {
  it('counts CR-only line endings', async () => {
    const { lineNumberForIndex } = await load('ukit/runtime/safe-patch-core.mjs');
    expect(lineNumberForIndex('a\rb\rc', 4)).toBe(3);
  });

  it('counts CRLF as one line break', async () => {
    const { lineNumberForIndex } = await load('ukit/runtime/safe-patch-core.mjs');
    expect(lineNumberForIndex('a\r\nb\r\nc', 6)).toBe(3);
  });
});
