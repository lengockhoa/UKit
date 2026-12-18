# Release verification in an isolated worktree

`yarn release:verify` needs a rendered `.claude` mirror, root CLAUDE.md/AGENTS.md, `.ukit/storage/config.json`, a built index, a real (non-symlink) `node_modules`, and a non-temp path. Do not assemble these by hand:

    node scripts/release/prepare-release-worktree.mjs --ref <commit> --dir <non-tmp path> [--source <repo root>]

It creates/updates a detached worktree, clones `node_modules` (`cp -c` on APFS; skipped when the lockfile hash matches), runs the project's own `ukit install` + instruction renderer, builds the index, restores `docs/memory/topics`, then runs the ~20 s `tests/consistency` + `tests/bench/indexGold.test.js` preflight (both deterministic gates that otherwise fail minutes into `release:verify`) and prints the `yarn release:verify` command. `--dir` under `/tmp` or the OS temp dir is refused.

## Temp-dir hygiene

The vitest run redirects `os.tmpdir()` (`TMPDIR`/`TMP`/`TEMP`) into a per-run root that globalSetup removes afterwards, so fixtures without teardown cannot pile up in the real tmpdir (a 226k-entry `$TMPDIR` made hooks miss their 3 s deadline). `yarn release:verify` also runs `scripts/release/tmp-preflight.mjs` first: above 20,000 entries in `os.tmpdir()` it deletes UKit-owned fixtures older than 2 h (never `ukit-release-run-*`, `ukit-release-verify-*`, `ukit-test-venv-*`, `claude-*`), logs the count, and warns about orphaned UKit processes (ppid 1, state U). Set `UKIT_VERIFY_NO_TMP_PREFLIGHT=1` to skip.
