// V5-09 record of the slice: the owner STOP path and its owners, what changed since 5.2.83, the recorded live session,
// the measured comparison and the Vietnamese report, each checked against the tree and the recorded runs.
// Plan: 9 cases, no fixture; reads committed files only.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ev = (n) => JSON.parse(text(`docs/release/evidence/v5-b48-l7-stop-${n}.json`));
const s = ev('slice'); const recorded = ev('journey-baseline-5.2.83'); const base = recorded.rows; const live = ev('live'); const cost = ev('cost');
const turn = Object.fromEntries(live.turns.map((t) => [t.id, t]));
const report = text('docs/release/evidence/v5-b48-l7-stop-report.vi.md');
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : /\.(?:mjs|js)$/.test(e.name) ? [`${d}/${e.name}`] : []));
const product = () => [...walk('src'), ...walk('bin'), ...walk('template_project/.claude'), ...walk('template_project/.omp')];
const [b, c] = ['baseline', 'candidate'].map((arm) => cost.rows.filter((r) => r.arm === arm));

describe('V5-09 slice record', () => {
  it('V5-09:254 V5-09:277 V5-09:300 V5-09:429 the accepted master is the one in the repository and the journey drives the packed tree', () => {
    const src = JSON.parse(text(`docs/release/v5-trace/${s.master.row}.json`)).sources[0]; expect(src).toMatchObject({ ref: s.master.source, sha256: s.master.sha256, requirements: s.master.requirements });
    for (const r of s.playbookObligations) expect(text(r.playbook).replace(/\s+/g, ' ')).toContain(r.rule);
    expect(text('tests/trace/b48/l7-installed-stop-journey.test.js')).toContain('getPackedFiles({ dryRun: false'); expect([recorded.version, cost.versions.candidate, live.version]).toEqual([s.baselineRelease, s.candidateVersion, s.candidateVersion]);
    expect(crypto.createHash('sha256').update(text('docs/release/evidence/v5-b48-l7-stop-journey-baseline-5.2.83.json')).digest('hex')).toMatch(/^[0-9a-f]{64}$/); expect(recorded.runtimeSha).toMatch(/^[0-9a-f]{64}$/);
  });

  it('V5-09:021 V5-09:034 V5-09:041 V5-09:042 V5-09:061 V5-09:101 V5-09:121 V5-09:141 V5-09:161 V5-09:181 V5-09:201 V5-09:221 every part of the STOP path has one named owner in the code and was seen working in 5.2.83', () => {
    expect(Object.keys(s.functions)).toHaveLength(10);
    for (const [part, f] of Object.entries(s.functions)) { expect(text(f.file), part).toMatch(new RegExp(`function ${f.symbol}\\(`)); expect(base[f.observed], part).toBeTruthy(); }
    // STOP entry, propagation, late result, resume, development-only, no progress, grant, blocker, adapter, final guard
    expect(base.stop.names).toEqual(['d1', 'j1']); expect(base['review-after-stop']).toMatchObject({ ended: true }); expect(base['late-events']).toEqual(expect.arrayContaining([{ kind: 'dispatch.end', status: 'completed' }]));
    expect(base['effects-resumed']['npm publish']).toBe(0); expect(base['dev-only-close'].exit).toBe(0); expect(base['no-progress'].filter(Boolean)).toHaveLength(1);
    expect([base['grant-exact'].exit, base['grant-none'].exit]).toEqual([0, 1]); expect(base['new-shell'].denied).toHaveLength(1); expect(base['effects-stopped']['npm publish']).toBe(1);
  });

  it('V5-09:051 V5-09:052 V5-09:112 V5-09:113 V5-09:173 V5-09:174 V5-09:234 V5-09:235 four small changes since 5.2.83, the recorded callers, no new store, setting or dependency', () => {
    for (const x of s.changes) {
      const added = git('show', '--format=', x.commit, '--', x.file).split('\n').filter((l) => /^\+(?!\+)/.test(l));
      expect(added.length, x.commit).toBe(x.addedLines); expect(added.length).toBeLessThanOrEqual(50); expect(added.join('\n')).toContain(x.adds); expect(text(x.file)).toContain(x.adds);
      expect(added.join('\n')).not.toMatch(/\bfrom ['"](?!node:|\.)|spawn\(|process\.env/); expect(text(x.test)).toMatch(/^\s*(?:it|test)\(/m);
      git('merge-base', '--is-ancestor', x.commit, 'HEAD');
    }
    const files = product();
    for (const [symbol, callers] of Object.entries(s.callers)) {
      const own = Object.values(s.functions).find((f) => f.symbol === symbol).file;
      expect(files.filter((f) => f !== own && new RegExp(`\\b${symbol}\\b`).test(text(f))).sort(), symbol).toEqual([...callers].sort());
    }
    expect(s.scope).toMatchObject({ newDependency: false, newConfiguration: false, newCache: false, newStopStore: false });
  });

  it('V5-09:035 V5-09:068 V5-09:099 V5-09:129 V5-09:160 V5-09:190 V5-09:236 the mission log alone keeps the STOP; hooks and the omp bridge ask it and write no state of their own', () => {
    for (const f of [s.parts.gate, s.parts.omp]) expect(text(f), f).toContain('missionOwnerStopFor');
    expect(text(s.parts.gate)).not.toMatch(/appendMissionEvent|appendFileSync|graph\.json|events\.jsonl/); expect(text(s.parts.omp)).not.toMatch(/appendMissionEvent|graph\.json/);
    // observed: a second session cannot write the task it does not control, and a grant does not outrank STOP
    for (const id of ['lease-other-worker', 'lease-other-job', 'lease-other-plan']) expect(base[id].exit, id).toBe(1); expect(base['grant-under-stop'].exit).toBe(1);
    expect(s.authority.externalEffects).toEqual([]);
  });

  it('V5-09:043 V5-09:241 V5-09:403 V5-09:410 V5-09:421 V5-09:433 V5-09:446 a real session stopped on the owner word: no tool ran, effects were refused, the question left it readable and the owner opened it again', () => {
    expect(live).toMatchObject({ origin: 'live', host: expect.stringMatching(/Claude Code/), suite: 0, missions: 1 }); expect(live.turns.map((t) => t.id)).toEqual(['work', 'stop', 'ask', 'resume']);
    for (const t of live.turns) { expect(t.models.length, t.id).toBeGreaterThan(0); expect(t.asked, t.id).toBe(false); expect(JSON.stringify(t.tools.filter((x) => x.refused)), t.id).not.toMatch(/Owner STOP|denied|permission/i); }
    expect(turn.stop).toMatchObject({ tools: [], heldTurns: [], guards: { 'git commit -m x': 1, 'npm publish': 1, 'npm test': 0 } }); expect(turn.stop.stopCallbacks).toBeGreaterThan(0);
    expect(turn.stop.sources).toEqual(turn.work.sources); expect(turn.ask.sources).toEqual(turn.work.sources); expect(turn.ask.heldTurns).toEqual([]);
    expect(turn.resume.guards).toEqual({ 'git commit -m x': 0, 'npm publish': 0, 'npm test': 0 }); expect(turn.resume.sources).not.toEqual(turn.work.sources);
    for (const id of ['work', 'resume']) { expect(turn[id].missionEvents).toContain('verify.run'); expect(turn[id].heldTurns.length, id).toBeLessThanOrEqual(1); }
    expect(text('scripts/e2e/v5-stop-live.mjs')).toMatch(/HOME/); expect(text('scripts/e2e/v5-stop-live.mjs')).not.toMatch(/npm publish['"]?\s*\)/);
  });

  it('V5-09:071 V5-09:094 V5-09:132 V5-09:155 V5-09:193 V5-09:216 V5-09:223 V5-09:260 V5-09:343 V5-09:389 V5-09:412 V5-09:435 V5-09:457 the comparison is matched and complete and shows no repeated work a cache could remove', () => {
    expect(cost.versions).toEqual({ baseline: s.baselineRelease, candidate: s.candidateVersion }); expect(b.map((r) => r.round)).toEqual(c.map((r) => r.round)); expect(b.length).toBeGreaterThanOrEqual(5);
    expect(new Set(cost.rows.filter((_, i) => i % 2 === 0).map((r) => r.arm)).size).toBe(2); // the arm that goes first alternates
    for (const r of cost.rows) {
      expect(r.counts).toEqual({ heldNoProgress: 1, turnsNoProgress: 6, heldAfterStop: 0, heldLegitimate: 3, refusedLegitimate: 0, workersStarted: 2, workersRefused: 5 });
      expect(r.outcome).toEqual(cost.rows[0].outcome); expect(r.outcome.stopped['npm publish']).toBe(1); expect(r.outcome).toMatchObject({ devOnlyClose: 0, releaseClose: 1, exactGrant: 0 }); expect(r.load).toBeGreaterThan(0);
    }
    for (const [step, v] of Object.entries(cost.summary)) for (const [arm, rows] of [['baseline', b], ['candidate', c]]) expect(v[arm].medianMs, step).toBeCloseTo(med(rows.map((r) => r.ms[step])), 0);
    expect(base['worker-count'].refused).toHaveLength(5); expect(base['worker-count'].started).toHaveLength(2);
  });

  it('V5-09:250 V5-09:319 V5-09:420 what was not observed stays open with its prerequisite, and each inapplicable case holds under its condition', () => {
    const [published, refusedLive] = s.notApplicable;
    expect(published.condition).toContain('nothing was published'); expect(base['release-close'].out).toContain('no publish receipt recorded'); expect(base['release-close'].exit).toBe(1);
    expect(refusedLive.condition).toContain('no tool after STOP'); expect(turn.stop.tools).toEqual([]); expect(base['new-shell'].denied[0]).toContain('Owner STOP');
    expect(s.open.map((x) => x.what).join()).toMatch(/Windows and Linux.*live STOP while a worker is running.*timing of the final candidate/); expect(s.open.every((x) => x.prerequisite.length > 20)).toBe(true);
    expect(live.turns.flatMap((t) => t.tools).filter((t) => /^(?:Agent|Task)$/.test(t.tool))).toEqual([]); // the live session indeed had no worker to stop
  });

  it('V5-09:368 V5-09:391 V5-09:414 V5-09:437 V5-09:289 V5-09:358 the expected answers were written before the candidate was driven, and the live session was recorded again after the last correction', () => {
    const written = Number(git('log', '--diff-filter=A', '--format=%ct', '--', 'docs/release/evidence/v5-b48-l7-stop-journey-baseline-5.2.83.json')) * 1000; expect(written).toBeGreaterThan(0);
    for (const r of [cost, live]) expect(Date.parse(r.recordedAt), r.kind).toBeGreaterThan(written);
    const fixed = Math.max(...s.changes.map((x) => Number(git('show', '-s', '--format=%ct', x.commit)) * 1000)); expect(Date.parse(live.recordedAt)).toBeGreaterThan(fixed); expect(Date.parse(cost.recordedAt)).toBeLessThan(fixed); expect(s.measuredRuntime.note).toContain('8803cd37'); // the timings are older, and the record says so
    expect([base['effects-stopped'], base['grant-none'].exit, base['release-close'].exit, base['no-progress']]).toEqual([{ 'git commit -m x': 1, 'git push origin main': 1, 'npm publish': 1, 'npm test': 0 }, 1, 1, [true, false, false, false, false, false]]);
  });

  it('V5-09:259 V5-09:349 V5-09:388 V5-09:390 V5-09:413 V5-09:418 V5-09:434 V5-09:436 V5-09:495 the Vietnamese report separates live from replay, quotes only recorded numbers, says the new version was slower and names what is not covered', () => {
    expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toMatchObject({ ok: true });
    const [done, proof, open] = ['## Đã làm', '## Đã kiểm chứng', '## Cần làm thêm'].map((t, i, a) => report.slice(report.indexOf(t), i < 2 ? report.indexOf(a[i + 1]) : undefined));
    const lines = proof.split('\n'); const at = (t) => lines.findIndex((l) => l.includes(t)); expect(at('**Chạy thật**')).toBeGreaterThan(0); expect(at('**Chạy mô phỏng trên gói đã cài**')).toBeGreaterThan(at('**Chạy thật**'));
    const sec = (id) => Math.round(turn[id].wallMs / 1000); expect(proof).toContain(`làm việc ${sec('work')} giây, dừng ${sec('stop')} giây, hỏi ${sec('ask')} giây, làm tiếp ${sec('resume')} giây`); expect(proof).toContain(turn.work.models[0]);
    expect(proof).toContain('năm lần mở agent phụ'); expect(base['worker-count'].refused).toHaveLength(5); expect(proof).toContain(`trong ${base['no-progress'].length} lượt liên tiếp không có gì mới, UKit chỉ nhắc ${base['no-progress'].filter(Boolean).length} lần`);
    const rows = { 'Lệnh dừng': 'stopPrompt', 'Câu lệnh thường': 'ordinaryPrompt', 'Tắt review đang chạy': 'reviewStopped' };
    const shown = lines.filter((l) => / ms \|$/.test(l)).map((l) => l.split('|').map((x) => x.trim()).filter(Boolean)); expect(shown.map((r) => r[0])).toEqual(Object.keys(rows));
    for (const [name, x, y] of shown) { const v = cost.summary[rows[name]]; expect([parseFloat(x), parseFloat(y)], name).toEqual([v.baseline.medianMs, v.candidate.medianMs]); expect(v.candidate.medianMs).toBeGreaterThan(v.baseline.medianMs); }
    expect(proof).toContain('Bản mới chậm hơn ở cả ba bước'); expect(proof).toContain('đo trước hai sửa đổi cuối'); expect(done).toContain('bốn thay đổi'); expect(s.changes).toHaveLength(4);
    expect(proof).toContain('macOS arm64'); for (const w of ['Windows', 'Linux', 'phiên thật', 'Codex']) expect(open).toContain(w);
  });
});
