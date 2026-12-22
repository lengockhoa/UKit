// "Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps ...": the decision is recomputed from the recorded samples of installed commands, and the shipped code is driven to show that it is in the decided state.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO } from './_l3-drive.js';
import { drive } from './_l3-impact-drive.js';

const REC = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l3-workflow-impact.json'), 'utf8'));
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const worth = (command, scoped) => scoped / command >= REC.rule.minShare && scoped >= REC.rule.minMs;
const SRC = ['template_project/.claude/ukit/runtime', 'template_project/.claude/ukit/index'].flatMap((d) => fs.readdirSync(path.join(REPO, d), { recursive: true }).filter((f) => /\.mjs$/.test(f)).map((f) => fs.readFileSync(path.join(REPO, d, f), 'utf8'))).join('\n');
// the measured scope: enough samples, functions that exist in shipped code, and the decision that the rule gives
const decide = (item) => { const s = REC.scopes.find((x) => x.item === item); return Object.fromEntries(s.actions.map((a) => { expect(a.commandMs.length).toBeGreaterThanOrEqual(8); expect(a.scopedMs).toHaveLength(a.commandMs.length); for (const f of a.functions) expect(SRC, f).toMatch(new RegExp(`(?:function ${f}\\b|const ${f} = )`)); return [a.label, worth(median(a.commandMs), median(a.scopedMs))]; })); };
let X;
beforeAll(() => { X = drive(); }, 600_000);
afterAll(() => { for (let i = 0; i < 5; i += 1) try { X?.I.clean(); break; } catch { /* a detached helper is still writing */ } });

describe('workflow impact decides on extra caching', () => {
  it('V5-06:071 reading the Skill list on every prompt costs too little to cache, and a Skill added or changed by the owner routes the very next prompt', () => {
    expect(decide('V5-06:071')).toEqual({ activation: false });
    expect(X.install).toBe(0); const read = 'Read skills: .claude/skills/zebra-ledger/SKILL.md';
    expect([X.skill.before, X.skill.added, X.skill.retuned].map((o) => o.includes(read))).toEqual([false, true, false]);
  });
  it('V5-05:071 reading worker roles and providers on every launch costs too little to cache, and the owner\'s change decides the very next launch', () => {
    expect(decide('V5-05:071')).toEqual({ roles: false });
    expect([X.role.before, X.role.prohibited, X.role.restored].map((o) => /"permissionDecision":"deny".*No eligible worker route: code tier is prohibited/.test(o))).toEqual([false, true, false]);
  });
  it('V5-02:132 deriving a worker\'s inherited requirements costs too little to cache, and a requirement added while work runs reaches the next worker', () => {
    expect(decide('V5-02:132')).toEqual({ inheritance: false });
    for (const o of [X.nested.before, X.nested.after]) expect(o).toContain('add() in src/calc.js is wrong');
    expect([X.nested.before, X.nested.after].map((o) => o.includes('do not rename the export in src/calc.js'))).toEqual([false, true]);
  });
  it('V5-06:132 the closure check costs too little to cache; its look at the current files is the check itself, so a file changed after the evidence is stale on the very next check', () => {
    expect(decide('V5-06:132')).toEqual({ 'evidence-add': false, 'evidence-close': false, 'evidence-close-recheck': true });
    const s = REC.scopes.find((x) => x.item === 'V5-06:132'); expect(s.actions[2].functions).toContain('candidateOf'); expect(s.decision).toBe('no cache');
    expect(X.evidence.fresh).not.toContain('stale evidence'); expect(X.evidence.changed).toContain('stale evidence (src/calc.js)');
  });
  it('V5-02:193 reading the STOP state on every launch and prompt costs too little to cache, and STOP and resume decide the very next launch', () => {
    expect(decide('V5-02:193')).toEqual({ stop: false, resume: false });
    expect([X.stop.before, X.stop.stopped, X.stop.resumed].map((o) => /"permissionDecision":"deny".*Owner STOP is in effect/.test(o))).toEqual([false, true, false]);
  });
  it('V5-06:193 the Cargo plan cache that saves time is kept, no second one is added, and a changed manifest replaces the cached plan', () => {
    const r = REC.rust; const saved = median(r.afterManifestChangeMs) - median(r.unchangedMs); expect(r.afterManifestChangeMs.length).toBeGreaterThanOrEqual(8); expect(r.unchangedMs).toHaveLength(r.afterManifestChangeMs.length);
    expect(r.unchangedMs.filter((ms, i) => ms < r.afterManifestChangeMs[i]).length).toBeGreaterThanOrEqual(8); // of 9 pairs; the ranges overlap on a loaded machine
    expect(worth(median(r.afterManifestChangeMs), saved)).toBe(true); expect(worth(median(r.afterManifestChangeMs), median(r.cargoDerivationMs))).toBe(false);
    expect(X.rust.first).toContain('cargo test -p a,'); expect(X.rust.again).toBe(X.rust.first); expect(X.rust.renamed).toContain('cargo test -p adder,'); expect(X.rust.renamed).not.toContain('-p a,');
  });
  it('V5-06:018 the measured faster path, the cached Cargo plan, is taken while its inputs are unchanged and gives the same checks; a crate or lock change goes back to the full derivation', () => {
    const r = REC.rust; expect(median(r.unchangedMs)).toBeLessThan(median(r.afterManifestChangeMs) / 2);
    // same correctness and verification criteria: every command of the full derivation, in the same order
    expect(X.rust.first).toMatch(/cargo .*cargo /); expect(X.rust.again).toBe(X.rust.first); expect(X.rust.lockedAgain).toBe(X.rust.locked);
    // compatibility: the crate name and the locked dependency policy are honoured at once, not served from the older plan
    expect(X.rust.renamed).toContain('cargo test -p adder'); expect(X.rust.renamed).not.toContain('--locked'); expect(X.rust.locked).toMatch(/cargo test .*-p adder.*--locked|cargo test .*--locked.*-p adder/);
  });
});
