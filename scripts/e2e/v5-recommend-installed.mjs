#!/usr/bin/env node
// Repo-only observation harness (V5-14): recommendation, tie, owner choice and saved preference through an INSTALLED
// package. The installed Claude hook commands, router and decision adapter run unchanged; the only stand-in is the
// remote model, a local HTTP gateway started here (its answers are chosen by the case, so origin = "replay").
//   node scripts/e2e/v5-recommend-installed.mjs --spec <tgz | @ngockhoale/ukit@x.y.z> [--out file.json]
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installSpec, ukit } from './v5-guard-installed.mjs';

const GATEWAY = `
const http=require('http'),fs=require('fs');const [,,dir]=process.argv;
http.createServer((q,s)=>{let b='';q.on('data',c=>b+=c);q.on('end',()=>{
  const body=JSON.parse(b);const tools=(body.tools||[]).map(t=>t.function);
  fs.appendFileSync(dir+'/calls.jsonl',JSON.stringify({at:Date.now(),tools:tools.map(t=>t.name)})+'\\n');
  const a=JSON.parse(fs.readFileSync(dir+'/answer.json','utf8'));
  s.setHeader('content-type','application/json');
  s.end(JSON.stringify({id:'r',model:'replay-model',choices:[{index:0,finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{id:'c1',type:'function',function:{name:'route.intent-kind.v1',arguments:JSON.stringify(a)}}]}}]}));
});}).listen(0,'127.0.0.1',function(){fs.writeFileSync(dir+'/port',String(this.address().port));});`;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (fn, ms = 60_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await wait(100); } throw new Error(`timed out: ${fn}`); };
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export async function openRecommend({ spec, work }) {
  const inst = installSpec({ spec, work });
  const gw = path.join(work, 'gateway'); fs.mkdirSync(gw);
  fs.writeFileSync(path.join(gw, 'server.cjs'), GATEWAY); fs.writeFileSync(path.join(gw, 'answer.json'), '{}');
  const server = spawn(process.execPath, [path.join(gw, 'server.cjs'), gw], { stdio: 'ignore' });
  const port = await until(() => fs.existsSync(path.join(gw, 'port')) && fs.readFileSync(path.join(gw, 'port'), 'utf8'));
  Object.assign(inst.env, { UKIT_DECISION_BASE_URL: `http://127.0.0.1:${port}`, UKIT_DECISION_API_KEY: 'replay' });
  const store = path.join(inst.project, '.ukit', 'storage');
  const h = {
    inst, close: () => server.kill(),
    answer: (probabilities, value = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0][0]) => fs.writeFileSync(path.join(gw, 'answer.json'), JSON.stringify({ value, probabilities })),
    gatewayCalls: () => (fs.existsSync(path.join(gw, 'calls.jsonl')) ? fs.readFileSync(path.join(gw, 'calls.jsonl'), 'utf8').trim().split('\n').length : 0),
    config: (patch) => { const f = path.join(store, 'config.json'); const c = json(f); patch(c); fs.writeFileSync(f, JSON.stringify(c, null, 2)); return c; },
    readConfig: () => json(path.join(store, 'config.json')),
    route: (sid) => json(path.join(store, 'cache', 'route-state', `${sid}.json`)),
    proposal: (sid) => json(path.join(store, 'confirmations', `${sid}.json`)),
    receipts: () => { const f = path.join(store, 'execution-ledger', 'decisions.tsv'); const g = fs.existsSync(f) ? f : spawnSync('find', [store, '-name', 'decisions.tsv'], { timeout: 180_000, encoding: 'utf8' }).stdout.trim().split('\n')[0]; return g ? fs.readFileSync(g, 'utf8').split('\n').filter((l) => /accept-applied|choice-offered/.test(l)) : []; },
    cached: () => Object.keys(json(path.join(store, 'cache', 'accept-decisions.json'))?.entries ?? {}).length,
    /** Every installed hook command registered for the event, in settings order. */
    hook(event, sid, extra = {}) {
      const settings = json(path.join(inst.project, '.claude', 'settings.json'));
      const started = Date.now(); let out = ''; const denied = [];
      for (const g of settings.hooks[event].filter((x) => !x.matcher || !extra.tool_name || new RegExp(`^(?:${x.matcher})$`).test(extra.tool_name))) for (const c of g.hooks) {
        const r = spawnSync(c.command, { cwd: inst.project, env: { ...inst.env, CLAUDE_PROJECT_DIR: inst.project }, input: JSON.stringify({ session_id: sid, cwd: inst.project, hook_event_name: event, ...extra }), shell: process.platform === 'win32' ? 'bash' : true, encoding: 'utf8', timeout: 120_000 });
        out += r.stdout;
        for (const l of r.stdout.split('\n')) { try { const o = JSON.parse(l).hookSpecificOutput; if (o?.permissionDecision === 'deny') denied.push(o.permissionDecisionReason); } catch { /* text */ } }
      }
      return { out, denied, ms: Date.now() - started, asks: (out.match(/Trả lời số hoặc tên lựa chọn/g) ?? []).length, offered: /\[ukit-confirm (C-[0-9a-f]+)\]/.exec(out)?.[1] ?? null, question: /Đề xuất: [^\n]*?\[ukit-confirm C-[0-9a-f]+\]/.exec(out)?.[0] ?? null };
    },
    prompt: (sid, prompt) => h.hook('UserPromptSubmit', sid, { prompt }),
    /** Fill the decision cache the shipped way (detached pass after a first prompt), so host load cannot skip the answer. */
    async prime(prompt) { const n = h.cached(); h.prompt(`prime-${n}-${Date.now()}`, prompt); await until(() => h.cached() > n); },
  };
  h.config((c) => { c.decisionPlane = { ...c.decisionPlane, enabled: true, stage: 'default', accept: { ...c.decisionPlane?.accept, enabled: true } }; });
  return h;
}

