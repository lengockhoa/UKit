import { describe, it, expect } from 'vitest';
import {
  mergeOmpProjectConfig,
  cleanupOmpProjectConfig,
} from '../../src/core/ompProjectConfig.js';

// Canonical compaction defaults as rendered from the template. Values mirror
// the task contract: enabled true, thresholdTokens 90000, midTurnEnabled true,
// keepRecentTokens 20000.
const DEFAULTS = `compaction:
  enabled: true
  thresholdTokens: 90000
  midTurnEnabled: true
  keepRecentTokens: 20000
`;

describe('mergeOmpProjectConfig', () => {
  it('adds the full compaction block to an existing file without one, preserving every other byte', () => {
    const existing = `# header comment
models:
  default: unic-code
`;
    const { text, ownership, warning } = mergeOmpProjectConfig(existing, DEFAULTS, null);

    expect(warning).toBeNull();
    // Every original byte survives untouched as a prefix; the block is appended.
    expect(text.startsWith(existing)).toBe(true);
    expect(text).toContain('compaction:\n  enabled: true\n  thresholdTokens: 90000\n  midTurnEnabled: true\n  keepRecentTokens: 20000\n');
    // Ownership records originalText once (the pre-install file) and installedText latest.
    expect(ownership).toEqual({ originalText: existing, installedText: text });
  });

  it('handles a fresh install (existingText null) by returning defaultsText verbatim', () => {
    const { text, ownership, warning } = mergeOmpProjectConfig(null, DEFAULTS, null);
    expect(text).toBe(DEFAULTS);
    expect(warning).toBeNull();
    expect(ownership).toEqual({ originalText: null, installedText: DEFAULTS });
  });

  it('preserves BOM, CRLF line endings and comments byte-exact and uses CRLF for added lines', () => {
    const existing = '﻿# header\r\nmodels:\r\n  default: unic-code\r\n';
    const { text } = mergeOmpProjectConfig(existing, DEFAULTS, null);

    expect(text.startsWith(existing)).toBe(true);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('\r\ncompaction:\r\n  enabled: true\r\n  thresholdTokens: 90000\r\n  midTurnEnabled: true\r\n  keepRecentTokens: 20000\r\n');
  });

  it('adds only the missing keys when compaction exists and preserves user keys and overrides', () => {
    const existing = `compaction:
  enabled: false
  userFlag: keep-me
models: [a]
`;
    const { text, warning } = mergeOmpProjectConfig(existing, DEFAULTS, null);

    expect(warning).toBeNull();
    // User override on `enabled` survives; missing keys are appended after it.
    expect(text).toContain('compaction:\n  enabled: false\n  userFlag: keep-me\n  thresholdTokens: 90000\n  midTurnEnabled: true\n  keepRecentTokens: 20000\n');
    expect(text.endsWith('models: [a]\n')).toBe(true);
  });

  it('migrates legacy thresholdTokens 350000 only when ownership proves ukit installed that same value', () => {
    const existing = `compaction:
  thresholdTokens: 350000
`;
    const ownership = {
      originalText: 'compaction:\n  thresholdTokens: 350000\n',
      installedText: 'compaction:\n  thresholdTokens: 350000\n',
    };
    const { text, warning } = mergeOmpProjectConfig(existing, DEFAULTS, ownership);

    expect(text).toContain('thresholdTokens: 90000');
    expect(text).not.toContain('350000');
    expect(warning).toBeNull();
  });

  it('keeps legacy 350000 with a warning when ownership cannot prove it was ukit-installed', () => {
    const existing = `compaction:
  thresholdTokens: 350000
`;

    for (const ownership of [null, {}, { originalText: 'x' }, { installedText: 'compaction:\n  thresholdTokens: 100000\n' }]) {
      const { text, warning } = mergeOmpProjectConfig(existing, DEFAULTS, ownership);
      expect(text).toContain('thresholdTokens: 350000');
      expect(text).not.toContain('90000');
      expect(warning).toContain('350000');
    }
  });

  it('keeps user-custom thresholdTokens values without warning', () => {
    const existing = `compaction:
  thresholdTokens: 123456
`;
    const { text, warning } = mergeOmpProjectConfig(existing, DEFAULTS, null);
    expect(text).toContain('thresholdTokens: 123456');
    expect(warning).toBeNull();
  });

  it('is idempotent and refreshes installedText to the latest ensured content', () => {
    const existing = 'models:\n  default: unic-code\n';
    const first = mergeOmpProjectConfig(existing, DEFAULTS, null);
    const second = mergeOmpProjectConfig(first.text, DEFAULTS, first.ownership);

    expect(second.text).toBe(first.text);
    expect(second.warning).toBeNull();
    expect(second.ownership.originalText).toBe(existing);
    expect(second.ownership.installedText).toBe(first.text);
  });

  it('records originalText only once when ownership already carries it', () => {
    const ownership = { originalText: '# the very first version\n', installedText: null };
    const existing = 'models:\n  default: unic-code\n';
    const { ownership: next } = mergeOmpProjectConfig(existing, DEFAULTS, ownership);
    expect(next.originalText).toBe('# the very first version\n');
    expect(next.installedText).toBeTruthy();
  });

  it('throws on invalid YAML in the existing file', () => {
    const existing = 'compaction: [unclosed\nmodels: 1\n';
    expect(() => mergeOmpProjectConfig(existing, DEFAULTS, null)).toThrow();
  });

  it('throws on invalid YAML in defaultsText', () => {
    expect(() => mergeOmpProjectConfig('a: 1\n', 'compaction: [oops\n', null)).toThrow();
  });

  it('no-writes with a warning when compaction uses flow style', () => {
    const existing = 'compaction: {enabled: true}\n';
    const { text, ownership, warning } = mergeOmpProjectConfig(existing, DEFAULTS, null);
    expect(text).toBe(existing);
    expect(warning).toBeTruthy();
    expect(ownership).toBeNull();
  });

  it('no-writes with a warning when compaction subtree uses anchors or aliases', () => {
    const withAnchor = 'compaction: &c\n  enabled: true\n';
    const withAlias = 'defaults: &d\n  enabled: true\ncompaction:\n  enabled: *d\n';
    for (const existing of [withAnchor, withAlias]) {
      const { text, warning } = mergeOmpProjectConfig(existing, DEFAULTS, null);
      expect(text).toBe(existing);
      expect(warning).toBeTruthy();
    }
  });

  it('no-writes with a warning when compaction uses merge keys', () => {
    const existing = 'base: &b\n  x: 1\ncompaction:\n  <<: *b\n';
    const { text, warning } = mergeOmpProjectConfig(existing, DEFAULTS, null);
    expect(text).toBe(existing);
    expect(warning).toBeTruthy();
  });

  it('still merges when flow style appears outside the compaction subtree', () => {
    const existing = 'models: [a, b]\n';
    const { text, warning } = mergeOmpProjectConfig(existing, DEFAULTS, null);
    expect(warning).toBeNull();
    expect(text).toContain('compaction:');
  });
});

