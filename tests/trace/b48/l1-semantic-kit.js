// Shared by the tests of the optional model lane (no test cases): a local HTTP gateway and a project that already passed once.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { expect } from 'vitest';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { project } from './l1-kit.js';

export const KEY = 'uve.add-test.v1#';
export const GATEWAY_KEY = ['local', 'gateway', 'only'].join('-');
export const AUTH = 'tests/auth.test.js'; export const DEEP = 'tests/aaa.test.js'; export const HIDDEN = 'tests/report.test.js'; export const PLAIN = 'tests/plain.test.js';
export const test = (dep) => `import { it, expect } from 'vitest';\nimport { ${dep} } from '../src/${dep}.js';\nit('adds up', () => expect(${dep}).toBe(1));\n`;
export const src = (name, note = '') => `export const ${name} = 1;${note && ` // ${note}`}\n`;
export const FILES = {
  'src/session.js': src('session'), 'src/mid.js': "export { session as mid } from './session.js';\n", 'src/report.js': src('report'), 'src/plain.js': src('plain'),
  [AUTH]: test('session'), [DEEP]: test('mid'), [HIDDEN]: test('report'), [PLAIN]: test('plain'),
};
export const open = [];

const IMPACT = 'uve.impact.v1#';
const quiet = (fields) => Object.fromEntries(fields.map((f) => { const n = f.slice(IMPACT.length); return [f, n === 'coverage' ? 'covered' : n.startsWith('workflow') ? 'not_affected' : n.startsWith('consumer') ? 'independent' : 'none']; }));
/** answer(question ids, request) => { id: value } | { status } | 'hang' | raw text; every request is kept as sent. The second request, about the
 *  change as a whole, is kept apart in `impact` and answered with "nothing to report" unless the case says otherwise. */
export async function gateway(answer, { impact = quiet } = {}) {
  const seen = []; const asked = [];
  const server = http.createServer((req, res) => {
    let text = ''; req.on('data', (d) => { text += d; }).on('end', async () => {
      const body = JSON.parse(text); const fields = Object.keys(body.tools[0].function.parameters.properties);
      const whole = fields[0].startsWith(IMPACT); if (whole) asked.push({ text, body });
      else seen.push({ url: req.url, headers: req.headers, text, body, state: JSON.parse(body.messages[0].content), asked: fields.map((f) => f.slice(KEY.length)) });
      const a = await (whole ? impact : answer)(fields, body);
      if (a === 'hang') return;
      res.writeHead(a?.status ?? 200, { 'content-type': 'application/json' });
      res.end(typeof a === 'string' ? a : JSON.stringify({ model: 'judge-7', choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'decide', arguments: JSON.stringify(a) } }] } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const cleanup = () => new Promise((r) => { server.closeAllConnections(); server.close(r); }); open.push({ cleanup });
  return { seen, impact: asked, cleanup, env: { UKIT_DECISION_BASE_URL: `http://127.0.0.1:${server.address().port}`, UKIT_DECISION_API_KEY: GATEWAY_KEY } };
}
export const add = (...tests) => (fields) => Object.fromEntries(fields.map((f) => [f, tests.includes(f.slice(KEY.length)) ? 'add' : 'no_change']));

export async function scene(files = {}, { edit = { 'src/session.js': src('session', 'edited') }, enabled = true, native = true } = {}) {
  const p = await project({ ...FILES, ...files }, { index: false }); open.push(p);
  p.env.UKIT_NATIVE_BIN = native ? resolveHostBinary() : path.join(p.home, 'no-such-binary');
  p.semantic = (on) => { fs.mkdirSync(path.join(p.root, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(p.root, '.ukit/storage/config.json'), JSON.stringify({ uve: { semantic: { enabled: on } } })); };
  p.edit = async (o) => { for (const [f, t] of Object.entries(o)) p.write(f, t); await p.refresh(); };
  // One passing run first: without a checkpoint the native op proves nothing.
  await p.edit({ 'src/session.js': src('session', 'seed') }); const seed = (await p.json(['run', '--changed'])).body; expect([seed.verdict, seed.uveImpactCheckpoint?.committed ?? false]).toEqual(['PASS', native]);
  // A second one on the committed files: what that run leaves verified is the tree the edit starts from.
  p.git('checkout', '-q', '--', 'src'); await p.refresh(); expect((await p.json(['run', '--changed'])).body.verdict).toBe('PASS');
  p.semantic(enabled); await p.edit(edit);
  p.batches = (body) => JSON.parse(fs.readFileSync(path.join(p.runDir(body), 'manifest.json'), 'utf8')).batches.map((b) => b.files);
  p.store = path.join(p.root, '.ukit/storage/uve/semantic.json');
  p.plan = async (g, env = {}) => { const r = await p.json(['plan', '--changed'], { ...g?.env, ...env }); expect([r.status, r.body.verdict]).toEqual([0, 'PLANNED']); return r.body.plan; };
  return p;
}
