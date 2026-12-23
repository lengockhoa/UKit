// @test-size medium
// Every managed worker preset has one owner per host after an update. The capture holds two updates of published versions and one of a
// controlled predecessor with a duplicate, all from npm packages in an isolated home. The last cases run the installer of this checkout. Cases: 8
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installed } from './_l3-installed.js';
import { HOSTS, OWN, PRESETS, inventory, owners } from './_l3-preset-owner-drive.js';

const C = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/v5-b48-l3-preset-owner.json', import.meta.url), 'utf8'));
const sha = (s) => createHash('sha256').update(s).digest('hex');
const step = (run, label) => C.runs[run].find((s) => s.label === label);
const single = (inv, h) => { for (const p of PRESETS) expect(owners(inv[h], p), `${h} ${p}`).toEqual([`${p}.md`]); };
const REAL = ['5.2.40', '5.2.63'];

describe('observed updates of installed packages', () => {
  it.each(REAL)('V5-05:286 after the update from %s every preset name has one owner on each host and it is the new file', (v) => {
    expect(C.candidate).toMatch(/^[0-9a-f]{40}$/); expect(step(v, 'predecessor version').out).toBe(`ukit ${v}`); expect(step(v, 'candidate version').out).not.toBe(`ukit ${v}`); expect(step(v, 'update').exit).toBe(0);
    for (const label of ['after update', 'after second update']) for (const h of Object.keys(HOSTS)) {
      const { inventory: inv, record } = step(v, label); expect(`ukit ${record}`).toBe(step(v, 'candidate version').out); single(inv, h);
      for (const f of inv[h].files) if (f.name !== 'owner-auditor') expect(f.sha, f.file).toBe(C.template[h][f.name]);
      expect(inv[h].files.map((f) => f.file)).toEqual([...PRESETS.map((p) => `${p}.md`), 'owner-auditor.md'].sort((a, b) => a.localeCompare(b))); // nothing else in the directory, whatever its extension
      expect(inv[h].user).toEqual([]); expect(inv[h].recorded).toEqual(PRESETS.map((p) => `${HOSTS[h]}/${p}.md`));
    }
  });
  it('V5-05:286 the preset of the owner is the same before and after, on both hosts', () => {
    for (const run of Object.keys(C.runs)) for (const label of ['before', 'after update', 'after second update']) for (const h of Object.keys(HOSTS)) expect(step(run, label).inventory[h].files.find((f) => f.name === 'owner-auditor')).toEqual({ file: 'owner-auditor.md', name: 'owner-auditor', sha: sha(OWN).slice(0, 16) });
  });
  it('V5-05:286 no published version checked had a duplicate, and the evidence says that the real updates had nothing to retire', () => {
    expect(Object.keys(C.published.versions)).toEqual(expect.arrayContaining(['2.3.11', ...REAL])); expect(C.published.note).toMatch(/no duplicate to retire/);
    for (const [v, hosts] of Object.entries(C.published.versions)) for (const list of Object.values(hosts)) { expect(new Set(list.map((x) => x[1])).size, v).toBe(list.length); expect(list.length).toBeGreaterThanOrEqual(6); }
    for (const v of REAL) for (const h of Object.keys(HOSTS)) single(step(v, 'before').inventory, h);
  });
  it('V5-05:286 a duplicate that a predecessor did ship is retired; the one the owner edited stays and is named', () => {
    const [was, now] = ['before', 'after update'].map((l) => step('controlled', l).inventory);
    for (const h of Object.keys(HOSTS)) {
      expect(owners(was[h], 'code-reviewer')).toEqual(['code-reviewer.md', 'review-agent.md']); expect(owners(now[h], 'code-reviewer')).toEqual(['code-reviewer.md']);
      expect(owners(now[h], 'bug-debugger')).toEqual(['bug-debugger.md', 'debug-agent.md']); expect(step('controlled', 'update').out).toContain(`kept obsolete path ${HOSTS[h]}/debug-agent.md`);
    }
    expect(step('controlled', 'status').out).toContain('duplicate bug-debugger (bug-debugger.md, debug-agent.md); duplicate bug-debugger on omp (bug-debugger.md, debug-agent.md)');
  });
  it('V5-05:286 the same count and the status command detect a leftover copy planted after the update', () => {
    for (const v of REAL) {
      for (const h of Object.keys(HOSTS)) expect(owners(step(v, 'control: leftover planted').inventory[h], 'code-reviewer')).toEqual(['code-reviewer.md', 'old-reviewer.md']);
      expect(step(v, 'status').out).not.toMatch(/duplicate/); expect(step(v, 'control: status').out).toContain('duplicate code-reviewer (code-reviewer.md, old-reviewer.md); duplicate code-reviewer on omp (code-reviewer.md, old-reviewer.md)');
    }
  });
});

describe('the installer of this checkout', { timeout: 120000 }, () => {
  let I; const RECORD = '.claude/ukit/.ukit/install.json';
  beforeAll(() => { I = installed({ 'README.md': 'x\n' }, 'l3-owner-'); expect(I.ukit('install').exit).toBe(0); }, 120000);
  afterAll(() => I?.clean());
  // The record of a version that shipped a second file for a name: path and content hash, as install.json keeps them.
  const shipped = (rel, text) => { I.put(rel, text); const j = I.json(RECORD); j.files.push({ p: rel, h: sha(text) }); I.put(RECORD, JSON.stringify(j, null, 2)); };
  it('V5-05:286 retires an untouched old preset file on both hosts, keeps a backup and leaves the owner preset alone', () => {
    for (const d of Object.values(HOSTS)) { shipped(`${d}/review-agent.md`, I.read(`${d}/code-reviewer.md`).replace(/$/, '\nold\n')); I.put(`${d}/owner-auditor.md`, OWN); }
    expect(owners(inventory(I).omp, 'code-reviewer')).toHaveLength(2); expect(I.ukit('install').exit).toBe(0); const inv = inventory(I);
    for (const [h, d] of Object.entries(HOSTS)) { single(inv, h); expect(I.read(`${d}/owner-auditor.md`)).toBe(OWN); expect(fs.readdirSync(I.file('.claude/ukit/.ukit/backups'), { recursive: true }).some((f) => String(f).includes(`${d}/review-agent.md`))).toBe(true); }
  });
  it('an old preset the owner changed is kept', () => {
    const rel = '.omp/agents/debug-agent.md'; shipped(rel, I.read('.omp/agents/bug-debugger.md')); I.put(rel, `${I.read(rel)}\nmine\n`);
    const r = I.ukit('install'); expect(r.out).toContain(`kept obsolete path ${rel}`); expect(I.read(rel)).toMatch(/mine\n$/);
  });
});
