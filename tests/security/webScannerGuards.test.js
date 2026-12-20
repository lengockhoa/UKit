// False-positive / robustness guards for the web-scanner rules (review + Sol findings, shipped in 5.2.82).
// Safe framework idioms stay silent, real variants are still caught, parsers stay linear. Synthetic fixtures only.
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { providerById, runProvider } from '../../template_project/.claude/ukit/security/providers.mjs';
import { discoverProject } from '../../template_project/.claude/ukit/security/discover.mjs';
import { importReport } from '../../template_project/.claude/ukit/security/import.mjs';
import { probe } from '../../template_project/.claude/ukit/security/runtime-probe.mjs';

let root;
const w = (rel, text) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const scan = async () => {
  const discovery = discoverProject(root); const ctx = { root, discovery, files: discovery.files };
  const out = [];
  for (const id of ['builtin-sast', 'builtin-config']) out.push(...(await runProvider(providerById(id), ctx)).findings);
  return out;
};
const idsIn = async (rel) => (await scan()).filter((f) => f.file === rel).map((f) => f.ruleId);
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'webguard-'))); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const SILENT = [
  ['srv/pg.js', 'const rows = await sql`select * from users where id = ${id}`;\n', 'sql-string-build'],
  ['srv/prisma.ts', 'await prisma.$queryRaw`SELECT id FROM users WHERE email = ${email}`;\n', 'sql-string-build'],
  ['srv/drizzle.ts', 'await db.execute(sql`update users set name = ${name} where id = ${id}`);\n', 'sql-string-build'],
  ['srv/cors.js', "app.use(cors({ origin: (origin, cb) => ALLOWED.includes(origin) ? cb(null, true) : cb(new Error('cors')) }));\n", 'cors-reflect-origin'],
  ['srv/cors2.js', "app.use(cors({ origin: (o, cb) => { if (allowed.has(o)) return cb(null, true); return cb(null, false); } }));\n", 'cors-reflect-origin'],
  ['srv/mw.js', "res.setHeader('Access-Control-Allow-Origin', isAllowed(req.headers.origin) ? req.headers.origin : 'null');\n", 'cors-reflect-origin'],
  ['web/src/guard.js', 'location.href = `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`;\n', 'dom-open-redirect'],
  ['web/src/two.js', 'el.innerHTML = ""; const current = location.href;\n', 'dom-source-to-sink'],
  ['srv/typed.ts', 'const n = await sql<number>`select count(*) from users where id = ${id}`;\n', 'sql-string-build'],
  ['srv/typed2.ts', 'const u = await sql<User[]>`select * from users where email = ${email}`;\n', 'sql-string-build'],
  ['web/src/components/About.js', "const version = '10.0.0.1';\n", 'private-ip-client'],
  ['svc/AppConfig.java', '@Select("select 1")\nclass A { @Value("${app.name}") String name; }\n', 'mybatis-dollar'],
];
const CAUGHT = [
  ['srv/cors3.js', 'app.use(cors({ origin: (origin, cb) => cb(null, true), credentials: true }));\n', 'cors-reflect-origin'],
  ['api/ins.py', 'q = f"INSERT INTO items(id) VALUES ({item_id})"\n', 'sql-string-build'],
  ['api/edit.py', 'q = f"SELECT name FROM items WHERE status={editable}"\n', 'sql-string-build'],
  ['srv/q.js', 'const q = `SELECT * FROM users WHERE email = \'${email}\'`;\n', 'sql-string-build'],
  ['api/like.py', 'q = f"SELECT * FROM items WHERE name LIKE \'%{s}%\'"\n', 'sql-string-build'],
  ['srv/arrow.js', 'const q = () => `SELECT * FROM users WHERE id = ${id}`;\n', 'sql-string-build'],
  ['web/src/components/Api.js', "const base = 'http://10.1.2.3:8080';\n", 'private-ip-client'],
  ['web/src/dom.js', 'el.innerHTML = location.hash;\n', 'dom-source-to-sink'],
];

