import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// TASK-038 parity gate (spec §12.2): the installed runtime mirrors under
// template_project/.claude/ukit/runtime/ cannot import package source, so they are
// deliberate mirrors of src/core/. This suite runs the WHOLE shared fixture
// corpus through BOTH implementations and asserts byte-identical observable
// output so the two can never drift.

import * as SRC from '../../src/core/projectImportant.js';
import * as SRC_SCANNER from '../../src/core/sensitiveValueScanner.js';
import * as RT from '../../template_project/.claude/ukit/runtime/project-important.mjs';
import * as RT_SCANNER from '../../template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures', 'projectImportant');
const TEMPLATE_RT = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const LIVE_RT = path.join(ROOT, '.claude', 'ukit', 'runtime');

const sha256 = (v) => createHash('sha256').update(v).digest('hex');

// Observable projection: everything except `body` compared as primitives,
// body compared via its prefix (owner content stays out of snapshots).
function projection(r) {
  return {
    state: r.state,
    codePointCount: r.codePointCount,
    oversized: r.oversized,
    bom: r.bom,
    remediationClass: r.remediationClass,
    rendered: r.rendered,
    bodyPrefix: typeof r.body === 'string' ? r.body.slice(0, 64) : r.body,
  };
}

let tmpSrc;
let tmpRt;
beforeEach(() => {
  tmpSrc = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-par-src-'));
  tmpRt = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-par-rt-'));
});
afterEach(() => {
  fs.rmSync(tmpSrc, { recursive: true, force: true });
  fs.rmSync(tmpRt, { recursive: true, force: true });
});

const corpus = fs.readdirSync(FIXTURES).filter((f) => f.endsWith('.md')).sort();

describe('shared-fixture parity corpus', () => {
  it('covers the full fixture corpus', () => {
    expect(corpus.length).toBeGreaterThanOrEqual(15);
  });

  for (const name of corpus) {
    it(`${name}: runtime output === source output`, async () => {
      for (const [impl, root] of [[SRC, tmpSrc], [RT, tmpRt]]) {
        fs.copyFileSync(
          path.join(FIXTURES, name),
          path.join(root, impl.PROJECT_IMPORTANT_FILENAME),
        );
      }
      const [src, rt] = await Promise.all([
        SRC.renderProjectImportantForProject(tmpSrc),
        RT.renderProjectImportantForProject(tmpRt),
      ]);
      expect(rt.state).toBe(src.state);
      expect(rt.codePointCount).toBe(src.codePointCount);
      expect(rt.oversized).toBe(src.oversized);
      expect(rt.bom).toBe(src.bom);
      expect(rt.remediationClass).toBe(src.remediationClass);
      expect(rt.body).toBe(src.body);
      expect(rt.rendered).toBe(src.rendered);
      expect(projection(rt)).toEqual(projection(src));
    });
  }

  it('allowlist config path is identical for secret fixtures', async () => {
    for (const name of ['secret.md', 'allowlist-secret.md']) {
      const config = {
        security: {
          allowlist: {
            values: [
              sha256(`ghp_${'a1B2c3'.repeat(5)}`),
              sha256(`sk_live_${'4eC39HiyLyjWijnajMigCwTS'}`),
            ],
          },
        },
      };
      for (const root of [tmpSrc, tmpRt]) {
        fs.copyFileSync(path.join(FIXTURES, name), path.join(root, 'PROJECT_IMPORTANT.md'));
      }
      const src = await SRC.inspectProjectImportant({ projectRoot: tmpSrc, config });
      const rt = await RT.inspectProjectImportant({ projectRoot: tmpRt, config });
      expect(projection(rt)).toEqual(projection(src));
    }
  });
});

