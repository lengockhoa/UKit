// What the final owner report says about two V5 rows, held against the ledger, the stored test run and the release record.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { check, load, openRows, render, RUN } from '../../../scripts/release/final-report.mjs';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const state = load(ROOT);
const report = render(ROOT, state);
const part = (text, from, to) => text.slice(text.indexOf(from), to ? text.indexOf(to) : undefined);

describe('the final owner report', () => {
  it('V5-09:487 says in one sentence that a verified STOP applies to the exact task, on tests that passed in the stored run, and takes it back when a row reopens', () => {
    const c = state.record.claims.find((x) => x.ws === '09' && x.row === '487');
    expect(c.vi.split(/\s+/).length).toBeLessThan(40); expect(c.vi).toMatch(/STOP/);
    expect(part(report, '## Đã làm', '## Đã kiểm chứng')).toContain(`- ${c.vi}`);
    const run = read(RUN); const files = c.refs.map((r) => /^test:([^#]+)#/.exec(r)[1]);
    expect(files).toEqual(['tests/trace/b48/l7-stop-slice.test.js', 'tests/trace/b48/l7-installed-stop-journey.test.js']); // a real session, and the installed package with a second task beside
    for (const f of files) { const r = run.files.find((x) => x.file === f); expect(r.passed, f).toBeGreaterThan(0); expect(r.failed, f).toBe(0); }
    expect(openRows(state.ledger, c)).toEqual([]);

    const reopened = structuredClone(state); reopened.ledger['09'].rows['246'].status = 'partial';
    const text = render(ROOT, reopened);
    expect(part(text, '## Đã làm', '## Đã kiểm chứng')).not.toContain(c.vi);
    expect(part(text, '## Cần làm thêm')).toContain(`"${c.vi}" vì còn điều kiện mở: 246`);
    expect(check(ROOT, reopened).join('\n')).toMatch(/V5-09:487 \(241\): closed while 246 is open/);
  });

  it('V5-14:227 gives verified usefulness, the choices left and the delivery status in Vietnamese', () => {
    expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toEqual({ ok: true, findings: [] });
    const useful = state.record.claims.filter((c) => c.ws === '14' && !openRows(state.ledger, c).length);
    expect(useful.length).toBeGreaterThan(3); for (const c of useful) expect(part(report, '### V5-14', '### V5-15')).toContain(c.vi);
    expect(part(report, '## Đã kiểm chứng', '## Cần làm thêm')).toMatch(/^\| [^|]*V5-14[^|]*\|[^|]+\|[^|]+: [\d,]+ [^|]+\|[^|]+: [\d,]+ [^|]+\|$/m);
    expect(state.record.choices.length).toBeGreaterThan(0); for (const c of state.record.choices) expect(part(report, '## Cần làm thêm')).toContain(`- Chờ chủ dự án chọn: ${c}`);
    // the status is read from the release record: this version is called published only when that record is about it
    const { version } = read('package.json'); const released = read(state.record.delivery).version;
    expect(report).toContain(released === version ? `Trạng thái phát hành: bản ${version} đã có trên npm` : `Trạng thái phát hành: bản ${version} chưa phát hành trên npm; bản gần nhất đã xác nhận trên npm là ${released}.`);
  });

  it('V5-16:227 reports the Rust behaviour, the parity with JavaScript, the benchmark and the npm consumers in Vietnamese', () => {
    expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toEqual({ ok: true, findings: [] });
    const said = (proves) => { const c = state.record.claims.find((x) => x.ws === '16' && x.proves === proves); return { c, shown: openRows(state.ledger, c).length ? part(report, '## Cần làm thêm') : part(report, '### V5-16', '### V5-17') }; };
    for (const [proves, word] of [['241', /Crate/], ['321', /từng byte giống JavaScript/], ['421', /sáu hệ máy/]]) { const { c, shown } = said(proves); expect(c.vi).toMatch(word); expect(shown).toContain(c.vi); }
    // the benchmark line carries the figures of its record, and its limit is named
    const m = state.record.measurements.find((x) => x.ws.includes('16')); const rec = read(m.record); const at = (p) => p.split('/').slice(1).reduce((o, k) => o[k], rec);
    for (const f of m.rows) { expect(at(f.after)).toBeLessThan(at(f.before)); expect(report).toContain(`| ${f.beforeName}: ${Math.round(at(f.before))} ${f.unit} | ${f.afterName}: ${Math.round(at(f.after))} ${f.unit} |`); }
    expect(state.record.limits.some((l) => l.ws === '16' && report.includes(l.vi))).toBe(true);
    // the consumer sentence counts the machines of the registry record of the delivered version
    const { version } = read(state.record.delivery); const seen = Object.values(read(`docs/release/evidence/v${version.replaceAll('.', '')}-registry-platforms.json`).machines);
    expect(said('421').c.vi).toContain(`bản ${version} tải từ npm`); expect(seen).toHaveLength(6);
    for (const x of seen) for (const r of Object.values(x.registry)) expect([r.ok, r.version]).toEqual([true, version]);
  });
});
