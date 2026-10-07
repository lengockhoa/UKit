# C97 - live-repo docContracts 5000ms timeout: root-cause investigation

**Lane:** investigation only (no product edits, no timeout inflation, no worktree removal)
**Canonical main:** fe03cbf6 - 17 shipped twins cmp-identical at investigation time
**Trigger:** /tmp/c97-preclose-contracts.log - `yarn test w6Evidence docContracts adapterSync` => 5 live-repo docContracts tests timed out at 5000ms, other 33 passed, file total 25058ms.

## Verdict

**Environmental/infrastructure-induced, NOT a product-logic regression, NOT an original-baseline defect.**

The 5 failing tests all call `runDocContractChecks({ rootDir: <live repo> })`. That function is O(repo tree size), and the live canonical checkout's `.claude/` subtree has been inflated by **16 preserved agent worktrees + a self-referential `node_modules/node_modules` symlink cycle**. The unpruned walk in `src/core/docContracts.js` follows symlinks and therefore traverses the whole amplified graph. The code is unchanged in behaviour; the environment it walks grew past the 5000ms budget.

Same code passed on the live repo earlier tonight (see Timing evidence) - this is a load/shape regression of the *host tree*, not a logic change.

## Exact root cause (mechanism)

1. `manifests/documentation.yaml` has registry entry `mirror-claude-dir` with `path: .claude/` (dir entry).
2. `collectScannableDocs(rootDir, registry)` (src/core/docContracts.js:454) adds every registry dir entry to its walk roots - so it walks `.claude/`.
3. That walk calls `walkFiles(rootDir, dirRel, filter, pruneDir)` with **no `pruneDir`** (line 473), and `walkFiles` descends with `fs.stat()` (line 109) - **stat follows symlinks**.
4. `.claude/worktrees/<agent>/` holds 16 preserved exploration checkouts. 7 of them have `node_modules -> <main>/node_modules` symlinks.
5. The main repo's own `node_modules/node_modules` is a **symlink pointing back to `node_modules`**, forming an unbounded cycle (`node_modules/node_modules/node_modules/...`).
6. Result: `collectScannableDocs` traverses **253,951 files across 41,673 directories, max depth 39** (it yields only 174 real .md docs). Each of the 7 symlinked worktrees drags in ~31,024 files through the node_modules cycle; the remaining 9 worktrees contribute their own full repo tree (~470-700 files each).
7. `collectScannableDocs` is invoked **twice** per run - `checkDeadDocs` (line 533) and `checkArchiveSuggestions` (line 555) - so the amplified walk happens twice per `runDocContractChecks` call.

Note the dead-docs/collect path *does* apply `deadDocExcluded` (line 441), but that is a **post-walk basename filter** - it runs after the filesystem has already been walked. It cannot prevent the traversal.

Note the C97-003 FR-004 fix added `pruneDir = isIsolatedCheckoutSubtree` **only** to `checkRenderVars`'s derived-dir walk. `collectScannableDocs` was never given the same prune. C97-003's own evidence (benchmark/C97-003-evidence.json, rootCause field) asserts "Every other walk consumer (links, stale-version, dead-docs) was already dot-dir-excluded or template-only" - **that assertion is false for dead-docs/collectScannableDocs**, which is exactly the gap that surfaced now that worktree count grew.

## Evidence (measured, bounded)

```
# runDocContractChecks({rootDir: live canonical repo}) - MAIN src/core/docContracts.js (fe03cbf6), run from own isolated worktree
ORIGINAL:  14865 ms  (summary errors=0 passed=9)
           15655 ms  (repeat)

# cost localisation
collectScannableDocs(live)          : 174 files yielded, 8692 ms   <-- single call already > 5000ms
computeInboundLinkIndex(174 files)  : 34 ms

# faithful symlink-following walk of .claude/ on the live canonical repo
walk .claude [REAL semantics]: 253952 files, 41673 dirs, maxDepth 39 in 6891 ms
top file-yielding prefixes: .claude/worktrees/<7 symlinked agents>/node_modules ~31,024 files each

# worktree / cycle inventory
.claude/worktrees/ count                              : 16
worktrees with node_modules -> <main>/node_modules    : 7
node_modules/node_modules -> <main>/node_modules      : yes (self-referential cycle)
```

## Timing evidence (same code, earlier tonight, live repo)

- benchmark/C97-module1-wave-reverify.log: docContracts 30 tests 4181ms; live-repo cases ~699-944ms each (PASS).
- benchmark/C97-003-review1-verify.log: docContracts 30 tests 4090ms / 3874ms; live-repo cases ~686-883ms each (PASS).
- benchmark/C97-module1-wave-test.log (earlier, thinner tree): live-repo cases ~1000-3256ms - already near the ceiling.
- Now: same live-repo cases time out at 5000ms. Monotonic degradation with worktree accumulation.

## Proposed narrow fix (measured, minimal, no timeout inflation)

Two coordinated changes in `src/core/docContracts.js`:

1. **Break symlink cycles in `walkFiles`** - realpath-dedup every directory before descent (and/or skip `node_modules` by basename, since it is never in doc scope). This alone removes the cycle blow-up.
2. **Give `collectScannableDocs` the same isolated-checkout prune `checkRenderVars` already has** - pass `isIsolatedCheckoutSubtree` as `pruneDir` to its `walkFiles` call, consistent with FR-004 and with the dead-docs exclusion intent (exploration worktrees are not the current checkout).

Measured on the live canonical repo:
```
PATCHED (realpath-dedup + node_modules skip)                    : 2960 ms  errors=0 passed=9
PATCHED (+ isIsolatedCheckoutSubtree prune in collectScannable) :  379 ms  errors=0 passed=9
```

Both keep identical report shape (same 9 check ids: registry, links, stale-version, render-vars, commands, budgets, dead-docs, archive-suggestions, template_project; same severities; errors=0). The second variant is the semantically complete form and matches FR-004; the first is the minimal safe form. No timeout change, no test change, no worktree removal required.

## Baseline-defect vs introduced regression

- The unpruned walk has been structurally latent since dead-docs landed (commit 726a647c, C29 wave 1a). It is NOT the links/template-only assumption C97-003 relied on.
- It became observable only when the host's `.claude/worktrees/` count + the `node_modules` self-cycle pushed the live walk past 5000ms.
- Same code + same test passed on the live repo in C97-003 review and module1-wave-reverify earlier tonight. It self-degrades as worktrees accumulate, then recovers as they are pruned - classic environmental-shape sensitivity.
- Classification: **latent product defect in walk scope (collectScannableDocs ignores worktree prune), surfaced by environmental load.** Recommended fix is the narrow scope fix above; do NOT inflate the 5000ms test timeout - that masks an unbounded traversal that will keep regressing.

## Scope discipline

- No product edits were made (probe scripts were scratch-only in an isolated worktree and were removed; patch variants compared as out-of-tree module snapshots).
- No worktrees removed, no timeout inflated.
- No payload / external service involved.
- Implementation slots 010/013 are occupied; this lane is investigation-only.
