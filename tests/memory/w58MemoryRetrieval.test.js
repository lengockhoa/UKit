// W5-8 V5-17: forgotten data leaves every normal retrieval path (search, injection, recall CLI,
// explain, derived BM25 index); diagnosis is actionable without raw secrets; latest valid decision
// wins targeted lookup; task facts recover in a fresh process. Temp dirs + temp HOME only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { runMemory } from '../../src/cli/commands/memory.js';
import { bm25IndexPath } from '../../src/core/memory/bm25Cache.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { diagnoseRecall } from '../../src/core/memory/recallDiagnose.js';
import { getContextInjection, search } from '../../src/core/memory/retrieval.js';
import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { addRecord } from '../../src/core/memory/storeV2.js';

const REPO = path.resolve(import.meta.dirname, '../..');
let base; let home; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w58ret-'))); home = path.join(base, 'home'); fs.mkdirSync(home); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

function project() {
  const name = `app${n++}`;
  const root = path.join(base, name);
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name }));
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({
    version: '1.4.0', agent: 'claude-code',
    memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 400, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
    tokenPipeline: { inputCompression: false, outputCompression: false, promptCache: false },
  }));
  return root;
}
async function ident(root) { return resolveProjectIdentity(root, { homeDir: home }); }
async function add(root, text, extra = {}) {
  const { projectId } = await ident(root);
  return addRecord(root, { type: 'project_rule', scope: 'repo', text, createdBy: 'tester', projectId, ...extra }, { homeDir: home });
}
async function find(root, q, opts = {}) {
  const { projectId } = await ident(root);
  return search(q, 'all', 5, { projectRoot: root, projectId, homeDir: home, ...opts });
}
async function cli(root, argv) {
  const lines = [];
  vi.spyOn(console, 'log').mockImplementation((...a) => lines.push(a.join(' ')));
  vi.spyOn(console, 'warn').mockImplementation((...a) => lines.push(a.join(' ')));
  try { await runMemory({ projectRoot: root, homeDir: home, argv }); } finally { vi.restoreAllMocks(); }
  return lines.join('\n');
}
const bm25Text = (root) => fs.readFileSync(bm25IndexPath(root), 'utf8');

describe('V5-17 forgotten data leaves all retrieval paths and derived caches', () => {
  // V5-17 #321 #331 #340 #140
  it('after ukit memory forget the record is absent from search, recall, injection and explain while its sibling stays', async () => {
    const root = project();
    const gone = await add(root, 'payments retry uses the gannet backoff');
    const keep = await add(root, 'payments retry caps at five attempts gannet');
    expect(await cli(root, ['search', 'gannet payments retry'])).toContain(gone.id);
    expect(await cli(root, ['forget', gone.id])).toBe(`[UKit] Forgot ${gone.id}.`);
    expect(await cli(root, ['search', 'gannet payments retry'])).toBe(`${keep.id} — payments retry caps at five attempts gannet [unknown]`);
    expect(await cli(root, ['recall', 'gannet payments retry backoff'])).toBe('## Previous Context\n- project_rule=payments retry caps at five attempts gannet');
    const { projectId } = await ident(root);
    expect(await getContextInjection('gannet backoff', projectId, { projectRoot: root, homeDir: home })).not.toContain('backoff');
    const explain = await cli(root, ['recall', '--explain', 'gannet payments retry backoff']);
    expect(explain).toContain('excluded: forgotten/archived=1');
    expect(explain).not.toContain(gone.id);
  });

  // V5-17 #132 #134 #135 #137
  it('the persisted BM25 index drops the forgotten record terms on the next lookup and keeps the sibling entry', async () => {
    const root = project();
    const gone = await add(root, 'deploy notes mention the petrel codename');
    const keep = await add(root, 'deploy notes mention the shearwater window');
    await find(root, 'deploy notes petrel shearwater');
    expect(bm25Text(root)).toContain(gone.id);
    await forgetMemoryItem(root, gone.id, { homeDir: home });
    await find(root, 'deploy notes shearwater');
    const entries = JSON.parse(bm25Text(root)).entries;
    expect(Object.keys(entries)).toEqual([keep.id]);
    expect(bm25Text(root)).not.toContain('petrel');
  });

  // V5-17 #133 #139
  it('with the index cache disabled the same lookup yields the same ids as with the cache', async () => {
    const root = project();
    const gone = await add(root, 'cache test uses the skua marker');
    const keep = await add(root, 'cache test uses the tern marker');
    await forgetMemoryItem(root, gone.id, { homeDir: home });
    const cached = (await find(root, 'cache test marker skua tern', { now: 1 })).map((h) => h.id);
    process.env.UKIT_MEMORY_BM25_CACHE = '0';
    try {
      expect((await find(root, 'cache test marker skua tern', { now: 1 })).map((h) => h.id)).toEqual(cached);
    } finally { delete process.env.UKIT_MEMORY_BM25_CACHE; }
    expect(cached).toEqual([keep.id]);
  });

  // V5-17 #136
  it('two concurrent forgets of different records both land and neither record is recalled', async () => {
    const root = project();
    const a = await add(root, 'lock order note about the murre queue');
    const b = await add(root, 'lock order note about the auklet queue');
    const c = await add(root, 'lock order note about the guillemot queue');
    await Promise.all([forgetMemoryItem(root, a.id, { homeDir: home }), forgetMemoryItem(root, b.id, { homeDir: home })]);
    expect((await find(root, 'lock order note queue murre auklet guillemot')).map((h) => h.id)).toEqual([c.id]);
  });

  // V5-17 #138 #131
  it('a record bound to another project id is never returned even when it matches the query', async () => {
    const root = project();
    const foreign = await add(root, 'billing export uses the fulmar batch', { projectId: 'prj_0000000000000000' });
    const own = await add(root, 'billing export uses the fulmar retry');
    const ids = (await find(root, 'billing export fulmar batch retry')).map((h) => h.id);
    expect(ids).toEqual([own.id]);
    expect(ids).not.toContain(foreign.id);
  });
});

