// Windows Notepad and PowerShell 5 save JSON with a UTF-8 BOM. The owner's settings must count all the same,
// and a file UKit writes back keeps its BOM.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RT = '../../template_project/.claude/ukit/runtime';
const IX = '../../template_project/.claude/ukit/index';
const BOM = '\uFEFF';
const CONFIG = {
  orchestration: { maxAttemptsPerFailure: 5 }, handoff: { milestoneIntervalMin: 77 }, loopBreaker: { maxNoProgressBlocks: 7 },
  tmpCleanup: { idleMinutes: 33 }, confirmations: { ttlMs: 60000 }, learning: { selfImprove: { enabled: false } },
  techIntel: { autoRoute: false, enabled: true }, safePatch: { enabled: false }, mission: { enabled: false },
};
const PKG = { name: 'demo-package', scripts: { test: 'vitest run', 'docs:render:check': 'x' }, devDependencies: { vitest: '1.0.0' } };
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'x3-bom-'))); dirs.push(d); return d; };
const project = (lead) => {
  const d = tmp();
  const put = (rel, value) => { if (lead === null) return; const f = path.join(d, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, lead + JSON.stringify(value, null, 2)); };
  put('.ukit/storage/config.json', CONFIG);
  put('package.json', PKG);
  put('.ukit/config.json', { learning: { selfImprove: { enabled: false } }, techIntel: { allowedRoots: ['/some/root'] } });
  put('.ukit/storage/gatewayDecision.json', { UKIT_DECISION_BASE_URL: 'http://127.0.0.1:1', UKIT_DECISION_API_KEY: 'owner-key-123456' });
  return d;
};
const config = (d) => path.join(d, '.ukit/storage/config.json');
const text = (value, d) => (JSON.stringify(value) ?? 'undefined').replaceAll(d, '<root>');

const READERS = [
  ['runtimeConfig readMergedRuntimeConfig', async (d) => (await import('../../src/core/runtimeConfig.js')).readMergedRuntimeConfig(d, { homeDir: d })],
  ['authorize readAllowedRoots', async (d) => (await import('../../src/core/techIntel/authorize.js')).readAllowedRoots(d)],
  ['loop-state', async (d) => (await import(`${RT}/loop-state.mjs`)).loadLoopConfig(d)],
  ['observability-emit', async (d) => (await import(`${RT}/observability-emit.mjs`)).loadEmitConfig(d)],
  ['pending-confirmation', async (d) => (await import(`${RT}/pending-confirmation.mjs`)).readConfirmationConfig(d)],
  ['safe-patch-core', async (d) => (await import(`${RT}/safe-patch-core.mjs`)).readRuntimeSafePatchConfig(d)],
  ['tmp-clean', async (d) => (await import(`${RT}/tmp-clean.mjs`)).resolveConfig(d)],
  ['self-improve-trigger', async (d) => (await import(`${RT}/self-improve-trigger.mjs`)).selfImproveDue(d)],
  ['token-utils', async (d) => (await import(`${RT}/token-utils.mjs`)).readJson(config(d))],
  ['task-watchdog', async (d) => (await import(`${RT}/task-watchdog.mjs`)).loadConfig(config(d))],
  ['mission plan package name', async (d) => (await import(`${RT}/mission/plan.mjs`)).destinationFromProject(d, { registry: false }).packageName],
  ['route-task auto route', async (d) => (await import(`${IX}/route-task.mjs`)).readAutoRouteFlag(d)],
  ['test-speed-audit framework', async (d) => (await import(`${IX}/test-speed-audit.mjs`)).detectFramework(d, [])],
];

it.each(READERS)('%s reads the owner file with a BOM like the one without', async (_name, read) => {
  const [plain, bom, absent] = [project(''), project(BOM), project(null)];
  const want = text(await read(plain), plain);
  expect(text(await read(bom), bom)).toBe(want);
  expect(text(await read(absent), absent)).not.toBe(want);
});

describe.each([['without a BOM', ''], ['with a BOM', BOM]])('a write-back of a file %s', (_name, lead) => {
  const read = (f) => { const raw = fs.readFileSync(f, 'utf8'); expect(raw.startsWith(BOM)).toBe(lead === BOM); return JSON.parse(raw.replace(BOM, '')); };

  it('intel allow keeps the other settings', async () => {
    const { allowRoot } = await import('../../src/core/techIntel/authorize.js');
    const d = project(lead);
    expect((await allowRoot(tmp(), { homeDir: d, env: {}, isTTY: true })).ok).toBe(true);
    const saved = read(path.join(d, '.ukit/config.json'));
    expect(saved.learning.selfImprove.enabled).toBe(false);
    expect(saved.techIntel.allowedRoots).toHaveLength(2);
  });

  it('the install fill keeps the owner key and settles after one write', async () => {
    const { ensureGatewayDecisionFile } = await import('../../src/cli/commands/decision.js');
    const d = project(lead);
    const f = path.join(d, '.ukit/storage/gatewayDecision.json');
    await ensureGatewayDecisionFile({ homeDir: d });
    const first = fs.readFileSync(f, 'utf8');
    expect(Object.keys(read(f)).length > 2).toBe(true);
    expect(read(f).UKIT_DECISION_API_KEY).toBe('owner-key-123456');
    await ensureGatewayDecisionFile({ homeDir: d });
    expect(fs.readFileSync(f, 'utf8')).toBe(first);
  });
});
