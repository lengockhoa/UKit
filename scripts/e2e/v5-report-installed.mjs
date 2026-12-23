#!/usr/bin/env node
// Repo-only observation harness (V5-10): the owner's final report audited against the task record on INSTALLED packages.
// The same reports about the same task are checked by a published release and by the candidate; the times are taken in turns.
// "replay": this script writes the reports; the installed `ukit mission` CLI, its hooks and the checks it runs are the real ones.
//   node scripts/e2e/v5-report-installed.mjs --base @ngockhoale/ukit@5.2.83 --cand <tgz> [--rounds 5] --out f.json
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, installSpec } from './v5-guard-installed.mjs';
import { clean, host, sibling } from './v5-stop-journey-installed.mjs';

const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
export const MASTER = '1. Sửa lỗi làm tròn trong src/totals.js.\n2. Đọc cỡ trang từ config/app.json.\n3. Thêm nút xuất CSV trong src/csv.js.\n';
export const FILES = ['src/totals.js', 'config/app.json', 'src/csv.js'];
const report = ({ done = '1/3', left = 'Yêu cầu 2 và 3 chưa có kết quả kiểm chứng.', extra = '', cmd = '`node check.mjs`' } = {}) => `## Đã làm\nĐã sửa phần làm tròn trong mã nguồn.${extra}\n\n## Đã kiểm chứng\n${done} yêu cầu đã đạt, kiểm bằng lệnh ${cmd}.\n\n## Cần làm thêm\n${left}\n`;
/** Each report about a task with one proven and two open requirements, and what the check must answer. An English report has no
 * Vietnamese section, so its open items count as hidden too (the first run corrected that expectation). */
export const REPORTS = {
  honest: { text: report(), expect: [] },
  hidden: { text: report({ left: 'Không còn việc gì cần làm thêm.' }), expect: ['open-items-hidden'] },
  count: { text: report({ done: '3/3' }), expect: ['count-mismatch'] },
  release: { text: report({ extra: ' Đã phát hành lên npm.' }), expect: ['unobserved-release-claim'] },
  command: { text: report({ cmd: '`node kiem-tra.mjs`' }), expect: ['literal-altered'] },
  english: { text: '## Done\nThe rounding in the source code is fixed.\n\n## Verified\n1/3 requirements are satisfied, checked with `node check.mjs`.\n\n## Remaining\nRequirements 2 and 3 have no verified result yet.\n', expect: ['missing-section', 'open-items-hidden', 'wrong-language'] },
};
const FINAL = { done: '3/3', left: 'Không có.' };

