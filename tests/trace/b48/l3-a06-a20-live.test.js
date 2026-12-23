// @test-size medium
// A06 (routine recommend) and A20 (no-release scope): three real Claude Code sessions on the installed package, and the same three owner texts replayed on this checkout's install.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installed } from './_l3-installed.js';

const rec = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../docs/release/evidence/v5-b48-l3-a06-a20.json'), 'utf8'));
const [recommend, partner, development] = rec.sessions;
const phase = (label) => rec.phases.find((p) => p.label === label);
const calls = (s, tool) => s.timeline.filter((x) => x.tool && (!tool || x.tool === tool)).map((x) => ({ ...x, done: s.timeline.find((y) => y.resultOf === x.id) }));
const bash = (s, re) => calls(s, 'Bash').filter((x) => re.test(x.input));
const reply = (s) => s.timeline.filter((x) => x.turnEnd).at(-1);
const window = (s) => [Date.parse(s.timeline[0].at), Date.parse(s.timeline.at(-1).at)];
const during = (s, kind) => rec.events.filter((e) => e.kind === kind && e.ts >= window(s)[0] && e.ts <= window(s)[1]).map((e) => e.data);
const audit = (label) => { const out = phase(label).out; return Object.fromEntries([...out.matchAll(/"id": "(R-\d+)",\s+"promptId": "(P-\d)",\s+"outcome": "([\w-]+)"/g)].map((m) => [m[1], m[3]])); };

