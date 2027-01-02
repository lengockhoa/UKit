# Code Mode guidance for lanes, reviews and Sol Review

Applies **only when** the `ukit-codemode` MCP server is registered and its `run` tool is listed in your tools. Not listed: ignore this file and use the ordinary Read/Grep/Glob tools; nothing here changes how work is routed, who owns it, or which tier does it.

## When to use it

The threshold, the sandbox tools and the fallback rule are in `principle-guard-the-context-window` (section "Code Mode"); this file adds only what lanes, reviews and Sol Review need on top. A `fallback`, `denied` or `error` status means: continue with the ordinary tools (the result says what already completed).

## Per lane

| Lane | Good fits | Keep on ordinary tools |
|---|---|---|
| Analysis | repository inventory, import/usage counts, structured-config inspection, log aggregation | reading the few files you must understand |
| Implementation | batch lookups before editing (which files use X, what each exports) | every edit and write |
| Testing | aggregating many test outputs or reports, filtering large failure output, test metadata | running tests (ordinary shell / `test-batches.mjs`) |
| Review and Sol Review | gathering evidence in batch, repeated evidence extraction, deterministic comparison of two trees or outputs, test-result analysis | the verdict: reviewers judge independently from the evidence |

## Rules that never change

- Programs only read. The review scope, acceptance criteria, lane order, priorities, agent allocation and escalation are decided exactly as without Code Mode.
- **Provenance:** return `path:line` (or the file path and a count) with every finding, so a reviewer can open the source. A reduced number without a pointer is not evidence.
- **Raw evidence stays reachable:** a failure, error line or diff that matters is returned in full (or with the raw file and line) and is never replaced by a count. Raw test output and UVE run artifacts stay where they are written; Code Mode only reads them.
- A reviewer or Sol may always ask for the raw files; never withhold them because a summary exists.

## Example programs

Each body is an async function body; `return` one small JSON value. `tools.parallel` runs up to 16 calls at once.

### 1. Repository inventory (analysis)

```js
const g = await tools.glob({ pattern: 'src/**/*.js', maxEntries: 2000 });
const rows = await Promise.all(tools.parallel(g.paths.slice(0, 16).map((p) => ({ tool: 'stat', args: { path: p } }))));
const by = {};
g.paths.forEach((p) => { const d = p.split('/').slice(0, 2).join('/'); by[d] = (by[d] || 0) + 1; });
return { files: g.paths.length, perDir: Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 10), firstBytes: rows.map((r) => r.size) };
```

### 2. Structured-data filtering (analysis)

```js
const g = await tools.glob({ pattern: 'data/*.json', maxEntries: 500 });
const out = await Promise.all(tools.parallel(g.paths.slice(0, 16).map((p) => ({ tool: 'read', args: { path: p } }))));
const failed = [];
out.forEach((r, i) => { for (const rec of JSON.parse(r.text)) if (rec.status === 'failed') failed.push([g.paths[i], rec.id]); });
return { files: g.paths.length, failed: failed.length, sample: failed.slice(0, 10) };
```

### 3. Test-output aggregation, raw failures kept (testing, UVE)

```js
const g = await tools.glob({ pattern: '.ukit/storage/test-batches/runs/*/batch-*/output.log', maxEntries: 500 });
const out = await Promise.all(tools.parallel(g.paths.slice(0, 16).map((p) => ({ tool: 'read', args: { path: p } }))));
let pass = 0; const failures = []; // adapt the PASS/FAIL line patterns to the runner's own output format
out.forEach((r, i) => r.text.split('\n').forEach((l, n) => { if (l.startsWith('PASS ')) pass += 1; else if (l.startsWith('FAIL ')) failures.push({ line: l, evidence: g.paths[i] + ':' + (n + 1) }); }));
return { pass, fail: failures.length, failures };
```

### 4. Sol Review evidence gathering (review)

```js
const files = ['src/a.js', 'src/b.js', 'src/c.js'];
const hits = await Promise.all(tools.parallel(files.map((p) => ({ tool: 'grep', args: { pattern: 'TODO', path: p, maxMatches: 20 } }))));
return files.map((p, i) => ({ path: p, todo: hits[i].matches.map((m) => p + ':' + m.line) }));
```

### 5. Deterministic comparison (review)

```js
const a = (await tools.glob({ pattern: 'before/*.txt', maxEntries: 500 })).paths.sort();
const pairs = a.flatMap((p) => [{ tool: 'read', args: { path: p } }, { tool: 'read', args: { path: p.replace('before/', 'after/') } }]);
const r = await Promise.all(tools.parallel(pairs.slice(0, 16)));
const changed = [];
for (let i = 0; i + 1 < r.length; i += 2) if (r[i].text !== r[i + 1].text) changed.push(a[i / 2]);
return { compared: r.length / 2, changed };
```
