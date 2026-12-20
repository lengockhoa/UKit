// fixes.mjs — concrete source-level fix recipe per rule (ruleId first, then UKit check id as fallback, used for
// imported Burp/ZAP findings). Attached to findings as `remediation`; shown as "Fix:" in the report and `fix` mode.
// Recipes are guidance for an approved batch, never applied automatically. Keep each under ~450 chars.

const CORS = 'Replace with an explicit allowlist of exact https:// origins read from config (FastAPI CORSMiddleware(allow_origins=settings.CORS_ORIGINS); Express cors({origin: ALLOWED}); Spring allowedOrigins(...)); never "*", regex/suffix match or echoing Origin when credentials are allowed; add Vary: Origin.';
const SQL = 'Bind values as driver parameters instead of building the SQL string: psycopg cur.execute("... WHERE email = %s", (email,)); SQLAlchemy text("... WHERE email = :email") with {"email": email}; node-postgres query("... $1", [v]); JDBC PreparedStatement; MyBatis #{}. LIKE: bind "%" + s + "%" as the value. Table/column names only from a fixed allowlist.';
const REDIRECT = 'Accept only same-origin relative paths: allow a value starting with a single "/" (not "//" or "/\\"), parse it with new URL(v, location.origin), require url.origin === location.origin and navigate to that checked absolute url.href (never the raw input or a re-joined pathname: /.//evil.com normalizes to //evil.com); otherwise fall back to "/". Validate when storing and again when reading.';
const SOURCEMAP = 'Disable production source maps: Vue CLI productionSourceMap: false; Vite build.sourcemap: false (or "hidden" and upload maps only to error tracking); webpack devtool: false in production. Delete *.map from the deployed bundle and redeploy.';
const XSS = 'Write untrusted values with textContent / framework binding ({{ }} in Vue, JSX text) instead of innerHTML / v-html / dangerouslySetInnerHTML; if HTML is required, sanitize with DOMPurify. JSON APIs return application/json with X-Content-Type-Options: nosniff.';
const CSRF = 'For cookie-authenticated state changes add a CSRF token (Spring CsrfTokenRepository, Django/Flask-WTF csrf, csurf-style double submit) plus SameSite=Lax/Strict cookies and an Origin/Referer check on POST/PUT/PATCH/DELETE — or move auth to a Bearer token in the Authorization header. Never csrf().disable() / @csrf_exempt on cookie sessions.';
const HSTS = 'Once the host works fully over HTTPS, send Strict-Transport-Security: max-age=31536000 on HTTPS responses — nginx: add_header Strict-Transport-Security "max-age=31536000" always; in the HTTPS server block (or app middleware); redirect http to https. Add includeSubDomains only after every subdomain serves HTTPS; preload is an owner decision.';
const SRI = 'Self-host the library through the bundler (npm package import) or add integrity="sha384-<hash>" crossorigin="anonymous" pinned to an exact version URL. Download to a temp file: curl -fsSL -o /tmp/sri-check.js URL (stop if this fails). Confirm it is the version you reviewed, then hash that file: openssl dgst -sha384 -binary /tmp/sri-check.js | openssl base64 -A. Dynamic SDKs that cannot be pinned: restrict with a CSP script-src allowlist and record owner acceptance.';
const COOKIE = 'Set the session/auth cookie with Secure; HttpOnly; SameSite=Lax (Strict for admin), in the framework session config (e.g. FastAPI response.set_cookie(..., secure=True, httponly=True, samesite="lax"); Express cookie options; Spring server.servlet.session.cookie.*).';

