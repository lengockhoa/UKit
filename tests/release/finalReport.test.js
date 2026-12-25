import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, checkRun, citedFiles, deliveryLine, load, openRows, readFigure, render, RUN, sectionOf } from '../../scripts/release/final-report.mjs';
import { checkOwnerReport } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const fresh = () => structuredClone(load(ROOT));
const offline = (bad) => bad.filter((b) => !/stored run/.test(b));

describe('final V5 report', () => {
  it('record, ledger and report agree', () => {
    expect(offline(check(ROOT))).toEqual([]);
  });

  it('every claim row of the family has a sentence, and a closed one has no open row under it', () => {
    const state = fresh();
    for (const ws of Object.keys(state.ledger)) {
      const rows = state.ledger[ws].rows;
      for (const id of ['487', '488', '489', '490', '491', '492', '493']) {
        const claims = state.record.claims.filter((c) => c.ws === ws && c.row === id);
        const byReport = (rows[id].evidence ?? []).some((k) => String(state.ledger[ws].refs[k]).includes('finalReport.test.js'));
        if (byReport) expect(claims, `V5-${ws}:${id}`).toHaveLength(id === '493' ? 4 : 1);
      }
    }
  });

  it('names the open row when a claim is closed too early', () => {
    const state = fresh();
    const claim = state.record.claims.find((c) => !openRows(state.ledger, c).length && state.ledger[c.ws].rows[c.row].status !== 'na');
    state.ledger[claim.ws].rows[claim.row].status = 'done';
    const id = sectionOf(claim)[4];
    state.ledger[claim.ws].rows[id].status = 'partial';
    expect(check(ROOT, state)).toContain(`V5-${claim.ws}:${claim.row} (${claim.proves}): closed while ${id} is open`);
  });

  it('refuses evidence from another section, a missing source and a figure that is not a number', () => {
    const state = fresh();
    const [a, b] = [state.record.claims.find((c) => c.ws === '17' && c.proves === '321'), state.record.claims.find((c) => c.ws === '18' && c.proves === '321')];
    a.refs = b.refs;
    state.record.sources[0].caller = 'package.json';
    state.record.measurements[0].rows[0].after = '/claims/1/verdict';
    const bad = check(ROOT, state).join('\n');
    expect(bad).toContain('V5-17:491 (321): evidence is not in the section it proves');
    expect(bad).toContain(`V5-${state.record.sources[0].ws}: package.json does not call`);
    expect(bad).toContain('no number at /claims/1/verdict');
  });

  it('shows the middle and the range of single runs', () => {
    expect(readFigure({ r: [9, 1, 5] }, ['/r/0', '/r/1', '/r/2'])).toEqual({ value: 5, range: [1, 9] });
  });

  it('is a Vietnamese owner report that lists what is still open', () => {
    const state = fresh();
    expect(checkOwnerReport({ reply: render(ROOT, state), delivery: 'vi' })).toEqual({ ok: true, findings: [] });
    const claim = state.record.claims.find((c) => !openRows(state.ledger, c).length);
    const before = render(ROOT, state).split('## Đã kiểm chứng');
    expect(before[0]).toContain(`- ${claim.vi}`);
    state.ledger[claim.ws].rows[claim.proves].status = 'partial';
    const after = render(ROOT, state).split('## Đã kiểm chứng');
    expect(after[0]).not.toContain(`- ${claim.vi}`);
    expect(after[1]).toContain(claim.vi);
  });

  it('lists all 38 acceptance cases with their evidence level and their limit', () => {
    const state = fresh();
    const lines = render(ROOT, state).split('\n').filter((l) => /^\| A\d\d /.test(l));
    expect(lines.map((l) => l.slice(2, 5))).toEqual(Array.from({ length: 38 }, (_, i) => `A${String(i + 1).padStart(2, '0')}`));
    for (const c of state.cases) {
      const levels = c.clauses.flatMap((k) => k.tests).map((t) => t.level);
      const line = lines.find((l) => l.includes(`| ${c.id} `));
      const [, , proof, limit] = line.split('|').map((x) => x.trim());
      expect(proof.match(/\d+/g).map(Number).reduce((n, x) => n + x, 0), c.id).toBe(levels.length);
      expect(/phiên AI thật/.test(proof), c.id).toBe(levels.includes('live'));
      expect(limit === '', c.id).toBe(!c.open);
    }
    const limited = state.record.cases.find((c) => c.limit && c.id !== 'A38');
    delete limited.limit;
    state.record.cases.pop();
    expect(offline(check(ROOT, state))).toEqual(expect.arrayContaining([`${limited.id}: the limit in the map and in the report differ`, 'A38: not in the report']));
  });

  it('states the delivery from the registry record, and never calls an unpublished version published', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ukit-delivery-'));
    try {
      const record = { delivery: 'd.json' };
      const seen = JSON.parse(readFileSync(path.join(ROOT, fresh().record.delivery), 'utf8'));
      const line = (version, change = () => {}) => {
        const d = structuredClone(seen);
        change(d);
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, 'd.json'), JSON.stringify(d));
        return deliveryLine(dir, record, version);
      };
      expect(line(seen.version)).toContain(`bản ${seen.version} đã có trên npm`);
      expect(line('99.0.0')).toBe(`Trạng thái phát hành: bản 99.0.0 chưa phát hành trên npm; bản gần nhất đã xác nhận trên npm là ${seen.version}.`);
      for (const change of [(d) => { d.registry.latest = '5.2.71'; }, (d) => { d.registry.integrity = 'sha512-x'; }, (d) => { d.source.review.verdict = 'CHANGES-REQUESTED'; }]) expect(line(seen.version, change)).toContain('chưa xác nhận');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a claim closed by this report rests on a stored run of the unchanged cited files', () => {
    const state = fresh();
    const closed = Object.values(state.ledger).some((w) => Object.values(w.refs).some((r) => r.includes('finalReport.test.js')));
    expect(citedFiles(state).length).toBeGreaterThan(100);
    if (closed || existsSync(path.join(ROOT, RUN))) {
      expect(checkRun(ROOT, state)).toEqual([]);
      const run = JSON.parse(readFileSync(path.join(ROOT, RUN), 'utf8'));
      expect(run.candidate).toMatch(/^[0-9a-f]{40}$/);
    }
  });
});
