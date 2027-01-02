#!/usr/bin/env node
// `ukit-codemode` MCP stdio server: newline-delimited JSON-RPC 2.0, no dependencies.
// Legacy era (initialize handshake, 2025-03-26 .. 2025-11-25) and the stateless 2026-07-28 era (`server/discover`,
// tools/call without a prior initialize) are both served. Nothing here authorizes anything: executeProgram + broker do.
// Test seam: UKIT_CODEMODE_TEST_ENGINE=<absolute module path> loads `export default <engine>` instead of the native engine.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { StringDecoder } from 'node:string_decoder';

export const SERVER_NAME = 'ukit-codemode';
export const SERVER_VERSION = '1.0.0';
export const LEGACY_VERSIONS = Object.freeze(['2025-11-25', '2025-06-18', '2025-03-26']);
export const STATELESS_VERSION = '2026-07-28';
export const MAX_LINE_BYTES = 1024 * 1024;
const EOF_GRACE_MS = 3000;
export const MAX_PENDING_RUNS = 8; // accepted-but-unfinished `run` calls; more are refused with a busy fallback (the scheduler bounds actual executions)
const idEnv = (env, k) => (typeof env[k] === 'string' && env[k].trim() && env[k].length <= 200 && !/[\0\r\n]/.test(env[k]) ? env[k].trim() : null);

const SESSION_ENV = ['CLAUDE_SESSION_ID', 'CLAUDE_CODE_SESSION_ID', 'OMP_SESSION_ID', 'CODEX_SESSION_ID'];
const MODEL_ENV = ['ANTHROPIC_MODEL', 'CLAUDE_MODEL', 'OMP_MODEL', 'CODEX_MODEL', 'OPENAI_MODEL'];

const RUN_DESCRIPTION = [
  'Run a short async JavaScript body in a sandbox that can only call read-only project tools, and get back one small JSON value.',
  'Inside: `await tools.read({path})`, `tools.list/glob/grep/stat`, `await Promise.all(tools.parallel([{tool,args}]))`; `return` a reduced JSON value.',
  'Use it only for >=3 read-only lookups whose raw output you do not need (counts, filtered lists, extracted fields).',
  'No imports, require, eval, network or shell. If the result status is fallback/denied/error, continue with the ordinary Read/Grep/Glob tools.',
].join(' ');

