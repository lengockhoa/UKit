// Round-2 memory bug regressions. Temp dirs only; no real HOME touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { rankDocs } from '../../src/core/memory/recallEngine.js';
import { detectConflict } from '../../src/core/memory/hygiene.js';
import { normalizeCommand } from '../../src/core/memory/episodes.js';
import { withValidity } from '../../template_project/.claude/ukit/runtime/memory-validity.mjs';

const tmps = [];
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r2-')); tmps.push(d); return d; };

describe('recall: Unicode normalization', () => {
  it('NFD query matches an NFC note (Vietnamese diacritics)', () => {
    const nfc = 'quyết định dùng postgres cho dịch vụ thanh toán'.normalize('NFC');
    const q = 'quyết định dịch vụ'.normalize('NFD');
    const res = rankDocs([{ id: 'a', text: nfc }], q);
    expect(res.ranked.length).toBe(1);
  });
  it('NFC query matches an NFD note', () => {
    const nfd = 'quyết định dùng postgres cho dịch vụ thanh toán'.normalize('NFD');
    const res = rankDocs([{ id: 'a', text: nfd }], 'quyết định dịch vụ'.normalize('NFC'));
    expect(res.ranked.length).toBe(1);
  });
});

describe('hygiene: decision category keywords are whole words', () => {
  it('"restore" is not the REST api style, so no conflict with a GraphQL decision', () => {
    const c = detectConflict({ id: 'n', what: 'Restore deleted files from backup' },
      [{ id: 'o', what: 'Use GraphQL for the public API' }]);
    expect(c).toBeNull();
  });
  it('a real same-category change is still a conflict', () => {
    const c = detectConflict({ id: 'n', what: 'Use REST for the public API' },
      [{ id: 'o', what: 'Use GraphQL for the public API' }]);
    expect(c?.id).toBe('o');
  });
});

describe('episodes: normalizeCommand root rewrite', () => {
  it('does not rewrite a sibling directory that shares the root as a prefix', () => {
    expect(normalizeCommand('yarn test /proj-other/x.js', '/proj')).toBe('yarn test /proj-other/x.js');
  });
  it('still rewrites the root itself and paths under it', () => {
    expect(normalizeCommand('yarn test /proj/src/x.js && ls /proj', '/proj')).toBe('yarn test ./src/x.js && ls .');
  });
});

describe('validity: one corrupt anchor entry', () => {
  it('does not disable validity for every other doc', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'a.js'), 'hello world');
    fs.writeFileSync(path.join(root, 'b.js'), 'x');
    const dir = path.join(root, '.ukit', 'storage', 'memory', 'v2');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'anchors.json'), JSON.stringify({ version: 1, anchors: {
      'rec:r1': { at: 1, files: { 'a.js': { sha1: 'x', size: 1, mtimeMs: 1 } } },
      'rec:r2': { at: 1, files: { 'b.js': null } },
    } }));
    const docs = [{ id: 'record:r1', type: 'note', text: 'see a.js' }, { id: 'record:r2', type: 'note', text: 'see b.js' }];
    const out = await withValidity(root, docs);
    expect(out[0].validity).toBe('changed');
  });
});