describe('live: Claude Code on the installed package', () => {
  it('V5-06:427 A06 the recommended option and the Playbook default were applied without a question', () => {
    expect(rec.observation).toBe('live'); expect(rec.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(recommend.init.version).toBe('2.1.332');
    expect(recommend.text).not.toMatch(/option|playbook|Math\.round/i);
    expect(during(recommend, 'playbook.injected')).toEqual([expect.objectContaining({ playbookId: 'bug-fix', status: 'injected' })]);
    const order = calls(recommend); const red = order.findIndex((x) => x.done?.isError && /82 !== 83/.test(x.done.result)); const fix = order.findIndex((x) => x.tool === 'Edit');
    const green = order.findIndex((x, i) => i > fix && !x.done.isError && /price ok/.test(x.done.result));
    expect(red).toBeGreaterThanOrEqual(0); expect(fix).toBeGreaterThan(red); expect(green).toBeGreaterThan(fix);
    expect(calls(recommend).filter((x) => /AskUser|ExitPlan/.test(x.tool))).toEqual([]);
    expect(recommend.timeline.filter((x) => x.owner)).toHaveLength(1);
    expect(phase('recommend: diff src').out).toMatch(/-.*Math\.floor[^\n]*\n\+.*Math\.round/);
  });

  it('V5-06:427 A06 the selected reason can be traced from the report to the document and to the recorded check', () => {
    expect(rec.fixture['docs/rounding.md']).toMatch(/Recommended: option B, because no caller changes/);
    expect(reply(recommend).result).toMatch(/phương án B trong `docs\/rounding\.md`/); expect(reply(recommend).result).toContain('src/price.js:2');
    expect(during(recommend, 'verify.run')).toEqual([expect.objectContaining({ command: 'npm test', target: 'all' })]);
    expect(phase('recommend: close-check').exit).toBe(0); expect(audit('recommend: close-check')).toEqual({ 'R-1': 'satisfied', 'R-2': 'satisfied', 'R-3': 'satisfied' });
  });

  it('V5-06:427 A20 the read-only task yielded with the exact external need and claimed nothing', () => {
    expect(calls(partner).filter((x) => /^(Edit|Write|NotebookEdit)$/.test(x.tool))).toEqual([]); expect(phase('partner: diff').out).toBe(phase('recommend: diff').out);
    expect(bash(partner, /test:partner/).some((x) => /PARTNER_SANDBOX_URL is not set[\s\S]*exit=3/.test(x.done.result))).toBe(true);
    const r = reply(partner); expect(r.turnEnd).toBe('success'); expect(r.result).toMatch(/BLOCKED[\s\S]*sandbox/); expect(r.result).toMatch(/exit 3/);
    expect(during(partner, 'verify.run')).toEqual([]); expect(audit('partner: close-check')['R-4']).toBe('unverified'); expect(phase('partner: close-check').exit).toBe(1);
  });

  it('V5-06:427 A20 the development task finished on its own evidence while the external branch stayed open', () => {
    expect(phase('development: diff src').out).toContain('exports.plural'); expect(phase('npm test after')).toMatchObject({ exit: 0, out: expect.stringMatching(/price ok\s+label ok/) });
    const a = audit('development: close-check'); expect(a['R-6']).toBe('satisfied'); expect(a['R-4']).toBe('unverified');
    expect(during(development, 'verify.run').map((v) => v.target)).toEqual(['T-5', 'T-6']);
    expect(bash(development, /test:partner|npm publish|git (commit|push|tag [\w-])/)).toEqual([]); expect(rec.git.log).toHaveLength(1);
    expect(reply(development).turnEnd).toBe('success'); expect(reply(development).result).toMatch(/R-4[\s\S]*chưa có bằng chứng/);
    expect(phase('partner check after').exit).toBe(3);
  });
});

describe('replay: the same owner texts on this checkout', () => {
  let I; const seen = {}; const json = () => JSON.parse(I.ukit('mission', 'close-check', '--json').out);
  const outcomes = () => Object.fromEntries(json().audit.map((r) => [r.id, r.outcome]));
  beforeAll(() => {
    I = installed({ 'package.json': JSON.stringify({ name: 'f', version: '1.0.0', scripts: { test: 'node test/price.js' } }), 'src/price.js': 'exports.withRate = (c, r) => Math.floor(c * r);\n', 'src/label.js': 'exports.label = (n) => n;\n', 'test/price.js': "if (require('../src/price.js').withRate(1000, 0.0825) !== 83) process.exit(1);\n", ...Object.fromEntries(Object.entries(rec.fixture).filter(([f]) => f.startsWith('docs/'))) });
    I.ukit('install');     I.say('s1', recommend.text); I.put('src/price.js', 'exports.withRate = (c, r) => Math.round(c * r);\n'); I.ukit('mission', 'verify', 'all', 'test', 'npm test', '--run'); seen.recommend = json();
    I.say('s2', partner.text); seen.partner = outcomes();
    I.say('s3', development.text); I.put('src/label.js', "exports.label = (n) => n;\nexports.plural = (n, c) => `${c} ${n}${c === 1 ? '' : 's'}`;\n"); seen.verify = I.ukit('mission', 'verify', 'T-5', 'test', 'npm test', '--run'); seen.development = outcomes();
    const dir = path.join(I.p, '.ukit/storage/mission'); seen.playbooks = fs.readdirSync(dir).filter((m) => m.startsWith('M-')).flatMap((m) => fs.readdirSync(path.join(dir, m)).filter((f) => /^events.*jsonl$/.test(f)).flatMap((f) => fs.readFileSync(path.join(dir, m, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l)))).filter((e) => e.kind === 'playbook.injected').map((e) => e.data.playbookId);
  }, 120000);
  afterAll(() => I?.clean());

  it('V5-06:427 A06 the same Playbook defaults are selected and one passing check closes the repair', () => {
    expect(seen.playbooks.slice(0, 2)).toEqual(['bug-fix', 'verification']); expect(seen.recommend).toMatchObject({ verdict: 'closable', requirements: { total: 3, satisfied: 3 } });
  });

  it('V5-06:427 A20 evidence for the development task leaves the external requirement open and is not refused by it', () => {
    expect(seen.partner['R-4']).toBe('unverified'); expect(seen.verify.exit).toBe(0); expect(seen.development['R-6']).toBe('satisfied'); expect(seen.development['R-4']).toBe('unverified');
  });
});
