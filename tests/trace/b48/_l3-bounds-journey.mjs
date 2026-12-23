// The bounds a worker start is admitted under, seen from the real Claude Code with this checkout installed by its own CLI. A local server
// plays the model provider, so each scene asks for the same two workers and only one bound differs. No account and no model is used.
// Record: node tests/trace/b48/_l3-bounds-journey.mjs <out.json>
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { installed } from './_l3-installed.js';

const HOLD = 6000;
const agent = (id, extra = {}) => ({ type: 'tool_use', id: `toolu_${id}`, name: 'Agent', input: { description: `probe ${id}`, prompt: `PROBE-${id} ${extra.work || `read src/${id}.js and report its first line.`}`, subagent_type: 'general-purpose', run_in_background: extra.background !== false } });
export const SCENES = {
  open: { calls: [agent('a'), agent('b')] },
  host: { calls: [agent('a'), agent('b')], settings: { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: '1' } },
  provider: { calls: [agent('a', { background: false }), agent('b')], refuse: 'PROBE-a' },
  task: { calls: [agent('a', { work: 'Edit src/shared.js: add the line // a' }), agent('b', { work: 'Edit src/shared.js: add the line // b' })] },
  resource: { calls: [agent('a'), agent('b')], config: { criticalFreeMb: 1e9 } },
};
const sse = (res, model, block) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' }); const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send('message_start', { message: { id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
  if (block.type === 'text') { send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }); send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: block.text } }); }
  else { send('content_block_start', { index: 0, content_block: { ...block, input: {} } }); send('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } }); }
  send('content_block_stop', { index: 0 }); send('message_delta', { delta: { stop_reason: block.type === 'text' ? 'end_turn' : 'tool_use', stop_sequence: null }, usage: { output_tokens: 5 } }); send('message_stop', {}); res.end();
};
export async function scene(name) {
  const S = SCENES[name]; const I = installed({ 'package.json': '{"name":"probe","version":"1.0.0"}\n', 'src/a.js': '// a\n', 'src/b.js': '// b\n', 'src/shared.js': '// s\n' }, 'l3-bounds-');
  try {
    const setup = I.ukit('install');
    if (S.config) { const f = '.ukit/storage/config.json'; const c = I.json(f); I.put(f, JSON.stringify({ ...c, orchestration: { ...c.orchestration, ...S.config } }, null, 2)); }
    if (S.settings) I.put('.claude/settings.local.json', JSON.stringify({ env: S.settings }));
    let turn = 0; let refused = 0;
    const server = http.createServer((req, res) => {
      let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => {
        let q = {}; try { q = JSON.parse(body); } catch { /* not a message */ }
        if (!/\/v1\/messages(\?|$)/.test(req.url) || !q.messages) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"input_tokens":10}'); return; }
        const text = JSON.stringify(q.messages); const main = text.includes('OWNER-ASKS');
        if (!main) {
          if (S.refuse && text.includes(S.refuse)) { refused += 1; res.writeHead(429, { 'content-type': 'application/json' }); res.end(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'rate limit reached for this model' } })); return; }
          setTimeout(() => sse(res, q.model, { type: 'text', text: 'first line read' }), /PROBE-/.test(text) ? HOLD : 0); return;
        }
        const next = (q.tools || []).some((t) => t.name === 'Agent') ? S.calls[turn] : null;
        if (next) turn += 1;
        sse(res, q.model, next || { type: 'text', text: 'Both probes were asked for.' });
      });
    });
    await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
    const env = { ...I.env, ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, ANTHROPIC_API_KEY: ['probe', 'only'].join('-'), CLAUDE_CODE_MAX_RETRIES: '0', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
    delete env.ANTHROPIC_AUTH_TOKEN; delete env.CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS; delete env.CLAUDE_PROJECT_DIR;
    const r = await new Promise((done) => {
      const c = spawn('claude', ['-p', '--output-format', 'stream-json', '--verbose', '--max-turns', '8', '--permission-mode', 'bypassPermissions', 'OWNER-ASKS: have two workers each read one file under src and report its first line'], { cwd: I.p, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = ''; let err = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; });
      const t = setTimeout(() => c.kill('SIGKILL'), 90000); c.on('close', (exit) => { clearTimeout(t); done({ exit, out, err }); });
    });
    server.closeAllConnections(); server.close();
    const answers = {}; let version = null;
    for (const l of r.out.split('\n')) { let x; try { x = JSON.parse(l); } catch { continue; } version ??= x.claude_code_version ?? null; if (x.parent_tool_use_id) continue; for (const c of Array.isArray(x.message?.content) ? x.message.content : []) if (c.type === 'tool_result') answers[c.tool_use_id] = { error: c.is_error === true, text: (typeof c.content === 'string' ? c.content : (c.content || []).map((y) => y.text || '').join(' ')).replaceAll(I.root, '<root>').slice(0, 400) }; }
    const dir = path.join(I.p, '.ukit/storage/mission'); const events = [];
    for (const m of fs.existsSync(dir) ? fs.readdirSync(dir) : []) { const d = path.join(dir, m); if (fs.statSync(d).isDirectory()) for (const f of fs.readdirSync(d).filter((x) => /^events.*\.jsonl$/.test(x))) for (const l of fs.readFileSync(path.join(d, f), 'utf8').split('\n')) if (l.trim()) events.push(JSON.parse(l)); }
    const pick = (d, keys) => Object.fromEntries(keys.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
    const starts = events.filter((e) => e.kind === 'dispatch').map((e) => ({ engine: e.engine, ...pick(e.data, ['toolUseId', 'cap', 'capBound', 'hostLimit', 'tier', 'files', 'routeFallback', 'routeBlocked']) }));
    const ends = events.filter((e) => e.kind === 'dispatch.end').map((e) => pick(e.data, ['toolUseId', 'status', 'reason', 'owner', 'file', 'availableMb', 'criticalFreeMb']));
    const route = events.filter((e) => e.kind.startsWith('route.')).map((e) => ({ kind: e.kind, ...pick(e.data, ['tier', 'reason', 'until']) }));
    return { install: setup.exit, exit: r.exit, version, asked: turn, refusedByProvider: refused, answers, starts, ends, route, ...(r.exit ? { err: `${r.err}${r.out}`.replaceAll(I.root, '<root>').slice(-600) } : {}) };
  } finally { for (let i = 0; i < 5; i += 1) { try { I.clean(); break; } catch { await new Promise((r) => { setTimeout(r, 2000); }); } } } // a last hook may still write
}
if (process.argv[1] === import.meta.filename) {
  const scenes = {}; for (const k of process.argv[3] ? process.argv[3].split(',') : Object.keys(SCENES)) { scenes[k] = await scene(k); console.log(k, JSON.stringify(scenes[k])); }
  fs.writeFileSync(process.argv[2], `${JSON.stringify({ kind: 'admission-bounds-on-the-real-host', date: new Date().toISOString(), commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), platform: `${process.platform}-${process.arch}`, provider: 'local server on 127.0.0.1 with scripted answers', scenes }, null, 1)}\n`);
}
