// registry.mjs — versioned security coverage registry. Data, not prose: every check declares
// applicability (discovery signals), capabilities (who can test it), evidence expectations,
// limitations and verification. References verified 2026-12 against upstream:
// OWASP Top 10:2025, ASVS 5.0.0, WSTG v4.2 (stable), API Security Top 10:2023, LLM Top 10:2025, CWE.
// Mapping a check here never means the project is compliant with a standard.
export const REGISTRY_VERSION = '2026.12.2';
export const STANDARDS = Object.freeze({
  owasp: 'OWASP Top 10:2025', asvs: 'OWASP ASVS 5.0.0', wstg: 'OWASP WSTG v4.2',
  api: 'OWASP API Security Top 10:2023', llm: 'OWASP Top 10 for LLM Applications 2025', cwe: 'MITRE CWE',
  masvs: 'OWASP MASVS v2', ssdf: 'NIST SSDF SP 800-218 v1.1', cis: 'CIS Benchmarks', cvss: 'CVSS v4.0 / v3.1', kev: 'CISA KEV catalog',
  cyclonedx: 'CycloneDX 1.6', spdx: 'SPDX 2.3 / 3.0', slsa: 'SLSA v1.0', vendor: 'Vendor security guidance (per product; not bundled)',
});
export const ASVS_LEVEL_DEFAULT = 2; // L3 checks apply only with profile high-assurance (asvsLevel >= 3)

// Capability kinds. Providers declare which kinds they cover (providers.mjs).
//   secrets · sast · deps · iac · container · config · runtime · ai-review (agent-led, bounded brief)
export const CAPABILITIES = Object.freeze(['secrets', 'sast', 'deps', 'iac', 'container', 'config', 'runtime', 'ai-review', 'inventory']);

// applies: 'always' | any-of discovery signal names (discover.mjs `signals`).
// [id, domain, title, cwe[], owasp[], extra refs {asvs, wstg, api, llm}, applies[], caps[], evidence, limitation]
const C = (id, domain, title, cwe, owasp, refs, applies, caps, evidence, limitation, level = 1) => ({
  id, level, domain, title, refs: { cwe, owasp, ...refs }, applies, capabilities: caps,
  evidence, limitations: limitation, verify: verifyFor(caps),
});
function verifyFor(caps) {
  const v = [];
  if (caps.includes('secrets')) v.push('re-run secrets scan; confirm credential rotated/revoked outside the repo');
  if (caps.some((c) => ['sast', 'deps', 'iac', 'container', 'config'].includes(c))) v.push('re-run the same provider on the changed files; finding must disappear without suppression');
  if (caps.includes('runtime')) v.push('re-probe the authorized local/staging target');
  if (caps.includes('ai-review')) v.push('targeted regression test that fails before the fix and passes after');
  return v;
}

const INJ = 'injection';
const ACC = 'access-control';
const SES = 'session-browser';
const API = 'backend-api-file';
const DAT = 'data-crypto';
const SUP = 'supply-chain-infra';
const AI = 'ai-agent';
const CODE = ['code'];
const WEB = ['web'];
const HTTP = ['http-server'];

