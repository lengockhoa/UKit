// V5-19 wave-4: redaction gates, support output destination, project separation and honest unknowns.
// Temp HOME-like dirs only (injected homeDir/env/platform); no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sanitizeObserved } from '../../src/core/observability/privacy/sanitizeObserved.js';
import { sanitizeForSupport } from '../../src/core/observability/privacy/sanitizeForSupport.js';
import { REDACTION_VERSION } from '../../src/core/observability/privacy/allowlist.js';
import { resolveSupportDir, SUPPORT_DIR_NAME } from '../../src/core/observability/support/paths.js';
import { projectSupport, projectDirName } from '../../src/core/observability/support/projector.js';
import { SCHEMA_VERSION } from '../../src/core/observability/schema/constants.js';

let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w46r-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const home = () => { const h = path.join(base, `h${n++}`); fs.mkdirSync(path.join(h, 'Documents'), { recursive: true }); return h; };

let seq = 0;
const raw = (o = {}) => ({
  record_type: 'fact', semantic_name: 'execution.completed', schema_version: SCHEMA_VERSION,
  record_id: `r-${++seq}`, boot_id: 'boot-1', writer_id: 'w-1', sequence: seq,
  wall_time_utc: new Date().toISOString(), importance: 'normal', privacy_class: 'internal',
  trace_id: 'tr-0123456789abcdef', payload: { operation: 'task' }, ...o,
});
const observed = (o) => { const r = sanitizeObserved(raw(o)); expect(r.ok).toBe(true); return r.record; };
const STAGE_ON = { observability: { stage: 'default' } };

describe('V5-19 observed gate keeps cause and evidence after redaction', () => {
  // V5-19 #146 #141 reason codes and evidence refs survive while prompt text and paths are removed
  it('reason_code and evidence_refs survive while denied content fields are dropped', () => {
    const r = observed({ payload: { operation: 'task', reason_code: 'GATE_BLOCKED', evidence_refs: ['ev-1', 'ev-2'], prompt: 'do the secret thing', file_path: '/Users' + '/me/x.js' } });
    expect(r.payload).toEqual({ operation: 'task', reason_code: 'GATE_BLOCKED', evidence_refs: ['ev-1', 'ev-2'] });
    expect(r.redaction_version).toBe(REDACTION_VERSION);
  });

  // V5-19 #146 #152 inline secrets, paths and emails are replaced by typed markers in place, the rest of the value stays
  it('inline secret, path and email become typed markers and surrounding words stay', () => {
    const r = observed({ payload: { operation: 'task', status: 'failed at /Users/me/proj/a.js for bob@example.com', kind: 'token=abcdef123456' } });
    expect(r.payload.status).toBe('failed at [REDACTED:path] for [REDACTED:pii]');
    expect(r.payload.kind).toBe('[REDACTED:secret]');
  });

  // V5-19 #149 a multiline value is a log injection shape and collapses to one marker
  it('a multiline value collapses to the multiline marker', () => {
    expect(observed({ payload: { operation: 'a\nb' } }).payload.operation).toBe('[REDACTED:multiline]');
  });

  // V5-19 #149 deny-listed keys are matched case-insensitively and unknown envelope fields are dropped
  it('upper-case denied keys and unknown envelope fields never persist', () => {
    const r = observed({ debug_dump: 'x', payload: { operation: 'task', Prompt: 'p', AUTHORIZATION: 'a' } });
    expect(r).not.toHaveProperty('debug_dump');
    expect(r.payload).toEqual({ operation: 'task' });
  });

  // V5-19 #148 a broken scanner fails closed: payload entries and envelope strings never pass through raw
  it('a throwing scanner makes the observed gate drop payload entries and redact envelope strings', () => {
    const r = sanitizeObserved(raw({ payload: { operation: 'plain words' } }), { scanner: () => { throw new Error('boom'); } });
    expect(r.ok).toBe(true);
    expect(r.record.payload).toEqual({});
    expect(r.record.writer_id).toBe('[REDACTED:secret]');
  });
});

