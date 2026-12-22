// @test-size large
// b48 lane 5: the admitted master file is bound to the mission by content hash; an edited master, a second session and a
// copied checkout are told apart from persisted state. Everything runs through the packed CLI (V5-15).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck, edit, events } from './l5-cargo.js';
import { commitAll, mkBase, packPrefix, project, ukit, write } from './l5-installed.js';

const IGNORE = 'node_modules\n.claude/\n.codex/\n.agents/\n.omp/\n.ukit/\n.cache/\nCLAUDE.md\nAGENTS.md\nPROJECT_IMPORTANT.md\ndocs/\n';
const CODE = {
  '.gitignore': IGNORE,
  'src/price.js': 'export const discount = (p, pct) => p - p * pct;\n',
  'tests/price.test.js': "import { test } from 'node:test'; import assert from 'node:assert';\nimport { discount } from '../src/price.js';\ntest('p', () => assert.equal(discount(100, 10), 90));\n",
};
const FIX = ['p * pct;', 'p * pct / 100;'];
const PRICE = 'node --test tests/price.test.js';
let base; let prefix; let seed; let n = 0;
beforeAll(() => {
  base = mkBase('master'); prefix = packPrefix(base);
  seed = project(base, 'seed', { ...CODE, 'package.json': '{"name":"shop","type":"module"}\n' }, prefix); commitAll(seed);
}, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const fresh = () => { const root = path.join(base, `p${n += 1}`); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true }); return root; };
const mission = (root, args, env) => { const r = ukit(prefix, root, ['mission', ...args], env); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const close = (root) => closeCheck({ mission }, root);
const prove = (root) => mission(root, ['verify', 'all', 'test', PRICE, '--run']);
const MASTER = 'docs/master.md';
const text = (extra = '') => `# Master\n\n- AC-1: \`src/price.js\` gives 90 for ten percent of 100${extra}.\n`;
const admit = (root) => mission(root, ['capture', '--master', MASTER]);
const restore = (root, session) => mission(root, ['--session', session, 'restore']).out;
const line = (out) => out.split('\n').filter((l) => l.startsWith('MASTER '));
const short = (t) => sha256Text(t).slice(0, 12);
const sha256Text = (t) => crypto.createHash('sha256').update(t).digest('hex');
/** A project whose only requirement came from the master file and is really fixed and proven. */
const proven = () => {
  const root = fresh(); write(root, MASTER, text()); expect(admit(root).code).toBe(0);
  edit(root, 'src/price.js', FIX); expect(prove(root).code).toBe(0);
  return root;
};

describe('b48 l5: the admitted master is bound to the mission', () => {
  it('V5-15:050 V5-15:055 V5-15:250 a master edited after it was admitted is not ready: the close-check names the file and the exact step, and a passing proof does not hide it', () => {
    const root = proven();
    expect(close(root)).toMatchObject({ verdict: 'closable', masters: [{ file: MASTER, state: 'bound', sha256: sha256Text(text()) }] });
    write(root, MASTER, text(' and never goes below zero'));
    expect(prove(root).code).toBe(0); // the tests still pass; the text they were judged against is out of date
    const open = close(root);
    const step = `master ${MASTER} changed since ${open.masters[0].promptId} was captured; admit the new text: ukit mission capture --master ${MASTER}`;
    expect(open.verdict).toBe('not-closable'); expect(open.items).toEqual([step]);
    expect(step.endsWith(`capture --master ${MASTER}`)).toBe(true);
    admit(root); const admitted = close(root); // the named step, as given
    expect(admitted.masters).toEqual([expect.objectContaining({ file: MASTER, state: 'bound', sha256: sha256Text(text(' and never goes below zero')) })]);
    expect(admitted.verdict).toBe('not-closable'); // the new text still needs its own proof
    expect(prove(root).code).toBe(0); expect(close(root).verdict).toBe('closable');
    fs.renameSync(path.join(root, MASTER), path.join(root, 'docs/moved.md')); // the journaled copy stays the admitted text
    expect(close(root)).toMatchObject({ verdict: 'closable', masters: [{ state: 'missing' }] });
    expect(mission(root, ['raw', admitted.masters[0].promptId]).out).toContain('never goes below zero');
  }, 180_000);

  it('V5-15:054 another session recovers the checkout and the admitted master from disk, and is told when either is not the same', () => {
    const root = proven();
    const seen = restore(root, 'second');
    expect(line(seen)).toEqual([expect.stringContaining(`${MASTER} (`)]);
    expect(line(seen)[0]).toContain(`sha256 ${short(text())}): unchanged since capture`);
    expect(seen).not.toContain('RECONCILE BEFORE MUTATING');
    write(root, MASTER, text(' and never goes below zero'));
    expect(line(restore(root, 'third'))[0]).toContain(`CHANGED since capture; admit it first: ukit mission capture --master ${MASTER}`);
    expect(mission(root, ['--session', 'third', 'close-check']).code).not.toBe(0);
    // the same state found in another checkout does not pass for this one
    const copy = path.join(base, `copy${n}`); fs.cpSync(root, copy, { recursive: true, verbatimSymlinks: true });
    expect(restore(copy, 'fourth')).toContain('RECONCILE BEFORE MUTATING');
  }, 180_000);

  it('V5-15:056 a mission recorded before masters were bound keeps restoring and closing, and is bound by its next capture', () => {
    const root = proven();
    const journal = fs.readdirSync(path.join(root, '.ukit'), { recursive: true }).map((f) => path.join(root, '.ukit', f)).filter((f) => /journal[^/]*\.jsonl$/.test(f));
    expect(journal.length).toBeGreaterThan(0);
    for (const f of journal) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll(`,"masterFile":"${MASTER}"`, '')); // the record shape of 5.2.83
    write(root, MASTER, text(' and never goes below zero'));
    expect(line(restore(root, 'later'))).toEqual([]); // no claim about a file nobody bound
    expect(close(root)).toMatchObject({ verdict: 'closable', masters: [] });
    admit(root);
    expect(close(root)).toMatchObject({ verdict: 'not-closable', masters: [{ file: MASTER, state: 'bound' }] });
  }, 180_000);

  it('V5-15:257 admitting the same master again keeps one binding and one set of requirements; a second file gets its own', () => {
    const root = proven(); const count = () => { const c = close(root); return { bindings: c.masters.length, requirements: c.audit.length }; };
    expect(count()).toEqual({ bindings: 1, requirements: 1 });
    const prompts = events(root, 'prompt').length;
    for (let i = 0; i < 2; i += 1) expect(admit(root)).toMatchObject({ code: 0, out: expect.stringMatching(/docs\/master\.md is already admitted as P-\d+, unchanged; nothing captured/) });
    expect(events(root, 'prompt').length).toBe(prompts);
    expect(count()).toEqual({ bindings: 1, requirements: 1 });
    write(root, 'docs/second.md', '# Second\n\n- AC-1: `src/price.js` keeps its export name.\n');
    mission(root, ['capture', '--master', 'docs/second.md']);
    expect(count()).toEqual({ bindings: 2, requirements: 2 });
    admit(root); expect(events(root, 'prompt').length).toBe(prompts + 2); // after other instructions a capture is a new admission
  }, 180_000);
});