describe('cleanupOmpProjectConfig', () => {
  it('keeps the file with a warning when ownership is missing', () => {
    const current = 'compaction:\n  enabled: true\n';
    const { text, ownership, warning } = cleanupOmpProjectConfig(current, null);
    expect(text).toBe(current);
    expect(ownership).toBeNull();
    expect(warning).toBeTruthy();
  });

  it('restores the original bytes when the file is unchanged since install', () => {
    const original = '# user own file\nmodels:\n  default: mine\n';
    const installed = `${original}compaction:\n  enabled: true\n  thresholdTokens: 90000\n  midTurnEnabled: true\n  keepRecentTokens: 20000\n`;
    const ownership = { originalText: original, installedText: installed };
    const { text, warning } = cleanupOmpProjectConfig(installed, ownership);
    expect(text).toBe(original);
    expect(warning).toBeNull();
  });

  it('deletes (text null) a fresh unchanged file', () => {
    const ownership = { originalText: null, installedText: DEFAULTS };
    const { text, warning } = cleanupOmpProjectConfig(DEFAULTS, ownership);
    expect(text).toBeNull();
    expect(warning).toBeNull();
  });

  it('on an edited fresh file removes only owned keys and preserves comments and unrelated settings', () => {
    const installed = `# top comment
compaction:
  enabled: true
  thresholdTokens: 90000
  midTurnEnabled: true
  keepRecentTokens: 20000

models:
  default: unic-code
`;
    const current = `# top comment
compaction:
  # user note
  enabled: true
  thresholdTokens: 999999
  midTurnEnabled: true
  keepRecentTokens: 20000

models:
  default: unic-custom
`;
    const ownership = { originalText: null, installedText: installed };
    const { text, warning } = cleanupOmpProjectConfig(current, ownership);

    expect(warning).toBeNull();
    expect(text).toContain('# top comment');
    expect(text).toContain('# user note');
    expect(text).toContain('thresholdTokens: 999999'); // user override stays
    expect(text).toContain('default: unic-custom'); // unrelated edit stays
    expect(text).not.toContain('enabled: true');
    expect(text).not.toContain('midTurnEnabled: true');
    expect(text).not.toContain('keepRecentTokens: 20000\n');
    expect(text).toContain('compaction:'); // map still holds the user key
  });

  it('removes owned keys that were originally absent, keeps originally-present-same keys, keeps user-changed keys', () => {
    const original = `compaction:
  thresholdTokens: 100000
models:
  default: mine
`;
    const installed = `compaction:
  thresholdTokens: 100000
  enabled: true
  midTurnEnabled: true
  keepRecentTokens: 20000
models:
  default: mine
`;
    const current = `compaction:
  thresholdTokens: 100000
  enabled: true
  midTurnEnabled: true
  keepRecentTokens: 55555
models:
  default: mine
`;
    const ownership = { originalText: original, installedText: installed };
    const { text, warning } = cleanupOmpProjectConfig(current, ownership);

    expect(warning).toBeNull();
    expect(text).toContain('thresholdTokens: 100000'); // originally present with same installed value: kept
    expect(text).not.toContain('enabled: true'); // owned + originally absent: removed
    expect(text).not.toContain('midTurnEnabled');
    expect(text).toContain('keepRecentTokens: 55555'); // user-changed: kept
  });

  it('reverts owned keys whose installed value differs from the original value', () => {
    const original = 'compaction:\n  enabled: false\nother: 1\n';
    const installed = 'compaction:\n  enabled: true\nother: 1\n';
    const current = 'compaction:\n  enabled: true\nother: user-edited\n';
    const ownership = { originalText: original, installedText: installed };
    const { text } = cleanupOmpProjectConfig(current, ownership);

    expect(text).toContain('enabled: false');
    expect(text).toContain('other: user-edited');
  });

  it('removes the whole compaction block when a fresh file edit leaves it empty', () => {
    const installed = 'compaction:\n  enabled: true\n  thresholdTokens: 90000\n  midTurnEnabled: true\n  keepRecentTokens: 20000\n';
    const current = 'compaction:\n  enabled: true\n  thresholdTokens: 90000\n  midTurnEnabled: true\n  keepRecentTokens: 20000\n# tail\n';
    const ownership = { originalText: null, installedText: installed };
    const { text } = cleanupOmpProjectConfig(current, ownership);

    expect(text).toBe('# tail\n');
  });

  it('no-writes with a warning when the edited compaction subtree uses flow/anchor/alias/merge constructs', () => {
    const installed = 'compaction:\n  enabled: true\n';
    const current = 'compaction: {enabled: true}\n';
    const ownership = { originalText: null, installedText: installed };
    const { text, warning } = cleanupOmpProjectConfig(current, ownership);
    expect(text).toBe(current);
    expect(warning).toBeTruthy();
  });

  it('throws on invalid YAML in the current file', () => {
    const ownership = { originalText: null, installedText: 'compaction:\n  enabled: true\n' };
    expect(() => cleanupOmpProjectConfig('compaction: [broken\n', ownership)).toThrow();
  });

  it('keeps the file with a warning when installedText is missing or unparseable', () => {
    const current = 'compaction:\n  enabled: true\n';
    for (const ownership of [{ originalText: null }, { originalText: null, installedText: 'a: [broken\n' }]) {
      const { text, warning } = cleanupOmpProjectConfig(current, ownership);
      expect(text).toBe(current);
      expect(warning).toBeTruthy();
    }
  });

  it('returns text null when the file is already gone', () => {
    const ownership = { originalText: null, installedText: DEFAULTS };
    const { text } = cleanupOmpProjectConfig(null, ownership);
    expect(text).toBeNull();
  });

  it('leaves files without compaction untouched', () => {
    const current = 'models:\n  default: unic-code\n';
    const ownership = { originalText: current, installedText: `${current}compaction:\n  enabled: true\n` };
    const { text, warning } = cleanupOmpProjectConfig(current, ownership);
    expect(text).toBe(current);
    expect(warning).toBeNull();
  });
});