describe('V5-19 support gate rejects with static reasons', () => {
  // V5-19 #154 #156 a record that never crossed the observed gate is rejected with a named reason
  it('a record without the current redaction stamp is rejected as redaction_version_missing', () => {
    expect(sanitizeForSupport(raw())).toEqual({ ok: false, reason: 'redaction_version_missing' });
    expect(sanitizeForSupport({ ...observed({}), redaction_version: 'df-redact-1' })).toEqual({ ok: false, reason: 'redaction_version_missing' });
  });

  // V5-19 #149 #152 unknown envelope and non allowlisted payload fields are rejected, never repaired
  it('unknown envelope and payload fields reject with their static code', () => {
    expect(sanitizeForSupport({ ...observed({}), extra: 1 }).reason).toBe('envelope_field_not_allowed');
    expect(sanitizeForSupport({ ...observed({}), payload: { operation: 'x', made_up: 'y' } }).reason).toBe('payload_field_not_allowed');
  });

  // V5-19 #146 #152 the rejection reason never echoes the matched secret
  it('forbidden content is rejected and the reason does not contain the secret', () => {
    const secret = 'sk-ant-abcdefghijklmnopqrstuvwxyz0123';
    const r = sanitizeForSupport({ ...observed({}), payload: { operation: `x ${secret}` } });
    expect(r).toEqual({ ok: false, reason: 'forbidden_content' });
    expect(JSON.stringify(r)).not.toContain(secret);
  });

  // V5-19 #148 the support scanner fails closed too, and oversize strings reject by size
  it('a throwing support scanner rejects as scanner_flagged and long strings reject by size', () => {
    expect(sanitizeForSupport(observed({}), { scanner: () => { throw new Error('x'); } }).reason).toBe('scanner_flagged');
    expect(sanitizeForSupport({ ...observed({}), payload: { operation: 'a'.repeat(1025) } }).reason).toBe('support_string_too_long');
  });

  // V5-19 #146 #159 an allowlisted record passes unchanged, cause codes intact
  it('a clean observed record passes the support gate unchanged', () => {
    const rec = observed({ payload: { operation: 'task', reason_code: 'GATE_BLOCKED', evidence_refs: ['ev-9'] } });
    expect(sanitizeForSupport(rec)).toEqual({ ok: true, record: rec });
  });
});

