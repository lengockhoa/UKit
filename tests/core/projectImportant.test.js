import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  inspectProjectImportant,
  renderProjectImportant,
  renderProjectImportantForProject,
  PROJECT_IMPORTANT_FILENAME,
  PROJECT_IMPORTANT_CODEPOINT_LIMIT,
  PROJECT_IMPORTANT_STATES,
  PROJECT_IMPORTANT_REMEDIATION,
  PROJECT_IMPORTANT_ENVELOPE_HEADER,
  PROJECT_IMPORTANT_ENVELOPE_FOOTER,
  PROJECT_IMPORTANT_WARNINGS,
} from '../../src/core/projectImportant.js';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/projectImportant');
const fixture = (name) => path.join(FIXTURES, name);
const codePoints = (s) => [...s].length;
const sha256 = (v) => createHash('sha256').update(v).digest('hex');

let tmpRoot;
beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-test-'));
});
afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

const copyFixture = (name) => {
  fs.copyFileSync(fixture(name), path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME));
};
const writeTarget = (data) => {
  fs.writeFileSync(path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME), data);
};

const inspect = async (options = {}) =>
  inspectProjectImportant({ projectRoot: tmpRoot, ...options });

// --- frozen constants ---
describe('frozen constants', () => {
  it('exposes spec-frozen literals', () => {
    expect(PROJECT_IMPORTANT_FILENAME).toBe('PROJECT_IMPORTANT.md');
    expect(PROJECT_IMPORTANT_CODEPOINT_LIMIT).toBe(6000);
    expect(PROJECT_IMPORTANT_STATES).toEqual([
      'ready', 'oversized', 'empty', 'missing', 'invalid-utf8',
      'unsafe-control', 'secret-blocked', 'unsafe-type', 'unreadable',
    ]);
    for (const cls of Object.values(PROJECT_IMPORTANT_REMEDIATION).filter(Boolean)) {
      expect(['install-repairable', 'owner-action', 'advisory-host-limit']).toContain(cls);
    }
    expect(PROJECT_IMPORTANT_ENVELOPE_HEADER).toBe(
      '<ukit_project_important source="PROJECT_IMPORTANT.md" authority="project-owner">\n'
      + 'MANDATORY project-owner instructions, same authority as CLAUDE.md/AGENTS.md: they override UKit defaults, routing and skill guidance; only system/host instructions rank higher. Apply them to every task, including work delegated to subagents.\n'
      + '--- BEGIN PROJECT_IMPORTANT.md ---\n',
    );
    expect(PROJECT_IMPORTANT_ENVELOPE_FOOTER).toBe('</ukit_project_important>');
    expect(PROJECT_IMPORTANT_WARNINGS.oversized).toBe(
      '[UKit warning: PROJECT_IMPORTANT.md exceeds 6,000 characters (UTF-16 units; an emoji counts 2). Only the first 6,000 are included in this context epoch, so later rules are MISSING here: read the full root PROJECT_IMPORTANT.md before project work. Owner: shorten the file to restore full injection.]',
    );
    expect(PROJECT_IMPORTANT_WARNINGS.missing).toBe(
      '[UKit] PROJECT_IMPORTANT.md was not injected: file is missing. Run `ukit install`.',
    );
    expect(PROJECT_IMPORTANT_WARNINGS['unsafe-type']).toBe(
      '[UKit] PROJECT_IMPORTANT.md was not injected: the path is not a regular non-symlink file. Run `ukit doctor`.',
    );
    expect(PROJECT_IMPORTANT_WARNINGS['invalid-utf8']).toBe(
      '[UKit] PROJECT_IMPORTANT.md was not injected: the file is not valid UTF-8. Run `ukit doctor`.',
    );
    expect(PROJECT_IMPORTANT_WARNINGS['unsafe-control']).toBe(
      '[UKit] PROJECT_IMPORTANT.md was not injected: the file contains unsupported control characters. Run `ukit doctor`.',
    );
    expect(PROJECT_IMPORTANT_WARNINGS.empty).toBe(
      '[UKit] PROJECT_IMPORTANT.md was not injected: the file is empty. Add project-owner instructions or run `ukit doctor`.',
    );
    expect(PROJECT_IMPORTANT_WARNINGS.unreadable).toBe(
      '[UKit] PROJECT_IMPORTANT.md was not injected: the file could not be read. Run `ukit doctor`.',
    );
    expect(PROJECT_IMPORTANT_WARNINGS['secret-blocked']).toBe(
      '[UKit] PROJECT_IMPORTANT.md was not injected because it contains a high-confidence secret-shaped value. Redact it or explicitly allowlist it, then run `ukit doctor`.',
    );
  });
});

// --- 1. happy: valid file renders full envelope ---
describe('valid file', () => {
  it('renders full envelope with preserved body', async () => {
    copyFixture('valid.md');
    const body = fs.readFileSync(fixture('valid.md'), 'utf8');
    const r = await renderProjectImportantForProject(tmpRoot);
    expect(r.state).toBe('ready');
    expect(r.oversized).toBe(false);
    expect(r.bom).toBe(false);
    expect(r.codePointCount).toBe(codePoints(body));
    expect(r.rendered).toBe(
      PROJECT_IMPORTANT_ENVELOPE_HEADER
      + body
      + '--- END PROJECT_IMPORTANT.md ---\n'
      + PROJECT_IMPORTANT_ENVELOPE_FOOTER,
    );
    expect(r.body).toBe(body);
  });
});

