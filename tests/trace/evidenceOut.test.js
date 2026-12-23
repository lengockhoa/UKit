// tests/trace/evidenceOut.mjs: behaviour, plus a static guard so trace tests never write tracked
// evidence/artifact files directly (that churn breaks `yarn release:verify`).
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evidenceOut, REPO_ROOT } from './evidenceOut.mjs';

const TRACE = path.join(REPO_ROOT, 'tests', 'trace');
// These only READ committed evidence through a *_DIR constant; their writes go to temp roots.
const READ_ONLY = new Set(['b35/lane2-helpers.mjs', 'b41/helpers-lane2.js', 'b48/l4-full-suite.test.js', 'b48/l4-release-guard.test.js']);

const WRITE = /\b(writeFileSync|appendFileSync|renameSync|cpSync|copyFileSync|writeFile|appendFile)\s*\(/;
// A file path built below an evidence/artifact directory constant (or an alias of one).
const DIR_NAME = String.raw`[A-Z0-9_]*(?:EVIDENCE|EVID|ARTIFACTS?)_DIR[A-Z0-9_]*`;
const TRACKED_LITERAL = /docs['"/, ]+release['"/, ]+evidence|import\.meta\.dirname, *['"]artifacts['"]/;

export function violations(source) {
  if (!WRITE.test(source)) return [];
  const lines = source.split('\n');
  const aliasOf = new RegExp(String.raw`^\s*(?:const|let) \w+ *= *path\.join\((?:ROOT, *)?${DIR_NAME}\)`);
  const aliases = new Set();
  const bad = new Set();
  lines.forEach((line, i) => {
    // Track `const dir = path.join(ROOT, EVIDENCE_DIR)` until the same name is declared again.
    const declared = /^\s*(?:const|let) (\w+) *=/.exec(line)?.[1];
    if (declared) aliases[aliasOf.test(line) ? 'add' : 'delete'](declared);
    const built = new RegExp(String.raw`path\.(?:join|resolve)\((?:ROOT, *)?(?:${[DIR_NAME, ...aliases].join('|')}),`);
    if (built.test(line) && !line.includes('evidenceOut(')) bad.add(i + 1);
  });
  // A name (or an inline expression) holding a literal tracked path that reaches a write call.
  lines.forEach((line, i) => {
    if (!TRACKED_LITERAL.test(line) || line.includes('evidenceOut(')) return;
    if (WRITE.test(line)) bad.add(i + 1);
    const name = /\b(?:const|let) (\w+) *=/.exec(line)?.[1];
    if (name && new RegExp(String.raw`${WRITE.source}\s*(?:path\.join\(\s*)?${name}\b`).test(source)) bad.add(i + 1);
  });
  return [...bad];
}

function traceSources(dir = TRACE) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : traceSources(p);
    return /\.(js|mjs|cjs)$/.test(e.name) ? [p] : [];
  });
}

describe('evidenceOut', () => {
  const saved = process.env.UKIT_REGEN_EVIDENCE;
  afterEach(() => {
    if (saved === undefined) delete process.env.UKIT_REGEN_EVIDENCE;
    else process.env.UKIT_REGEN_EVIDENCE = saved;
  });

  it('writes to a temp mirror by default and reads back what was written', () => {
    delete process.env.UKIT_REGEN_EVIDENCE;
    const rel = 'docs/release/evidence/evidence-out-selftest.json';
    const out = evidenceOut(rel);
    expect(path.relative(os.tmpdir(), out).startsWith('..')).toBe(false);
    expect(out.endsWith(path.normalize(rel))).toBe(true);
    fs.writeFileSync(out, 'fresh');
    expect(fs.readFileSync(evidenceOut(path.join(REPO_ROOT, rel)), 'utf8')).toBe('fresh');
    expect(fs.existsSync(path.join(REPO_ROOT, rel))).toBe(false);
  });

  it('seeds the mirror with the committed content', () => {
    delete process.env.UKIT_REGEN_EVIDENCE;
    const out = evidenceOut('package.json');
    expect(out).not.toBe(path.join(REPO_ROOT, 'package.json'));
    expect(fs.readFileSync(out, 'utf8')).toBe(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  });

  it('returns the tracked path only with UKIT_REGEN_EVIDENCE=1', () => {
    process.env.UKIT_REGEN_EVIDENCE = '1';
    const rel = 'docs/release/evidence/evidence-out-selftest.json';
    expect(evidenceOut(rel)).toBe(path.join(REPO_ROOT, rel));
  });
});

describe('trace tests do not write tracked evidence directly', () => {
  it('detects unwrapped writers', () => {
    expect(violations("const f = path.join(EVIDENCE_DIR, 'a.json');\nfs.writeFileSync(f, x);")).toEqual([1]);
    expect(violations("const d = path.join(ROOT, EVIDENCE_DIR);\nconst f = path.join(d, 'a');\nfs.writeFileSync(f, x);")).toEqual([2]);
    expect(violations("const f = path.join(ROOT, 'docs', 'release', 'evidence', 'a');\nfs.appendFileSync(f, x);")).toEqual([1]);
    expect(violations("const f = evidenceOut(path.join(EVIDENCE_DIR, 'a.json'));\nfs.writeFileSync(f, x);")).toEqual([]);
  });

  it('finds none under tests/trace', () => {
    const found = traceSources()
      .map((p) => [path.relative(TRACE, p).split(path.sep).join('/'), p])
      .filter(([rel]) => !READ_ONLY.has(rel) && rel !== 'evidenceOut.test.js')
      .flatMap(([rel, p]) => violations(fs.readFileSync(p, 'utf8')).map((line) => `${rel}:${line}`));
    expect(found).toEqual([]);
  });
});

// The suite runs on vitest, which reports "No test suite found" for a node:test file.
// tests/handoff is excluded from vitest (own node --test runner); tests/fixtures are inputs.
describe('test files do not import node:test', () => {
  it('finds none in tests/**/*.test.js', () => {
    const imports = /^import\b[^\n]*['"]node:test['"]|^const\b[^\n]*require\(['"]node:test['"]\)/m;
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      const rel = path.relative(REPO_ROOT, p).split(path.sep).join('/');
      if (e.isDirectory()) return ['node_modules', 'tests/fixtures', 'tests/handoff'].includes(rel) || e.name === 'node_modules' ? [] : walk(p);
      return rel.endsWith('.test.js') && imports.test(fs.readFileSync(p, 'utf8')) ? [rel] : [];
    });
    expect(walk(path.join(REPO_ROOT, 'tests'))).toEqual([]);
  });
});
