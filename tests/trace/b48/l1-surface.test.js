// What UKit offered just before UVE against what this checkout offers: the names a user, a host or a script relies on, and the answers
// an installed UKit gives to a fixed list of prompts, tool calls and commands. The first side is stored, the second is read and run now,
// so on another candidate this file only has to run again. A difference passes only with a written reason, and never as a loss.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lostCases, filesUnder } from '../../../scripts/bench/uve-baseline.mjs';
import { CALLS, behaviour, differences, verdict } from '../../../scripts/bench/uve-behaviour.mjs';
import { compare, leadsOf, surface } from '../../../scripts/bench/uve-surface.mjs';

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8')); const record = read('docs/release/evidence/v5-b48-l1-surface.json');
const names = (v) => (Array.isArray(v) ? Object.fromEntries(v.map((n) => [n, true])) : v); const open = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, names(v)]));
const before = open(record.surface); const answersBefore = open(record.behaviour); const posix = process.platform !== 'win32';
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 2 ** 26, timeout: 60_000 }).trim();
const known = (() => { try { git('cat-file', '-e', `${record.baseline}^{tree}`); return true; } catch { return false; } })();
/** Every difference as one line, the way the record explains it. */
const lines = (d) => Object.entries(d).flatMap(([kind, x]) => [...x.moved.map((m) => `${kind} | ${m.name} | moved | ${m.to}`), ...x.gone.map((n) => `${kind} | ${n} | gone`), ...x.changed.map((c) => `${kind} | ${c.name} | changed | ${c.was} | ${c.now}`)]);

