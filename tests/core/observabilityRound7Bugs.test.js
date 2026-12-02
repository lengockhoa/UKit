import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { redactString, containsForbiddenContent } from '../../src/core/observability/privacy/redaction.js';
import { summarizeTrace } from '../../src/core/observability/analytics/summary.js';
import { summarizeDiff } from '../../src/core/report.js';
import { buildPromptCacheStats, compressLine } from '../../src/core/token/index.js';
import { compactContextBlock } from '../../src/core/compact/index.js';
import { compressToolOutput } from '../../src/core/output/index.js';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const twin = await import(pathToFileURL(path.join(RT, 'token-utils.mjs')).href);
const noScan = () => ({ hasSecret: false });
const redact = (text) => redactString(text, { scanner: noScan, maxChars: 500 });

describe('redaction: bare credential assignments', () => {
  for (const text of [
    'password=hunter2hunter2',
    'token=abc12345xyz',
    'api_key: abcdef123456',
    'GET /cb?access_token=abcdef123456&b=1',
    '{"password":"hunter2hunter2"}',
  ]) {
    it(`redacts ${text}`, () => {
      const out = redact(text);
      expect(out).not.toMatch(/hunter2|abc12345|abcdef123456/);
      expect(containsForbiddenContent(text)).toBe(true);
    });
  }

  it('does not redact benign metric-style keys', () => {
    expect(redact('max_tokens: 100 token_count=5')).toBe('max_tokens: 100 token_count=5');
  });
});

describe('redaction: HTTP Basic credentials and UNC paths', () => {
  it('redacts the Basic credential blob', () => {
    expect(redact('Authorization: Basic dXNlcjpwYXNzd29yZA==')).not.toContain('dXNlcjpwYXNzd29yZA');
  });

  it('redacts UNC share paths', () => {
    const out = redact('opened \\\\fileserver\\share\\payroll\\q3.xlsx ok');
    expect(out).not.toContain('fileserver');
    expect(out).toContain('[REDACTED:path]');
  });
});

describe('summarizeTrace: self-parented span', () => {
  it('still reports the span duration instead of losing the critical path', () => {
    const base = { record_type: 'event', trace_id: 't1', span_id: 's1' };
    const summary = summarizeTrace([
      { ...base, record_id: 'r1', parent_span_id: 's1', semantic_name: 'tool.started', monotonic_ns: 1, payload: {} },
      { ...base, record_id: 'r2', semantic_name: 'tool.completed', monotonic_ns: 5e6, payload: { duration_ms: 5 } },
    ]);
    expect(summary.critical_path_ms).toBe(5);
  });
});

describe('summarizeDiff: prototype keys', () => {
  it('ignores actions named after Object.prototype members', () => {
    const summary = summarizeDiff([{ action: 'toString' }, { action: 'constructor' }, { action: 'create' }]);
    expect(summary).toEqual({ create: 1, update: 0, unchanged: 0, skip: 0 });
  });
});

describe('buildPromptCacheStats: string-typed numeric fields', () => {
  it('sums numerically instead of concatenating strings', () => {
    const stats = buildPromptCacheStats({
      entries: [
        { requestKey: 'a', kind: 'x', tokensBefore: '10', savedTokens: '5', hitCount: 2, updatedAt: 2 },
        { requestKey: 'b', kind: 'x', tokensBefore: 20, savedTokens: 5, hitCount: 1, updatedAt: 1 },
      ],
    });
    expect(stats.totalBefore).toBe(30);
    expect(stats.totalSaved).toBe(10);
    expect(stats.savingsLabel).toBe('33% avg');
  });
});

describe('compressToolOutput: terminal control sequences', () => {
  it('strips cursor/erase CSI and OSC hyperlinks, not only colors', () => {
    const stdout = '\x1b[2K\x1b[1Gprogress 50%\n\x1b]8;;http://x.io\x07link\x1b]8;;\x07 done\nlast line\n';
    const { summary } = compressToolOutput({ command: 'build', stdout, stderr: '' });
    expect(summary).not.toContain('\x1b');
    expect(summary).not.toContain('\x07');
    expect(summary).toContain('link done');
  });
});

describe('compressLine: Windows drive paths', () => {
  it('keeps C:\\dir intact', () => {
    expect(compressLine('C:\\a\\b')).toBe('C:\\a\\b');
    expect(twin.compressLine('C:\\a\\b')).toBe('C:\\a\\b');
  });

  it('still spaces ordinary colons', () => {
    expect(compressLine('key:value')).toBe('key: value');
  });
});

describe('compactContextBlock: global-flag anchor regex', () => {
  const lines = ['decision: A', 'decision: B', 'decision: C', 'filler 1', 'filler 2'];
  const opts = () => ({ anchorPatterns: [/decision/g], maxAnchors: 3, maxLines: 1, maxTokens: 5 });

  it('anchors every matching line, not every other one', () => {
    const result = compactContextBlock(lines, opts());
    expect(result.anchorCount).toBe(3);
    expect(result.text).toContain('decision: B');
  });

  it('twin does the same', () => {
    const result = twin.compactContextBlock(lines, opts());
    expect(result.anchorCount).toBe(3);
  });
});