describe('V5-17 diagnosis is actionable without raw sensitive disclosure', () => {
  // V5-17 #401 #210
  it('a secret typed into the explain query is redacted while the hit and score stay visible', async () => {
    const root = project();
    const rec = await add(root, 'auth tokens rotate every ninety days');
    const secret = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
    const out = await cli(root, ['recall', '--explain', `auth tokens rotate ${secret}`]);
    expect(out).not.toContain(secret);
    expect(out).toContain(`#1 ${rec.id} type=project_rule scope=repo project=match`);
    expect(out).toMatch(/score=\d+\.\d+ \(bm25=/);
  });

  // V5-17 #201 #419
  it('a hit backed by a file cites the relative source link, a plain record cites itself', async () => {
    const root = project();
    fs.mkdirSync(path.join(root, 'docs'));
    fs.writeFileSync(path.join(root, 'docs', 'pay.md'), 'pay\n');
    const cited = await add(root, 'ledger uses the puffin rounding', { evidence: [{ kind: 'file', locator: 'docs/pay.md', observed_at: Date.now(), trust_tier: 'verified' }] });
    const plain = await add(root, 'ledger uses the puffin currency list');
    const { projectId } = await ident(root);
    const d = await diagnoseRecall('ledger puffin rounding currency', { projectRoot: root, projectId, homeDir: home });
    const byId = Object.fromEntries(d.hits.map((h) => [h.id, h.source]));
    expect(byId[cited.id]).toEqual({ kind: 'file', ref: 'docs/pay.md' });
    expect(byId[plain.id]).toEqual({ kind: 'record', ref: plain.id });
    const hit = (await find(root, 'ledger puffin rounding')).find((h) => h.id === cited.id);
    expect(hit.citation).toMatchObject({ kind: 'file', locator: 'docs/pay.md' });
  });

  // V5-17 #218 #410
  it('a corrupt store is reported as store=corrupt with zero hits instead of a guessed answer', async () => {
    const root = project();
    await add(root, 'retention uses the razorbill window');
    const store = path.join(root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
    fs.writeFileSync(store, '{corrupt');
    const out = await cli(root, ['recall', '--explain', 'razorbill retention window']);
    expect(out.split('\n')[0]).toMatch(/^\[UKit\] recall diagnosis: 0 hit\(s\), project=prj_[0-9a-f]{16}, store=corrupt$/);
    expect(await cli(root, ['search', 'razorbill retention window'])).toBe('[UKit] No memory matches found.');
  });
});

describe('V5-17 latest valid decision controls targeted lookup', () => {
  // V5-17 #92 #281
  it('a superseding decision replaces the old one in search, recall and explain names the replacement', async () => {
    const root = project();
    const old = await add(root, 'cache layer uses the kittiwake store');
    const next = await add(root, 'cache layer uses the skimmer store', { supersedes: [old.id] });
    expect((await find(root, 'cache layer store kittiwake skimmer')).map((h) => h.id)).toEqual([next.id]);
    expect(await cli(root, ['recall', 'cache layer store'])).toBe('## Previous Context\n- project_rule=cache layer uses the skimmer store');
    expect(await cli(root, ['recall', '--explain', 'cache layer store'])).toContain(`superseded ${old.id} -> ${next.id} reason=superseded`);
  });

  // V5-17 #291 #298
  it('a second supersession before integration moves the lookup again and a fresh process agrees', async () => {
    const root = project();
    const v1 = await add(root, 'queue driver uses the noddy broker');
    const v2 = await add(root, 'queue driver uses the booby broker', { supersedes: [v1.id] });
    const v3 = await add(root, 'queue driver uses the frigate broker', { supersedes: [v2.id] });
    expect((await find(root, 'queue driver broker', { now: 1 })).map((h) => h.id)).toEqual([v3.id]);
    const script = path.join(base, `fresh${n++}.mjs`);
    fs.writeFileSync(script, [
      `import { resolveProjectIdentity } from ${JSON.stringify(path.join(REPO, 'src/core/memory/projectIdentity.js'))};`,
      `import { search } from ${JSON.stringify(path.join(REPO, 'src/core/memory/retrieval.js'))};`,
      `const [root, homeDir] = process.argv.slice(2);`,
      `const { projectId } = await resolveProjectIdentity(root, { homeDir, mint: false });`,
      `console.log(JSON.stringify((await search('queue driver broker', 'all', 5, { projectRoot: root, projectId, homeDir, now: 1 })).map((h) => h.id)));`,
    ].join('\n'));
    const out = spawnSync(process.execPath, [script, root, home], { encoding: 'utf8' });
    expect(out.status, out.stderr).toBe(0);
    expect(JSON.parse(out.stdout.trim())).toEqual([v3.id]);
  });
});

describe('V5-17 retrieval relevance and compact context', () => {
  // V5-17 #102 #301
  it('a task lookup selects that task fact and the repo rule but not another task fact on the same topic', async () => {
    const root = project();
    const rule = await add(root, 'migration scripts need the shag dry run');
    const mine = await add(root, 'migration step two shag check is done', { scope: 'task', type: 'derived_fact', meta: { taskId: 'T-1' } });
    const other = await add(root, 'migration step two shag check failed', { scope: 'task', type: 'derived_fact', meta: { taskId: 'T-2' } });
    const out = await cli(root, ['search', '--task', 'T-1', 'migration shag check dry run']);
    expect(out).toContain(rule.id);
    expect(out).toContain(mine.id);
    expect(out).not.toContain(other.id);
  });

  // V5-17 #103 #317
  it('the compact recall context names the task binding and the search hit keeps its record id and citation', async () => {
    const root = project();
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'q.js'), 'x\n');
    const rec = await add(root, 'worker pool size for the cormorant job is four', { scope: 'task', type: 'derived_fact', meta: { taskId: 'T-7' }, evidence: [{ kind: 'file', locator: 'src/q.js', observed_at: Date.now(), trust_tier: 'verified' }] });
    expect(await cli(root, ['recall', '--task', 'T-7', 'cormorant worker pool'])).toBe('## Previous Context\n- derived_fact=worker pool size for the cormorant job is four (task T-7)');
    const hit = (await find(root, 'cormorant worker pool', { taskId: 'T-7' }))[0];
    expect(hit.id).toBe(rec.id);
    expect(hit.citation.locator).toBe('src/q.js');
  });

});