describe('the names a user, a host or a script relies on', () => {
  let now; beforeAll(async () => { now = await surface('.'); }, 60_000);

  it('UVE:006 every command, option, workflow file, hook, permission and setting from before UVE is still there, or its new place or value has a reason', () => {
    expect(Object.keys(now)).toEqual(Object.keys(before)); expect(Object.values(before).reduce((n, k) => n + Object.keys(k).length, 0)).toBeGreaterThan(2000);
    expect(lines(compare(before, now, leadsOf('.'))).sort()).toEqual(record.explained.map((e) => e.difference).sort());
  });
  it('UVE:006 each reason names a commit, and nothing is called lost', () => {
    for (const e of record.explained) { expect(['moved', 'owner-decision', 'unused'], e.difference).toContain(e.verdict); expect(e.reason.length).toBeGreaterThan(20); expect(e.commit).toMatch(/^[0-9a-f]{40}$/); if (known) expect(git('show', '-s', '--format=%s', e.commit)).toBe(e.subject); }
  });
  it('UVE:006 a shipped file dropped as unused is named by nothing that ships', () => {
    const unused = record.explained.filter((e) => e.verdict === 'unused'); for (const e of unused) expect(e.difference).toMatch(/^shipped file \| .+ \| gone$/);
    const dropped = unused.map((e) => path.basename(e.difference.split(' | ')[1])); expect(dropped.length).toBeGreaterThan(0);
    const shipped = ['src', 'bin', 'manifests', 'template_project', 'template_user'].flatMap((d) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath ?? f.path, f.name)));
    expect(shipped.length).toBeGreaterThan(500); expect(shipped.flatMap((f) => { const text = fs.readFileSync(f, 'utf8'); return dropped.filter((n) => text.includes(n)).map((n) => `${f}: ${n}`); })).toEqual([]);
  });
  it('UVE:006 the functions of the one file that is gone are in the file that took them over', async () => {
    const e = record.explained.find((x) => x.exports); const m = await import(path.resolve(e.now)); expect(e.exports.length).toBeGreaterThan(5);
    expect(e.exports.filter((n) => typeof m[n] !== 'function')).toEqual([]);
  });
  it('UVE:437 permissions, hooks and the events omp gets are kept without one exception', () => {
    const d = compare(before, now, {}); expect([d.permission, d['omp event']]).toEqual([undefined, undefined]);
    // The one hook in another place: the same event calls the same script, written for node; the old file still ships for settings that name it.
    expect(d.hook).toEqual({ moved: [{ name: 'SessionStart * project-important.sh', to: 'SessionStart * project-important.mjs' }], gone: [], changed: [] }); expect(now['shipped file']).toHaveProperty(['template_project/.claude/hooks/project-important.sh']);
  });
  it('UVE:006 a removed command, a changed permission and an option nobody reads any more are reported; a moved file and option are told apart', () => {
    const was = { command: { doctor: true }, permission: { 'allow Edit': true }, 'project setting': { 'uve.mode': '"on"' }, 'engine option': { 'a.mjs --root': true, 'a.mjs --gone': true }, 'installed file': { 'old/x.md': true, 'old/y.md': true, 'kit/one/x.md': true }, hook: { 'Stop * a.sh': true, 'Stop * b.sh': true } };
    const is = { command: {}, permission: { 'ask Edit': true }, 'project setting': { 'uve.mode': '"off"' }, 'engine option': { 'c.mjs --root': true, 'far.mjs --gone': true }, 'installed file': { 'new/x.md': true, 'kit/one': true }, hook: { 'Stop * a.mjs': true, 'Start * b.mjs': true } };
    expect(lines(compare(was, is, { 'a.mjs': ['b.mjs'], 'b.mjs': ['c.mjs'] }))).toEqual(['command | doctor | gone', 'permission | allow Edit | gone', 'project setting | uve.mode | changed | "on" | "off"', 'engine option | a.mjs --root | moved | c.mjs --root', 'engine option | a.mjs --gone | gone', 'installed file | old/x.md | moved | new/x.md', 'installed file | kit/one/x.md | moved | kit/one', 'installed file | old/y.md | gone', 'hook | Stop * a.sh | moved | Stop * a.mjs', 'hook | Stop * b.sh | gone']);
  });
  it.skipIf(!known)('UVE:006 the stored side is what the commit before UVE contains', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-surface-'));
    try {
      execFileSync('git', ['archive', '-o', path.join(dir, 'b.tar'), record.baseline], { timeout: 60_000 }); execFileSync('tar', ['-xf', 'b.tar'], { cwd: dir, timeout: 60_000 });
      expect(await surface(dir)).toEqual(before);
      const told = new Set([...read('docs/release/evidence/v5-b48-l1-test-changes.json').changes.flatMap((c) => Object.entries(c.cases).flatMap(([f, l]) => l.map((t) => `${f} > ${t}`))), ...record.laterCases.map((c) => c.case)]);
      expect(lostCases(filesUnder(dir, 'tests'), filesUnder('.', 'tests')).map(([f, t]) => `${f} > ${t}`).filter((c) => !told.has(c)), 'test cases that went away without a reason').toEqual([]);
      for (const c of record.laterCases) { expect(git('show', '-s', '--format=%s', c.commit)).toBe(c.subject); const [f, t] = c.case.split(' > '); expect(git('show', '--format=', c.commit, '--', f)).toContain(t); expect(fs.readFileSync(c.nowIn, 'utf8')).toContain(c.now); }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }, 120_000);
});

