**Final review of 5.2.87**

- **Version:** 5.2.87
- **Commit:** `7bc40bf02c5c22369450bb7308f2c93f046af8ab`
- **Fingerprint:** `3bd8c6d3eabaabaddc691799f8d58a329b41de2c41d9f7826993f2cc8232638e`
- **REVIEWER_MODEL:** unic-sonnet
- **EXECUTOR_MODEL:** unic-opus

**No required change.** This covers the tag, the GitHub Release and the later npm publish of this same commit.

**The earlier finding is fixed**
- The false "Package" section is gone from the 5.2.87 part of `notes.md` and `notes-github.md`, and "a leaner package" is gone from `verify-history.md`.
- The slot limit line in both notes files now names a killed run and a full disk, which matches what I reproduced.
- The two notes files differ only in their header lines.
- The "Package" line that remains further down belongs to 5.2.85. It holds: that version's new exclusions include files that existed in 5.2.84.

**What I checked**
- **Commit and fingerprint:** `HEAD` is unchanged, and I recomputed the same fingerprint.
- **`release:verify`:** it passed, with 16 of 16 phases at exit 0 on this fingerprint, using `--collect-all` without `--resume`. `result.json` matches the copy in `rel87`.
- **CI:** run 51672640963 is on this commit, on its first attempt, and all five jobs succeeded (macOS, two Linux, two Windows).
- **Package:** 939 files, no missing relative imports, and the same file list as 5.2.86.
- **Shipped changes since `v5.2.86`:** a search with no matches in the ripgrep fallback now returns an empty result instead of failing. The rest is version, changelog and two exclusions for new repo-only files.
- **Later commits:** I reviewed each candidate change after my pre-review; none of them touched shipped files.
- **Release state:** npm serves 5.2.84, the latest GitHub Release is `v5.2.86`, and `origin/main` was an ancestor of the commit at my last check.

**Optional, for a later version**
- Remove the slot file when its write fails, and reclaim an unreadable slot or `.res` file after about a minute.
- In the owner report, name the version on which the recorded machine and limit measurements were taken.

**At release time**
- Tag `7bc40bf02` itself. The auto-generated memory page is still modified in the worktree; it does not affect the fingerprint, so leave it out of any commit.
- When npm has 5.2.87, replace the "Not on npm yet" text on the GitHub Release with the `notes.md` version.

I ran no test suites and changed nothing in the worktree.

Final verdict: APPROVED