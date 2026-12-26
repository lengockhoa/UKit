// V5-20 record of the slice itself, the time comparison and the Vietnamese report, each checked against the tree and the
// installed records. Plan: 10 cases, no fixture; reads committed files only.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'); const has = (f) => fs.existsSync(path.join(ROOT, f));
const ev = (n) => JSON.parse(text(`docs/release/evidence/v5-b48-l7-language-${n}.json`));
const s = ev('slice'); const base = ev('baseline-5.2.83'); const live = ev('live'); const cost = ev('cost');
const report = text('docs/release/evidence/v5-b48-l7-language-report.vi.md');
const withoutFunction = (t, name) => { const a = t.indexOf(`export function ${name}(`); return t.slice(0, a) + t.slice(t.indexOf('\n}\n', a) + 3); };
const withoutPart = (t, { from, to, why }) => { const a = t.indexOf(from); expect(t.split(from), why).toHaveLength(2); return t.slice(0, a) + t.slice(t.indexOf(to, a + from.length) + to.length); };
const flat = (t) => t.replace(/\s+/g, ' '); const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');
const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : /\.(?:mjs|js)$/.test(e.name) ? [`${d}/${e.name}`] : []));
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const na = (area) => s.notApplicable.find((x) => x.area === area);

describe('V5-20 slice record', () => {
  it('V5-20:022 V5-20:024 V5-20:027 names the checkout, the candidate and the accepted master this row really has', () => {
    git('merge-base', '--is-ancestor', s.checkout.startedFrom, 'HEAD');
    const row = JSON.parse(text(`docs/release/v5-trace/${s.master.row}.json`)).sources[0];
    expect(row).toMatchObject({ ref: s.master.source, sha256: s.master.sha256, requirements: s.master.requirements });
    expect([base.version, live.version]).toEqual([s.checkout.baselineRelease, s.checkout.candidateVersion]);
  });

  // the root CLAUDE.md and AGENTS.md are generated and not committed; the committed source of the rule is read instead
  it('V5-20:023 V5-20:036 every instruction and Playbook rule it relied on is in the file it names', () => {
    for (const r of s.instructionsRead) { const x = r.tracked ?? { file: r.file === 'CLAUDE.md' ? 'template_project/CLAUDE.md' : r.file, rule: r.rule }; expect(flat(text(x.file)), r.file).toContain(x.rule); }
    const play = flat(text('template_user/playbooks/feature-implementation.md'));
    for (const r of s.playbookObligations) { expect(play).toContain(r.rule); expect(has(/(\S+\.(?:mjs|js))/.exec(r.proof)?.[1] ?? 'package.json')).toBe(true); }
    // the rule about the real artifact is met by a test that installs the package
    expect(text('tests/trace/b48/l7-installed-language.test.js')).toContain('getPackedFiles({ dryRun: false');
  });

  it('V5-20:025 V5-20:026 the caller map is complete and each host has its real capability', () => {
    const importers = [...walk('src'), ...walk('bin'), ...walk('template_project/.claude/ukit')].filter((f) => f !== s.owner && /language\.mjs['"]/.test(text(f)));
    expect(importers.sort()).toEqual(Object.keys(s.callers).sort());
    expect(s.hosts.map((h) => h.host)).toEqual(['Claude Code', 'omp', 'Codex']);
    const hooks = JSON.parse(text('template_project/.claude/settings.json')).hooks;
    for (const e of ['UserPromptSubmit', 'PreToolUse', 'SubagentStart', 'SessionStart']) expect(hooks[e]?.length, e).toBeGreaterThan(0);
    expect(live.live.vi.host).toMatch(/^claude-code/);
  });

  it('V5-20:034 V5-20:037 the published gap was observed first and one integrated change closes it', () => {
    for (const l of ['en', 'vi']) { expect(base.replay[l].roles.worker).toMatchObject({ task: false, original: false }); expect(base.replay[l].roles.sol).toMatchObject({ exit: 0, original: true }); expect(live.replay[l].roles.worker).toMatchObject({ task: true, original: true, english: true }); }
    const c = s.firstCorrection; expect(git('show', '--stat=200', '--format=%H', c.commit)).toContain(path.basename(c.file));
    expect(text(c.file)).toContain(`export async function ${c.symbol}(`); expect(text(c.entry)).toContain(`${c.symbol}(`);
  });

  it('V5-20:051 V5-20:052 V5-20:112 V5-20:173 V5-20:234 V5-20:235 V5-20:239 V5-20:450 the language owner is byte-identical to 5.2.83 apart from the named later change, so its data, callers and earlier proof still hold', () => {
    // since the record one function changed (two sessions binding at once keep one language), one sentence was added and 5.2.91 made the listed additions; everything else is the same text
    const later = s.reuse.laterChange; expect([base.languageSha256, live.languageSha256]).toEqual([s.reuse.digest, later.digest]); expect(sha(s.owner)).toBe(later.digest); expect(text(s.owner).split(later.sentence)).toHaveLength(2); expect(crypto.createHash('sha256').update(withoutFunction(later.additions.reduce(withoutPart, text(s.owner)).replace(later.sentence, ''), later.function)).digest('hex')).toBe(later.restOfFile5283);
    for (const t of later.tests) expect(text(t.file), t.file).toContain(t.title);
    expect(s.scope).toMatchObject({ languageOwnerChanged: false, callersChanged: false, newPrimitive: false, newCache: false, newConfiguration: false });
    expect(na('Durable reuse')).toMatchObject({ case: 'data migration of stored texts' });
  });

  it('V5-20:031 V5-20:035 V5-20:039 V5-20:458 no external effect, the manual CI and release checks are kept, and the older coverage is still there', () => {
    expect(s.authority.externalEffects).toEqual([]); expect(text('scripts/e2e/v5-language-journey-installed.mjs')).toContain("throw new Error('live arm must not use the real HOME')");
    const ci = text(s.controlsKept.manualCi); expect(ci).toMatch(/^on:\n {2}workflow_dispatch:/m); expect(ci).not.toMatch(/^ {2}(?:push|pull_request|schedule|workflow_run):/m);
    expect(JSON.parse(text('package.json')).scripts[s.controlsKept.releaseVerify]).toBeTruthy();
    for (const f of [...s.keptCoverage, 'tests/trace/b48/l7-installed-language.test.js']) expect(text(f), f).toMatch(/^\s*it\(/m);
  });

  it('V5-20:328 V5-20:351 V5-20:374 V5-20:397 each inapplicable case holds under the condition written next to it', () => {
    expect(live.replay.en.election.map((r) => r.state)).toEqual(Array(4).fill('direct')); expect(na('English fast path').condition).toContain('answers direct');
    expect(na('Propagation across roles').condition).toContain('no SubagentStart hook'); expect(has('template_project/.codex/hooks.json')).toBe(false);
    expect(na('New owner steering').condition).toContain('short'); expect(live.replay.vi.steer.line).toContain('P-2 vi short');
    expect(na('Failure and continuation').condition).toContain('never calls a translation provider'); expect(text(s.owner)).not.toMatch(/\bfetch\(|https?:\/\//);
  });

  it('V5-20:236 V5-20:250 V5-20:296 V5-20:329 V5-20:375 V5-20:398 results name their command and producer, and what was not observed stays open with its prerequisite', () => {
    for (const r of s.runs) { const v = r.record.split('.').reduce((o, k) => o[k], live); const got = Array.isArray(v) ? v[0] : { ref: r.command, exitCode: v }; expect([got.ref, `exit ${got.exitCode}`], r.area).toEqual([r.command, r.status]); }
    expect(live.live.vi.stored).toBe(0); // this is why the first open item stays open
    expect(s.open.map((x) => [x.state, x.prerequisite.length > 20])).toEqual(Array(3).fill(['not observed', true]));
    expect(s.open[0].what).toContain('translating the Vietnamese master'); expect(report).toContain('Chưa quan sát được phiên thật nào mà model tự dịch');
  });

  it('V5-20:018 V5-20:071 V5-20:094 V5-20:132 V5-20:155 V5-20:193 V5-20:260 V5-20:389 V5-20:412 V5-20:435 the time comparison is matched, interleaved and complete, and supports adding nothing', () => {
    const by = (arm, lang) => cost.rows.filter((r) => r.arm === arm && r.lang === lang); const med = (a) => { const v = [...a].sort((x, y) => x - y); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
    expect(cost.versions).toEqual({ baseline: '5.2.83', candidate: '5.2.84' });
    expect([...new Set(cost.rows.filter((r, i) => i % 4 === 0).map((r) => r.arm))].length).toBe(2); // the arm that goes first alternates
    for (const lang of ['en', 'vi']) {
      const [b, c] = [by('baseline', lang), by('candidate', lang)]; expect(b.map((r) => r.round)).toEqual(c.map((r) => r.round)); expect(b.length).toBeGreaterThanOrEqual(9);
      for (const r of [...b, ...c]) { expect(r.exits).toEqual(b[0].exits); expect(r.calls).toBe(lang === 'en' ? 0 : 1); }
      for (const [step, v] of Object.entries(cost.summary[lang])) { for (const [arm, rows] of [['baseline', b], ['candidate', c]]) expect(v[arm].medianMs, `${lang} ${step} ${arm}`).toBeCloseTo(med(rows.map((r) => r.ms[step])), 0); expect(v.candidate.minMs, step).toBeLessThan(v.baseline.maxMs); }
    }
    // the English path has no store or reuse step at all; reading a stored text is no dearer than the election itself
    expect(Object.keys(cost.summary.en)).toEqual(['admit', 'reserve', 'restore', 'report']); expect(cost.summary.vi.reuse.candidate.medianMs).toBeLessThan(cost.summary.vi.reserve.candidate.maxMs);
  });

  it('V5-20:227 V5-20:259 V5-20:388 V5-20:390 V5-20:411 V5-20:436 V5-20:442 V5-20:455 the Vietnamese report separates live from replay, states its limits and quotes only recorded numbers', () => {
    expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toMatchObject({ ok: true });
    const [done, proof, open] = ['## Đã làm', '## Đã kiểm chứng', '## Cần làm thêm'].map((t, i, a) => report.slice(report.indexOf(t), i < 2 ? report.indexOf(a[i + 1]) : undefined));
    expect(done).toContain('agent phụ khi bắt đầu nay nhận đúng việc của mình');
    const lines = proof.split('\n'); const at = (t) => lines.findIndex((l) => l.includes(t)); expect(at('**Chạy thật**')).toBeGreaterThan(0); expect(at('**Chạy mô phỏng trên gói đã cài**')).toBeGreaterThan(at('**Chạy thật**'));
    for (const [l, name] of [['en', 'Tiếng Anh'], ['vi', 'Tiếng Việt']]) expect(proof).toContain(`${name}: ${Math.round(live.live[l].wallMs / 1000)} giây, ${live.live[l].turns} lượt`);
    const rows = { 'Nhận yêu cầu tiếng Anh': ['en', 'admit'], 'Nhận yêu cầu tiếng Việt': ['vi', 'admit'], 'Lưu bản tiếng Anh': ['vi', 'store'], 'Đọc lại bản đã lưu': ['vi', 'reuse'], 'Khôi phục sau khi đổi phiên': ['vi', 'restore'] };
    const shown = lines.filter((l) => / ms \|$/.test(l)).map((l) => l.split('|').map((x) => x.trim()).filter(Boolean)); expect(shown.map((r) => r[0])).toEqual(Object.keys(rows));
    for (const [name, b, c] of shown) { const v = cost.summary[rows[name][0]][rows[name][1]]; for (const [cell, x] of [[b, v.baseline], [c, v.candidate]]) expect(Math.abs(parseFloat(cell) - x.medianMs), name).toBeLessThanOrEqual(0.5); }
    expect(proof).toContain('macOS arm64'); for (const w of ['Windows', 'Linux', 'omp']) expect(open).toContain(w); expect(proof).toContain('không kết luận bản nào nhanh hơn');
  });
});