export const TOOL_DEFS = (writes = false) => [
  {
    name: 'run',
    description: RUN_DESCRIPTION,
    inputSchema: {
      type: 'object',
      properties: {
        program: { type: 'string', description: 'Async JavaScript function body; use `return` for the result.' },
        description: { type: 'string', description: 'What the program computes (one line).' },
        expectedToolCalls: { type: 'integer', minimum: 0, description: 'Rough number of tool calls the program makes.' },
      },
      required: ['program'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: !writes, openWorldHint: false, destructiveHint: false, idempotentHint: !writes },
  },
  {
    name: 'api',
    description: 'Show the tool functions available inside a `run` program (names, arguments).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

const wrap = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Negotiate: the client's version when supported, else the newest legacy one. */
export const negotiate = (requested) => (typeof requested === 'string' && [...LEGACY_VERSIONS, STATELESS_VERSION].includes(requested) ? requested : LEGACY_VERSIONS[0]);

export function detectIntegration(env) {
  const has = (re) => Object.keys(env).some((k) => re.test(k));
  if (has(/^OMP_/)) return 'omp';
  if (has(/^CODEX_/)) return 'codex';
  if (env.CLAUDECODE || has(/^CLAUDE_CODE_/)) return 'claude-code';
  return 'unknown';
}

export function detectSession(env, pid = process.pid, started = Date.now()) {
  for (const k of SESSION_ENV) {
    const v = env[k];
    if (typeof v === 'string' && v.trim() && v.length <= 200 && !/[\0\r\n]/.test(v)) return { sessionId: v.trim(), verified: true };
  }
  return { sessionId: `srv-${pid}-${started}`, verified: false };
}

export function apiDoc(tools) {
  const lines = ['Inside a run program (async body; `return` the result). Every call returns a promise; calls are confined to the project.'];
  for (const t of tools.values()) {
    const props = t.schema?.properties ?? {};
    const req = new Set(t.schema?.required ?? []);
    const args = Object.entries(props).map(([k, v]) => `${k}${req.has(k) ? '' : '?'}:${v.type ?? 'any'}`).join(', ');
    lines.push(`tools.${t.name}({${args}})`);
  }
  lines.push('Batch: await Promise.all(tools.parallel([{tool:"read",args:{path:"a"}}, ...])) (max 16 per batch).');
  lines.push('Budgets: deadline 60 s, 200 calls, result <= 32 KiB. Denied/failed calls throw inside the program (error.category says why).');
  lines.push('One failed or denied item rejects Promise.all and the whole run; use await Promise.allSettled(tools.parallel([...])) or try/catch to keep the other results.');
  lines.push('Search first (grep/glob), then read only the files that matter; return paths, line numbers and counts, not raw file text.');
  return lines.join('\n');
}

/**
 * Build the protocol handler. `write(obj)` emits one JSON-RPC message. Returns { handleLine, abortAll, pending }.
 * deps: executeProgram, createToolSet, policy (readCodeModeConfig), registry (observeModel), scheduler (sweepOrphans), engine.
 */
export function createServer({ projectRoot, env = process.env, write, deps = {}, now = Date.now } = {}) {
  const inflight = new Map(); // key(request id) -> AbortController
  const pending = new Set();
  let active = 0; // accepted-but-unfinished runs; reserved synchronously (before any await) so a burst cannot overshoot the cap
  const started = now();
  const { sessionId, verified } = detectSession(env, process.pid, started);
  const integration = detectIntegration(env);
  let modelKey; // undefined = not yet resolved

  const load = async (name) => deps[name] ?? (await import(`./${name}.mjs`));

  async function resolveModelKey() {
    if (modelKey !== undefined) return modelKey;
    modelKey = null;
    const reported = MODEL_ENV.map((k) => env[k]).find((v) => typeof v === 'string' && v.trim());
    if (reported) {
      try { modelKey = (await load('registry')).observeModel({ projectRoot, sessionId, integration, reportedModel: reported, source: 'env' })?.key ?? null; } catch { modelKey = null; }
    }
    return modelKey;
  }

  const config = async () => { try { return (await load('policy')).readCodeModeConfig(projectRoot) ?? {}; } catch { return {}; } };

  async function toolList() {
    const cfg = await config();
    return TOOL_DEFS(cfg.writes === true);
  }

  async function callRun(args, key, id) {
    if (active >= (deps.maxPendingRuns ?? MAX_PENDING_RUNS)) {
      return { result: { contract: 'ukit.codemode.result/1', status: 'fallback', category: 'unavailable', strategy: 'traditional', reasons: ['busy'], guidance: 'Code Mode is busy with other runs. Continue with ordinary Read/Grep/Glob tools.', repairAllowed: false, completedOps: [], unresolvedOps: [] }, cancelled: false };
    }
    active += 1;
    const ac = new AbortController();
    inflight.set(key, ac);
    try {
      const exec = deps.executeProgram ?? (await load('run')).executeProgram;
      const expected = Number.isInteger(args.expectedToolCalls) && args.expectedToolCalls >= 0 ? args.expectedToolCalls : null;
      const cfg = await config();
      const request = {
        program: args.program, projectRoot, sessionId, integration, modelKey: await resolveModelKey(),
        agentId: idEnv(env, 'UKIT_AGENT_ID'), parentTaskId: idEnv(env, 'UKIT_PARENT_TASK_ID'),
        ...(cfg.budgets ? { budgets: cfg.budgets } : {}),
        cancelRef: `mcp:${id}`, ...(expected !== null ? { taskShape: { expectedToolCalls: expected } } : {}),
      };
      const engineDeps = deps.engine ? { engine: deps.engine } : {};
      const result = await exec(request, { ...engineDeps, signal: ac.signal, env, sessionVerified: verified });
      return { result: { ...result, ...(verified ? {} : { session: 'unverified' }) }, cancelled: ac.signal.aborted };
    } finally {
      active -= 1;
      if (inflight.get(key) === ac) inflight.delete(key);
    }
  }

  async function handleRequest(msg) {
    const { id, method } = msg;
    const params = msg.params;
    if (params !== undefined && !isObj(params) && !Array.isArray(params)) return fail(id, -32602, 'params must be an object');
    const p = isObj(params) ? params : {};
    switch (method) {
      case 'initialize': {
        if (typeof p.protocolVersion !== 'string') return fail(id, -32602, 'initialize requires protocolVersion');
        return wrap(id, {
          protocolVersion: negotiate(p.protocolVersion),
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          instructions: 'Use `run` only for >=3 read-only lookups whose raw output you do not need; on fallback continue with ordinary tools.',
        });
      }
      case 'server/discover':
        return wrap(id, {
          supportedVersions: [STATELESS_VERSION, ...LEGACY_VERSIONS],
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          capabilities: { tools: { listChanged: false } },
          tools: await toolList(),
        });
      case 'ping': return wrap(id, {});
      case 'tools/list': return wrap(id, { tools: await toolList() });
      case 'tools/call': {
        if (typeof p.name !== 'string') return fail(id, -32602, 'tools/call requires a tool name');
        const cfg = await config();
        if (!TOOL_DEFS(cfg.writes === true).some((t) => t.name === p.name)) return fail(id, -32602, `unknown tool: ${p.name.slice(0, 80)}`);
        const args = p.arguments === undefined ? {} : p.arguments;
        if (!isObj(args)) return fail(id, -32602, 'arguments must be an object');
        if (p.name === 'api') {
          return wrap(id, { content: [{ type: 'text', text: apiDoc((await load('tools')).createToolSet(cfg)) }] });
        }
        if (typeof args.program !== 'string' || args.program.trim() === '') return fail(id, -32602, 'program must be a non-empty string');
        if (args.expectedToolCalls !== undefined && !Number.isInteger(args.expectedToolCalls)) return fail(id, -32602, 'expectedToolCalls must be an integer');
        const key = JSON.stringify(id);
        const { result, cancelled } = await callRun(args, key, id);
        if (cancelled) return null; // MCP: no response for a cancelled request
        const isError = ['error', 'denied', 'stopped'].includes(result?.status);
        return wrap(id, { content: [{ type: 'text', text: JSON.stringify(result) }], ...(isError ? { isError: true } : {}) });
      }
      default: return fail(id, -32601, `method not found: ${String(method).slice(0, 80)}`);
    }
  }

  function handleNotification(msg) {
    if (msg.method === 'notifications/cancelled' && isObj(msg.params) && msg.params.requestId !== undefined) {
      inflight.get(JSON.stringify(msg.params.requestId))?.abort();
    }
  }

  async function handleMessage(msg) {
    if (!isObj(msg) || msg.jsonrpc !== '2.0') return fail(isObj(msg) ? msg.id : null, -32600, 'invalid request');
    if (typeof msg.method !== 'string') return null; // a response from the client: nothing to do
    const isRequest = msg.id !== undefined && msg.id !== null;
    if (!isRequest) { handleNotification(msg); return null; }
    if (typeof msg.id !== 'string' && typeof msg.id !== 'number') return fail(null, -32600, 'invalid request id');
    try { return await handleRequest(msg); } catch (error) { return fail(msg.id, -32603, `internal error: ${String(error?.message ?? error).slice(0, 120)}`); }
  }

  /** One input line -> zero or one output message (arrays are answered as arrays, 2025-03-26 batching). */
  function handleLine(line) {
    const text = String(line).trim();
    if (!text) return Promise.resolve();
    const job = (async () => {
      let msg;
      try { msg = JSON.parse(text); } catch { write(fail(null, -32700, 'parse error')); return; }
      if (Array.isArray(msg)) {
        if (!msg.length) { write(fail(null, -32600, 'empty batch')); return; }
        const out = (await Promise.all(msg.map(handleMessage))).filter(Boolean);
        if (out.length) write(out);
        return;
      }
      const reply = await handleMessage(msg);
      if (reply) write(reply);
    })().catch(() => {});
    pending.add(job);
    job.finally(() => pending.delete(job));
    return job;
  }

  /** Startup reconciliation: sweep native children recorded by servers that are gone. Never throws, never blocks requests. */
  const start = () => load('scheduler').then((s) => s.sweepOrphans({ projectRoot })).catch(() => null);
  const abortAll = () => { for (const ac of inflight.values()) ac.abort(); };
  const rejectLong = () => write(fail(null, -32600, `line exceeds ${MAX_LINE_BYTES} bytes`));
  return { handleLine, abortAll, rejectLong, start, pending: () => Promise.allSettled([...pending]), sessionId, verified, integration };
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const i = argv.indexOf('--project');
  let root = i !== -1 && argv[i + 1] ? argv[i + 1] : process.cwd();
  try { root = fs.realpathSync(root); } catch { /* keep as given */ }
  const deps = {};
  if (env.UKIT_CODEMODE_TEST_ENGINE && path.isAbsolute(env.UKIT_CODEMODE_TEST_ENGINE)) {
    try { deps.engine = (await import(pathToFileURL(env.UKIT_CODEMODE_TEST_ENGINE).href)).default; } catch { /* native engine stays */ }
  }
  const write = (obj) => { try { process.stdout.write(`${JSON.stringify(obj)}\n`); } catch { /* client gone */ } };
  const server = createServer({ projectRoot: root, env, write, deps });
  server.start(); // reconcile children a dead server left behind (bounded, never blocks requests)

  const decoder = new StringDecoder('utf8');
  let buffer = ''; let bytes = 0; let skipping = false; let closing = false;
  const feed = (chunk) => {
    const text = decoder.write(chunk);
    let start = 0;
    for (let at = text.indexOf('\n', start); at !== -1; at = text.indexOf('\n', start)) {
      const piece = text.slice(start, at);
      if (skipping) skipping = false;
      else if (bytes + Buffer.byteLength(piece) > MAX_LINE_BYTES) server.rejectLong();
      else server.handleLine(buffer + piece);
      buffer = ''; bytes = 0; start = at + 1;
    }
    const rest = text.slice(start);
    if (!skipping) {
      bytes += Buffer.byteLength(rest);
      if (bytes > MAX_LINE_BYTES) { server.rejectLong(); skipping = true; buffer = ''; bytes = 0; } else buffer += rest;
    }
  };
  const finish = async () => {
    if (closing) return;
    closing = true;
    if (buffer.trim() && !skipping) server.handleLine(buffer);
    server.abortAll();
    await Promise.race([server.pending(), new Promise((r) => setTimeout(r, EOF_GRACE_MS))]);
    process.stdout.write('', () => process.exit(0));
  };
  process.stdin.on('data', feed);
  process.stdin.on('end', finish);
  process.stdin.on('close', finish);
  process.stdin.on('error', finish);
  process.on('SIGTERM', finish);
  process.on('SIGINT', finish);
  process.stdout.on('error', () => server.abortAll());
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) main();
