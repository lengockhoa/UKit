# Research — Vietnamese prompts, startup latency, and index-first behavior

Date: 2026-04-22

## Core finding

The current evidence suggests the main problem is **not raw index speed**. The stronger suspects are:
1. **Claude/OpenCode ingesting too much startup/runtime context before acting**
2. **Too much reasoning/tool-policy overhead on simple tasks**
3. **Vietnamese prompts matching code symbols/path names less effectively than English in UKit’s current query pipeline**

## Official evidence

### Claude Code startup context is real and cumulative
Anthropic’s Claude Code docs state that:
- `CLAUDE.md` files are read at session start and consume context tokens.
- Project-root `CLAUDE.md` content is loaded in full.
- Shorter, more concise instruction files work better; target under 200 lines.
- `/context` shows what is occupying the context window.

Sources:
- https://code.claude.com/docs/en/memory
- https://code.claude.com/docs/en/context-window
- https://code.claude.com/docs/en/debug-your-config
- https://code.claude.com/docs/en/features-overview

### More thinking can directly increase latency
Anthropic’s prompting docs say Claude may think extensively, which can inflate thinking tokens and slow responses. They recommend lower `effort` for latency-sensitive workloads and more targeted prompting to avoid overthinking.

Source:
- https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices

### English is usually cheaper in tokens than non-English
OpenAI’s token docs state that tokenization varies by language and that non-English text often has a higher token-to-character ratio.

Source:
- https://help.openai.com/en/articles/4936856-what-are-tokens-and-how-to-count-them

### But reducing prompt tokens alone often gives only modest latency gains
OpenAI’s latency guide says cutting input tokens is usually not the biggest factor; reducing 50% of prompt size may only improve latency by about 1–5% unless contexts are truly large.

Source:
- https://platform.openai.com/docs/guides/latency-optimization

### Claude is multilingual, but English remains the baseline
Anthropic’s multilingual docs show strong relative multilingual performance compared with English, but English remains the baseline (100%). The benchmark table does not currently list Vietnamese.

Source:
- https://platform.claude.com/docs/en/build-with-claude/multilingual-support

## Local UKit evidence

### 1) The index engine itself is fast on this repo
Measured locally on the UKit repo:
- `node scripts/index/refresh-index.mjs --force` ≈ 0.07s
- `node scripts/index/query-index.mjs "route cache"` ≈ 0.06–0.07s
- `node templates/.claude/ukit/index/route-task.mjs ...` ≈ 0.05s
- `node templates/.claude/ukit/index/resolve-context.mjs ...` ≈ 0.06s

This weakens the hypothesis that raw index execution is the main bottleneck.

### 2) Claude/OpenCode-style instruction surfaces are non-trivial in size
Current repo files:
- `AGENTS.md` ≈ 115 lines / 6461 bytes
- `CLAUDE.md` ≈ 92 lines / 4881 bytes
- template versions are similar

This is not enormous, but still meaningful if loaded at startup or imported into startup context.

### 3) UKit’s current query tokenizer is ASCII-centric
`src/index/queryIndex.js` tokenizes queries with:

```js
.split(/[^a-z0-9_./-]+/)
```

and the installed mirror uses the same pattern.

That means Vietnamese text with diacritics is not normalized in a Unicode-aware way before matching against code paths and symbols, which are usually English. This likely hurts retrieval quality for Vietnamese prompts.

### 4) UKit currently has only limited Vietnamese routing support
There are some Vietnamese stopwords and a few Vietnamese route signals (for example `kiểm tra` / `soát`), but there is no full prompt-normalization step that converts Vietnamese intent into a compact English retrieval query before `queryCodeIndex(...)`.

## Practical conclusion

For your observed problem (Antigravity responds immediately, Claude/OpenCode spend 15–20s reading before analysis), the most likely explanation is:

- **English vs Vietnamese is a secondary factor**
- **The larger factor is that Claude/OpenCode are not entering the fastest retrieval lane early enough**
- **Vietnamese likely makes UKit retrieval worse on top of that, because the code/index world is English-heavy while the query tokenizer is ASCII-centric and non-translating**

## Best next-step ideas

### A. Keep Vietnamese UX, add an internal English retrieval layer
Recommended direction:
- User writes in Vietnamese
- UKit creates a short internal English `normalizedIntent` for route/query/verification
- Final answer remains Vietnamese

Example:
- user prompt: `Sửa lỗi cache route của helper này, đọc ít thôi` 
- internal retrieval intent: `fix route cache helper minimal context`

This should help both:
- symbol/path matching
- route/skill selection

### B. Run dual retrieval
For each simple coding prompt:
1. search using original Vietnamese
2. search using normalized English intent
3. merge + rerank

This is safer than forcing all Vietnamese into one translated query.

### C. Make tokenization Unicode-aware
Potential future direction for UKit query tokenization:
- move from ASCII-only splitting to Unicode-aware letter/number handling
- optionally fold Vietnamese diacritics for search keys

### D. Make simple-task fast path more aggressive
For trivial/simple tasks:
- route once
- resolve context once
- open 2–5 files max
- avoid broad doc/skill/manual reading before first action

### E. Reduce Claude-side overthinking on simple work
Current Claude template settings include:
- `alwaysThinkingEnabled: true`
- `effortLevel: high`

That is quality-oriented, but likely not ideal for latency-sensitive simple edits.

## What to verify next

1. In a real slow Claude Code session, run `/context` and inspect what dominates startup context.
2. Compare one Vietnamese prompt vs one equivalent short English prompt against the same UKit `route-task` / `resolve-context` flow.
3. Check whether the first 3 opened files differ by language.
4. Decide whether v1.1.3 should prioritize:
   - bilingual retrieval normalization
   - faster simple-task orchestration
   - leaner instruction surface
   - or all three in sequence

## Bottom line

Yes, **English can be somewhat cheaper/faster** and can improve retrieval because code symbols are usually English.

But for your current complaint, the stronger diagnosis is:

> UKit needs a better **Vietnamese-friendly fast retrieval path**, not just “tell users to use English.”