describe('constant parity (drift lock)', () => {
  it('frozen literals are identical across mirrors', () => {
    expect(RT.PROJECT_IMPORTANT_FILENAME).toBe(SRC.PROJECT_IMPORTANT_FILENAME);
    expect(RT.PROJECT_IMPORTANT_CODEPOINT_LIMIT).toBe(SRC.PROJECT_IMPORTANT_CODEPOINT_LIMIT);
    expect(RT.PROJECT_IMPORTANT_STATES).toEqual(SRC.PROJECT_IMPORTANT_STATES);
    expect(RT.PROJECT_IMPORTANT_REMEDIATION).toEqual(SRC.PROJECT_IMPORTANT_REMEDIATION);
    expect(RT.PROJECT_IMPORTANT_ENVELOPE_HEADER).toBe(SRC.PROJECT_IMPORTANT_ENVELOPE_HEADER);
    expect(RT.PROJECT_IMPORTANT_ENVELOPE_FOOTER).toBe(SRC.PROJECT_IMPORTANT_ENVELOPE_FOOTER);
    expect(RT.PROJECT_IMPORTANT_WARNINGS).toEqual(SRC.PROJECT_IMPORTANT_WARNINGS);
  });

  it('scanner semantics are identical across mirrors', () => {
    const corpus2 = [
      '',
      'plain text',
      `ghp_${'a1B2c3'.repeat(5)}`,
      `AKIA${'Z'.repeat(16)}`,
      `sk-${'k'.repeat(30)}`,
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF_12345',
      '-----BEGIN RSA PRIVATE KEY-----',
      'AKIAZZZZZZZZZZZZZZZZ embedded', // boundary lookbehind case
    ];
    for (const text of corpus2) {
      for (const opts of [
        {},
        { gateEnabled: false },
        { allowlistHashes: [sha256(text)] },
      ]) {
        expect(RT_SCANNER.scanText(text, opts)).toEqual(SRC_SCANNER.scanText(text, opts));
      }
    }
    const cfgs = [
      undefined,
      {},
      { security: { sensitiveDataGate: false } },
      { security: { allowlist: { values: ['x'.repeat(64), 'nothex'] } } },
      { security: { sensitiveDataAllowlist: ['a'.repeat(64), 42, 'z'] } },
    ];
    for (const c of cfgs) {
      expect(RT_SCANNER.isSensitiveDataGateEnabled(c)).toBe(SRC_SCANNER.isSensitiveDataGateEnabled(c));
      expect(RT_SCANNER.loadSensitiveAllowlist(c)).toEqual(SRC_SCANNER.loadSensitiveAllowlist(c));
    }
  });
});

describe('diagnostic leak safety (parity lane)', () => {
  it('serialized diagnostics minus body never carry owner content', async () => {
    for (const name of ['secret.md', 'boundary-6001.md']) {
      for (const [impl, root] of [[SRC, tmpSrc], [RT, tmpRt]]) {
        fs.copyFileSync(path.join(FIXTURES, name), path.join(root, 'PROJECT_IMPORTANT.md'));
        const r = await impl.inspectProjectImportant({ projectRoot: root });
        // `rendered` is the injection payload and legitimately embeds the
        // truncated body for ready/oversized — exclude it along with `body`;
        // the diagnostic contract covers every remaining field.
        const diag = { ...r };
        delete diag.body;
        delete diag.rendered;
        const serialized = JSON.stringify(diag);
        if (typeof r.body === 'string' && r.body.length > 0) {
          expect(serialized).not.toContain(r.body.slice(0, 64));
          expect(serialized).not.toContain(sha256(r.body));
        }
        expect(serialized).not.toContain('ghp_');
      }
    }
  });
});

describe('dev mirror byte parity', () => {
  // `.claude/` is gitignored install output: absent on a fresh checkout, so
  // the byte-parity check applies whenever the live dev mirror exists (same
  // convention as hookWatchdogCoverage's live-hooks lane).
  const livePresent = fs.existsSync(LIVE_RT);
  for (const f of ['project-important.mjs', 'sensitive-value-scanner.mjs']) {
    it(`.claude/ukit/runtime/${f} is byte-identical to the template`, (ctx) => {
      if (!livePresent) ctx.skip();
      const live = path.join(LIVE_RT, f);
      expect(fs.existsSync(live), `live dev mirror missing: ${live}`).toBe(true);
      expect(fs.readFileSync(live)).toEqual(fs.readFileSync(path.join(TEMPLATE_RT, f)));
    });
  }
});
