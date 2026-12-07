# Release verification in an isolated worktree

`yarn release:verify` needs a rendered `.claude` mirror, root CLAUDE.md/AGENTS.md, `.ukit/storage/config.json`, a built index, a real (non-symlink) `node_modules`, and a non-temp path. Do not assemble these by hand:

    node scripts/release/prepare-release-worktree.mjs --ref <commit> --dir <non-tmp path> [--source <repo root>]

It creates/updates a detached worktree, clones `node_modules` (`cp -c` on APFS; skipped when the lockfile hash matches), runs the project's own `ukit install` + instruction renderer, builds the index, restores `docs/memory/topics`, then runs the ~20 s `tests/consistency` + `tests/bench/indexGold.test.js` preflight (both deterministic gates that otherwise fail minutes into `release:verify`) and prints the `yarn release:verify` command. `--dir` under `/tmp` or the OS temp dir is refused.
