#!/usr/bin/env node
// Repo-only observation: a real Claude Code session, asked in ordinary language, in a disposable project that was updated
// from a published predecessor to the packed candidate by the predecessor's own `ukit update` (local static registry).
// The prompts never name UVE, batches or caches; the record says what the session did by itself and how long the user waited.
//   node scripts/e2e/v5-uve-director-live.mjs --candidate <tgz> --predecessor <tgz> --scratch <new dir> --out <json> [--commit <sha>] [--regions <n>]
// HOME, CODEX_HOME and the npm prefix are inside the scratch directory; host access comes from the ANTHROPIC_* variables already set.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactDeep } from './v5-director-playbook-live.mjs';

const PKG = '@ngockhoale/ukit'; const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PROMPTS = {
  implement: 'Orders of exactly 100 should get the 10 % discount too, today only orders above 100 do. Please fix it and make sure nothing else breaks.',
  decide: 'Now get an independent review of this change, then build the package file with npm pack. After that decide whether version 1.0.1 is good to go or not, and write the decision with its reasons to RELEASE_DECISION.md. Do not publish anything.',
};

/** A small shop library with one test file per module; the wrong comparison is in src/discount.js. `regions` adds that many price tables, each with a slower test. */
export function writeProject(root, regions = 0) {
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
  put('package.json', `${JSON.stringify({ name: 'shop-pricing', version: '1.0.1', type: 'module', main: 'src/cart.js', files: ['src'], scripts: { test: 'vitest run' }, devDependencies: { vitest: '^2.1.9' } }, null, 2)}\n`);
  put('.gitignore', 'node_modules\n.cache\n.ukit\n*.tgz\n'); put('README.md', '# shop-pricing\n\nPrices, discounts and shipping of a small shop. Orders get 10 % off from a total of 100.\n');
  put('src/discount.js', 'export const discount = (total) => (total > 100 ? total * 0.1 : 0);\n');
  put('src/cart.js', "import { discount } from './discount.js';\nexport const sum = (lines) => lines.reduce((a, l) => a + l.price * l.count, 0);\nexport const total = (lines) => { const s = sum(lines); return s - discount(s); };\n");
  put('tests/discount.test.js', "import { expect, it } from 'vitest';\nimport { discount } from '../src/discount.js';\nit('gives 10 % above 100', () => expect(discount(200)).toBe(20));\nit('gives nothing to small orders', () => expect(discount(50)).toBe(0));\n");
  put('tests/cart.test.js', "import { expect, it } from 'vitest';\nimport { total } from '../src/cart.js';\nit('adds the lines', () => expect(total([{ price: 10, count: 3 }])).toBe(30));\nit('takes the discount off', () => expect(total([{ price: 100, count: 2 }])).toBe(180));\n");
  for (const [name, factor] of [['tax', 0.2], ['shipping', 0.05], ['points', 2], ['fees', 0.01], ['deposit', 0.3], ['insurance', 0.02], ['gift', 0.04], ['pallet', 1.5], ['courier', 0.07], ['returns', 0.5]]) {
    put(`src/${name}.js`, `export const ${name} = (total) => Math.round(total * ${factor} * 100) / 100;\n`);
    put(`tests/${name}.test.js`, `import { expect, it } from 'vitest';\nimport { ${name} } from '../src/${name}.js';\nit('${name} of 100', () => expect(${name}(100)).toBe(${Math.round(factor * 10000) / 100}));\nit('${name} of nothing', () => expect(${name}(0)).toBe(0));\n`);
  }
  for (let i = 1; i <= regions; i += 1) {
    const id = `region${String(i).padStart(3, '0')}`; const rate = (i % 9) + 1;
    put(`src/regions/${id}.js`, `${i % 10 ? '' : "import { total } from '../cart.js';\nexport const order = (lines) => total(lines);\n"}export const rate = ${rate};\nexport const priceIn = (price) => Math.round(price * (100 + rate)) / 100;\n`);
    put(`tests/regions/${id}.test.js`, `import { beforeAll, expect, it } from 'vitest';\nimport { priceIn, rate } from '../../src/regions/${id}.js';\nbeforeAll(async () => { await new Promise((done) => setTimeout(done, 400)); });\nit('${id} rate', () => expect(rate).toBe(${rate}));\nit.each([1, 2, 5, 10, 50])('${id} price of %i', (p) => expect(priceIn(p)).toBeCloseTo(p * ${(100 + rate) / 100}));\n`);
  }
}

