// Bug hunt 5.2.93 lane 9: a failed file with no failed case (a describe hook threw) is still an error for that file.
import { describe, expect, it } from 'vitest';
import { parseJestLikeReport } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

describe('parseJestLikeReport', () => {
  it('reports the file when the framework gives no message', () => {
    const report = { testResults: [{ name: '/p/a.test.js', status: 'failed', message: '', assertionResults: [{ fullName: 'db works', title: 'works', status: 'skipped' }] }] };
    const parsed = parseJestLikeReport('/p', ['a.test.js'], report);
    expect(parsed.fileErrors.map((e) => e.file)).toEqual(['a.test.js']);
  });
});
