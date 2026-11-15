import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { buildSearchDescriptor as fromSrc } from '../../src/index/languageTools.js';

const core = await import(pathToFileURL(path.resolve('template_project/.claude/ukit/index/lib/index-core.mjs')).href);

// General programming vocabulary only: Vietnamese phrase/token aliases (with and without
// diacritics) and query-time stemming that only fires for question-like queries.

const tokensOf = (build, query) => [...build(query, { expandVietnameseAliases: true }).tokens];

describe.each([['languageTools', fromSrc], ['index-core', core.buildSearchDescriptor]])('%s vocabulary expansion', (_n, build) => {
  it('expands Vietnamese programming phrases with and without diacritics', () => {
    for (const q of ['sao lưu và khôi phục kho dữ liệu', 'sao luu va khoi phuc kho du lieu']) {
      const tokens = tokensOf(build, q);
      expect(tokens).toEqual(expect.arrayContaining(['backup', 'restore', 'store']));
    }
    expect(tokensOf(build, 'ẩn giá trị bí mật khỏi văn bản')).toEqual(expect.arrayContaining(['secret', 'value', 'text']));
  });

  it('stems English words of a question-like query next to the original token', () => {
    const tokens = tokensOf(build, 'how are skill files checked for being too long');
    expect(tokens).toEqual(expect.arrayContaining(['files', 'file', 'checked', 'check']));
  });

  it('leaves short identifier-style queries unstemmed', () => {
    expect(tokensOf(build, 'findRelatedItemIds')).toEqual(['find', 'related', 'item', 'ids']);
    expect(tokensOf(build, 'collectVietnameseAliasTokens')).not.toContain('token');
  });

  it('does not touch indexed text (no alias expansion without the flag)', () => {
    expect([...build('sao luu files checked values').tokens]).not.toContain('backup');
  });
});

describe('vocabulary expansion parity', () => {
  it('src and index-core produce identical expanded tokens', () => {
    for (const q of ['kiểm tra sức khỏe chuỗi hook ở đâu', 'where are the token thresholds that trigger compaction computed', 'hàm nào đưa memory context vào prompt']) {
      expect(tokensOf(core.buildSearchDescriptor, q)).toEqual(tokensOf(fromSrc, q));
    }
  });
});
