# Remediation patterns

Apply inside an approved, started batch, on allowlisted files only. Smallest change; keep public signatures and behavior. Scanner-report (Burp/ZAP) issue names → causes: `web-scanner-findings.md`. Every finding already carries its rule-specific recipe in `remediation` (from `.claude/ukit/security/fixes.mjs`); this table is the general fallback.

| Issue | Fix pattern |
|---|---|
| Hardcoded secret | Read from env/secret store; remove from source; tell owner to rotate and purge history (not done by UKit) |
| SQL injection | Parameterized query / ORM binding; never string concat |
| Command injection | argv array spawn, no shell; allowlist arguments |
| eval / Function | Replace with JSON.parse, lookup table, or explicit parser |
| Path traversal | `path.resolve` then verify prefix of the allowed root; reject `..` and symlink escapes |
| XSS | Context-aware encoding; framework escaping; avoid raw HTML sinks |
| SSRF | Allowlist hosts, block private/link-local ranges, no redirect following to unlisted hosts |
| Weak crypto / random | Standard library primitive (argon2/bcrypt/scrypt, `crypto.randomBytes`, AES-GCM) |
| Missing authz | Add check at the shared boundary (middleware/policy), not per call site |
| Vulnerable dependency (class B) | Smallest fixed version; minor/patch only; a major upgrade needs explicit owner approval with behavior notes |
| Missing lockfile | Class B: owner generates the lockfile with their package manager |
| CORS reflects origin / `*` with credentials | Exact `https://` allowlist from config at the CORS middleware or proxy; credentials only with the allowlist; never echo `Origin`/`$http_origin` |
| CSRF on cookie-auth endpoint | Bearer header auth, or CSRF token + `SameSite=Lax/Strict` + Origin check; never `csrf().disable()`/`@csrf_exempt` on cookie sessions |
| DOM source → sink / storage / redirect | Validate URL values to same-origin paths before storing or navigating; `textContent` instead of HTML sinks |
| Third-party script without SRI | Self-host via the bundler, or `integrity` + `crossorigin="anonymous"` |
| Production source maps | `productionSourceMap: false` / `build.sourcemap: false` (class B: build config) |
| Missing HSTS | `Strict-Transport-Security` at the proxy/edge or app middleware |

## Never
- Add `nosec`, `eslint-disable`, ignore-file entries, or rule disables.
- Delete or weaken tests; edit existing test files (new regression tests only, listed in the batch).
- Touch lockfiles/manifests unless a declared dependency operation covers them.
- Edit protected core or business logic: write a class C task (requirements, invariants, compatibility, verification) for the owner instead.

## Verification
Add a security regression test that fails before the fix, run characterization tests, then `batch validate` and `batch complete --test "<argv>"`.
