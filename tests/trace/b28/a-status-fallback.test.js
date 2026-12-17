// @test-size small
// b28 lane A (V5-17:156 clear status): the real query-index CLI process keeps an explicit,
// honest status for every index part the caller cannot currently observe or execute —
// an unobservable index answers with the fallback-search status (never a fake index
// score), symbol mode labels its source, and an index path that cannot be honoured
// (incremental update) names its fallback reason instead of passing silently. Cases: 2
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BASE_FILES, cleanTmp, field, makeRepo, query, refresh, symbol, write,
} from './_a28-helpers.js';

afterEach(cleanTmp);

const primed = () => {
  const root = makeRepo(BASE_FILES);
  expect(refresh(root).status).toBe(0);
  return root;
};

describe('b28 lane A: clear status for unobservable or unexecutable index parts', () => {
  it('[V5-17:156] an index the caller cannot observe is answered from fallback-search with that status, never presented as an index result', () => {
    const root = makeRepo(BASE_FILES);
    fs.writeFileSync(path.join(root, '.cache'), 'occupied'); // the index cannot be built or read
    const q = query(root, 'parseWidget');
    expect(q.status).toBe(0);
    expect(q.stdout.split('\n')[0]).toBe('[ukit:index:query] index unavailable — source: fallback-search (2 matches for: parseWidget)');
    expect(q.stdout).toContain('1. src/alpha.js:1 (reason=fallback-search)');
    expect(q.stdout).toContain('2. src/gamma.js:1 (reason=fallback-search)');
    expect(q.stdout).not.toContain('(score='); // no index ranking is claimed
    // symbol mode labels its source the same way
    const sym = symbol(root, 'mergeSprocket');
    expect(sym.status).toBe(0);
    expect(sym.out).toContain('source: fallback-search');
    expect(sym.out).toContain('src/gamma.js:3');
    expect(sym.out).not.toContain('source: index');
  }, 20000);

  it('[V5-17:156] once observable the source label flips to index, and an unexecutable performance path names its fallback instead of passing silently', () => {
    const root = primed();
    const sym = symbol(root, 'mergeSprocket');
    expect(sym.out).toContain('source: index'); // the explicit status when the index IS served
    expect(sym.out).not.toContain('fallback-search');
    // the incremental-update path (index performance) cannot honour unsafe hints: it says so
    const unsafe = refresh(root, ['--changed', '../outside.js']);
    expect(unsafe.status).toBe(0);
    expect(unsafe.stdout.split('\n')).toContain('incrementalFallbackReason: unsafe-changed-file-hints');
    expect(field(unsafe.out, 'mode')).toBe('full');
    // and a correctness-side rejection is named on the summary, not folded into silence
    write(root, 'src/alpha.js', 'export function parseWidget() {\n  return 5;\n}\n');
    expect(refresh(root, ['--changed', 'src/alpha.js']).status).toBe(0);
    const metaPath = path.join(root, '.cache', 'index', 'meta.json');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    meta.artifactItemCounts['files.json'] = 99;
    fs.writeFileSync(metaPath, JSON.stringify(meta));
    const refused = refresh(root, ['--changed', 'src/alpha.js']);
    expect(field(refused.out, 'incrementalFallbackReason')).toContain('artifact-item-counts-mismatch');
  }, 30000);
});
