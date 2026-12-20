# Web-scanner findings (Burp / ZAP) → root cause → code fix

Use when a project receives a DAST report (Burp Scanner HTML/XML, ZAP) or before a pentest. Import it first:
`node .claude/ukit/security/security.mjs import <report.html|.xml|.json>` — Burp HTML reports are recognised
(`burp-html`), every issue instance becomes a `suspected` finding mapped to the UKit check below. A report is
evidence about the deployed site; fix the **source** so the next scan is clean, then re-verify against the
authorized target (`--target`, `references/runtime-testing.md`).

| Scanner issue | Usual root cause in code | Fix | Caught at source by |
|---|---|---|---|
| CORS: arbitrary origin trusted (often with `Access-Control-Allow-Credentials: true`) | FastAPI/Starlette `CORSMiddleware(allow_origins=["*"], allow_credentials=True)`, `allow_origin_regex=".*"`; Flask-CORS `supports_credentials=True` without `origins`; Express `cors({origin: true})`; code/nginx echoing `Origin` (`$http_origin`) | Explicit allowlist of exact `https://` origins from config; never reflect; credentials only with the allowlist; `Vary: Origin` | `cors-wildcard-credentials`, `cors-reflect-origin`, `cors-flask-credentials`, `proxy-cors-reflect`; probe `cors-reflect` |
| CORS: unencrypted origin / all subdomains / `null` trusted | `http://` entry in the allowlist; suffix match `endsWith('.example.com')` or regex `.*\.example\.com`; `null` allowed for file:// or sandboxed iframes | `https://` only; exact host list (no suffix/regex); never allow `null` | `cors-unencrypted-origin`; probe `cors-unencrypted-origin`, `cors-subdomain-trusted`, `cors-null-origin` |
| CORS (information) | Policy present at all | Informational; confirm the allowlist is intended | — |
| SQL injection | Python f-string / `%` / `.format()` SQL, `text(f"…")`, JS template/concat, Java `"…'" + v`, MyBatis `${}` | Bind parameters (`$1`/`%s` as **driver** params, `:name`, `#{}`); identifiers from an allowlist only | `sql-concat`, `sql-string-build`, `sql-fstring-block`, `mybatis-dollar` |
| Cross-site request forgery | Cookie-authenticated state change (e.g. password reset) without CSRF token / SameSite; `csrf().disable()`, `@csrf_exempt` | Bearer token in `Authorization` header (no cookie auth) **or** CSRF token + `SameSite=Lax/Strict` + Origin check on unsafe methods | `csrf-disabled`, `cookie-samesite-none` |
| Cross-site scripting (reflected) / Input returned in response | Parameter echoed into HTML/JSON error without encoding or with `text/html` content type | Context-aware encoding; JSON APIs return `application/json` + `nosniff`; validate input shape | `xss-innerhtml`, `dom-source-to-sink`; runtime test |
| DOM data manipulation / DOM-based XSS | `location.*`, `document.referrer`, `window.name`, `route.query` flowing into `innerHTML`, `eval`, `location =` | Treat URL values as untrusted: allowlist redirect targets (same-origin paths), `textContent`, no `eval` | `dom-source-to-sink`, `dom-open-redirect` |
| HTML5 storage manipulation | `localStorage.setItem(key, location.href)` (e.g. "redirect after login") | Store only a validated same-origin path; validate again when reading | `dom-storage-manipulation` |
| Cross-domain script include | `<script src="https://cdn…">` / CDN stylesheet without `integrity` | Self-host via the bundler, or add `integrity="sha384-…" crossorigin="anonymous"`; dynamic SDKs (maps, chat widgets) → CSP allowlist + owner acceptance | `script-no-sri` |
| Vulnerable JavaScript dependency | Old library version bundled (e.g. axios with CVEs) | Upgrade within the same major (class B); rebuild and redeploy the bundle | dependency providers (`osv-scanner`, `npm audit`, …) |
| Strict transport security not enforced | No `Strict-Transport-Security` on HTTPS responses | `Strict-Transport-Security: max-age=31536000; includeSubDomains` at the edge/proxy or app middleware | `proxy-no-hsts`; probe `hsts-missing` |
| Private IP addresses disclosed | Internal URLs (`http://10.x`, `172.16-31.x`, `192.168.x`) hard-coded in front-end code or `VITE_*`/`VUE_APP_*` env | Relative URLs or public hostnames from build-time config | `private-ip-client` |
| Source code disclosure / source maps | Production build publishes `*.js.map` (Vue CLI default `productionSourceMap: true`, `build.sourcemap: true`) | `productionSourceMap: false` / `sourcemap: false` (or upload maps to error tracking only) | `sourcemap-prod`, `vue-cli-default-sourcemap`; probe `sourcemap-exposed` |
| Cacheable HTTPS response | Authenticated pages without `Cache-Control: no-store` | `no-store` on authenticated/sensitive responses | runtime test |

## Known false positives (record as FALSE_POSITIVE_WITH_EVIDENCE, do not "fix")

- **Credit card numbers disclosed** in icon-font / vendor bundles (font-awesome glyph tables, numeric arrays) — not card data.
- **Source code disclosure (PHP)** in `pdfmake`/`vfs_fonts` bundles — embedded font/base64 text, not server code. A real `.map` exposure is a different issue (see above).
- **Backup file** for `*.js.gz` / `*.css.gz` — pre-compressed static assets served by the CDN/web server, not backups. Real dumps (`*.sql`, `*.bak`) are caught by `committed-backup`.
- **TLS certificate** (information) — certificate details only.
- **Email addresses disclosed** in vendor licence headers — informational; only act on personal/internal addresses.

## Order of work for a report

1. Import; group by UKit check; drop known false positives with evidence.
2. High first: SQL injection → CORS with credentials → CSRF → DOM/reflected XSS → the rest.
3. Apply each finding's `remediation` recipe (`fix` mode prints it; imported issues get the recipe of their UKit check). Fix at the shared boundary (CORS middleware, DB helper, HTTP client config, build config) — one change clears many URLs.
4. Rescan the source (`scan`), add a regression test, then re-probe the authorized target. Imported findings stay `suspected` until the runtime check confirms they are gone.
