// Web-scanner (Burp/ZAP) issue classes must be caught at the source by the builtin providers,
// imported from Burp HTML reports, and confirmed by the passive runtime probe. Synthetic fixtures only.
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { providerById, runProvider } from '../../template_project/.claude/ukit/security/providers.mjs';
import { discoverProject } from '../../template_project/.claude/ukit/security/discover.mjs';
import { importReport, detectFormat } from '../../template_project/.claude/ukit/security/import.mjs';
import { probe } from '../../template_project/.claude/ukit/security/runtime-probe.mjs';

let root;
const w = (rel, text) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const scan = async () => {
  const discovery = discoverProject(root); const ctx = { root, discovery, files: discovery.files };
  const out = [];
  for (const id of ['builtin-sast', 'builtin-config']) out.push(...(await runProvider(providerById(id), ctx)).findings);
  return out;
};
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'websast-'))); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const POSITIVE = [
  ['api/main.py', 'app.add_middleware(\n    CORSMiddleware,\n    allow_origins=["*"],\n    allow_credentials=True,\n)\n', 'cors-wildcard-credentials'],
  ['api/cors.py', 'app.add_middleware(CORSMiddleware, allow_origin_regex=".*", allow_credentials=True)\n', 'cors-reflect-origin'],
  ['api/flaskapp.py', 'CORS(app, supports_credentials=True)\n', 'cors-flask-credentials'],
  ['srv/app.js', 'app.use(cors({ origin: true, credentials: true }));\n', 'cors-wildcard-credentials'],
  ['srv/mw.js', "res.setHeader('Access-Control-Allow-Origin', req.headers.origin);\n", 'cors-reflect-origin'],
  ['srv/conf.py', 'origins = ["https://app.example.com", "http://app.example.com"]\nallow_origins=origins\n', 'cors-unencrypted-origin'],
  ['deploy/nginx.conf', 'server {\n  listen 443 ssl;\n  add_header Access-Control-Allow-Origin $http_origin;\n}\n', 'proxy-cors-reflect'],
  ['api/user.py', 'sql = f"SELECT id FROM users WHERE email = \'{email}\'"\n', 'sql-string-build'],
  ['api/user2.py', 'sql = "SELECT * FROM users WHERE email = \'%s\'" % email\n', 'sql-string-build'],
  ['api/user3.py', 'q = f"""\n  SELECT id FROM users\n  WHERE email = \'{email}\'\n"""\n', 'sql-fstring-block'],
  ['svc/UserDao.java', 'String sql = "SELECT * FROM users WHERE email = \'" + email + "\'";\n', 'sql-string-build'],
  ['svc/UserMapper.xml', '<mapper namespace="u"><select id="byEmail">SELECT * FROM users WHERE email = \'${email}\'</select></mapper>\n', 'mybatis-dollar'],
  ['web/src/auth.js', "localStorage.setItem('redirect', location.href);\n", 'dom-storage-manipulation'],
  ['web/src/view.js', 'el.innerHTML = decodeURIComponent(location.hash.slice(1));\n', 'dom-source-to-sink'],
  ['web/src/go.js', 'window.location.href = this.$route.query.next;\n', 'dom-open-redirect'],
  ['web/index.html', '<script src="https://cdn.jsdelivr.net/npm/jquery@3/dist/jquery.min.js"></script>\n', 'script-no-sri'],
  ['web/src/api.js', "const API = 'http://10.20.30.40:8080/api';\n", 'private-ip-client'],
  ['web/vue.config.js', 'module.exports = { productionSourceMap: true };\n', 'sourcemap-prod'],
  ['svc/Sec.java', 'http.csrf().disable();\n', 'csrf-disabled'],
  ['api/views.py', '@csrf_exempt\ndef reset_password(request):\n    pass\n', 'csrf-disabled'],
  ['api/sess.py', 'resp.set_cookie("sid", v, samesite="none", secure=True)\n', 'cookie-samesite-none'],
];

