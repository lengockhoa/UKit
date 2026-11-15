import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { buildManifest, safeTarget, familyNames, PINNED_SHA } from '../../template_project/.claude/skills/canvas-design/scripts/fetch-fonts.mjs';

describe('canvas-design fetch-fonts manifest (offline)', () => {
  const manifest = buildManifest();

  it('pins a full 40-hex commit SHA and never a branch', () => {
    expect(PINNED_SHA).toMatch(/^[0-9a-f]{40}$/);
    for (const e of manifest) {
      expect(e.url.startsWith(`https://raw.githubusercontent.com/google/fonts/${PINNED_SHA}/ofl/`)).toBe(true);
      expect(e.url).not.toMatch(/\/(main|master|HEAD)\//);
    }
  });

  it('has a 64-hex sha256 on every entry and a licence per family', () => {
    for (const e of manifest) expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
    for (const family of familyNames()) {
      expect(manifest.some((e) => e.family === family && e.license)).toBe(true);
      expect(manifest.some((e) => e.family === family && !e.license)).toBe(true);
    }
  });

  it('keeps every local name inside canvas-fonts and unique', () => {
    const dir = path.resolve('/tmp/x/canvas-fonts');
    for (const e of manifest) expect(path.dirname(safeTarget(dir, e.local))).toBe(dir);
    expect(new Set(manifest.map((e) => e.local)).size).toBe(manifest.length);
  });

  it('rejects traversal and nested names', () => {
    for (const bad of ['../evil.ttf', 'a/b.ttf', '/etc/passwd', '..']) {
      expect(() => safeTarget('/tmp/x/canvas-fonts', bad)).toThrow();
    }
  });
});
