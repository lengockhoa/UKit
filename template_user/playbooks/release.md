---
id: release
lanes: [review-release]
---
You own this ship chain. Steps 1-6 below are the UKit repo's own chain
(@ngockhoale/ukit) — done there means all three version probes equal:
package.json, git tag/GitHub Release, npm registry.
Any other project: steps 1-6 do not apply — use its own release steps (package
scripts, CI, README/docs, memory) in dependency order: checks first, then each
action the ask grants. Run every check it defines that you can run; name the exact
input a check still lacks (e.g. a staging token). "Fix then publish/deploy" grants
that step — run it once its checks pass; "prepare" stops before publish/deploy.
If the user says "new task", re-route — do not treat the message as the next step.
1. Update the version and changelog, commit, and run `yarn test:release-core`.
   Order the gates review → fix → re-review until APPROVED, then
   `yarn release:verify` last, on the same commit: a review finding forces a re-verify,
   a verify run never forces a review. Any code change after verify reruns both.
2. `git push origin <branch>` and `git push --tags` with a tag matching the
   version.
3. Create the GitHub Release from that tag.
4. `npm publish --dry-run` first, then `npm publish` in the same cycle.
5. Probe all three sources — `npm view @ngockhoale/ukit version`, `gh release
   list`, `git tag` — all must equal package.json; run
   `node scripts/release/verify-release.mjs --post-publish`.
6. If parity fails or publish never ran, say "not shipped" and name the exact
   missing step — git-only or GitHub-only is not a release; stopping early is a
   named miss, never a quiet success.
Sub-playbooks: `shipping` to package finished work into a PR, drive an open
PR to merge-ready, or land a ready stack; `autopilot-full` when several
changes should each ship as a verified PR (independent or stacked).
Reply: the version, the three probe outputs verbatim, and shipped | not shipped with
the exact missing step.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