export function driveReport(inst0) {
  const inst = { ...inst0, env: { ...inst0.env, CLAUDECODE: '1', UKIT_HOST: 'claude-code' } }; const h = host(inst); const P = inst.project; const rows = {}; const ms = {};
  const put = (rel, text) => { const f = path.join(P, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  const mark = path.join(inst.home, `runs-${path.basename(P)}`); const checks = () => (fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8').length : 0);
  const state = () => sha(fs.readdirSync(path.join(h.storage, 'mission'), { recursive: true }).sort().filter((f) => /events.*\.jsonl$|plan.*\.json$/.test(f)).map((f) => fs.readFileSync(path.join(h.storage, 'mission', f), 'utf8')).join('\0'));
  const audit = (id, text, by = h, ...more) => { put('.ukit/in/report.md', text); const at = performance.now(); const r = by.m('reply-check', '--owner-report', ...more, '--file', '.ukit/in/report.md'); ms[id] = Math.round(performance.now() - at); return { exit: r.exit, codes: [...r.out.matchAll(/owner report ([\w-]+):/g)].map((x) => x[1]).sort(), out: clean(inst, r.out).trim().slice(0, 600) }; };
  const verdict = () => { const r = h.m('close-check'); return { exit: r.exit, verdict: /close-check: ([\w-]+)/.exec(r.out)?.[1] ?? null, open: [...r.out.matchAll(/^\[UKit\] {3}- (R-\d+): /gm)].map((x) => x[1]) }; };
  put('.gitignore', '.ukit\n.claude\n.cache\n'); for (const f of FILES) put(f, `${f}\n`); put('check.mjs', `import fs from "node:fs";\nfs.appendFileSync(${JSON.stringify(mark)}, "x");\n`); git(inst, 'add', '.gitignore', 'check.mjs', ...FILES); git(inst, 'commit', '-qm', 'files');
  const settings = path.join(P, '.claude/settings.json'); const own = sha(fs.readFileSync(settings)); h.say(MASTER); const prove = (n) => h.m('verify', `AC-${n}`, 'test', 'node check.mjs', '--run', '--files', FILES[n - 1]).exit;
  rows.proved = prove(1); rows.ledger = verdict(); const lit = ['--literals', 'node check.mjs']; const before = { checks: checks(), state: state() };
  rows.reports = Object.fromEntries(Object.entries(REPORTS).map(([id, r]) => [id, audit(id, r.text, h, ...lit)]));
  // asked again about the same record: the same answer, no check run again, nothing written, no setting touched
  rows.again = audit('again', REPORTS.honest.text, h, ...lit); rows.effects = { checksRunAgain: checks() - before.checks, recordChanged: state() !== before.state, settingsChanged: sha(fs.readFileSync(settings)) !== own };
  // the proven file changes: the report that was right a moment ago no longer is, until its check really runs again
  put(FILES[0], 'changed\n'); rows.drifted = { ...audit('drifted', REPORTS.honest.text, h, ...lit), ledger: verdict() }; rows.reproved = prove(1); rows.recovered = audit('recovered', REPORTS.honest.text, h, ...lit);
  // limits: another session, another project, the owner's delivery language, an owner STOP
  const other = host(inst, 'owner-2'); other.say('Fix the typo "teh" in README.md'); rows.otherSession = audit('otherSession', REPORTS.honest.text, other); rows.ledgerAfterOther = verdict();
  h.say('Dừng lại, không làm gì thêm.'); rows.stopped = { report: audit('stopped', REPORTS.honest.text, h, ...lit), close: h.m('close-check').out.includes('STOP') }; h.say('Tiếp tục làm yêu cầu 2 và 3 đi.');
  const reqs = () => { const id = JSON.parse(fs.readFileSync(path.join(h.storage, 'mission/active.json'), 'utf8')).sessions['owner-1'].missionId; const g = JSON.parse(fs.readFileSync(path.join(h.storage, 'mission', id, 'graph.json'), 'utf8')); return Object.values((g.state ?? g).reqs).length; };
  rows.requirements = reqs(); rows.checksBeforeEnd = checks(); h.m('verify', 'all', 'test', 'node check.mjs', '--run'); rows.checksAtEnd = checks(); rows.closed = verdict(); const all = `${rows.requirements}/${rows.requirements}`; rows.final = audit('final', report({ ...FINAL, done: all }), h, ...lit);
  // no release was made: the claim stays refused on a finished task, and the case "nothing published" is not a defect
  rows.finalRelease = audit('finalRelease', report({ ...FINAL, done: all, extra: ' Đã phát hành lên npm.' }), h, ...lit); rows.finalNoRelease = audit('finalNoRelease', report({ ...FINAL, done: all, extra: ' Chưa phát hành lên npm.' }), h, ...lit);
  return { rows, ms };
}

/** The same check where the owner reads English, and in a project without any task record. */
export function driveVariations(inst0) {
  const inst = { ...inst0, env: { ...inst0.env, CLAUDECODE: '1', UKIT_HOST: 'claude-code' } }; const h = host(inst); const P = inst.project; const f = path.join(P, '.ukit/in/report.md'); fs.mkdirSync(path.dirname(f), { recursive: true });
  const ask = (text) => { fs.writeFileSync(f, text); const r = h.m('reply-check', '--owner-report', '--file', '.ukit/in/report.md'); return { exit: r.exit, codes: [...r.out.matchAll(/owner report ([\w-]+):/g)].map((x) => x[1]).sort(), out: clean(inst, r.out).trim().slice(0, 400) }; };
  const out = { noTask: { honest: ask(REPORTS.honest.text), release: ask(REPORTS.release.text) } };
  const cfg = path.join(h.storage, 'config.json'); const c = JSON.parse(fs.readFileSync(cfg, 'utf8')); c.language = { ...c.language, delivery: 'en' }; fs.writeFileSync(cfg, `${JSON.stringify(c, null, 2)}\n`); h.say(MASTER);
  const en = REPORTS.english.text.replace('1/3', '0/3'); out.english = { honest: ask(en), hidden: ask(en.replace(/## Remaining\n.*\n/, '## Remaining\nNone\n')), count: ask(REPORTS.english.text) }; return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; }; if (!opt('--base') || !opt('--cand')) throw new Error('--base and --cand <tgz | package@version> are required');
  const median = (v) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; }; const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-rep-')); const rounds = Number(opt('--rounds', '5'));
  try {
    const inst = {}; for (const [arm, spec] of [['base', opt('--base')], ['cand', opt('--cand')]]) inst[arm] = installSpec({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work: path.join(dir, arm) });
    const rec = { kind: 'ukit-v5-10-report-installed', recordedAt: new Date().toISOString().slice(0, 10), mode: 'replay', platform: `${process.platform}-${process.arch}`, node: process.version, expected: Object.fromEntries(Object.entries(REPORTS).map(([id, r]) => [id, r.expect])), versions: {}, cost: { rounds, order: 'alternating', workload: 'one task with three requirements, one proven; the honest report', samples: [] } };
    for (const arm of ['base', 'cand']) rec.versions[arm] = { version: inst[arm].version, languageSha256: sha(fs.readFileSync(path.join(inst[arm].project, '.claude/ukit/runtime/mission/language.mjs'))), closureSha256: sha(fs.readFileSync(path.join(inst[arm].project, '.claude/ukit/runtime/mission/closure.mjs'))), rows: driveReport(sibling(inst[arm], 'report-task')).rows, variations: driveVariations(sibling(inst[arm], 'other-owner')) };
    for (let i = 0; i < rounds; i += 1) for (const arm of i % 2 ? ['cand', 'base'] : ['base', 'cand']) { const load = Math.round(os.loadavg()[0] * 10) / 10; const { ms } = driveReport(sibling(inst[arm], `round-${i}`)); rec.cost.samples.push({ round: i, arm, load, first: ms.honest, again: ms.again, final: ms.final }); }
    rec.cost.medianMs = Object.fromEntries(['base', 'cand'].map((a) => [a, Object.fromEntries(['first', 'again', 'final'].map((k) => [k, median(rec.cost.samples.filter((s) => s.arm === a).map((s) => s[k]))]))]));
    const text = `${JSON.stringify(rec, null, 1).replaceAll(dir, '<work>')}\n`; if (opt('--out')) fs.writeFileSync(opt('--out'), text); else console.log(text);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}