const CHECKS = [
  // Injection and input handling
  C('INJ-SQL', INJ, 'SQL injection', ['CWE-89'], ['A05:2025'], { asvs: ['V1'], wstg: ['WSTG-INPV-05'] }, ['sql'], ['sast', 'ai-review'], 'tainted value reaches a query string without parameterization', 'pattern/SAST cannot prove reachability; needs data-flow review'),
  C('INJ-NOSQL', INJ, 'NoSQL injection', ['CWE-943'], ['A05:2025'], { wstg: ['WSTG-INPV-05.6'] }, ['nosql'], ['sast', 'ai-review'], 'request object passed into a query filter/operator unvalidated', 'operator injection depends on driver semantics'),
  C('INJ-ORM', INJ, 'ORM injection (raw fragments)', ['CWE-89', 'CWE-564'], ['A05:2025'], { wstg: ['WSTG-INPV-05.7'] }, ['orm'], ['sast', 'ai-review'], 'raw()/literal()/whereRaw with interpolated input', 'safe ORM APIs are not flagged'),
  C('INJ-CMD', INJ, 'OS command injection', ['CWE-78', 'CWE-77'], ['A05:2025'], { wstg: ['WSTG-INPV-12'] }, CODE, ['sast', 'ai-review'], 'shell=true / exec(string) built from input', 'argv-array spawn is safe unless the binary interprets args'),
  C('INJ-SSTI', INJ, 'Server-side template injection', ['CWE-1336'], ['A05:2025'], { wstg: ['WSTG-INPV-18'] }, ['templates'], ['sast', 'ai-review'], 'user input used as template source', 'needs engine-specific review'),
  C('INJ-LDAP-XPATH', INJ, 'LDAP and XPath injection', ['CWE-90', 'CWE-643'], ['A05:2025'], { wstg: ['WSTG-INPV-06', 'WSTG-INPV-09'] }, ['ldap', 'xml'], ['sast', 'ai-review'], 'filter/expression built by concatenation', 'rare stacks; heuristic only'),
  C('INJ-XXE', INJ, 'XML external entities', ['CWE-611'], ['A02:2025'], { wstg: ['WSTG-INPV-07'] }, ['xml'], ['sast', 'ai-review'], 'parser with external entities/DTD enabled on untrusted XML', 'defaults differ per library version'),
  C('INJ-DESER', INJ, 'Unsafe deserialization', ['CWE-502'], ['A08:2025'], {}, CODE, ['sast', 'ai-review'], 'pickle/yaml.load/unserialize/ObjectInputStream on untrusted data', 'gadget availability not evaluated'),
  C('INJ-XSS', INJ, 'Reflected, stored and DOM-based XSS', ['CWE-79'], ['A05:2025'], { wstg: ['WSTG-INPV-01', 'WSTG-INPV-02', 'WSTG-CLNT-01'] }, WEB, ['sast', 'ai-review', 'runtime'], 'untrusted data reaches an HTML sink without context encoding', 'framework auto-escaping usually covers templates; sinks bypassing it are the risk'),
  C('INJ-VALIDATION', INJ, 'Input validation and output encoding gaps', ['CWE-20', 'CWE-116'], ['A05:2025', 'A06:2025'], { asvs: ['V1', 'V2'] }, HTTP, ['ai-review'], 'handler accepts unvalidated shape/type/size', 'design-level; requires review of handlers'),
  // Identity and access control
  C('ACC-AUTHN-BYPASS', ACC, 'Authentication bypass', ['CWE-287', 'CWE-306'], ['A07:2025'], { asvs: ['V6'], wstg: ['WSTG-ATHN-04'], api: ['API2:2023'] }, HTTP, ['ai-review'], 'route reachable without the auth middleware the rest of the app uses', 'route inventory from static discovery may be incomplete'),
  C('ACC-BOLA', ACC, 'Broken object-level authorization / IDOR', ['CWE-639', 'CWE-284'], ['A01:2025'], { asvs: ['V8'], wstg: ['WSTG-ATHZ-04'], api: ['API1:2023'] }, HTTP, ['ai-review'], 'object fetched by client-supplied id without owner/tenant check', 'business ownership rules must be inferred from code'),
  C('ACC-BFLA', ACC, 'Broken function-level authorization', ['CWE-285'], ['A01:2025'], { wstg: ['WSTG-ATHZ-02'], api: ['API5:2023'] }, HTTP, ['ai-review'], 'admin/privileged handler lacks a role check', 'role model inferred from code'),
  C('ACC-BOPLA', ACC, 'Property-level authorization / mass assignment', ['CWE-915', 'CWE-213'], ['A01:2025'], { api: ['API3:2023'] }, HTTP, ['sast', 'ai-review'], 'request body spread into a model/update; sensitive fields serialized', 'needs schema review'),
  C('ACC-PRIVESC', ACC, 'Privilege escalation / RBAC-ABAC errors', ['CWE-269', 'CWE-863'], ['A01:2025'], { asvs: ['V8'], wstg: ['WSTG-ATHZ-03'] }, ['auth'], ['ai-review'], 'user can change own role/permissions or policy check is inverted', 'policy semantics require review'),
  C('ACC-TENANT', ACC, 'Cross-tenant access', ['CWE-639', 'CWE-668'], ['A01:2025'], {}, ['multi-tenant'], ['ai-review'], 'query lacks tenant scoping that sibling queries apply', 'only when tenancy markers are discovered'),
  C('ACC-JWT-OAUTH', ACC, 'JWT and OAuth implementation weaknesses', ['CWE-347', 'CWE-345'], ['A07:2025'], { asvs: ['V9', 'V10'], wstg: ['WSTG-SESS-10'] }, ['jwt', 'oauth'], ['sast', 'ai-review'], 'alg none/verify disabled, decode without verify, missing state/PKCE, wide redirect_uri', 'IdP configuration is outside the repo'),
  C('ACC-PASSWORD-RECOVERY', ACC, 'Password and account recovery weaknesses', ['CWE-640', 'CWE-521'], ['A07:2025'], { asvs: ['V6'], wstg: ['WSTG-ATHN-09'] }, ['auth'], ['ai-review'], 'predictable/unexpiring reset tokens, user enumeration, weak policy', 'flow timing not measured'),
  // Session and browser
  C('SES-FIXATION', SES, 'Session fixation and hijacking risk', ['CWE-384'], ['A07:2025'], { asvs: ['V7'], wstg: ['WSTG-SESS-03'] }, ['sessions'], ['ai-review'], 'session id not regenerated on login', 'framework defaults may already handle it'),
  C('SES-CSRF', SES, 'Cross-site request forgery', ['CWE-352'], ['A01:2025'], { wstg: ['WSTG-SESS-05'] }, ['cookie-auth'], ['sast', 'ai-review', 'runtime'], 'state-changing cookie-authenticated route without CSRF token/SameSite', 'token-in-header APIs are not affected'),
  C('SES-COOKIE', SES, 'Unsafe cookie settings', ['CWE-614', 'CWE-1004', 'CWE-1275'], ['A02:2025'], { wstg: ['WSTG-SESS-02'] }, WEB, ['sast', 'runtime'], 'session cookie missing Secure/HttpOnly/SameSite', 'runtime probe sees only cookies set on probed pages'),
  C('SES-CORS', SES, 'CORS misconfiguration', ['CWE-942'], ['A02:2025'], { wstg: ['WSTG-CLNT-07'] }, HTTP, ['sast', 'runtime'], 'wildcard or reflected origin with credentials', 'dynamic allow-lists need review'),
  C('SES-CLICKJACK', SES, 'Clickjacking', ['CWE-1021'], ['A02:2025'], { wstg: ['WSTG-CLNT-09'] }, WEB, ['runtime', 'config'], 'no frame-ancestors/X-Frame-Options', 'needs a running target'),
  C('SES-CSP', SES, 'Content Security Policy weaknesses', ['CWE-693'], ['A02:2025'], { wstg: ['WSTG-CONF-12'] }, WEB, ['runtime', 'config'], 'missing CSP or unsafe-inline/unsafe-eval/wildcards', 'static config may be overridden by proxy'),
  C('SES-BROWSER-STORAGE', SES, 'Sensitive data in browser storage', ['CWE-922'], ['A04:2025'], { wstg: ['WSTG-CLNT-12'] }, ['frontend'], ['sast', 'ai-review'], 'tokens/PII in localStorage/sessionStorage', 'cannot see runtime contents'),
  C('SES-OPEN-REDIRECT', SES, 'Open redirects', ['CWE-601'], ['A01:2025'], { wstg: ['WSTG-CLNT-04'] }, HTTP, ['sast', 'ai-review'], 'redirect target taken from request without allow-list', 'relative-path checks need review'),
  C('SES-CLIENT-EXPOSURE', SES, 'Sensitive client-side data exposure', ['CWE-200', 'CWE-540'], ['A04:2025'], {}, ['frontend'], ['secrets', 'sast'], 'secrets/internal URLs bundled into client code or public env', 'only build-time variables visible'),
  // Backend, API, file
  C('API-SSRF', API, 'Server-side request forgery', ['CWE-918'], ['A01:2025'], { api: ['API7:2023'], wstg: ['WSTG-INPV-19'] }, HTTP, ['sast', 'ai-review'], 'outbound request URL derived from input without allow-list', 'DNS rebinding not evaluated statically'),
  C('API-PATH-TRAVERSAL', API, 'Path traversal / unauthorized file access', ['CWE-22', 'CWE-73'], ['A01:2025'], { wstg: ['WSTG-ATHZ-01'] }, CODE, ['sast', 'ai-review'], 'filesystem path joined from input without containment check', 'symlink races need review'),
  C('API-UPLOAD', API, 'Unsafe file uploads', ['CWE-434'], ['A06:2025'], { wstg: ['WSTG-BUSL-08', 'WSTG-BUSL-09'] }, ['uploads'], ['ai-review'], 'no type/size validation, stored under web root, original name used', 'AV scanning out of scope'),
  C('API-PROCESS', API, 'Unsafe process execution', ['CWE-78', 'CWE-250'], ['A05:2025'], {}, CODE, ['sast', 'ai-review'], 'child process with shell, user-controlled binary or env', 'see INJ-CMD'),
  C('API-INVENTORY', API, 'API inventory and authorization gaps', ['CWE-1059'], ['A06:2025'], { api: ['API9:2023'] }, HTTP, ['ai-review'], 'routes present in code but not in spec, debug/legacy endpoints exposed', 'route extraction is heuristic'),
  C('API-UNSAFE-CONSUMPTION', API, 'Unsafe third-party API consumption', ['CWE-20', 'CWE-295'], ['A08:2025'], { api: ['API10:2023'] }, ['outbound-http'], ['sast', 'ai-review'], 'third-party responses trusted unvalidated, TLS verification off', 'vendor behaviour unknown'),
  C('API-WEBSOCKET', API, 'WebSocket security', ['CWE-1385'], ['A01:2025'], { wstg: ['WSTG-CLNT-10'] }, ['websocket'], ['ai-review'], 'no origin check/auth on upgrade, unvalidated messages', 'handshake behaviour needs runtime'),
  C('API-GRAPHQL', API, 'GraphQL security', ['CWE-400', 'CWE-285'], ['A01:2025'], { wstg: ['WSTG-APIT-01'] }, ['graphql'], ['ai-review'], 'introspection in prod, no depth/cost limit, resolvers without authz', 'schema-level only'),
  C('API-VALIDATION', API, 'Missing request validation', ['CWE-20'], ['A06:2025'], { api: ['API3:2023'] }, HTTP, ['ai-review'], 'handlers without schema validation', 'design-level'),
  C('API-RATE-LIMIT', API, 'Missing rate and resource limits', ['CWE-770', 'CWE-799'], ['A06:2025'], { api: ['API4:2023', 'API6:2023'] }, HTTP, ['ai-review'], 'no limiter on auth/expensive endpoints, unbounded body/page size', 'gateway limits outside repo are invisible'),
  C('API-ERRORS', API, 'Unsafe error handling', ['CWE-209', 'CWE-755'], ['A10:2025'], { wstg: ['WSTG-ERRH-01'] }, HTTP, ['sast', 'ai-review', 'runtime'], 'stack traces/internal messages returned to clients, fail-open catch', 'environment-dependent'),
  C('API-BUSINESS-LOGIC', API, 'Business logic and concurrency flaws', ['CWE-840', 'CWE-362'], ['A06:2025'], { wstg: ['WSTG-BUSL-01'], api: ['API6:2023'] }, HTTP, ['ai-review'], 'check-then-act without transaction/lock, negative quantities, step skipping', 'cannot be detected by generic scanners; review-led, suspected until reproduced'),
  // Data protection and cryptography
  C('DAT-HARDCODED-SECRET', DAT, 'Hardcoded credentials', ['CWE-798'], ['A04:2025', 'A07:2025'], {}, ['always'], ['secrets'], 'credential-shaped value in tracked source', 'live validation is disabled by design; rotation status unknown'),
  C('DAT-GIT-HISTORY-LEAK', DAT, 'Secrets in Git history', ['CWE-798', 'CWE-540'], ['A04:2025'], {}, ['git'], ['secrets'], 'credential in a past commit', 'needs a git-aware secrets provider (gitleaks/betterleaks); removal does not revoke'),
  C('DAT-WEAK-CRYPTO', DAT, 'Weak cryptography', ['CWE-327', 'CWE-328', 'CWE-330'], ['A04:2025'], { asvs: ['V11'] }, CODE, ['sast', 'ai-review'], 'MD5/SHA1/DES/ECB/Math.random for security purposes', 'non-security hashing is a false positive'),
  C('DAT-PASSWORD-STORAGE', DAT, 'Unsafe password storage', ['CWE-916', 'CWE-759'], ['A04:2025'], { asvs: ['V6'] }, ['auth'], ['sast', 'ai-review'], 'passwords hashed with fast hash or stored reversibly', 'needs auth flow review'),
  C('DAT-TRANSPORT', DAT, 'Insecure transport', ['CWE-319', 'CWE-295'], ['A04:2025'], { wstg: ['WSTG-CRYP-03'] }, CODE, ['sast', 'config'], 'http:// endpoints for sensitive traffic, TLS verification disabled', 'local dev URLs are excluded'),
  C('DAT-LEAKAGE', DAT, 'Sensitive data leakage', ['CWE-200', 'CWE-359'], ['A04:2025'], { api: ['API3:2023'] }, HTTP, ['ai-review'], 'responses include password hashes/tokens/PII beyond need', 'serializer review'),
  C('DAT-DB-PRIVILEGE', DAT, 'Excessive database permissions', ['CWE-250', 'CWE-272'], ['A02:2025'], {}, ['sql'], ['config', 'ai-review'], 'app connects as superuser/root; GRANT ALL in migrations', 'production grants are outside the repo'),
  C('DAT-BACKUPS', DAT, 'Unprotected backups and dumps', ['CWE-530'], ['A02:2025'], { wstg: ['WSTG-CONF-04'] }, ['always'], ['config'], '.sql/.bak/.dump/.env.bak files committed or served', 'only repository contents are inspected'),
  C('DAT-LOGS', DAT, 'Sensitive information in logs', ['CWE-532'], ['A09:2025'], {}, CODE, ['sast', 'ai-review'], 'passwords/tokens/request bodies logged', 'log sinks configured at runtime are invisible'),
  // Supply chain and infrastructure
  C('SUP-VULN-DEPS', SUP, 'Vulnerable direct and transitive dependencies', ['CWE-1395'], ['A03:2025'], {}, ['deps'], ['deps'], 'lockfile version in an OSV/GHSA advisory range', 'reachability not proven; DB freshness reported'),
  C('SUP-KEV', SUP, 'Known exploited vulnerabilities', ['CWE-1395'], ['A03:2025'], {}, ['deps'], ['deps'], 'advisory alias present in CISA KEV (when the provider reports it)', 'KEV data only as fresh as the provider DB'),
  C('SUP-EOL', SUP, 'Unsupported and end-of-life components', ['CWE-1104'], ['A03:2025'], {}, ['deps', 'container'], ['deps', 'container'], 'runtime/base image past vendor EOL', 'EOL data depends on provider'),
  C('SUP-INTEGRITY', SUP, 'Dependency integrity and provenance', ['CWE-494', 'CWE-829'], ['A08:2025', 'A03:2025'], {}, ['deps'], ['config'], 'manifest without lockfile, non-registry/git/http dependency sources', 'signature verification not performed'),
  C('SUP-LIFECYCLE', SUP, 'Unsafe package lifecycle scripts', ['CWE-506', 'CWE-829'], ['A03:2025'], {}, ['node'], ['config'], 'install/postinstall scripts that download or execute remote code', 'transitive scripts need a deps provider'),
  C('SUP-DOCKERFILE', SUP, 'Docker images and Dockerfiles', ['CWE-250', 'CWE-1104'], ['A02:2025'], {}, ['docker'], ['config', 'iac', 'container'], 'root user, :latest/unpinned base, secrets in ENV/ARG, ADD from URL', 'image layers need a container provider'),
  C('SUP-COMPOSE', SUP, 'Docker Compose configuration', ['CWE-250', 'CWE-668'], ['A02:2025'], {}, ['compose'], ['config', 'iac'], 'privileged, host network/pid, docker.sock mount, ports bound on 0.0.0.0', 'deployment overrides invisible'),
  C('SUP-K8S-IAC', SUP, 'Kubernetes and infrastructure-as-code', ['CWE-250', 'CWE-732'], ['A02:2025'], {}, ['k8s', 'terraform', 'helm'], ['iac'], 'privileged pods, public buckets, open security groups', 'requires an IaC provider (trivy); builtin covers basics only'),
  C('SUP-PROXY', SUP, 'Reverse proxy, web server and deployment config', ['CWE-16', 'CWE-548'], ['A02:2025'], { wstg: ['WSTG-CONF-02'] }, ['proxy'], ['config', 'iac'], 'autoindex on, server_tokens on, missing security headers, TLS < 1.2', 'live config may differ'),
  C('SUP-SERVICE-PRIVS', SUP, 'Excessive service permissions', ['CWE-250', 'CWE-269'], ['A01:2025', 'A02:2025'], {}, ['docker', 'k8s', 'ci'], ['config', 'iac'], 'CI tokens write-all, containers as root, wildcard IAM', 'cloud IAM outside the repo'),
  C('SUP-MGMT-EXPOSED', SUP, 'Exposed management interfaces', ['CWE-749', 'CWE-668'], ['A02:2025'], { wstg: ['WSTG-CONF-05'] }, ['docker', 'compose', 'k8s', 'proxy'], ['config', 'runtime'], 'admin/actuator/debug/db ports published publicly', 'network ACLs outside repo'),
  C('SUP-NETWORK-CLOUD', SUP, 'Unsafe network and cloud configuration', ['CWE-284'], ['A02:2025'], {}, ['terraform', 'k8s'], ['iac'], '0.0.0.0/0 ingress, public storage, unencrypted volumes', 'requires IaC provider'),
  // AI and agent security (auto-activates on ai signals)
  C('AI-PROMPT-INJECTION', AI, 'Direct and indirect prompt injection', ['CWE-1427'], [], { llm: ['LLM01:2025'] }, ['ai'], ['ai-review'], 'untrusted content concatenated into system/tool prompts without isolation', 'no scanner reliably detects this; review-led'),
  C('AI-DISCLOSURE', AI, 'Sensitive information disclosure via model', ['CWE-200'], [], { llm: ['LLM02:2025', 'LLM07:2025'] }, ['ai'], ['ai-review', 'secrets'], 'secrets/PII/system prompt content sent to or returned from the model', 'provider-side retention unknown'),
  C('AI-OUTPUT-HANDLING', AI, 'Insecure model output handling', ['CWE-94', 'CWE-79'], [], { llm: ['LLM05:2025'] }, ['ai'], ['sast', 'ai-review'], 'model output reaches eval/exec/SQL/HTML/shell sinks', 'see injection checks'),
  C('AI-EXCESSIVE-AGENCY', AI, 'Excessive agency', ['CWE-250', 'CWE-863'], [], { llm: ['LLM06:2025'] }, ['ai-tools'], ['ai-review'], 'tools with write/delete/payment power and no confirmation or scoping', 'policy intent must be inferred'),
  C('AI-TOOL-AUTHZ', AI, 'Tool authorization and untrusted tool responses', ['CWE-285', 'CWE-20'], [], { llm: ['LLM06:2025', 'LLM01:2025'] }, ['ai-tools'], ['ai-review'], 'tool calls run with service identity, tool results trusted as instructions', 'MCP servers outside repo not inspected'),
  C('AI-EXEC-BOUNDARY', AI, 'Unsafe agent execution boundaries', ['CWE-653', 'CWE-78'], [], { llm: ['LLM06:2025'] }, ['ai-tools'], ['sast', 'ai-review'], 'agent code execution without sandbox/allow-list', 'container isolation not verified'),
  C('AI-TENANT-CONTEXT', AI, 'Cross-tenant context leakage', ['CWE-668'], [], { llm: ['LLM02:2025', 'LLM08:2025'] }, ['ai'], ['ai-review'], 'shared conversation/memory/cache keyed without tenant/user', 'only when multi-user AI features discovered'),
  C('AI-VECTOR', AI, 'Vector and embedding security', ['CWE-284', 'CWE-1039'], [], { llm: ['LLM08:2025', 'LLM04:2025'] }, ['vector-db'], ['ai-review'], 'retrieval without per-user filtering, poisoned ingestion paths', 'index contents not inspected'),
  C('AI-CONSUMPTION', AI, 'Resource and token consumption abuse', ['CWE-770', 'CWE-400'], [], { llm: ['LLM10:2025'] }, ['ai'], ['ai-review'], 'no max_tokens/rate limit/budget per user', 'provider quotas outside repo'),
  C('AI-SUPPLY-CHAIN', AI, 'AI supply chain', ['CWE-494', 'CWE-829'], ['A03:2025'], { llm: ['LLM03:2025', 'LLM04:2025'] }, ['ai'], ['deps', 'ai-review'], 'unpinned models/adapters, pickle model files, untrusted MCP servers', 'model weights not scanned'),
  // Enterprise assurance additions (registry 2026.12.2)
  C('INJ-RCE', INJ, 'Remote code execution', ['CWE-94', 'CWE-95', 'CWE-502'], ['A05:2025'], { wstg: ['WSTG-INPV-11'] }, CODE, ['sast', 'deps', 'ai-review'], 'untrusted input reaches eval/exec/template/deserializer, or a dependency has a known RCE advisory', 'reachability needs data-flow review; never exploit to prove'),
  C('API-FILE-INCLUSION', API, 'Local/remote file inclusion', ['CWE-98', 'CWE-829'], ['A05:2025'], { wstg: ['WSTG-INPV-11.1'] }, CODE, ['sast', 'ai-review'], 'include/require/import path built from input', 'language-specific; heuristic'),
  C('API-RESOURCE-EXHAUSTION', API, 'Resource exhaustion and ReDoS', ['CWE-400', 'CWE-1333'], ['A06:2025'], { api: ['API4:2023'] }, HTTP, ['ai-review', 'sast'], 'unbounded loops/bodies/regex on input, no timeouts', 'load behaviour is not measured'),
  C('API-RACE', API, 'Race conditions and TOCTOU', ['CWE-362', 'CWE-367'], ['A06:2025'], {}, HTTP, ['ai-review'], 'check-then-act on shared state/files without lock or transaction', 'timing flaws are review-led; suspected until reproduced', 3),
  C('DAT-AUDIT-LOG', DAT, 'Insufficient auditability and logging', ['CWE-778'], ['A09:2025'], { asvs: ['V16'] }, HTTP, ['ai-review'], 'auth/admin/data-change events not logged or logs not tamper-resistant', 'log sinks configured at runtime are invisible', 2),
  C('SUP-RUNTIME-NATIVE', SUP, 'Vulnerable runtimes and native libraries', ['CWE-1104', 'CWE-1395'], ['A03:2025'], {}, ['deps', 'container', 'docker'], ['deps', 'container'], 'runtime/interpreter/native lib version inside an advisory range', 'vendored/static binaries need SBOM/container scan'),
  C('SUP-OS-PKG', SUP, 'Vulnerable OS packages', ['CWE-1395'], ['A03:2025'], {}, ['container', 'docker'], ['container', 'deps'], 'image/host package in an advisory range; distro backports may fix without a version bump', 'version-only match can be a false positive on backported distro packages; check distro tracker'),
  C('SUP-TLS', SUP, 'Unsafe TLS and reverse-proxy TLS', ['CWE-326', 'CWE-327', 'CWE-295'], ['A04:2025'], { wstg: ['WSTG-CRYP-01'] }, ['proxy', 'docker', 'k8s'], ['config', 'runtime'], 'TLS < 1.2, weak ciphers, verification off, missing HSTS/redirect', 'edge/CDN termination is outside the repo'),
  C('AI-RAG-LEAK', AI, 'RAG and retrieval data leakage', ['CWE-200', 'CWE-639'], [], { llm: ['LLM02:2025', 'LLM08:2025'] }, ['vector-db', 'ai'], ['ai-review'], 'retrieved chunks bypass document ACLs or expose other users data to prompts', 'index contents not inspected', 3),
  C('SUP-SBOM-PROVENANCE', SUP, 'SBOM and build provenance (SLSA)', ['CWE-494'], ['A08:2025'], {}, ['deps', 'ci'], ['config'], 'no SBOM (CycloneDX/SPDX), unsigned artifacts, no provenance attestation', 'attestation validity not verified', 3),
  C('MOB-STORAGE', SUP, 'Insecure mobile data storage', ['CWE-312', 'CWE-922'], [], { masvs: ['MASVS-STORAGE'] }, ['mobile'], ['sast', 'ai-review'], 'secrets/PII in plain prefs, SQLite, logs or backups', 'applies only when a mobile signal is discovered'),
  C('MOB-NETWORK', SUP, 'Insecure mobile network communication', ['CWE-295', 'CWE-319'], [], { masvs: ['MASVS-NETWORK'] }, ['mobile'], ['sast', 'config'], 'cleartext traffic allowed, trust-all TLS, no pinning for sensitive APIs', 'applies only when a mobile signal is discovered'),
];