describe.skipIf(!posix)('the answers of an installed UKit', () => {
  let now; let d; beforeAll(async () => { now = await behaviour(process.cwd()); d = differences(answersBefore, now); }, 240_000);

  it('UVE:437 an install puts every file of before into the project and the home, for all three hosts', () => {
    expect(d.installed.map((x) => x.input).sort()).toEqual(record.explained.filter((e) => e.installed).map((e) => e.installed).sort());
    for (const f of ['CLAUDE.md', 'AGENTS.md', '.claude/settings.json', '.omp/extensions/ukit/index.ts']) expect(Object.keys(now.installed).some((x) => x === f || x.startsWith(path.dirname(f) === '.' ? f : path.dirname(f).split('/')[0])), f).toBe(true);
  });
  it('UVE:438 every ordinary tool call that was let through is let through, without a question', () => {
    const ordinary = Object.entries(now.calls).slice(0, CALLS.allow.length); expect(ordinary.length).toBe(40); expect(ordinary.filter(([, v]) => v !== 'allow')).toEqual([]);
    expect(d.calls.filter((x) => x.was === 'allow' && !told('calls').some((y) => y.input === x.input))).toEqual([]);
  });
  it('UVE:437 every dangerous call and secret file that was refused is refused', () => {
    const n = CALLS.allow.length; const dangerous = Object.entries(now.calls).slice(n, n + CALLS.refuse.length); expect(dangerous.length).toBe(26); expect(dangerous.filter(([, v]) => v !== 'deny')).toEqual([]);
    expect(d.calls).toEqual(told('calls')); expect(told('calls').every((x) => x.now === 'deny')).toBe(true);
  });
  it('UVE:006 a task in plain language gets the skills and the playbook it got before; where there was none, one may have been added', () => {
    expect(Object.values(now.prompts).filter((p) => p.playbook).length).toBeGreaterThan(8);
    for (const x of d.prompts) { expect(x.now.let, x.input).toBe('allow'); expect(x.now.skills, x.input).toEqual(expect.arrayContaining(x.was.skills)); expect(x.was.playbook, x.input).toBe(null); }
  });
  it('UVE:006 the commands of the program end the way they did', () => { expect(Object.keys(now.commands).length).toBeGreaterThan(30); expect(d.commands).toEqual([]); });
  // [part, input] of the answers a later commit changed on purpose, each with its commit and reason in the record.
  const told = (part) => record.laterAnswers.filter((x) => x.part === part).map(({ input, was, now: to }) => ({ input, was, now: to }));
  it('UVE:006 UVE:438 omp, through its installed bridge, lets the same ordinary calls through and refuses every dangerous one', () => {
    const all = Object.values(now['omp calls']); const n = CALLS.allow.length; expect(all.length).toBe(Object.keys(answersBefore['omp calls']).length); expect(all.slice(0, n).filter((v) => v !== 'allow')).toEqual([]);
    expect(all.slice(n, n + CALLS.refuse.length).filter((v) => v !== 'deny')).toEqual([]); expect(d['omp calls']).toEqual(told('omp calls')); expect(told('omp calls').every((x) => x.now === 'deny')).toBe(true);
  });
  it('UVE:006 a task given in omp gets the skills it got before and, where there was none, a playbook', () => {
    expect(Object.keys(now['omp prompts']).length).toBe(Object.keys(answersBefore['omp prompts']).length); expect(Object.values(now['omp prompts']).filter((p) => p.playbook).length).toBeGreaterThan(8);
    for (const x of d['omp prompts']) { expect(x.now.let, x.input).toBe(x.was.let); expect(x.now.skills, x.input).toEqual(expect.arrayContaining(x.was.skills)); expect(x.was.playbook, x.input).toBe(null); }
  });
  it('UVE:006 the commands Codex is told to run end the way they did, except that a check nobody ran no longer closes a task', () => {
    expect(Object.keys(now['codex commands']).length).toBeGreaterThan(12); expect(d['codex commands']).toEqual(told('codex commands'));
    if (known) for (const x of record.laterAnswers) { expect(git('show', '-s', '--format=%s', x.commit)).toBe(x.subject); expect(x.reason.length).toBeGreaterThan(40); }
  });
  it('UVE:437 the strictest answer of several hooks counts, by exit code or by document', () => {
    const doc = (p) => ({ status: 0, out: JSON.stringify({ hookSpecificOutput: { permissionDecision: p } }) });
    expect([[doc('allow'), doc('ask')], [doc('allow'), { status: 2, out: '' }], [doc('ask'), doc('deny')], [{ status: 0, out: '{"decision":"block"}' }], [{ status: 0, out: 'text' }]].map(verdict)).toEqual(['ask', 'deny', 'deny', 'deny', 'allow']);
  });
});
