// What the model is asked about a change beyond single tests, what it is shown for that, and what its answers may do to a plan.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { askImpact, impactContext } from '../../../template_project/.claude/ukit/index/uve-semantic.mjs';
import { gateway, scene, test } from './l1-semantic-kit.js';

const AUTH = 'tests/auth.test.js'; const REPORT = 'tests/report.test.js'; const GUARD = 'tests/permission.test.js'; const ROWS = 'tests/migrations.test.js'; const PLAIN = 'tests/plain.test.js';
const SECRET = ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join('');
const FILES = {
  'src/totals.js': "export { report as totals } from './report.js';\n", [REPORT]: test('totals'), [GUARD]: test('plain'), [ROWS]: test('plain'), 'tests/aaa.test.js': test('mid'),
  'docs/PROJECT.md': `# Shop\n\nBody text stays here.\n\n## Session refunds\n\n## Opening hours\n\n## Session ${SECRET}\n`, 'docs/domain/checkout.md': '# Checkout keeps the session\n', 'docs/notes.md': '# Session notes nobody asked for\n',
  'db/session.sql': 'CREATE TABLE IF NOT EXISTS session_rows (id int);\n', 'src/models/row.js': "import { session } from '../session.js';\nexport class SessionRow { id = session; }\n", 'src/schemas/weather.js': 'export const weather = 1;\n',
};
const NEUTRAL = { data: 'none', security: 'none', coverage: 'covered' };
let p; let g; let say = {}; let base;
const stateOf = (r) => JSON.parse(r.body.messages[0].content);
const impactFile = () => path.join(p.root, '.ukit/storage/uve/semantic-impact.json');
const plan = async (answers) => { say = answers; fs.rmSync(impactFile(), { force: true }); return p.plan(g); };
/** The number of the question whose text contains `text`. */
const numberOf = (kind, text) => { const props = g.impact.at(-1).body.tools[0].function.parameters.properties; const k = Object.keys(props).find((n) => n.includes(`#${kind}`) && JSON.stringify(props[n]).includes(text)); return k?.split('#')[1]; };
beforeAll(async () => {
  g = await gateway((fields) => Object.fromEntries(fields.map((f) => [f, 'no_change'])), { impact: (fields) => (typeof say === 'string' ? say : Object.fromEntries(fields.map((f) => { const n = f.split('#')[1]; return [f, say[n] ?? NEUTRAL[n] ?? (n.startsWith('workflow') ? 'not_affected' : 'independent')]; }))) });
  p = await scene(FILES); base = await plan({});
}, 120_000);
afterAll(async () => { await p?.cleanup(); await g?.cleanup(); });
beforeEach(() => { expect(base.semantic.impact.status).toBe('ok'); });

describe('what the model is shown', () => {
  it('UVE:185 the business headings and architecture notes of the project go along, those nearest to the change first', () => {
    expect(g.impact).toHaveLength(1); const s = stateOf(g.impact[0]);
    expect(s.domain.slice(0, 2)).toEqual([{ file: 'docs/PROJECT.md', heading: 'Session refunds' }, { file: 'docs/domain/checkout.md', heading: 'Checkout keeps the session' }]);
    expect(s.domain.map((d) => d.heading).sort()).toEqual(['Checkout keeps the session', 'Opening hours', 'Session refunds', 'Shop']);
  });
  it('UVE:186 the schemas, models and stored tables around the change are named with how they were found, unrelated ones are not', () => {
    expect(stateOf(g.impact[0]).stored).toEqual([{ file: 'src/models/row.js', how: 'linked', names: ['SessionRow'] }, { file: 'db/session.sql', how: 'same words', names: ['session_rows'] }]);
  });
  it('UVE:185 UVE:186 only names leave the project: no code, no body text, no secret, no path outside it', () => {
    const t = g.impact[0].text; for (const hidden of [SECRET, 'Body text', 'edited', 'id int', p.root, p.home]) expect(t).not.toContain(hidden);
    expect(Object.keys(stateOf(g.impact[0])).sort()).toEqual(['boundary', 'domain', 'names', 'paths', 'stateVersion', 'stored', 'tests']);
  });
  it('UVE:185 a project with hundreds of headings and tables still sends a request the smallest limit accepts', async () => {
    const root = path.join(p.home, 'large'); fs.mkdirSync(path.join(root, 'docs/domain'), { recursive: true }); fs.mkdirSync(path.join(root, 'db')); const files = [];
    for (let i = 0; i < 30; i += 1) { for (const [f, text] of [[`docs/domain/d${i}.md`, `# Session chapter ${i} ${'long words '.repeat(9)}\n`.repeat(3)], [`db/session-${i}.sql`, `create table ${'t'.repeat(60)}${i} (id int);\n`]]) { fs.writeFileSync(path.join(root, f), text); files.push(f); } }
    const sent = []; const context = impactContext({ root, files, changed: ['src/session.js'] });
    await askImpact({ context, tests: Array.from({ length: 99 }, (_, i) => `tests/${'n'.repeat(80)}${i}.test.js`), requestBatch: async (b) => { sent.push(b); return { answers: [] }; } });
    expect(Buffer.byteLength(JSON.stringify(sent[0].statePacket))).toBeLessThanOrEqual(1400); expect(sent[0].questions.length).toBeLessThanOrEqual(8);
    expect(sent[0].statePacket.domain.length).toBeGreaterThan(0); expect(sent[0].statePacket.stored.length).toBeGreaterThan(0);
  });
});

