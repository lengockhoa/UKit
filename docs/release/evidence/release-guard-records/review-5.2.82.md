Review of @ngockhoale/ukit 5.2.82, candidate HEAD 4c10580b, base a066712e.

- **Fingerprint:** I recomputed it with `candidateFingerprint` from `scripts/release/candidate-state.mjs`. It gives ecd8c687274a404e07fb8b4e9ca6fbca2853a1a01234d6b9982087e4f1495a40, which matches the value you gave. `git status --short` shows a clean worktree and HEAD is 4c10580b3f05ac78f6e013238e9fa214be534162.
- **Release coherence:**
  - `package.json` is 5.2.82, `prebuilds/manifest.json` is 5.2.82, and the top `CHANGELOG.md` heading is `## 5.2.82 - 2026-12-20`.
  - `npm pack --dry-run --json` reports version 5.2.82 and 934 files. None of them are under `tests/`, `docs/` or `SecurityScanReference`. `fixes.mjs` is packed.
  - `git ls-files docs/SecurityScanReference | wc -l` prints 0, so that folder is not tracked.
  - I did not open that folder.
- **Tests:** `npx vitest run tests/security tests/integration/packageArtifact.test.js` passes, with 35 test files and 605 tests. That includes `fixRecipes`, `fixRecipesCli` and the new web-scanner rule and guard tests.
- **Fix recipes are safe advice:**
  - **Redirects:** both redirect recipes accept only a single leading `/` and reject `//` and `/\`. The client one parses with `new URL(v, location.origin)`, requires the same origin and navigates to the checked `href`. The server one resolves against the configured public base and requires the same origin. The `/.//evil.com` normalization case is called out.
  - **SRI:** the recipe downloads the file with `curl -fsSL` and stops if that fails. It tells the user to confirm the version and hash that downloaded file, not a re-fetch. Where a library cannot be pinned, it advises a CSP allowlist plus recorded owner acceptance.
  - **Other recipes:** CORS, SQL, cookie, HSTS and CSP guidance is conservative. It rules out `*` and Origin echo with credentials. It says to bind values as parameters. It leaves `preload` and `includeSubDomains` to the owner.
  - **Lookups:** `fixFor` uses `Object.hasOwn`, so a crafted rule id cannot reach `Object.prototype`.
- **Untrusted scanner text:**
  - **Unmapped imports:** for imports, `normalize` prefers the UKit recipe. `ukitFix` in `security.mjs` returns null for an imported finding with no recipe. `fix` mode then prints the "scanner text is untrusted" notice, and `proposeBatches` does not carry the text into `fixes` or `suggestedFix`.
  - **One-line rows:** the summary rows go through `oneLine`, which strips `\r`, `\n`, U+2028 and U+2029. The recipe line is whitespace-collapsed and cut to 300 characters, so a multi-line scanner field cannot forge a "fix:" line.
  - **Approval binding:** `batchHash` excludes the advisory `fixes` field, so changing it cannot alter or bypass an approved hash. The approved file lists and `depOps` stay in the hash.
- **Importer:** the Burp HTML parser caps heading label length, the number of headings (50,000) and the body slice (256 KiB). It strips tags and decodes entities, and it never renders or runs report HTML. Truncation produces a warning.
- **Multi-engine:** the changes are plain Node ESM under `template_project/.claude/ukit/security`, plus docs and skill text. There are no engine-specific hooks or APIs, so Claude Code, Codex and omp are unaffected.
- **Archive rotation:** the CHANGELOG and WORKLOG rotation moves content into `docs/archive/` without loss, with no private data.

Minor, non-blocking: `normalize` still stores raw scanner text in `remediation` for an imported finding with no recipe. That text is shown only in the owner-facing markdown report row (`Fix:`). The `fix` summary and the batch paths are gated, and the report row carries no fix instruction, so this is not a blocker. A later release could make the report row consistent with `ukitFix`.

Required findings: none

Final verdict: APPROVED