describe('V5-17 task recovery across compaction', () => {
  // V5-17 #162 #164 #361 #324
  it('a fresh process recall for the same task restores the latest task decision, never the superseded one or another task', async () => {
    const root = project();
    const oldStep = await add(root, 'release task eider step three is pending', { scope: 'task', type: 'derived_fact', meta: { taskId: 'T-5' } });
    const step = await add(root, 'release task eider step three is done', { scope: 'task', type: 'derived_fact', meta: { taskId: 'T-5' }, supersedes: [oldStep.id] });
    const rule = await add(root, 'release task eider needs a signed tag');
    await add(root, 'release task eider hotfix branch is open', { scope: 'task', type: 'derived_fact', meta: { taskId: 'T-6' } });
    const script = path.join(base, `resume${n++}.mjs`);
    fs.writeFileSync(script, [
      `import { runMemory } from ${JSON.stringify(path.join(REPO, 'src/cli/commands/memory.js'))};`,
      `const [root, homeDir] = process.argv.slice(2);`,
      `await runMemory({ projectRoot: root, homeDir, argv: ['search', '--task', 'T-5', 'release task eider step signed tag hotfix'] });`,
    ].join('\n'));
    const out = spawnSync(process.execPath, [script, root, home], { encoding: 'utf8' });
    expect(out.status, out.stderr).toBe(0);
    const ids = [...out.stdout.matchAll(/mem_[0-9a-f]{12}/g)].map((m) => m[0]).sort();
    expect(ids).toEqual([step.id, rule.id].sort());
  });
});
