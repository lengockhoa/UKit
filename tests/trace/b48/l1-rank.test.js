// Order of the required tests: import distance, recorded failures and recorded duration, through the shipped CLI.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { project } from './l1-kit.js';

const T = (n) => `tests/${n}.test.js`;
const test = (n, wait = 0, limit = 3) => `import { it, expect } from 'vitest';\nimport { core } from '../src/core.js';\nimport { ${n} } from '../src/${n}.js';\nit('holds', async () => { await new Promise((r) => setTimeout(r, ${wait})); expect(core + ${n}).toBeLessThan(${limit}); });\n`;
const val = (n, v = 1) => `export const ${n} = ${v};\n`;
const FILES = { 'src/core.js': val('core'), 'src/slow.js': val('slow'), 'src/swift.js': val('swift'), 'src/zeta.js': val('zeta'), [T('slow')]: test('slow', 1500), [T('swift')]: test('swift'), [T('zeta')]: test('zeta', 400, 2.5) }; // zeta is slower than swift and breaks alone when core is 1.7
const open = []; afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); });

async function scene() {
  const p = await project(FILES, { index: false }); open.push(p); p.config({ batchFiles: 1 });
  p.edit = async (o) => { for (const [f, t] of Object.entries(o)) p.write(f, t); await p.refresh(); };
  p.plan = async () => (await p.json(['plan', '--changed'])).body;
  p.run = async () => (await p.json(['run', '--changed'])).body;
  p.historyFile = path.join(p.storage, 'history.json'); p.history = () => JSON.parse(fs.readFileSync(p.historyFile, 'utf8'));
  p.setHistory = (files) => { fs.mkdirSync(p.storage, { recursive: true }); fs.writeFileSync(p.historyFile, JSON.stringify({ schema: 1, files })); };
  return p;
}
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

describe('order of the required tests', () => {
  it('UVE:216 UVE:202 without any record the order follows import distance and name, and the plan shows that nothing else was known', async () => {
    const p = await scene(); await p.edit({ 'src/core.js': '// note\nexport const core = 1;\n', 'src/zeta.js': '// note\nexport const zeta = 1;\n' });
    const { plan, executeFiles } = await p.plan(); expect(fs.existsSync(p.historyFile)).toBe(false);
    expect([plan.orderedBy, plan.order, executeFiles]).toEqual(['uve-rank-2', [T('slow'), T('swift'), T('zeta')], [T('slow'), T('swift'), T('zeta')]]);
    for (const f of plan.order) expect(plan.orderReasons[f], f).toEqual({ score: 0.5, importDistance: 1, failureWeight: 0, failures: 0, ms: null, startMs: null });
    p.setHistory({}); fs.writeFileSync(p.historyFile, '{"schema":1,"files":{"tests/zeta'); // a torn record is no record
    expect((await p.plan()).plan.orderReasons).toEqual(plan.orderReasons);
  }, 120_000);

  it('UVE:206 UVE:212 UVE:275 a test that failed in an earlier run goes first in later runs, so the same fault shows in the first batch', async () => {
    const p = await scene(); await p.edit({ 'src/zeta.js': val('zeta', 5) });
    expect((await p.run()).verdict).toBe('FAIL'); const failed = p.history().files[T('zeta')]; expect([failed.failed, failed.failedAt.length]).toEqual([true, 1]);
    await p.edit({ 'src/zeta.js': val('zeta'), 'src/core.js': '// note\nexport const core = 1;\n' }); expect((await p.run()).verdict).toBe('PASS');
    const now = p.history().files; expect([now[T('zeta')].failed, now[T('zeta')].failedAt]).toEqual([false, failed.failedAt]); expect(now[T('swift')].failedAt).toBeUndefined();
    await p.edit({ 'src/core.js': val('core', 1.7) });
    const { plan } = await p.plan(); expect(plan.order[0]).toBe(T('zeta')); expect(plan.orderReasons[T('zeta')].failures).toBe(1); expect(Object.keys(plan.files).filter((f) => plan.files[f].status === 'required')).toHaveLength(3);
    const again = await p.run(); expect(again.verdict).toBe('FAIL');
    const first = JSON.parse(fs.readFileSync(path.join(p.runDir(again), 'manifest.json'), 'utf8')).batches[0].files; expect(first).toEqual([T('zeta')]);
    expect(p.history().files[T('zeta')].failedAt).toHaveLength(2);
  }, 240_000);

  it('UVE:205 more recorded failures come before fewer, recent ones before old ones, and never change what is required', async () => {
    const p = await scene(); await p.edit({ 'src/core.js': '// note\nexport const core = 1;\n' }); const plain = (await p.plan()).plan;
    const order = async (files) => { p.setHistory(files); const { plan } = await p.plan(); expect(plan.files).toEqual(plain.files); return plan.order; };
    expect(await order({ [T('zeta')]: { failedAt: [ago(9), ago(5), ago(3)] }, [T('swift')]: { failedAt: [ago(3)] } })).toEqual([T('zeta'), T('swift'), T('slow')]);
    expect(await order({ [T('zeta')]: { failedAt: [ago(2)] }, [T('swift')]: { failedAt: [ago(300)] } })).toEqual([T('zeta'), T('swift'), T('slow')]);
    expect(await order({ [T('swift')]: { failedAt: 'yesterday' }, [T('zeta')]: { failedAt: ['no date', ago(1)] } })).toEqual([T('zeta'), T('slow'), T('swift')]);
  }, 120_000);

  it('UVE:207 the measured duration of earlier runs puts the quick test before the slow one', async () => {
    const p = await scene(); await p.edit({ 'src/core.js': '// note\nexport const core = 1;\n' }); expect((await p.plan()).plan.order[0]).toBe(T('slow'));
    expect((await p.run()).verdict).toBe('PASS'); await p.edit({ 'src/core.js': '// other\nexport const core = 1;\n' });
    const { plan } = await p.plan(); expect(plan.order[2]).toBe(T('slow'));
    expect(plan.orderReasons[T('slow')].ms).toBeGreaterThanOrEqual(1400); expect(plan.orderReasons[T('swift')].ms).toBeLessThan(plan.orderReasons[T('slow')].ms);
  }, 180_000);
});