export const TIE = { investigation: 0.46, mutation: 0.44, review: 0.06, informational: 0.02, delivery: 0.02 };
export const CLEAR = { mutation: 0.93, investigation: 0.04, review: 0.01, informational: 0.01, delivery: 0.01 };
export const PROMPTS = { clear: 'fix the crash in src/parser.js when the input is empty', tie: 'fix the slow login in src/login.js', changed: 'fix the slow login in src/login.js only for admin users' };

/** Every case in one project. Rows record what the installed hooks printed and stored. */
export async function driveRecommend(h) {
  const rows = {};
  const step = (id, sid, r) => {
    const st = h.route(sid); const p = h.proposal(sid);
    rows[id] = { asks: r.asks, offered: r.offered, question: r.question, denied: r.denied.length, ms: r.ms, intent: st?.routeSummary?.intent?.kind ?? null, accept: st?.routeSummary?.decisionPlane?.accept ?? null, proposal: p && { id: p.id, sessionId: p.sessionId, status: p.status, selected: p.selectedOption, options: p.options }, gatewayCalls: h.gatewayCalls(), receipts: h.receipts().length };
    return rows[id];
  };
  const edit = (sid) => h.hook('PreToolUse', sid, { tool_name: 'Bash', tool_input: { command: 'node --version' } });
  h.answer(CLEAR); await h.prime(PROMPTS.clear);
  step('clear', 'clear', h.prompt('clear', PROMPTS.clear));
  step('clear-first-action', 'clear', edit('clear'));
  step('clear-again', 'clear2', h.prompt('clear2', PROMPTS.clear));
  h.answer(TIE); await h.prime(PROMPTS.tie);
  step('tie', 'tie', h.prompt('tie', PROMPTS.tie));
  step('tie-work-continues', 'tie', edit('tie'));
  step('reply-other-session', 'other', h.prompt('other', '2'));
  step('tie-after-other-reply', 'tie', edit('tie'));
  step('reply', 'tie', h.prompt('tie', '2'));
  step('reply-first-action', 'tie', edit('tie'));
  step('same-text-other-session', 'twin', h.prompt('twin', PROMPTS.tie));
  await h.prime(PROMPTS.changed);
  step('changed-request', 'changed', h.prompt('changed', PROMPTS.changed));
  step('changed-declined', 'changed', h.prompt('changed', 'Không'));
  h.config((c) => { c.decisionPlane.accept.preferences = { 'route.intent-kind.v1': 'mutation' }; });
  step('saved-preference', 'pref', h.prompt('pref', PROMPTS.changed));
  h.config((c) => { c.decisionPlane.accept.confidenceThreshold = 0.97; });
  step('owner-threshold', 'strict', h.prompt('strict', PROMPTS.clear));
  const beforeUpdate = h.readConfig().decisionPlane.accept;
  const update = ukit(h.inst, ['install']);
  rows.update = { exit: update.exit, before: beforeUpdate, after: h.readConfig().decisionPlane.accept };
  step('saved-preference-after-update', 'pref2', h.prompt('pref2', PROMPTS.changed));
  h.config((c) => { c.decisionPlane.accept.enabled = false; });
  step('owner-disabled', 'off', h.prompt('off', `${PROMPTS.tie} again`));
  h.config((c) => { c.decisionPlane.accept.enabled = true; delete c.decisionPlane.accept.confidenceThreshold; delete c.decisionPlane.accept.preferences; });
  await h.prime(`${PROMPTS.tie} today`);
  step('stop-tie', 'stop', h.prompt('stop', `${PROMPTS.tie} today`));
  step('stop', 'stop', h.prompt('stop', 'dừng lại'));
  step('stop-late-reply', 'stop', h.prompt('stop', '2'));
  step('stop-action', 'stop', edit('stop'));
  return rows;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const spec = opt('--spec'); const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-rec-inst-'));
  const h = await openRecommend({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work });
  try {
    const rec = { kind: 'ukit-v5-14-recommend-installed', version: h.inst.version, model: 'local replay gateway (not the live service)', recordedAt: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, node: process.version, rows: await driveRecommend(h) };
    if (opt('--out')) fs.writeFileSync(opt('--out'), `${JSON.stringify(rec, null, 2)}\n`); else console.log(JSON.stringify(rec, null, 1));
  } finally { h.close(); fs.rmSync(work, { recursive: true, force: true }); }
}
