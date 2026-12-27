// A big result with one secret in it was cleaned string by string, reading every environment variable each time: 50 s for
// 300,000 entries. Only the work is less now, the text is the same.
import { afterEach, expect, it, vi } from 'vitest';
import { redactSaved, safeJson } from '../../template_project/.claude/ukit/index/lib/saved-text.mjs';

afterEach(() => vi.unstubAllEnvs());

it('safeJson removes a secret from names and values, however it is written, and keeps the rest', () => {
  vi.stubEnv('UKIT_PROBE_TOKEN', 'se"cr\net-value-123');
  const saved = safeJson({ list: ['a se"cr\net-value-123 b', '', 'k', 'k'], 'se"cr\net-value-123': 1, none: null, inner: JSON.stringify({ q: 'se"cr\net-value-123' }) });
  expect(JSON.parse(saved)).toEqual({ list: ['a [REDACTED:UKIT_PROBE_TOKEN] b', '', 'k', 'k'], '[REDACTED:UKIT_PROBE_TOKEN]': 1, none: null, inner: '{"q":"[REDACTED:UKIT_PROBE_TOKEN]"}' });
  expect(redactSaved('x se"cr\net-value-123')).toBe('x [REDACTED:UKIT_PROBE_TOKEN]');
  expect(safeJson({ ok: 1 }, 1)).toBe('{\n "ok": 1\n}');
});

it('safeJson looks at the environment once, not once per string', () => {
  vi.stubEnv('UKIT_PROBE_TOKEN', 'probe-value-123');
  const entries = vi.spyOn(Object, 'entries');
  safeJson(['probe-value-123', ...Array.from({ length: 500 }, (_, i) => `tests/${i}.test.js`)]);
  const reads = entries.mock.calls.filter(([o]) => o === process.env).length;
  entries.mockRestore();
  expect(reads).toBe(1);
});