export const REGISTRY = Object.freeze(CHECKS.map((c) => Object.freeze(c)));
export const DOMAINS = Object.freeze([INJ, ACC, SES, API, DAT, SUP, AI]);

export function checkById(id) { return REGISTRY.find((c) => c.id === id) ?? null; }

/**
 * Build a project-specific coverage plan.
 * discovery.signals: Set|array of signal names; availableCaps: Set of capability kinds providers can run now.
 * runtimeAuthorized: bool. -> [{id, title, domain, status:'planned'|'not-applicable'|'not-tested'|'blocked', by[], reason}]
 */
export function planCoverage({ signals = [], availableCaps = new Set(), runtimeAuthorized = false, aiReview = true, asvsLevel = ASVS_LEVEL_DEFAULT } = {}) {
  if (!Number.isFinite(asvsLevel)) asvsLevel = ASVS_LEVEL_DEFAULT;
  const sig = new Set(signals);
  sig.add('always');
  const caps = new Set(availableCaps);
  if (aiReview) caps.add('ai-review');
  if (runtimeAuthorized) caps.add('runtime');
  return REGISTRY.map((c) => {
    const base = { id: c.id, title: c.title, domain: c.domain };
    if (c.level > asvsLevel) return { ...base, status: 'not-applicable', by: [], reason: `not-applicable (level): ASVS L${c.level} needs profile high-assurance` };
    if (!c.applies.some((a) => sig.has(a))) return { ...base, status: 'not-applicable', by: [], reason: `no ${c.applies.join('/')} signal discovered` };
    const by = c.capabilities.filter((k) => caps.has(k));
    const missing = c.capabilities.filter((k) => !caps.has(k));
    if (by.length === 0) {
      const onlyRuntime = c.capabilities.every((k) => k === 'runtime' || k === 'config');
      return { ...base, status: onlyRuntime && !runtimeAuthorized ? 'blocked' : 'not-tested', by, reason: `needs ${missing.join('/')}${missing.includes('runtime') ? ' (authorized target)' : ' provider'}` };
    }
    return { ...base, status: 'planned', by, reason: missing.length ? `partial: ${missing.join('/')} unavailable` : '' };
  });
}
