// Batch 17: triage of not-done v5 trace items into evidence classes. Pure rules + a temp-dir CLI round trip.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classify, classifyRows, groupOf, renderClassification, main, CLASS_ORDER, MD_FILE, JSON_FILE } from '../../scripts/release/trace-classify.mjs';

const repo = path.resolve(import.meta.dirname, '..', '..');
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
const tmp = () => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-tclass-')); roots.push(r); return r; };
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };

describe('classify', () => {
  it.each([
    ['Process/hand-off sentence; no product artifact proves it', 'owner'],
    ['Section heading', 'owner'],
    ['final V5-04 report/DoD not produced; evidence not linked in a Vietnamese owner summary', 'report'],
    ['no recorded evidence artifact: \'Record the actual environment and terminal status for this run.\'', 'report'],
    ['Theme-level UVE coverage only; no line-specific proof recorded for this entry.', 'uve'],
    ['No test shows this sentence: "x"; needs a test of the named behaviour, not found in tests/', 'test'],
    ['Needs authentic installed/live observation for "x"; only source or fixture tests exist', 'live'],
    ['only darwin executed', 'live'],
    ['wall-time win not shown on a green run', 'measure'],
    ['kernel is not the execution controller; warm coordinator rejected by measurement', 'limit'],
    ['import graph JS/TS only', 'limit'],
    ['something nobody wrote a rule for', 'unclassified'],
  ])('%s -> %s', (gap, cls) => { expect(classify(gap)).toBe(cls); });

  it('ignores words inside the quoted requirement text (double or single quotes)', () => {
    expect(classify('No test shows this sentence: "Follow the process heading for live measurement"; needs a test of the named behaviour')).toBe('test');
    expect(classify("no test body demonstrating this behaviour: 'Review post-integration diff and live installed state.'")).toBe('test');
  });

  it('sends release-cycle items to live even when they also mention a report or process', () => {
    expect(classify('No test asserts: "x"; integration/delivery/report step; needs the real release cycle')).toBe('live');
    expect(classify('Process/delivery/ release-state sentence (npm/Git/registry/consumer); no per-slice artifact')).toBe('live');
  });

  it('keeps a generic clause that names a live run out of the owner class', () => {
    expect(classify('generic engineering-practice clause; no live run with active worker + job')).toBe('live');
    expect(classify('generic engineering-practice clause; no artifact isolating this clause')).toBe('owner');
  });
});

describe('classifyRows / render', () => {
  const rows = [{ row: 'V5-01', requirements: [
    { id: '001', status: 'done', evidence: ['r1'], gap: '' },
    { id: '002', status: 'na', evidence: [], gap: 'out of scope' },
    { id: '003', status: 'partial', evidence: ['r1'], gap: 'Section heading' },
    { id: '004', status: 'open', evidence: [], gap: 'only darwin executed' },
  ] }];

  it('classifies only not-done, not-n/a items and never changes a status', () => {
    const items = classifyRows(rows);
    expect(items.map((i) => [i.id, i.status, i.class, i.hasEvidence])).toEqual([['003', 'partial', 'owner', true], ['004', 'open', 'live', false]]);
    expect(rows[0].requirements.map((q) => q.status)).toEqual(['done', 'na', 'partial', 'open']);
  });

  it('groups identical reasons regardless of quoted text and numbers', () => {
    expect(groupOf('No test asserts: "alpha"; run 12')).toBe(groupOf('No test asserts: "beta"; run 7'));
  });

  it('renders every class row with counts that add up to the item total', () => {
    const md = renderClassification(classifyRows(rows));
    for (const c of CLASS_ORDER) expect(md).toContain(`| ${c} |`);
    expect(md).toContain('Tổng mục chưa xong: **2** (partial 1, open 1)');
    expect(md).toContain('KHÔNG phải bằng chứng');
  });
});

describe('CLI', () => {
  it('writes json + md, then --check passes until the ledger changes', () => {
    const root = tmp(); const out = path.join(root, 'docs/release/v5-trace'); fs.mkdirSync(out, { recursive: true });
    const row = { row: 'V5-01', requirements: [{ id: '001', status: 'partial', evidence: [], gap: 'Section heading' }] };
    fs.writeFileSync(path.join(out, 'V5-01.json'), JSON.stringify(row));
    expect(quiet(() => main(['--root', root]))).toBe(0);
    expect(JSON.parse(fs.readFileSync(path.join(root, JSON_FILE), 'utf8')).items).toHaveLength(1);
    expect(quiet(() => main(['--root', root, '--check']))).toBe(0);
    fs.appendFileSync(path.join(root, JSON_FILE), ' ');
    expect(quiet(() => main(['--root', root, '--check']))).toBe(1);
    expect(quiet(() => main(['--root', root]))).toBe(0);
    row.requirements[0].gap = 'only darwin executed';
    fs.writeFileSync(path.join(out, 'V5-01.json'), JSON.stringify(row));
    expect(quiet(() => main(['--root', root, '--check']))).toBe(1);
  });

  it('the committed classification matches the committed ledger', () => {
    expect(fs.existsSync(path.join(repo, MD_FILE))).toBe(true);
    expect(quiet(() => main(['--root', repo, '--check']))).toBe(0);
  });
});
