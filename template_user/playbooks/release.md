---
id: release
lanes: [review-release]
---
You own this ship chain — this repo's own release only. Done means all three
version probes equal: package.json, git tag/GitHub Release, npm registry.
If the user says "new task", re-route — do not treat the message as the next step.
1. Update the version and changelog, commit, and run `yarn test:release-core`.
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
Sub-playbooks: `open-pr` when finished local work needs packaging into a
review-ready PR; `babysit` when an already-open PR must be driven to
merge-ready; `shipping` when a stack of ready changes must be verified and
landed; `autopilot-full` when independent changes should each ship as their
own verified PR; `autopilot-stack` when ordered layers build a stacked-PR
series.
Reply: the version, the three probe outputs verbatim, and shipped | not shipped with
the exact missing step.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