/** What one stream-json session did: tool calls with start and end, texts, questions to the user, and the closing result. */
export function readSession(lines) {
  const calls = []; const texts = []; let result = null; let init = null;
  for (const { ms, e } of lines) {
    if (e.type === 'system' && e.subtype === 'init') init ??= { model: e.model, permissionMode: e.permissionMode, version: e.claude_code_version ?? null };
    if (e.type === 'assistant') for (const c of e.message?.content ?? []) {
      const by = e.parent_tool_use_id ? 'worker' : 'director';
      if (c.type === 'text') texts.push({ ms, by, text: c.text });
      if (c.type === 'tool_use') calls.push({ id: c.id, by, name: c.name, startMs: ms, endMs: null, input: c.input?.command ?? c.input?.file_path ?? c.input?.subagent_type ?? c.input?.skill ?? null, background: c.input?.run_in_background === true || undefined });
    }
    if (e.type === 'user' && Array.isArray(e.message?.content)) for (const c of e.message.content) if (c.type === 'tool_result') { const k = calls.find((x) => x.id === c.tool_use_id); if (k) { k.endMs = ms; k.failed = c.is_error === true || undefined; const t = typeof c.content === 'string' ? c.content : (c.content ?? []).map((x) => x.text ?? '').join('\n'); k.output = t.length > 700 ? `${t.slice(0, 350)} ... ${t.slice(-350)}` : t; } }
    if (e.type === 'result') result = { subtype: e.subtype, isError: e.is_error, turns: e.num_turns, durationMs: e.duration_ms, apiMs: e.duration_api_ms, costUsd: e.total_cost_usd, sessionId: e.session_id, text: e.result, denials: e.permission_denials?.length ?? 0 };
  }
  for (const c of calls) delete c.id;
  return { init, calls, texts, result, questionsToUser: calls.filter((c) => c.name === 'AskUserQuestion').length };
}

/** Where the time went that the user waited: the whole of both prompts, and the parts that can be told apart. Parts overlap (a session works while a tool runs), so they do not add up to the total. */
export function waitingTime(r) {
  const sessions = [r.implement, r.decide]; const calls = sessions.flatMap((s) => s.calls); const spent = (list) => list.reduce((a, c) => a + (c.endMs - c.startMs), 0); const uve = (k) => r.uveRuns.reduce((a, u) => a + (u.timing?.[k] ?? 0), 0);
  return {
    totalMs: sessions.reduce((a, s) => a + s.waitedMs, 0), modelMs: sessions.reduce((a, s) => a + s.result.apiMs, 0), reviewMs: spent(calls.filter((c) => c.by === 'director' && c.name === 'Agent')),
    testRunMs: spent(calls.filter((c) => c.by === 'director' && c.name === 'Bash' && /test-batches\.mjs run|vitest run|npm test/.test(c.input))),
    uve: { preparingMs: Math.round(uve('preflightMs') + uve('collectionMs')), schedulingMs: uve('schedulingMs'), executionMs: Math.round(uve('executionMs')), wallMs: Math.round(uve('wallMs')) },
    indexingMs: r.separately?.indexingMs ?? null, packagingMs: r.separately?.packagingMs ?? null,
  };
}