describe('what the answers do', () => {
  it('UVE:191 it is asked about business workflows by name, and those it calls affected are listed in the plan', async () => {
    const affected = numberOf('workflow', 'Session refunds'); const r = await plan({ [affected]: 'affected' });
    expect(numberOf('workflow', 'alter how this part of the business works')).toBeTruthy();
    expect(r.semantic.impact.workflows).toEqual([{ file: 'docs/PROJECT.md', heading: 'Session refunds' }]); expect(base.semantic.impact.workflows).toEqual([]);
    expect((await p.cli(['plan', '--changed'], g.env)).stdout).toContain('Model opinion, not proof (judge-7): may affect "Session refunds" (docs/PROJECT.md)');
  }, 90_000);
  it('UVE:192 UVE:195 a consumer no import shows becomes a proposed link, and the tests that reach it run', async () => {
    expect(base.files[REPORT].status).toBe('unaffected');
    const r = await plan({ [numberOf('consumer', 'src/report.js')]: 'depends' });
    expect(r.semantic.impact).toMatchObject({ consumers: ['src/report.js'], added: [REPORT], missingLinks: [{ from: 'src/report.js', to: 'src/session.js', source: 'model proposal', confidence: 'proposed' }] });
    expect(r.files[REPORT].status).toBe('required');
    expect(r.files[REPORT].links.map((l) => [l.from, l.to, l.confidence])).toEqual([[REPORT, 'src/totals.js', 'verified'], ['src/totals.js', 'src/report.js', 'verified'], ['src/report.js', 'src/session.js', 'proposed']]);
    for (const f of [AUTH, PLAIN, GUARD]) expect(r.files[f]).toEqual(base.files[f]);
  }, 90_000);
  it('UVE:193 UVE:210 it is asked about old data and migrations; a concern runs the tests named after them and nothing else changes', async () => {
    const r = await plan({ data: 'migration' }); expect(numberOf('data', 'migrated')).toBe('data');
    expect([r.semantic.impact.data, r.semantic.impact.added]).toEqual(['migration', [ROWS]]);
    expect(r.files[ROWS]).toMatchObject({ status: 'required', links: [{ source: 'model proposal', confidence: 'proposed' }] });
    for (const f of [AUTH, PLAIN, GUARD, REPORT]) expect(r.files[f]).toEqual(base.files[f]);
  }, 90_000);
  it('UVE:194 UVE:210 it is asked which protection a change may weaken; the answer adds tests and clears none', async () => {
    const r = await plan({ security: 'authorization', coverage: 'covered' });
    const options = g.impact.at(-1).body.tools[0].function.parameters.properties['uve.impact.v1#security'].enum; expect(options).toEqual(['none', 'authorization', 'security', 'integrity']);
    expect([r.semantic.impact.security, r.semantic.impact.added]).toEqual(['authorization', [GUARD]]); expect(r.files[AUTH].status).toBe('required');
    expect([base.semantic.impact.security, base.files[AUTH].status, base.files[GUARD].status === 'required']).toEqual(['none', 'required', false]); // "none" is no proof either: the required test stays
  }, 90_000);
  it('UVE:014 it is asked whether the chosen tests would notice a mistake, and a doubt is shown to the reader without failing anything', async () => {
    const r = await plan({ coverage: 'missing' }); expect(r.semantic.impact.coverage).toBe('missing'); expect(r.counts).toEqual(base.counts); expect(stateOf(g.impact.at(-1)).tests).toContain(AUTH);
    const shown = await p.cli(['plan', '--changed'], g.env); expect(shown.status).toBe(0); expect(shown.stdout).toContain('the chosen tests may not notice a mistake');
  }, 90_000);
  it('UVE:195 answers outside the list, silence and nonsense add nothing; the same content is not asked twice', async () => {
    const odd = await plan({ security: 'everything', 'consumer-1': 'maybe' }); expect([odd.semantic.impact.security ?? null, odd.semantic.impact.consumers, odd.counts]).toEqual([null, [], base.counts]);
    const context = { paths: ['src/session.js'], names: [], domain: [], stored: [], consumers: [] }; const direct = (value) => askImpact({ context, requestBatch: async () => ({ answers: [{ decisionKey: 'uve.impact.v1#security', value, validationStatus: 'valid' }] }) });
    expect([(await direct('everything')).status, (await direct('integrity')).security]).toEqual(['unavailable', 'integrity']);
    const none = await plan('not json'); expect([none.semantic.status, none.semantic.impact.status, none.counts]).toEqual(['applied', 'unavailable', base.counts]); expect(fs.existsSync(impactFile())).toBe(false);
    await plan({ data: 'migration' }); const n = g.impact.length; const again = await p.plan(g);
    expect([again.semantic.impact.cached, again.semantic.impact.added, g.impact.length]).toEqual([true, [ROWS], n]);
  }, 180_000);
});
