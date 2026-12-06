import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { STATUSES, STATUS_MODEL_VERSION, LEGACY_STATUS_MAP, normalizeStatus, applyStaleness, statusTransition } from '../../src/index/piStatusModel.js';
import { EVIDENCE_STATUSES, collect, snapshot, validate, compareDocs, parseDoc, SECTION_IDS } from '../../template_project/.claude/ukit/index/project-intel.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pism-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const w = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const FAKE_KEY = ['sk', 'ant', 'abcdefghijklmnopqrstuvwxyz0123'].join('-');
const repo = () => {
  w('package.json', JSON.stringify({ name: 'demo', version: '1.0.0' }));
  for (const n of ['a', 'b', 'c']) w(`src/core/${n}.js`, `export const ${n} = 1;\n`);
};
const doc = (body, meta = {}) => {
  const sections = SECTION_IDS.map((id) => `## ${id} T\n\n${id === 'PI-05' ? body : 'Content words here.'}\n`).join('\n');
  const front = Object.entries({ doc_type: 'project-intelligence', schema_version: '1.0', scope: '["."]', ...meta }).map(([k, v]) => `${k}: ${v}`).join('\n');
  return `---\n${front}\n---\n# D\n\n${sections}`;
};
const facts = (components) => `\n\`\`\`pi-facts\n${JSON.stringify({ components })}\n\`\`\`\n`;

describe('status vocabulary', () => {
  it('versioned vocabulary', () => {
    expect(STATUS_MODEL_VERSION).toBe('pi-status-1');
    expect(STATUSES).toEqual(['VERIFIED', 'INFERRED', 'UNVERIFIED', 'UNKNOWN', 'STALE', 'REMOVED']);
  });
  it('every legacy evidence status and snapshot status normalizes into the model', () => {
    for (const s of [...EVIDENCE_STATUSES, 'complete', 'partial', 'inconsistent', 'not-applicable']) {
      expect(STATUSES, s).toContain(normalizeStatus(s));
      expect(LEGACY_STATUS_MAP[s], s).toBeDefined();
    }
    expect(normalizeStatus('source-confirmed')).toBe('VERIFIED');
    expect(normalizeStatus('Hypothesis')).toBe('INFERRED');
    expect(normalizeStatus('documented-only')).toBe('UNVERIFIED');
    expect(normalizeStatus('inconsistent')).toBe('STALE');
  });
  it('new values pass through; garbage/missing is UNKNOWN', () => {
    for (const s of STATUSES) expect(normalizeStatus(s.toLowerCase())).toBe(s);
    for (const v of [undefined, null, 5, '', 'bogus']) expect(normalizeStatus(v)).toBe('UNKNOWN');
  });
  it('staleness only downgrades VERIFIED with a provable hash change', () => {
    expect(applyStaleness({ status: 'VERIFIED', evidenceHash: 'a' }, 'b')).toBe('STALE');
    expect(applyStaleness({ status: 'VERIFIED', evidenceHash: 'a' }, 'a')).toBe('VERIFIED');
    expect(applyStaleness({ status: 'VERIFIED' }, 'b')).toBe('VERIFIED');
    expect(applyStaleness({ status: 'inference', evidenceHash: 'a' }, 'b')).toBe('INFERRED');
  });
  it('transitions', () => {
    expect(statusTransition({ status: 'VERIFIED' }, null)).toEqual({ from: 'VERIFIED', to: 'REMOVED', changed: true });
    expect(statusTransition(null, { status: 'inference' })).toEqual({ from: null, to: 'INFERRED', changed: true });
    expect(statusTransition({ status: 'complete' }, { status: 'VERIFIED' }).changed).toBe(false);
  });
});

describe('snapshots carry the model', () => {
  it('collect: components are VERIFIED with evidence hash; snapshot records statusModelVersion', () => {
    repo();
    const f = collect(root);
    expect(f.statusModelVersion).toBe(STATUS_MODEL_VERSION);
    expect(f.components[0]).toMatchObject({ status: 'VERIFIED' });
    expect(f.components[0].evidenceHash).toMatch(/^[0-9a-f]{64}$/);
    w('draft.md', doc('x'));
    const r = snapshot(path.join(root, 'draft.md'), { root });
    expect(parseDoc(fs.readFileSync(path.join(root, r.file), 'utf8')).meta.status_model_version).toBe(STATUS_MODEL_VERSION);
  });
  it('validate reports STALE components when evidence changed', () => {
    repo();
    const comps = collect(root).components;
    w('draft.md', doc('x `src/core/a.js:1`' + facts(comps)));
    const r = snapshot(path.join(root, 'draft.md'), { root });
    expect(validate(path.join(root, r.file), { root }).drift.staleComponents).toEqual([]);
    w('src/core/a.js', 'export const a = 2;\n');
    expect(validate(path.join(root, r.file), { root }).drift.staleComponents).toEqual(comps.map((c) => c.id));
  });
  it('compare reports status transitions per stable component id; legacy values normalize', () => {
    const A = doc('a' + facts([{ id: 'auth', path: 'src/auth', status: 'source-confirmed', evidenceHash: 'h1' }, { id: 'old', path: 'src/old', status: 'VERIFIED' }]), { snapshot_id: 'a' });
    const B = doc('b' + facts([{ id: 'auth', path: 'src/auth', status: 'STALE', evidenceHash: 'h2' }, { id: 'new', path: 'src/new', status: 'hypothesis' }]), { snapshot_id: 'b' });
    fs.writeFileSync(path.join(root, 'a.md'), A); fs.writeFileSync(path.join(root, 'b.md'), B);
    const t = compareDocs([path.join(root, 'a.md'), path.join(root, 'b.md')]).steps[0].components.statusTransitions;
    expect(t).toContainEqual({ id: 'auth', from: 'VERIFIED', to: 'STALE', changed: true, evidenceChanged: true });
    expect(t).toContainEqual({ id: 'old', from: 'VERIFIED', to: 'REMOVED', changed: true });
    expect(t).toContainEqual({ id: 'new', from: null, to: 'INFERRED', changed: true });
  });
  it('export redaction still applied', () => {
    repo();
    w('draft.md', doc(`key ${FAKE_KEY}`));
    expect(snapshot(path.join(root, 'draft.md'), { root }).code).toBe(4);
    const ok = snapshot(path.join(root, 'draft.md'), { root, redact: true, mode: 'export' });
    const text = fs.readFileSync(path.join(root, ok.file), 'utf8');
    expect(text).not.toContain(FAKE_KEY);
    expect(text).toContain(`status_model_version: ${STATUS_MODEL_VERSION}`);
  });
});