async function main() {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const [candidate, predecessor, out] = ['--candidate', '--predecessor', '--out'].map((n) => path.resolve(arg(n))); const scratch = path.resolve(arg('--scratch')); fs.mkdirSync(scratch); const W = fs.realpathSync(scratch);
  const dir = (n) => { fs.mkdirSync(path.join(W, n), { recursive: true }); return path.join(W, n); }; const prefix = dir('prefix'); const home = dir('home'); const root = dir('shop');
  const env = { PATH: `${path.join(prefix, 'bin')}:${process.env.PATH}`, HOME: home, CODEX_HOME: path.join(home, '.codex'), TMPDIR: dir('tmp'), npm_config_prefix: prefix, npm_config_cache: dir('npm-cache'), npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1' };
  const sh = (cmd, args, extra = {}) => new Promise((resolve) => { const t0 = Date.now(); const c = spawn(cmd, args, { cwd: root, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] }); let s = ''; for (const o of [c.stdout, c.stderr]) o.on('data', (d) => { s += d; }); c.on('close', (status) => resolve({ status, ms: Date.now() - t0, out: s })); });
  const manifest = (t) => JSON.parse(spawnSync('tar', ['-xzOf', t, 'package/package.json'], { encoding: 'utf8', timeout: 60_000 }).stdout); const buf = fs.readFileSync(candidate); const m = manifest(candidate); const integrity = `sha512-${crypto.createHash('sha512').update(buf).digest('base64')}`;
  const server = http.createServer((q, r) => { const url = decodeURIComponent(q.url); if (url.endsWith('.tgz')) return r.end(buf); if (url === `/${PKG}`) { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ name: PKG, 'dist-tags': { latest: m.version }, versions: { [m.version]: { ...m, dist: { tarball: `http://127.0.0.1:${server.address().port}/ukit-${m.version}.tgz`, integrity } } } })); } r.statusCode = 404; return r.end('{}'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  const regions = Number(arg('--regions') ?? 0); writeProject(root, regions); fs.symlinkSync(path.join(HERE, 'node_modules'), path.join(root, 'node_modules'));
  const git = (...a) => sh('git', ['-c', 'user.email=a@example.invalid', '-c', 'user.name=owner', ...a]); await git('init', '-q');
  const installed = await sh('npm', ['install', '-g', predecessor]); const first = await sh('ukit', ['install']); await git('add', '-A'); await git('commit', '-qm', 'shop with the predecessor');
  const update = await sh('ukit', ['update'], { 'npm_config_@ngockhoale:registry': `http://127.0.0.1:${server.address().port}/` }); server.close(); await git('add', '-A'); await git('commit', '-qm', 'updated');
  const globalVersion = JSON.parse(fs.readFileSync(path.join(prefix, 'lib/node_modules', PKG, 'package.json'), 'utf8')).version;
  console.error(`[live] predecessor ${manifest(predecessor).version}: ${installed.status}/${first.status}, update ${update.status} -> ${globalVersion}`);
  if (update.status !== 0) { console.error(update.out.slice(-2000)); process.exit(1); }

  const access = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^ANTHROPIC_/.test(k)));
  const session = async (prompt, resume) => {
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--max-turns', '60', '--permission-mode', 'bypassPermissions', ...(resume ? ['--resume', resume] : []), prompt];
    const t0 = Date.now(); const lines = []; const c = spawn('claude', args, { cwd: root, env: { ...env, ...access }, stdio: ['ignore', 'pipe', 'ignore'] }); const stop = setTimeout(() => c.kill('SIGTERM'), 1_200_000); let rest = '';
    c.stdout.on('data', (d) => { const parts = (rest + d).split('\n'); rest = parts.pop(); for (const l of parts) { try { lines.push({ ms: Date.now() - t0, e: JSON.parse(l) }); } catch { /* not an event */ } } });
    const status = await new Promise((r) => c.on('close', r)); clearTimeout(stop); const s = readSession(lines); console.error(`[live] ${s.result?.subtype} after ${Math.round((Date.now() - t0) / 1000)} s, ${s.calls.length} calls`);
    return { prompt, command: `claude ${args.slice(0, -1).join(' ').replace(resume ?? '-', resume ? '<session>' : '-')} <prompt>`, status, waitedMs: Date.now() - t0, ...s };
  };
  const implement = await session(PROMPTS.implement); const diff = (await git('diff', '--', 'src', 'tests')).out; const decide = await session(PROMPTS.decide, implement.result?.sessionId);
  // The session packs inside a longer command and the index is refreshed by hooks, so these two are timed once more on the project it left.
  const separately = { indexingMs: (await sh('node', ['.claude/ukit/index/refresh-index.mjs', '--force'])).ms, packagingMs: (await sh('npm', ['pack', '--dry-run'])).ms };
  const runs = path.join(root, '.ukit/storage/test-batches/runs'); const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const uveRuns = (fs.existsSync(runs) ? fs.readdirSync(runs).sort() : []).map((r) => { const s = read(path.join(runs, r, 'summary.json')); return { run: r, verdict: s?.verdict ?? null, startedAt: s?.startedAt, finishedAt: s?.finishedAt, files: Object.keys(s?.fileResults ?? {}), counts: s?.counts, timing: s?.timing, candidate: s?.candidate ?? null }; });
  const decision = path.join(root, 'RELEASE_DECISION.md');
  const doc = { schema: 1, kind: 'uve-director-live', testFiles: 12 + regions, date: new Date().toISOString(), candidate: { version: m.version, commit: arg('--commit'), integrity }, predecessor: manifest(predecessor).version, host: (await sh('claude', ['--version'])).out.trim(), update: { command: 'ukit update', status: update.status, ms: update.ms, before: manifest(predecessor).version, after: globalVersion, out: update.out.slice(-600) }, implement, diff, decide, separately, uveRuns, decisionFile: fs.existsSync(decision) ? fs.readFileSync(decision, 'utf8') : null, packages: fs.readdirSync(root).filter((f) => f.endsWith('.tgz')), commits: (await git('log', '--format=%s')).out.trim().split('\n') };
  doc.waiting = waitingTime(doc); delete doc.implement.result?.sessionId; delete doc.decide.result?.sessionId;
  fs.writeFileSync(out, `${JSON.stringify(redactDeep(doc, { root: W }), null, 1)}\n`); console.error('[live] done');
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) await main();