describe('V5-19 support destination and project separation', () => {
  // V5-19 #147 #131 support output goes only to Documents/UKit Support, with typed reasons and no fallback location
  it('resolveSupportDir returns the Documents support dir or a typed reason, never another location', async () => {
    const h = home();
    expect(await resolveSupportDir({ homeDir: h, env: {}, platform: 'darwin' })).toEqual({ ok: true, dir: path.join(h, 'Documents', SUPPORT_DIR_NAME) });
    const bare = path.join(base, `bare${n++}`); fs.mkdirSync(bare);
    expect(await resolveSupportDir({ homeDir: bare, env: {}, platform: 'darwin' })).toEqual({ ok: false, reason: 'documents_not_found' });
    expect(await resolveSupportDir({ homeDir: null, env: {}, platform: 'darwin' })).toEqual({ ok: false, reason: 'no_home' });
    const fileDocs = path.join(base, `fd${n++}`); fs.mkdirSync(fileDocs); fs.writeFileSync(path.join(fileDocs, 'Documents'), 'x');
    expect(await resolveSupportDir({ homeDir: fileDocs, env: {}, platform: 'linux' })).toEqual({ ok: false, reason: 'documents_not_directory' });
  });

  // V5-19 #133 win32 resolution reads USERPROFILE instead of HOME, so a missing home dir is not reported as no_home
  it('win32 support dir resolution reads USERPROFILE when no home dir is given', async () => {
    const r = await resolveSupportDir({ homeDir: null, env: { USERPROFILE: 'C:' + '\\Users\\nobody-w46' }, platform: 'win32' });
    expect(r).toEqual({ ok: false, reason: expect.any(String) });
    expect(r.reason).not.toBe('no_home');
    expect(await resolveSupportDir({ homeDir: null, env: {}, platform: 'win32' })).toEqual({ ok: false, reason: 'no_home' });
  });

  // V5-19 #145 two projects project into separate proj-<hash> dirs and never share a manifest
  it('two project keys write into separate hashed directories', async () => {
    const h = home();
    const opts = (k) => ({ homeDir: h, env: {}, platform: process.platform, projectKey: k, config: STAGE_ON });
    expect((await projectSupport({ records: [observed({})] }, opts('proj-A'))).status).toBe('written');
    expect((await projectSupport({ records: [observed({})] }, opts('proj-B'))).status).toBe('written');
    const support = path.join(h, 'Documents', SUPPORT_DIR_NAME);
    expect(fs.readdirSync(support).sort()).toEqual([projectDirName('proj-A'), projectDirName('proj-B')].sort());
    expect(projectDirName('proj-A')).toMatch(/^proj-[0-9a-f]{12}$/);
    expect(projectDirName('proj-A')).not.toContain('proj-A'.slice(5));
  });

  // V5-19 #141 #152 written support records carry pseudonymous ids and only gate-approved payload
  it('projected records replace raw ids with refs and a non allowlisted record is counted as rejected', async () => {
    const h = home();
    const good = observed({ record_id: 'raw-id-123', payload: { operation: 'task', reason_code: 'GATE_BLOCKED' } });
    const bad = { ...observed({}), payload: { operation: 'y', made_up: 'z' } };
    await projectSupport({ records: [good, bad] }, { homeDir: h, env: {}, platform: process.platform, projectKey: 'k', config: STAGE_ON });
    const dir = path.join(h, 'Documents', SUPPORT_DIR_NAME, projectDirName('k'));
    const text = fs.readFileSync(path.join(dir, 'records.jsonl'), 'utf8');
    expect(text).not.toContain('raw-id-123');
    expect(text).toContain('"reason_code":"GATE_BLOCKED"');
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(m.coverage).toMatchObject({ records_in: 2, records_projected: 1, rejected_records: 1 });
    expect(m.redaction_version).toBe(REDACTION_VERSION);
  });

  // V5-19 #135 #128 unknown crash state is declared as null, not as zero
  it('without a segment root the manifest reports crash_count null', async () => {
    const h = home();
    await projectSupport({ records: [observed({})] }, { homeDir: h, env: {}, platform: process.platform, projectKey: 'k', config: STAGE_ON });
    const m = JSON.parse(fs.readFileSync(path.join(h, 'Documents', SUPPORT_DIR_NAME, projectDirName('k'), 'manifest.json'), 'utf8'));
    expect(m.coverage.crash_count).toBeNull();
    expect(m.project_id_source).toBe('project_key');
  });

  // V5-19 #145 #134 the off switch writes nothing and removes this project prior support material only
  it('stage off skips writing and invalidates only this project prior material', async () => {
    const h = home();
    const opts = (k, config) => ({ homeDir: h, env: {}, platform: process.platform, projectKey: k, config });
    await projectSupport({ records: [observed({})] }, opts('A', STAGE_ON));
    await projectSupport({ records: [observed({})] }, opts('B', STAGE_ON));
    const r = await projectSupport({ records: [observed({})] }, opts('A', {}));
    expect(r).toEqual({ status: 'skipped', bytes: 0, reason: 'stage_off' });
    const support = path.join(h, 'Documents', SUPPORT_DIR_NAME);
    expect(fs.readdirSync(path.join(support, projectDirName('A')))).toEqual([]);
    expect(fs.readdirSync(path.join(support, projectDirName('B')))).toContain('manifest.json');
  });

  // V5-19 #148 #139 an unresolvable Documents dir degrades with the typed reason and writes nothing
  it('projectSupport degrades with the resolver reason when Documents is missing', async () => {
    const bare = path.join(base, `nb${n++}`); fs.mkdirSync(bare);
    const r = await projectSupport({ records: [observed({})] }, { homeDir: bare, env: {}, platform: 'darwin', projectKey: 'k', config: STAGE_ON });
    expect(r).toEqual({ status: 'degraded', reason: 'documents_not_found', bytes: 0 });
    expect(fs.readdirSync(bare)).toEqual([]);
  });
});
