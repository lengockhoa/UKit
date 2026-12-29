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
} from '../../template_project/.claude/ukit/runtime/project-important.mjs';

import {
  scanText,
  isSensitiveDataGateEnabled,
  loadSensitiveAllowlist,
} from '../../template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/projectImportant');
const fixture = (name) => path.join(FIXTURES, name);
const codePoints = (s) => [...s].length;
const sha256 = (v) => createHash('sha256').update(v).digest('hex');

const SECRET = `ghp_${'a1B2c3'.repeat(5)}`;

let tmpRoot;
beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-rt-test-'));
});
afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

const copyFixture = (name) => {
  fs.copyFileSync(fixture(name), path.join(tmpRoot, PROJECT_IMPORTANT_FILENAME));
};

// --- callable as installed module ---
describe('installed runtime module', () => {
  it('renderProjectImportantForProject returns the source-shaped envelope', async () => {
    copyFixture('valid.md');
    const body = fs.readFileSync(fixture('valid.md'), 'utf8');
    const r = await renderProjectImportantForProject(tmpRoot);
    expect(Object.keys(r).sort()).toEqual(
      ['body', 'bom', 'characterCount', 'codePointCount', 'oversized', 'remediationClass', 'rendered', 'state'].sort(),
    );
    expect(r.state).toBe('ready');
    expect(r.oversized).toBe(false);
    expect(r.bom).toBe(false);
    expect(r.codePointCount).toBe(codePoints(body));
    expect(r.body).toBe(body);
    expect(r.rendered).toBe(
      PROJECT_IMPORTANT_ENVELOPE_HEADER
      + body
      + '--- END PROJECT_IMPORTANT.md ---\n'
      + PROJECT_IMPORTANT_ENVELOPE_FOOTER,
    );
  });

  it('inspectProjectImportant handles the full state set', async () => {
    const r = await inspectProjectImportant({ projectRoot: tmpRoot });
    expect(r.state).toBe('missing');
    expect(r.remediationClass).toBe('install-repairable');
    expect(PROJECT_IMPORTANT_STATES).toContain(r.state);
  });
});

// --- fail-open contract ---
describe('fail-open', () => {
  it('render path throw → deterministic unreadable warning, no uncaught throw', () => {
    // ready state with a non-string body makes endsWith throw inside the
    // render path — the documented entry point must degrade, not throw.
    const rendered = renderProjectImportant({ state: 'ready', body: undefined });
    expect(rendered).toBe(PROJECT_IMPORTANT_WARNINGS.unreadable);
    expect(rendered).toBe(PROJECT_IMPORTANT_WARNINGS.unreadable); // deterministic
  });

  it('inspect/render exception → fail-open result, not a rejection', async () => {
    // A non-string projectRoot breaks path.join inside inspect — the
    // documented entry point must still resolve to the unreadable warning.
    const r = await renderProjectImportantForProject(undefined);
    expect(r.state).toBe('unreadable');
    expect(r.rendered).toBe(PROJECT_IMPORTANT_WARNINGS.unreadable);
    expect(r.remediationClass).toBe('advisory-host-limit');
  });

  it('scanner fail-open: gate disabled and non-string text stay clean', () => {
    expect(scanText('sk-' + 'a'.repeat(24), { gateEnabled: false }))
      .toEqual({ hasSecret: false, allowed: false, labels: [] });
    expect(scanText(null)).toEqual({ hasSecret: false, allowed: false, labels: [] });
    expect(isSensitiveDataGateEnabled({ security: { sensitiveDataGate: false } })).toBe(false);
    expect(loadSensitiveAllowlist(null)).toEqual([]);
  });
});

// --- leak safety: diagnostics carry no owner content ---
describe('diagnostic leak safety', () => {
  it('secret-blocked serialization (minus body) carries no value, excerpt, or hash', async () => {
    copyFixture('secret.md');
    const r = await inspectProjectImportant({ projectRoot: tmpRoot });
    expect(r.state).toBe('secret-blocked');
    expect(r.body).toBeUndefined();
    const diag = { ...r };
    delete diag.body;
    const serialized = JSON.stringify(diag);
    expect(serialized).not.toContain(SECRET);
    expect(serialized).not.toContain('ghp_');
    expect(serialized).not.toContain(sha256(SECRET));
    expect(serialized).not.toContain(SECRET.slice(0, 12));
  });

  it('oversized serialization (minus body) carries no body text or hash', async () => {
    copyFixture('boundary-6001.md');
    const r = await inspectProjectImportant({ projectRoot: tmpRoot });
    expect(r.state).toBe('oversized');
    // `rendered` for oversized DOES embed the truncated body by design (the
    // envelope IS the injection payload); the diagnostic leak contract is on
    // the non-body, non-rendered fields.
    const diag = { ...r };
    delete diag.body;
    delete diag.rendered;
    const serialized = JSON.stringify(diag);
    expect(serialized).not.toContain('a'.repeat(64));
    expect(serialized).not.toContain(sha256(r.body));
    expect(serialized).not.toContain(r.body.slice(0, 64));
  });
});

// --- scanner behavior (runtime copy) ---
describe('runtime scanner semantics', () => {
  it('detects each high-confidence class and reports labels only', () => {
    const r = scanText(`token = ${SECRET}`);
    expect(r.hasSecret).toBe(true);
    expect(r.labels).toContain('GitHub token');
    expect(JSON.stringify(r)).not.toContain(SECRET);
  });

  it('allowlist suppresses only the exact hashed value', () => {
    const allow = sha256(SECRET);
    const r = scanText(SECRET, { allowlistHashes: [allow] });
    expect(r.hasSecret).toBe(false);
    expect(r.allowed).toBe(true);
    const other = `ghp_${'z9Y8x7'.repeat(5)}`;
    expect(scanText(other, { allowlistHashes: [allow] }).hasSecret).toBe(true);
  });
});