describe('web-scanner classes detected at the source', () => {
  it.each(POSITIVE)('%s -> %s', async (rel, text, rule) => {
    w(rel, text);
    const ids = (await scan()).filter((f) => f.file === rel).map((f) => f.ruleId);
    expect(ids).toContain(rule);
  });

  it('safe equivalents stay silent', async () => {
    w('api/main.py', 'app.add_middleware(\n    CORSMiddleware,\n    allow_origins=["https://app.example.com"],\n    allow_credentials=True,\n)\n');
    w('api/db.py', 'q = f"SELECT * FROM {schema}.users WHERE id = $1"\ncur.execute("SELECT * FROM users WHERE email = %s", (email,))\n');
    w('svc/UserMapper.xml', '<mapper namespace="u"><select id="byEmail">SELECT * FROM users WHERE email = #{email}</select></mapper>\n');
    w('web/src/auth.js', "localStorage.setItem('lang', 'vi');\nel.textContent = location.hash;\n");
    w('web/index.html', '<script src="https://cdn.example.com/a.js" integrity="sha384-abc" crossorigin="anonymous"></script>\n<!-- <script src="https://cdn.example.com/old.js"></script> -->\n<link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet">\n');
    w('web/src/api.js', "const API = 'http://localhost:8080/api';\n");
    w('web/vue.config.js', 'module.exports = { productionSourceMap: false };\n');
    w('web/package.json', JSON.stringify({ devDependencies: { '@vue/cli-service': '5' } }));
    w('api/sess.py', 'resp.set_cookie("sid", v, samesite="lax", secure=True)\n');
    w('tests/fixtures/x.js', "localStorage.setItem('r', location.href);\n");
    const NEW = /^(?:cors-|proxy-|sql-string|sql-fstring|mybatis|dom-|private-ip|sourcemap|csrf-disabled|cookie-samesite|script-no-sri|vue-cli)/;
    expect((await scan()).filter((f) => NEW.test(f.ruleId)).map((f) => `${f.ruleId}@${f.file}`)).toEqual([]);
  });

  it('identical third-party tags across generated pages collapse to one finding', async () => {
    for (const p of ['a', 'b', 'c']) w(`www/${p}/index.html`, '<script src="https://code.jquery.com/jquery-3.3.1.min.js"></script>\n');
    const sri = (await scan()).filter((f) => f.ruleId === 'script-no-sri');
    expect(sri).toHaveLength(1);
    expect(sri[0].title).toContain('3 occurrences');
  });

  it('Vue CLI project without productionSourceMap:false is flagged; HTTPS nginx without HSTS is flagged', async () => {
    w('web/package.json', JSON.stringify({ devDependencies: { '@vue/cli-service': '5' } }));
    w('nginx.conf', 'server {\n  listen 443 ssl;\n}\n');
    const ids = (await scan()).map((f) => f.ruleId);
    expect(ids).toContain('vue-cli-default-sourcemap');
    expect(ids).toContain('proxy-no-hsts');
  });
});

