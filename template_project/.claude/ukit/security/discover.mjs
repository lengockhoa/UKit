// discover.mjs — bounded, read-only project discovery. Emits the signal names registry.mjs `applies` uses.
// Repo content is untrusted DATA: only read, never executed; symlinks are never followed.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'coverage', 'vendor', '.next', '.nuxt', 'target', '__pycache__', '.venv', 'venv', '.ukit', '.cache', '.turbo', 'bower_components']);
// UKit's own runtime installed into the project (helpers, scanners, the omp bridge): it is not the project's code, and
// scanning it reported dozens of UKit lines as the project's vulnerabilities and gave a Python app JS/http signals.
// Owner files beside it (.claude/settings.json, own agents/hooks/skills) are still scanned.
const UKIT_RUNTIME = new Set(['.claude/ukit', '.omp/hooks/pre/ukit-bridge.js']);
/** True for a repo-relative path inside UKit's installed runtime (see UKIT_RUNTIME). */
export const isUkitRuntime = (rel) => typeof rel === 'string' && [...UKIT_RUNTIME].some((p) => rel === p || rel.startsWith(`${p}/`));
const LANG = { js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'ts', tsx: 'ts', py: 'py', go: 'go', java: 'java', kt: 'kotlin', php: 'php', rb: 'rb', cs: 'cs', rs: 'rust', swift: 'swift', scala: 'scala', vue: 'vue', svelte: 'svelte' };
const MANIFEST = [
  [/^package\.json$/, 'node'], [/^(pyproject\.toml|Pipfile|setup\.py|requirements[\w.-]*\.txt)$/, 'python'], [/^go\.mod$/, 'go'],
  [/^(pom\.xml|build\.gradle(\.kts)?)$/, 'java'], [/^composer\.json$/, 'php'], [/^Gemfile$/, 'ruby'], [/\.csproj$/, 'dotnet'], [/^Cargo\.toml$/, 'rust'],
];
const LOCKS = { 'package-lock.json': 'node', 'npm-shrinkwrap.json': 'node', 'yarn.lock': 'node', 'pnpm-lock.yaml': 'node', 'bun.lock': 'node', 'bun.lockb': 'node', 'composer.lock': 'php', 'poetry.lock': 'python', 'Pipfile.lock': 'python', 'uv.lock': 'python', 'go.sum': 'go', 'Cargo.lock': 'rust', 'Gemfile.lock': 'ruby', 'packages.lock.json': 'dotnet', 'gradle.lockfile': 'java' };
const FRAMEWORKS = [['express', /\bexpress\b/], ['fastify', /\bfastify\b/], ['koa', /\bkoa\b/], ['nestjs', /@nestjs\//], ['next', /\bnext\b/], ['nuxt', /\bnuxt\b/], ['react', /\breact\b/], ['vue', /\bvue\b/], ['angular', /@angular\//], ['svelte', /\bsvelte\b/], ['django', /\bdjango\b/], ['flask', /\bflask\b/], ['fastapi', /\bfastapi\b/], ['spring', /spring-boot|org\.springframework/], ['laravel', /laravel\//], ['rails', /\brails\b/], ['gin', /gin-gonic\/gin/], ['echo', /labstack\/echo/], ['aspnet', /Microsoft\.AspNetCore/]];
const AI_LIBS = [['openai', /\bopenai\b/], ['anthropic', /\banthropic\b|@anthropic-ai/], ['langchain', /langchain/], ['llamaindex', /llama[-_]?index/], ['@modelcontextprotocol', /@modelcontextprotocol|\bmcp\b/], ['ai', /"ai"\s*:|@ai-sdk\//], ['transformers', /\btransformers\b/], ['ollama', /\bollama\b/]];
const VECTOR = [['pinecone', /pinecone/], ['weaviate', /weaviate/], ['qdrant', /qdrant/], ['chroma', /chroma/], ['pgvector', /pgvector/], ['milvus', /milvus/], ['faiss', /faiss/]];
const SEC_CFG = /^(\.semgrep\.ya?ml|\.semgrepignore|\.gitleaks\.toml|\.betterleaks\.toml|\.trivyignore|osv-scanner\.toml|SECURITY\.md|\.snyk|dependabot\.ya?ml)$/;
// [signal, regex over code content + dependency text]
const SIGNALS = [
  ['sql', /\b(?:select\s[\s\S]{0,80}?\sfrom|insert\s+into|update\s+\w+\s+set|delete\s+from)\b|\.(?:query|execute|raw)\(|\b(?:pg|mysql2?|sqlite3|psycopg2?|sqlalchemy|prisma|sequelize|typeorm|knex|database\/sql)\b/i],
  ['nosql', /\b(?:mongoose|mongodb|pymongo|redis|dynamodb|couchdb|firestore)\b/i],
  ['orm', /\b(?:prisma|sequelize|typeorm|knex|sqlalchemy|hibernate|activerecord|eloquent|mikro-orm|drizzle|gorm)\b/i],
  ['templates', /\b(?:ejs|pug|handlebars|nunjucks|jinja2?|mustache|twig|thymeleaf|erb|blade|render_template)\b/i],
  ['ldap', /\bldap(?:js|3|s)?\b/i],
  ['xml', /\b(?:xml2js|libxml|lxml|DOMParser|SAXParser|DocumentBuilder|fast-xml-parser|xmldom|ElementTree|XmlReader)\b/],
  ['auth', /\b(?:passport|bcrypt\w*|argon2|login|authenticate|authorization|isAuthenticated|auth0|next-auth|devise|django\.contrib\.auth)\b/i],
  ['multi-tenant', /\btenant[_-]?id\b|\btenants?\b|\borganization[_-]?id\b/i],
  ['jwt', /\b(?:jsonwebtoken|jwt|jose|pyjwt)\b/i],
  ['oauth', /\boauth2?\b|openid|\bpkce\b|redirect_uri/i],
  ['sessions', /\b(?:express-session|cookie-session|session_start|SessionMiddleware|iron-session|flask[_-]session)\b|\bsession\b/i],
  ['cookie-auth', /\b(?:express-session|cookie-session|cookie-parser|set_cookie|setcookie|res\.cookie|session_start)\b/i],
  ['uploads', /\b(?:multer|formidable|busboy|multipart|FileUpload|UploadedFile|request\.files|\$_FILES)\b/i],
  ['outbound-http', /\b(?:axios|node-fetch|got|undici|requests\.(?:get|post)|http\.Get|HttpClient|urllib|curl_exec|RestTemplate)\b|\bfetch\(/],
  ['websocket', /\b(?:socket\.io|websockets?|ws)\b(?=["'\s)(]|$)|\bWebSocketServer\b/i],
  ['graphql', /\bgraphql\b|apollo-server|type-graphql/i],
  ['http-server', /\b(?:app\.listen|http\.createServer|createServer\(|ListenAndServe|@RestController|@Controller|Flask\(|FastAPI\(|express\(\)|Fastify\(|\$router->|Route::|get\s+['"]\/)/],
];
const HOTSPOTS = [
  ['route', /\b(?:app|router|server)\.(?:get|post|put|patch|delete|use|all)\(\s*['"`]|@(?:Get|Post|Put|Delete|Patch)Mapping|@app\.route|@router\.(?:get|post)|\bRoute::(?:get|post)/],
  ['auth', /\b(?:authenticate|requireAuth|isAuthenticated|verifyToken|passport\.authenticate|login_required|@PreAuthorize)\b/],
  ['sql', /\b(?:query|execute|raw|whereRaw|queryRawUnsafe)\s*\(\s*(?:`[^`]*\$\{|['"][^'"]*['"]\s*\+)/],
  ['exec', /\b(?:exec|execSync|spawn|spawnSync|system|popen|Runtime\.getRuntime\(\)\.exec|subprocess\.(?:run|Popen|call))\s*\(/],
  ['llm', /\b(?:chat\.completions|messages\.create|ChatOpenAI|generateText|streamText|\.invoke\(|llm\.)/],
  ['file', /\b(?:readFile|writeFile|createReadStream|sendFile|open)\s*\([^)]*\breq(?:uest)?\b/],
];
const MAX_SNIFF = 1024 * 1024;
const MAX_READ = 256 * 1024;

const rd = (p, cap = MAX_READ) => { try { const fd = fs.openSync(p, 'r'); try { const b = Buffer.alloc(cap); const n = fs.readSync(fd, b, 0, cap, 0); return b.subarray(0, n).toString('utf8').replace(/^\uFEFF/, ''); } finally { fs.closeSync(fd); } } catch { return ''; } };
const toPosix = (p) => p.split(path.sep).join('/');
const dirOf = (rel) => { const d = path.posix.dirname(rel); return d === '.' ? '.' : d; };

// UKit's own shipped tooling (hooks, runtime helpers, skills, agents, commands) is installed into every
// project but is not the project's code: it is protected from edits, so findings in it could never be fixed
// and would keep every project's gate at SECURITY_FAIL. Only files the install manifest records under these
// tool folders are left out; the owner's own hooks/skills and settings files are still scanned.
const UKIT_TOOL_PREFIX = /^(?:\.claude\/(?:ukit|hooks|skills|agents|commands|config)\/|\.omp\/(?:hooks|agents)\/|\.codex\/(?:ukit|skills|agents)\/)/;
export function ukitManagedFiles(root) {
  const out = new Set();
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8').replace(/^\uFEFF/, ''));
    for (const f of Array.isArray(meta?.files) ? meta.files : []) {
      const p = typeof f?.p === 'string' ? f.p.replace(/\\/g, '/') : '';
      if (p && f.t !== 'link' && UKIT_TOOL_PREFIX.test(p)) out.add(p);
    }
  } catch { /* no UKit install manifest: scan everything */ }
  return out;
}
/** One predicate for "UKit's own file, not the project's": manifest-listed tooling OR the installed runtime path. */
export function ukitOwnFile(root) {
  const managed = ukitManagedFiles(root);
  return (rel) => typeof rel === 'string' && (managed.has(rel) || isUkitRuntime(rel));
}

export function discoverProject(root, { maxFiles = 20000, maxDepth = 12, deadlineMs = 8000, changedFiles = null } = {}) {
  const started = Date.now();
  root = path.resolve(root);
  const managed = ukitManagedFiles(root);
  const files = [];
  let truncated = false;
  const queue = [['', 0]];
  const changedSet = Array.isArray(changedFiles) ? new Set(changedFiles) : null;
  while (queue.length && !truncated) {
    const [rel, depth] = queue.shift();
    let ents;
    try { ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { continue; }
    ents.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const e of ents) {
      if (e.isSymbolicLink()) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (UKIT_RUNTIME.has(r)) continue;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || depth + 1 > maxDepth) continue;
        queue.push([r, depth + 1]);
      } else if (e.isFile()) {
        if (managed.has(r)) continue;
        if (files.length >= maxFiles || Date.now() - started > deadlineMs) { truncated = true; break; }
        files.push(r);
      }
    }
  }

  const languages = {}; const comps = new Map(); const locks = [];
  const infra = { dockerfiles: [], compose: [], k8s: [], terraform: [], helm: [], proxy: [], ci: [] };
  const api = { openapi: [], graphql: [], routesHint: 0 };
  const securityConfig = []; const testDirs = new Set(); let testCount = 0;
  const ai = { libs: [], mcpConfigs: [], vectorDbs: [], toolExecution: false };
  const sig = new Set(); const hotspots = []; const ports = new Set(); const workspaces = [];
  const sniffFiles = [];
  let depText = '';
  const frameworkSet = new Set();

  for (const rel of files) {
    const base = path.posix.basename(rel); const ext = base.includes('.') ? base.split('.').pop().toLowerCase() : '';
    if (LANG[ext]) languages[LANG[ext]] = (languages[LANG[ext]] || 0) + 1;
    if (LOCKS[base]) locks.push([rel, LOCKS[base]]);
    for (const [re, kind] of MANIFEST) if (re.test(base)) { const d = dirOf(rel); const k = `${d}|${kind}`; if (!comps.has(k)) comps.set(k, { path: d, kind, manifests: [], lockfiles: [], frameworks: [] }); comps.get(k).manifests.push(rel); }
    if (/\.txt$/i.test(base) && /(^|\/)requirements[^/]*\/[^/]+$/i.test(rel)) { const d = dirOf(rel); const k = `${d}|python`; if (!comps.has(k)) comps.set(k, { path: d, kind: 'python', manifests: [], lockfiles: [], frameworks: [] }); comps.get(k).manifests.push(rel); }
    if (/^Dockerfile/i.test(base) || /\.dockerfile$/i.test(base)) infra.dockerfiles.push(rel);
    else if (/^(docker-)?compose[\w.-]*\.ya?ml$/i.test(base)) infra.compose.push(rel);
    else if (ext === 'tf') infra.terraform.push(rel);
    else if (base === 'Chart.yaml') infra.helm.push(rel);
    else if (/^(Caddyfile|httpd\.conf|\.htaccess|nginx\.conf)$/.test(base)) infra.proxy.push(rel);
    else if (ext === 'conf' && /server\s*\{/.test(rd(path.join(root, rel), 20000))) infra.proxy.push(rel);
    if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(rel) || ['.gitlab-ci.yml', 'Jenkinsfile', 'azure-pipelines.yml', '.circleci/config.yml'].includes(rel)) infra.ci.push(rel);
    if (/^(openapi|swagger)[\w.-]*\.(json|ya?ml)$/i.test(base)) api.openapi.push(rel);
    if (ext === 'graphql' || ext === 'gql') api.graphql.push(rel);
    if (SEC_CFG.test(base) || rel === '.github/dependabot.yml' || /^\.github\/workflows\/codeql/i.test(rel)) securityConfig.push(rel);
    { const tm = /^(.*?(?:^|\/)(?:tests?|__tests__|spec))\//.exec(rel); if (tm) testDirs.add(tm[1]); }
    if (/\.(test|spec)\.\w+$|(^|\/)test_[^/]*\.py$|_test\.go$/.test(rel)) testCount++;
    if (/(^|\/)(mcp\.json|\.mcp\.json)$/.test(rel)) ai.mcpConfigs.push(rel);
    if (/\.(ejs|pug|hbs|twig|erb|njk|jinja2?)$/.test(base)) sig.add('templates');
    if (ext === 'sql') sig.add('sql');
    if (ext === 'xml' && base !== 'pom.xml') sig.add('xml');
    if (/\.(html|jsx|tsx|vue|svelte)$/.test(base)) sig.add('frontend');
    // a manifest kept as test data does not make this a mobile app
    if (!/(^|\/)(tests?|__tests__|__fixtures__|fixtures|testdata)\//.test(rel)
      && (base === 'AndroidManifest.xml' || (base === 'pubspec.yaml' && /sdk:\s*flutter\b/.test(rd(path.join(root, rel), 20000)))
        || (base === 'project.pbxproj' && rd(path.join(root, rel), MAX_SNIFF).includes('IPHONEOS_DEPLOYMENT_TARGET')))) sig.add('mobile');
    if (/\.(js|mjs|cjs|jsx|ts|tsx|py|go|java|kt|php|rb|cs|rs|vue|svelte)$/.test(base)) sniffFiles.push(rel);
    if (/\.ya?ml$/.test(base) && !infra.ci.includes(rel) && !infra.compose.includes(rel) && !SEC_CFG.test(base)) {
      const t = rd(path.join(root, rel), 20000);
      if (/^apiVersion:/m.test(t) && /^kind:\s*(Deployment|Pod|StatefulSet|DaemonSet|Service|Ingress|CronJob|Job|ConfigMap|Role|ClusterRole|NetworkPolicy)/m.test(t)) infra.k8s.push(rel);
    }
  }
  for (const [rel, kind] of locks) { const c = comps.get(`${dirOf(rel)}|${kind}`); if (c) c.lockfiles.push(rel); else comps.set(`${dirOf(rel)}|${kind}`, { path: dirOf(rel), kind, manifests: [], lockfiles: [rel], frameworks: [] }); }

  // dependency text per component (frameworks, ai libs) + workspaces + package.json ports
  for (const c of comps.values()) {
    let t = '';
    for (const m of c.manifests) {
      const raw = rd(path.join(root, m));
      if (m.endsWith('package.json')) {
        try {
          const j = JSON.parse(raw);
          // only a declared dependency counts: other manifests are free text where the words appear in prose
          const deps = { ...j.dependencies, ...j.devDependencies, ...j.peerDependencies };
          if ('react-native' in deps || 'expo' in deps) sig.add('mobile');
          t += ` ${Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.peerDependencies }).join(' ')} ${(Array.isArray(j.workspaces) ? j.workspaces : j.workspaces?.packages || []).length ? '' : ''}`;
          const ws = Array.isArray(j.workspaces) ? j.workspaces : j.workspaces?.packages;
          if (ws) workspaces.push(...ws.filter((w) => typeof w === 'string').map((w) => `${c.path}:${w}`));
          for (const s of Object.values(j.scripts || {})) {
            if (typeof s !== 'string') continue;
            for (const mm of s.matchAll(/(?:--port[ =]|-p\s|\bPORT=)(\d{2,5})\b/g)) ports.add(+mm[1]);
          }
          if (j.scripts && Object.values(j.scripts).some((s) => /node:|\.(js|mjs|ts)\b/.test(String(s)))) sig.add('node');
        } catch { /* malformed manifest: ignore */ }
      } else t += ` ${raw.toLowerCase()}`;
    }
    for (const [name, re] of FRAMEWORKS) if (re.test(t)) { c.frameworks.push(name); frameworkSet.add(name); }
    if (c.kind === 'node') sig.add('node');
    depText += ` ${t}`;
  }
  if (comps.size && [...comps.values()].some((c) => c.lockfiles.length || c.manifests.length)) sig.add('deps');

  // content sniffing (bounded)
  let sniffed = 0;
  const sniffAll = [];
  for (const rel of sniffFiles) {
    if (Date.now() - started > deadlineMs || sniffed > 4000) { truncated = true; break; }
    if (/\.min\.js$/.test(rel)) continue;
    const abs = path.join(root, rel);
    let st; try { st = fs.statSync(abs); } catch { continue; }
    if (st.size > MAX_SNIFF) continue;
    sniffed++;
    const text = rd(abs);
    sniffAll.push(text.slice(0, 60000));
    const lines = text.split('\n');
    for (let i = 0; i < lines.length && hotspots.length < 200; i++) {
      const ln = lines[i]; if (ln.length > 400) continue;
      for (const [kind, re] of HOTSPOTS) if (re.test(ln)) { hotspots.push({ file: rel, line: i + 1, kind }); if (kind === 'route') api.routesHint++; }
    }
  }
  const corpus = `${depText}\n${sniffAll.join('\n')}`;
  for (const [s, re] of SIGNALS) if (re.test(corpus)) sig.add(s);
  for (const [n, re] of AI_LIBS) if (re.test(depText) || re.test(sniffAll.join('\n').slice(0, 400000))) ai.libs.push(n);
  for (const [n, re] of VECTOR) if (re.test(corpus.toLowerCase())) ai.vectorDbs.push(n);
  if (ai.libs.length || ai.mcpConfigs.length) ai.toolExecution = ai.libs.includes('@modelcontextprotocol') || /\btools?\s*[:=]\s*\[|tool_use|function_call|registerTool|server\.tool\(|@tool\b|ToolNode|tool_calls/.test(corpus) || ai.mcpConfigs.length > 0;
  if (api.routesHint && /\b(?:app|router)\.(get|post)\(/.test(corpus)) sig.add('http-server');
  if (api.graphql.length) sig.add('graphql');
  if (frameworkSet.size) for (const f of ['express', 'fastify', 'koa', 'nestjs', 'next', 'nuxt', 'django', 'flask', 'fastapi', 'spring', 'laravel', 'rails', 'gin', 'echo', 'aspnet']) if (frameworkSet.has(f)) sig.add('http-server');
  if (['react', 'vue', 'angular', 'svelte', 'next', 'nuxt'].some((f) => frameworkSet.has(f))) sig.add('frontend');
  if (sig.has('http-server') || sig.has('frontend')) sig.add('web');
  if (Object.keys(languages).length) sig.add('code');
  if (infra.dockerfiles.length) sig.add('docker');
  if (infra.compose.length) sig.add('compose');
  if (infra.k8s.length) sig.add('k8s');
  if (infra.terraform.length) sig.add('terraform');
  if (infra.helm.length) sig.add('helm');
  if (infra.proxy.length) sig.add('proxy');
  if (infra.ci.length) sig.add('ci');
  if (ai.libs.length || ai.mcpConfigs.length) sig.add('ai');
  if (ai.toolExecution) sig.add('ai-tools');
  if (ai.vectorDbs.length) sig.add('vector-db');
  try { if (fs.existsSync(path.join(root, '.git'))) sig.add('git'); } catch { /* ignore */ }
  if (sig.has('cookie-auth') && !sig.has('sessions')) sig.add('sessions');

  // ports: compose, Dockerfile EXPOSE, .env*.example, framework defaults
  const portRe = /(?:^|[\s"'-])(?:[\d.]+:)?(\d{2,5}):(\d{2,5})(?:\/\w+)?["']?\s*$/;
  for (const f of infra.compose) for (const ln of rd(path.join(root, f)).split('\n')) { const m = portRe.exec(ln); if (m && /^\s*-/.test(ln)) { ports.add(+m[1]); ports.add(+m[2]); } }
  for (const f of infra.dockerfiles) for (const m of rd(path.join(root, f)).matchAll(/^\s*EXPOSE\s+(.+)$/gim)) for (const p of m[1].match(/\d{2,5}/g) || []) ports.add(+p);
  for (const f of files.filter((x) => /(^|\/)\.env[\w.-]*\.(example|sample|template)$|(^|\/)\.env\.example$/.test(x))) for (const m of rd(path.join(root, f), 20000).matchAll(/^\s*(?:\w*_)?PORT\s*=\s*["']?(\d{2,5})/gim)) ports.add(+m[1]);
  if (frameworkSet.has('next') || frameworkSet.has('nuxt') || frameworkSet.has('express') || frameworkSet.has('react')) ports.add(3000);
  if (frameworkSet.has('vue') || frameworkSet.has('svelte')) ports.add(5173);
  if (frameworkSet.has('spring')) ports.add(8080);
  if (frameworkSet.has('django') || frameworkSet.has('fastapi')) ports.add(8000);
  if (frameworkSet.has('flask')) ports.add(5000);
  const validPorts = [...ports].filter((p) => p >= 1 && p <= 65535).sort((a, b) => a - b);

  const components = [...comps.values()].sort((a, b) => (a.path + a.kind < b.path + b.kind ? -1 : 1));
  const disc = {
    root, truncated, fileCount: files.length, files, languages, components, workspaces,
    frameworks: [...frameworkSet].sort(), infra, api, securityConfig,
    tests: { dirs: [...testDirs].filter(Boolean).sort(), count: testCount },
    ai: { ...ai, libs: [...new Set(ai.libs)], vectorDbs: [...new Set(ai.vectorDbs)] },
    hotspots, ports: validPorts, signals: [...sig].sort(),
  };
  if (changedSet) disc.changed = [...changedSet];
  return disc;
}

export function changedFiles(root, base = 'HEAD') {
  if (typeof base !== 'string' || !/^[\w./~^@-]+$/.test(base) || base.startsWith('-')) return { files: [], ok: false, reason: 'invalid-base' };
  const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 15000, maxBuffer: 8 * 1024 * 1024, shell: false });
  const a = git(['diff', '--name-only', '-z', '--relative', base, '--']);
  if (a.error || a.status !== 0) return { files: [], ok: false, reason: a.error ? 'git-unavailable' : 'git-diff-failed' };
  const b = git(['ls-files', '-o', '-z', '--exclude-standard']);
  const set = new Set(); const ukitOwn = ukitOwnFile(path.resolve(root));
  for (const out of [a.stdout, b.status === 0 ? b.stdout : '']) for (const l of out.split('\0')) { const t = l; if (t && !path.isAbsolute(t) && !t.split('/').includes('..') && !ukitOwn(toPosix(t))) set.add(toPosix(t)); }
  return { files: [...set].sort(), ok: true, reason: '' };
}

const SHARED = /^(package\.json|tsconfig[\w.-]*\.json|(?:[\w.-]*[.-])?lock(?:file|b)?(?:\.[\w.]+)?|yarn\.lock|pnpm-lock\.yaml|go\.sum|Cargo\.lock|Dockerfile[\w.-]*|(docker-)?compose[\w.-]*\.ya?ml|\.semgrep\.ya?ml|\.semgrepignore|\.gitleaks\.toml|\.betterleaks\.toml|\.trivyignore|osv-scanner\.toml|\.snyk)$/;
export function affectedComponents(discovery, files) {
  const comps = discovery.components || [];
  const fl = (files || []).map(toPosix);
  const shared = fl.some((f) => f.startsWith('.github/') || (!f.includes('/') && SHARED.test(f)) || SHARED.test(path.posix.basename(f)) && !comps.some((c) => c.path !== '.' && f.startsWith(`${c.path}/`)));
  if (shared) return comps.slice();
  return comps.filter((c) => fl.some((f) => c.path === '.' ? !comps.some((o) => o.path !== '.' && f.startsWith(`${o.path}/`)) : f.startsWith(`${c.path}/`)));
}