export const RULE_FIXES = Object.freeze({
  'cors-wildcard-credentials': CORS,
  'cors-reflect-origin': CORS,
  'cors-flask-credentials': 'Flask-CORS: CORS(app, origins=[...exact https origins from config...], supports_credentials=True) — never supports_credentials with the default "*" origins.',
  'cors-unencrypted-origin': 'Remove http:// origins from the CORS allowlist; list only exact https:// origins (no subdomain suffix/regex match, never "null").',
  'proxy-cors-reflect': 'nginx: do not add_header Access-Control-Allow-Origin $http_origin. Map allowed origins explicitly in the http {} block: map $http_origin $cors_ok { default ""; "https://app.example.com" $http_origin; } then add_header Access-Control-Allow-Origin $cors_ok always; add_header Vary Origin always;.',
  'cors-reflect': CORS, 'cors-wildcard-creds': CORS,
  'sql-concat': SQL, 'sql-string-build': SQL, 'sql-fstring-block': SQL,
  'mybatis-dollar': 'MyBatis: replace ${value} with #{value} (bound parameter). For dynamic ORDER BY / column names keep ${} only after mapping the input through a fixed allowlist in Java code.',
  'csrf-disabled': CSRF,
  'cookie-samesite-none': 'Use SameSite=Lax (or Strict); SameSite=None only for a deliberate cross-site embed, then always with Secure and a CSRF token.',
  'cookie-insecure': COOKIE, 'cookie-flags': COOKIE,
  'dom-open-redirect': REDIRECT, 'open-redirect': 'Server side: accept only a relative path starting with a single "/" (not "//" or "/\\"), resolve it against the configured public base URL, require the resolved origin to equal that base origin and redirect to the resolved absolute URL; or map a key to a fixed allowlist of destinations. Reject absolute and protocol-relative input; fall back to "/".',
  'dom-storage-manipulation': `Never store location.href / query values raw (e.g. a post-login redirect). ${REDIRECT}`,
  'dom-source-to-sink': `URL-derived values (location.*, document.referrer, route.query) are untrusted. ${XSS}`,
  'xss-innerhtml': XSS,
  'browser-storage-token': 'Keep auth tokens out of localStorage/sessionStorage: use an HttpOnly; Secure; SameSite cookie set by the server (plus CSRF protection), or keep the token in memory and refresh it via an HttpOnly refresh cookie.',
  'script-no-sri': SRI,
  'sourcemap-prod': SOURCEMAP, 'vue-cli-default-sourcemap': SOURCEMAP, 'sourcemap-exposed': SOURCEMAP,
  'private-ip-client': 'Only where the address reaches the browser (front-end bundle, client env), remove it: call the API through a relative path ("/api", proxied by nginx/dev-server) or a public hostname injected at build time (VITE_API_BASE / VUE_APP_API_BASE set per environment, not committed with a private IP).',
  'proxy-no-hsts': HSTS, 'hsts-missing': HSTS,
  'csp-missing': 'Add a Content-Security-Policy at the proxy or app: start with default-src \'self\'; script-src \'self\' <allowed CDNs>; object-src \'none\'; frame-ancestors \'self\'; base-uri \'self\' — roll out with Content-Security-Policy-Report-Only first.',
  'csp-unsafe': 'Remove \'unsafe-inline\' / \'unsafe-eval\' / * from script-src: move inline scripts to files or use nonces/hashes; replace eval-based code.',
  clickjacking: 'Send Content-Security-Policy: frame-ancestors \'self\' (and X-Frame-Options: SAMEORIGIN for old browsers) at the proxy or app.',
  'nosniff-missing': 'Send X-Content-Type-Options: nosniff on every response (proxy add_header ... always; or app middleware).',
  'version-disclosure': 'Hide version banners: nginx server_tokens off; remove X-Powered-By (Express app.disable("x-powered-by"), PHP expose_php=Off).',
  'nginx-server-tokens': 'nginx: server_tokens off; in the http block.',
  'verbose-errors': 'Return a generic error body in production (debug=False / NODE_ENV=production / server.error.include-stacktrace=never); log the stack server-side only.',
  'committed-backup': 'Delete the backup/dump from the repository and the web root, add the pattern to .gitignore, and rotate any credentials or personal data it contained (purging history is an owner step).',
});

export const CHECK_FIXES = Object.freeze({
  'SES-CORS': CORS,
  'INJ-SQL': SQL,
  'SES-CSRF': CSRF,
  'SES-OPEN-REDIRECT': REDIRECT,
  'SES-BROWSER-STORAGE': `Store only validated same-origin paths, never raw URL values or auth tokens. ${REDIRECT}`,
  'INJ-XSS': XSS,
  'SUP-INTEGRITY': SRI,
  'SUP-TLS': 'Certificate issues: serve a certificate from a trusted CA covering the hostname (auto-renew, e.g. certbot/ACME), TLS 1.2+ only, http redirects to https. Missing HSTS: once HTTPS works everywhere send Strict-Transport-Security: max-age=31536000 (nginx add_header ... always; in the HTTPS server block); includeSubDomains only after every subdomain serves HTTPS; preload is an owner decision.',
  'SES-COOKIE': COOKIE,
  'SES-CLICKJACK': RULE_FIXES.clickjacking,
  'SES-CSP': RULE_FIXES['csp-missing'],
  'SES-CLIENT-EXPOSURE': 'Remove internal details from what the browser receives: no production source maps (Vue productionSourceMap: false / Vite build.sourcemap: false), no private IPs or internal hostnames in front-end code or VITE_*/VUE_APP_* values, Cache-Control: no-store on authenticated responses. Email/card-number "disclosure" in vendor bundles or icon fonts is usually a false positive: record it with evidence instead of editing.',
});

/** fixFor(ruleId, checkId) -> recipe string or '' */
export function fixFor(ruleId, checkId) {
  return (ruleId && Object.hasOwn(RULE_FIXES, ruleId) ? RULE_FIXES[ruleId] : '') || (checkId && Object.hasOwn(CHECK_FIXES, checkId) ? CHECK_FIXES[checkId] : '');
}