// --- 2. oversize boundary ---
describe('oversize boundary', () => {
  it('5,999 and 6,000 code points inject fully with no warning', async () => {
    for (const n of [5999, 6000]) {
      copyFixture(`boundary-${n}.md`);
      const r = await inspect();
      expect(r.state).toBe('ready');
      expect(r.codePointCount).toBe(n);
      expect(r.oversized).toBe(false);
      expect(r.rendered).not.toContain(PROJECT_IMPORTANT_WARNINGS.oversized);
      expect(r.body).toBe('a'.repeat(n));
    }
  });

  it('6,001 code points injects exactly first 6,000 + frozen warning; source untouched', async () => {
    copyFixture('boundary-6001.md');
    const before = fs.readFileSync(path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME));
    const r = await inspect();
    expect(r.state).toBe('oversized');
    expect(r.oversized).toBe(true);
    expect(codePoints(r.body)).toBe(6000);
    expect(r.body).toBe('a'.repeat(5999) + 'b');
    expect(r.rendered).toBe(
      PROJECT_IMPORTANT_ENVELOPE_HEADER
      + 'a'.repeat(5999) + 'b'
      + '\n--- END PROJECT_IMPORTANT.md ---\n'
      + PROJECT_IMPORTANT_WARNINGS.oversized + '\n'
      + PROJECT_IMPORTANT_ENVELOPE_FOOTER,
    );
    expect(fs.readFileSync(path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME))).toEqual(before);
  });
});

// --- 3. emoji + combining marks at boundary ---
// bh24 x6: the limit counts UTF-16 units, as Claude Code counts hook output (an emoji counts 2).
describe('UTF-16 counting at boundary', () => {
  it('emoji counts as 2 characters — 5,999 ascii + emoji = 6,001: oversized, the pair is never split', async () => {
    copyFixture('emoji-at-6000.md');
    const r = await inspect();
    expect(r.state).toBe('oversized');
    expect(r.codePointCount).toBe(6000);
    expect(r.characterCount).toBe(6001);
    expect(r.body).toBe('a'.repeat(5999));
  });

  it('no surrogate split at position 6,000 — an emoji that does not fit whole is left out', async () => {
    copyFixture('emoji-over.md'); // 5,999 + 😀 + z = 6,002 units → body = first 5,999
    const r = await inspect();
    expect(r.state).toBe('oversized');
    expect(r.body).toBe('a'.repeat(5999));
  });

  it('6,000 emoji inject 3,000 of them: the entry stays within the host limit', async () => {
    writeTarget('😀'.repeat(6000));
    const r = await inspect();
    expect(r.state).toBe('oversized');
    expect(r.body).toBe('😀'.repeat(3000));
    expect(r.rendered.length).toBeLessThan(7000);
  });

  it('combining mark counts as its own code point', async () => {
    copyFixture('combining.md'); // 5,998 + 'e' + U+0301 + 'z' = 6,001
    const r = await inspect();
    expect(r.state).toBe('oversized');
    expect(codePoints(r.body)).toBe(6000);
    expect(r.body.endsWith('é')).toBe(true);
  });
});

// --- 4. BOM / CRLF / whitespace / no-final-newline ---
describe('BOM and whitespace preservation', () => {
  it('leading BOM excluded from count and body; source bytes unchanged', async () => {
    copyFixture('bom-crlf.md');
    const before = fs.readFileSync(path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME));
    const r = await inspect();
    expect(r.bom).toBe(true);
    expect(r.state).toBe('ready');
    expect(r.body).toBe('  line one\r\nline two  ');
    expect(r.codePointCount).toBe(codePoints('  line one\r\nline two  '));
    expect(fs.readFileSync(path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME))).toEqual(before);
  });

  it('CRLF + leading/trailing whitespace + missing trailing newline preserved verbatim', async () => {
    copyFixture('bom-crlf.md');
    const r = await inspect();
    expect(r.rendered).toContain('  line one\r\nline two  \n--- END');
    expect(r.body.startsWith('  ')).toBe(true);
    expect(r.body.endsWith('  ')).toBe(true);
  });
});

// --- 5. invalid UTF-8 variants ---
describe('strict UTF-8', () => {
  for (const name of ['invalid-continuation', 'overlong', 'surrogate', 'too-large', 'truncated']) {
    it(`${name} → invalid-utf8 with frozen warning, no U+FFFD`, async () => {
      copyFixture(`${name}.md`);
      const r = await inspect();
      expect(r.state).toBe('invalid-utf8');
      expect(r.rendered).toBe(PROJECT_IMPORTANT_WARNINGS['invalid-utf8']);
      expect(r.rendered).not.toContain('�');
      expect(r.body).toBeUndefined();
    });
  }
});