describe('web-scanner rules: safe idioms silent, real variants caught', () => {
  it.each(SILENT)('%s stays silent for %s', async (rel, text, rule) => {
    w(rel, text);
    expect(await idsIn(rel)).not.toContain(rule);
  });
  it.each(CAUGHT)('%s -> %s', async (rel, text, rule) => {
    w(rel, text);
    expect(await idsIn(rel)).toContain(rule);
  });

  it('SRI: every tag is checked (two per line, multi-line tags, comments ignored) and counted per URL', async () => {
    w('web/index.html', [
      '<script src="https://cdn.example.com/ok.js" integrity="sha384-x" crossorigin="anonymous"></script><script src="https://cdn.example.com/bad.js"></script>',
      '<script',
      '  src="https://cdn.example.com/multi.js"></script>',
      '<!-- <script src="https://cdn.example.com/commented.js"></script>',
      '     still comment -->',
      '<script src="https://cdn.example.com/bad.js"></script>',
    ].join('\n'));
    const sri = (await scan()).filter((f) => f.ruleId === 'script-no-sri');
    const titles = sri.map((f) => f.title).sort();
    expect(sri).toHaveLength(2);
    expect(titles.some((t) => t.includes('2 occurrences'))).toBe(true);
    expect(sri.find((f) => !f.title.includes('occurrences')).line).toBe(2);
    // exactly 2 findings (bad.js x2, multi.js): ok.js (has integrity) and the commented tag would each add a third
    expect(sri.every((f) => f.line !== 4)).toBe(true);
  });

  it('SRI scan stays linear on crafted tags with no closing bracket or repeated src attributes', async () => {
    const big = (unit) => unit.repeat(Math.ceil(200000 / unit.length));
    for (const unit of [' <script src=//a', '<script src=//aaaa src=//b ', '<link rel=stylesheet href=//c ']) {
      w('web/page.html', big(unit));
      const t = Date.now(); await scan();
      expect(Date.now() - t).toBeLessThan(3000);
    }
    // thousands of distinct CDN URLs (one line and many lines): bounded work and at most 200 findings per file
    for (const sep of ['', '\n']) {
      let html = ''; for (let i = 0; html.length < 600000; i++) html += `<script src="//c${i}.example.com/${i}.js"></script>${sep}`;
      w('web/page.html', html);
      const t = Date.now(); const sri = (await scan()).filter((f) => f.ruleId === 'script-no-sri');
      expect(Date.now() - t).toBeLessThan(3000);
      expect(sri.length).toBe(200);
      expect(sri.filter((f) => /\+\d+ more distinct third-party URLs/.test(f.title))).toHaveLength(1);
      expect(sri.every((f) => f.snippet.length <= 450)).toBe(true);
    }
  });

  it('data-src / data-href attributes are not the loaded URL', async () => {
    w('web/lazy.html', '<script data-src="https://cdn.example.com/a.js" src="/local.js"></script>\n<link rel="stylesheet" data-href="https://cdn.example.com/a.css" href="/a.css">\n');
    expect(await idsIn('web/lazy.html')).not.toContain('script-no-sri');
  });

  it('nginx guarded reflection is low confidence; HSTS possibly in an include is low confidence; explicit Vue map setting is not "by default"', async () => {
    w('nginx.conf', 'server {\n  listen 443 ssl;\n  include snippets/headers.conf;\n  if ($http_origin ~* "^https://app\\.example\\.com$") {\n    add_header Access-Control-Allow-Origin $http_origin;\n  }\n}\n');
    w('web/package.json', JSON.stringify({ devDependencies: { '@vue/cli-service': '5' } }));
    w('web/vue.config.js', 'module.exports = { productionSourceMap: true };\n');
    const all = await scan();
    expect(all.find((f) => f.ruleId === 'proxy-cors-reflect')?.confidence).toBe('low');
    expect(all.find((f) => f.ruleId === 'proxy-no-hsts')?.confidence).toBe('low');
    const ids = all.map((f) => f.ruleId);
    expect(ids).toContain('sourcemap-prod');
    expect(ids).not.toContain('vue-cli-default-sourcemap');
  });
});

const head = (n, sev = 'Low') => `<span class="BODH0" id="${n}">${n}.&nbsp;<a href="#">Issue ${n}</a></span><table class="summary_table"><tr><td>Severity:&nbsp;&nbsp;</td><td><b>${sev}</b></td></tr></table>`;

describe('Burp HTML import robustness', () => {
  it('unclosed heading spans parse in near-linear time', () => {
    const junk = (n) => `<html><head><title>Burp Scanner Report</title></head><body>${'<span class="BODH1" id="1.1">x '.repeat(n)}</body></html>`;
    const time = (n) => { const t = process.hrtime.bigint(); importReport(junk(n)); return Number(process.hrtime.bigint() - t) / 1e6; };
    time(2000);
    const small = Math.max(time(10000), 1); const big = time(40000);
    expect(big / small).toBeLessThan(12); // quadratic would be ~16x for 4x input
  });

  it('more headings than the budget -> truncation warning, last kept finding does not swallow the next block', () => {
    const blocks = []; for (let i = 1; i <= 50002; i++) blocks.push(head(i, i === 50000 ? 'High' : 'Low'));
    const r = importReport(`<html><head><title>Burp Scanner Report</title></head><body>${blocks.join('\n')}</body></html>`);
    expect(r.findings).toHaveLength(50000);
    expect(r.warnings.join(' ')).toMatch(/more than 50000 issue headings/);
    expect(r.findings.at(-1)).toMatchObject({ title: 'Issue 50000', severity: 'high' });
  });

  it('specific issue names win over generic ones (open redirect, source map)', () => {
    const doc = (name) => `<html><head><title>Burp Scanner Report</title></head><body><span class="BODH0" id="1">1.&nbsp;${name}</span><table class="summary_table"><tr><td>Severity:&nbsp;&nbsp;</td><td><b>Low</b></td></tr></table></body></html>`;
    expect(importReport(doc('DOM-based open redirection')).findings[0].checkId).toBe('SES-OPEN-REDIRECT');
    expect(importReport(doc('Source code disclosure (source map)')).findings[0].checkId).toBe('SES-CLIENT-EXPOSURE');
  });
});

describe('runtime probe: source map candidate selection and confidence', () => {
  let server; let port; let home; let proj; const seen = [];
  beforeAll(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-')); proj = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
    server = http.createServer((q, s) => {
      seen.push(q.url);
      if (q.url === '/') { s.setHeader('content-type', 'text/html'); s.end('<html><script src="https://cdn.example.invalid/lib.js"></script><script src="/app.js"></script></html>'); return; }
      if (q.url === '/app.js.map') { s.end('fallback'); return; } // 200 with no content type
      s.statusCode = 404; s.end('no');
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); port = server.address().port;
  });
  afterAll(() => { server.close(); fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(proj, { recursive: true, force: true }); });

  it('skips a CDN script to reach the same-origin bundle; an untyped 200 is low confidence', async () => {
    const r = await probe(`http://127.0.0.1:${port}/`, { projectRoot: proj, discovery: { ports: [port] }, homeDir: home });
    expect(r.ok).toBe(true);
    expect(seen).toContain('/app.js.map');
    expect(r.findings.find((f) => f.ruleId === 'sourcemap-exposed')?.confidence).toBe('low');
  });
});