const BURP_HTML = `<!DOCTYPE html><html><head><title>Burp Scanner Report</title></head><body>
<span class="BODH0" id="1">1.&nbsp;<a href="#">SQL injection</a></span>
<h2>Summary</h2><table class="summary_table"><tr><td>Severity:&nbsp;&nbsp;</td><td><b>High</b></td></tr>
<tr><td>Confidence:&nbsp;&nbsp;</td><td><b>Firm</b></td></tr><tr><td>Host:&nbsp;&nbsp;</td><td><b>https://app.example.test</b></td></tr>
<tr><td>Path:&nbsp;&nbsp;</td><td><b>/login</b></td></tr></table>
<h2>Issue detail</h2><span class="TEXT">The <b>email</b> parameter appears to be vulnerable &amp; injectable.</span>
<h2>Issue remediation</h2><span class="TEXT">Use parameterized queries.</span><br>
<span class="BODH0" id="2">2.&nbsp;<a href="#">Cross-origin resource sharing: arbitrary origin trusted</a></span>
<span class="BODH1" id="2.1">2.1.&nbsp;https://app.example.test/</span>
<h2>Summary</h2><table class="summary_table"><tr><td>Severity:&nbsp;&nbsp;</td><td><b>Information</b></td></tr>
<tr><td>Confidence:&nbsp;&nbsp;</td><td><b>Certain</b></td></tr><tr><td>Host:&nbsp;&nbsp;</td><td><b>https://app.example.test</b></td></tr>
<tr><td>Path:&nbsp;&nbsp;</td><td><b>/</b></td></tr></table>
<h2>Issue detail</h2><span class="TEXT">The application trusts arbitrary origins.</span>
<span class="BODH1" id="2.2">2.2.&nbsp;https://app.example.test/api</span>
<h2>Summary</h2><table class="summary_table"><tr><td>Severity:&nbsp;&nbsp;</td><td><b>Information</b></td></tr>
<tr><td>Confidence:&nbsp;&nbsp;</td><td><b>Certain</b></td></tr><tr><td>Host:&nbsp;&nbsp;</td><td><b>https://app.example.test</b></td></tr>
<tr><td>Path:&nbsp;&nbsp;</td><td><b>/api</b></td></tr></table>
<h2>Issue detail</h2><span class="TEXT">Same.</span>
</body></html>`;

describe('Burp Scanner HTML report import', () => {
  it('detects the format and imports every instance with severity, confidence, asset, detail and UKit check', () => {
    expect(detectFormat(BURP_HTML)).toBe('burp-html');
    const r = importReport(BURP_HTML);
    expect(r.warnings).toEqual([]);
    expect(r.findings).toHaveLength(3);
    const [sqli, c1, c2] = r.findings;
    expect(sqli).toMatchObject({ title: 'SQL injection', severity: 'high', confidence: 'medium', checkId: 'INJ-SQL', status: 'suspected' });
    expect(sqli.imported.asset).toBe('https://app.example.test/login');
    expect(sqli.external.evidence).toBe('The email parameter appears to be vulnerable & injectable.');
    // UKit's source-level recipe is the fix; the scanner's own remediation text is kept as external evidence
    expect(sqli.remediation).toMatch(/driver parameters/);
    expect(sqli.external.remediation).toBe('Use parameterized queries.');
    expect([c1.checkId, c1.severity, c1.confidence, c2.imported.asset]).toEqual(['SES-CORS', 'info', 'high', 'https://app.example.test/api']);
  });
});

describe('runtime probe: subtle CORS trusts and public source maps', () => {
  let server; let port; let home; let proj;
  beforeAll(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-')); proj = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
    server = http.createServer((q, s) => {
      const o = q.headers.origin;
      if (o && (o === 'null' || o.endsWith('.127.0.0.1'))) { s.setHeader('access-control-allow-origin', o); s.setHeader('access-control-allow-credentials', 'true'); }
      if (q.url === '/') { s.setHeader('content-type', 'text/html'); s.end('<html><script src="/js/app.1234.js"></script></html>'); return; }
      if (q.url === '/js/app.1234.js.map') { s.setHeader('content-type', 'application/json'); s.end('{"version":3}'); return; }
      s.statusCode = 404; s.end('not found');
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); port = server.address().port;
  });
  afterAll(() => { server.close(); fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(proj, { recursive: true, force: true }); });

  it('flags subdomain/null origin trust with credentials and an exposed source map, without arbitrary-origin noise', async () => {
    const r = await probe(`http://127.0.0.1:${port}/`, { projectRoot: proj, discovery: { ports: [port] }, homeDir: home });
    expect(r.ok).toBe(true);
    const by = Object.fromEntries(r.findings.map((f) => [f.ruleId, f]));
    expect(by['cors-subdomain-trusted']?.severity).toBe('high');
    expect(by['cors-null-origin']?.severity).toBe('high');
    expect(by['sourcemap-exposed']).toBeTruthy();
    expect(by['cors-reflect']).toBeUndefined();
    expect(by['cors-unencrypted-origin']).toBeUndefined(); // plain-http target: scheme downgrade check does not apply
  });
});