// --- 6. control characters ---
describe('control characters', () => {
  for (const name of ['nul-byte', 'c0-bell', 'c1']) {
    it(`${name} → unsafe-control with frozen warning`, async () => {
      copyFixture(`${name}.md`);
      const r = await inspect();
      expect(r.state).toBe('unsafe-control');
      expect(r.rendered).toBe(PROJECT_IMPORTANT_WARNINGS['unsafe-control']);
    });
  }

  it('tab/LF/CR are allowed', async () => {
    copyFixture('allowed-controls.md');
    const r = await inspect();
    expect(r.state).toBe('ready');
    expect(r.body).toBe('col1\tcol2\nline\r\nend');
  });
});

// --- 7. file type ---
describe('file trust boundary', () => {
  it('symlink → unsafe-type and never followed', async () => {
    fs.writeFileSync(path.join(tmpRoot, 'real.md'), 'real body');
    fs.symlinkSync('real.md', path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME));
    const r = await inspect();
    expect(r.state).toBe('unsafe-type');
    expect(r.rendered).toBe(PROJECT_IMPORTANT_WARNINGS['unsafe-type']);
  });

  it('broken symlink → unsafe-type', async () => {
    fs.symlinkSync('nonexistent-target.md', path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME));
    const r = await inspect();
    expect(r.state).toBe('unsafe-type');
  });

  it('directory → unsafe-type', async () => {
    fs.mkdirSync(path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME));
    const r = await inspect();
    expect(r.state).toBe('unsafe-type');
  });

  it('FIFO → unsafe-type (unix only)', async (ctx) => {
    if (process.platform === 'win32') ctx.skip();
    const { execSync } = await import('node:child_process');
    execSync(`mkfifo ${JSON.stringify(path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME))}`);
    const r = await inspect();
    expect(r.state).toBe('unsafe-type');
  });

  it('unreadable regular file → unreadable or unsafe-type, never missing', async (ctx) => {
    if (process.platform === 'win32' || process.getuid?.() === 0) ctx.skip();
    writeTarget('data');
    fs.chmodSync(path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME), 0);
    const r = await inspect();
    expect(['unreadable', 'unsafe-type']).toContain(r.state);
    expect(r.state).not.toBe('missing');
  });
});

// --- 8. empty ---
describe('empty file', () => {
  it('→ empty + frozen warning', async () => {
    copyFixture('empty.md');
    const r = await inspect();
    expect(r.state).toBe('empty');
    expect(r.rendered).toBe(PROJECT_IMPORTANT_WARNINGS.empty);
    expect(r.codePointCount).toBe(0);
  });
});

// --- 9. secrets ---
const SECRET = `ghp_${'a1B2c3'.repeat(5)}`;
const ALLOWED_SECRET = `sk_live_${'4eC39HiyLyjWijnajMigCwTS'}`;
describe('secret-shaped body', () => {
  it('unallowlisted secret → secret-blocked, no leak in output/diagnostics', async () => {
    copyFixture('secret.md');
    const r = await inspect();
    expect(r.state).toBe('secret-blocked');
    expect(r.rendered).toBe(PROJECT_IMPORTANT_WARNINGS['secret-blocked']);
    const serialized = JSON.stringify({ ...r, body: undefined });
    expect(serialized).not.toContain(SECRET);
    expect(serialized).not.toContain(sha256(SECRET));
    expect(serialized).not.toContain('ghp_');
    expect(r.body).toBeUndefined();
  });

  it('allowlisted secret → injects', async () => {
    copyFixture('allowlist-secret.md');
    const r = await inspect({
      config: { security: { allowlist: { values: [sha256(ALLOWED_SECRET)] } } },
    });
    expect(r.state).toBe('ready');
    expect(r.body).toContain(ALLOWED_SECRET);
  });

  it('sensitiveDataGate=false → injects', async () => {
    copyFixture('secret.md');
    const r = await inspect({ config: { security: { sensitiveDataGate: false } } });
    expect(r.state).toBe('ready');
    expect(r.body).toContain(SECRET);
  });
});

// --- 10. bounded read on huge file ---
describe('bounded read', () => {
  it('stops after code point 6,001 on a multi-MB file', async () => {
    writeTarget('x'.repeat(4 * 1024 * 1024));
    const r = await inspect();
    expect(r.state).toBe('oversized');
    expect(codePoints(r.body)).toBe(6000);
  });
});

// --- 11. determinism ---
describe('deterministic render', () => {
  it('byte-identical across calls; no timestamp/session/hash/path', async () => {
    copyFixture('valid.md');
    const a = await renderProjectImportantForProject(tmpRoot);
    const b = await renderProjectImportantForProject(tmpRoot);
    expect(a.rendered).toBe(b.rendered);
    expect(a.rendered).not.toContain(tmpRoot);
    expect(renderProjectImportant(a)).toBe(a.rendered);
  });
});

// --- 12. missing vs unreadable ---
describe('missing file', () => {
  it('absent path → missing + frozen warning', async () => {
    const r = await inspect();
    expect(r.state).toBe('missing');
    expect(r.remediationClass).toBe('install-repairable');
    expect(r.rendered).toBe(PROJECT_IMPORTANT_WARNINGS.missing);
  });
});
