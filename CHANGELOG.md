# Changelog

All notable changes to UKit are documented here.

## 5.3.2 - 2026-12-30

### Fixes
- **Index freshness after install and commits**: right after `ukit install`, and after every commit refreshed the index through the git hooks, `ukit index doctor` said the index was stale and exited 1, and `ukit code` packets asked for `ukit index refresh`. A current index from install or the hook refresh now reads as fresh; an edit made since the last build still reads as stale.
- **Memory learn apply hint**: the `ukit memory learn --git` preview told you to run `ukit memory learn --apply`, which dropped `--git`, `--min` and `--project` and so wrote nothing. The hint now repeats the scope flags you used.
- **Intel runs evidence ids**: `ukit intel evidence` with an unknown id said to look the id up with `ukit intel runs`, but the text output of `runs` did not show any evidence ids. Each run now shows its evidence id.
- **Code diagnostics lane**: the diagnostics lane of `ukit code` (on by default, also `--diagnostics`) never checked any file, because nothing wrote the changed-file list it read. It now checks the files changed since the index (from git status, or without git from the last snapshot) and reports syntax errors in them.
- **Hook chains on odd payloads**: an advisory hook chain exited 1 when its payload was over 2 MiB, started with a byte-order mark, or could not be parsed. It now degrades to exit 0 as advisory hooks should.
- **Invalid config warning**: the "invalid runtime config" warning printed once per load, so one command could repeat it many times. It now prints once per command.
- **Refused mission plan commands**: a refused `ukit mission plan` job start said the job had started (`started (attempt ?)`) and did not list the accepted values. It now reports the refusal and, for an invalid value, lists the accepted ones.
- **Fresh-install memory check**: the seeded `docs/memory/testing.md` notes made a new project's own memory check warn five times. Each seeded pattern now names a file that exists.
- **Memory expand**: `ukit memory expand` of an unknown id printed an empty block and exited 0. It now says no readable item has that id and exits with code 1.
- **Damaged memory store**: `memory list`, `search` and `recall` read a damaged record store as an empty memory without saying so. They now warn that the store is damaged and point to `ukit memory doctor`.
- **Memory promote on CRLF files**: `memory promote` wrote an LF block into a CRLF `docs/MEMORY.md`, leaving mixed line endings. It now writes the file's own line ending.
- **omp rules**: `.omp/RULES.md` pointed at `docs/pstack/UNIC_DECISION_GUIDE.md` (not installed) and called unic-decision a local JEV/Lava model. It now calls it a gateway-backed decision service (`ukit decision`) and no longer names the missing file.
- **Skill-evaluation playbook**: it sent projects other than UKit to `yarn skill:audit init`, which needs a `template_project/` folder only the UKit repo has. It now adds the manual steps that work in any project.
- **Repo-only doc references**: the fast-tests reference, the `test-batches` message, the `ci-check` command and message, and the uiux references named `docs/design`, `docs/plans` and `docs/research` files that are not installed. They no longer send the model to missing files; a regression test now checks shipped references.
- **Dangerous command guard, dry run after other flags**: `git clean -fd -n` and `git clean -xfd --dry-run` were blocked; a dry run given after other flags now runs. A real clean stays blocked.
- **Dangerous command guard, hard reset**: `git reset HEAD~1 --hard` (with `--hard` after the commit) passed the guard; it is now blocked like `git reset --hard HEAD~1`.
- **Oversized prompt**: a prompt over 2 MiB got a tool-call style refusal that Claude Code does not treat as a refusal, so the prompt could pass unscanned. It now gets a prompt refusal.
- **Mission JSON output**: `ukit mission plan json`, `schedule-report --json`, `metrics --json` and `results --json` printed a sentence when no mission was active. They now print a JSON document.
- **Mission advice**: reconcile and closure advice named internal functions (`confirmMutation`, `recordRelease`, `endJob`, `setCandidate`). It now names the `ukit mission plan` commands to run.
- **Mission detail and recall**: `ukit mission detail` of an unknown id printed `null` and exited 0, and `--json` was read as part of the id or query. An unknown id now fails with exit 1 and `--json` is a switch.
- **New task read as a failure loop**: a new, unrelated request inherited the previous task's repeat count, so the second one was escalated to the most expensive tier and put in rescue mode. Each task now starts its own count, on the hook and the CLI/Codex path.
- **Protected files, redirects and wrappers**: `echo x >& .env` and `timeout 5 rm .env` (also `doas`, `setsid`, `stdbuf`, `ionice`, `caffeinate`) passed the protected-file guard. They are now refused; `2>&1` and `make build >& build.log` still run.
- **Diagnostics in a folder without UKit**: `ukit metrics` and `ukit feedback --list` created a `.ukit/` folder in a project UKit was never installed into. They no longer write there.
- **Memory restore from a wrong folder**: `ukit memory restore` of a folder that is not a backup reported an empty restore. It now fails and says nothing was restored.
- **Self-improve dry run**: `ukit self-improve --dry-run` still ran its writing steps. A dry run now writes nothing.
- **Small-task agent**: it told installed projects to follow a repo-only document that is not installed. The rules are now in the agent itself.
- **Rejected memory writes**: a rejected `ukit memory add` (for example an unknown `--type`) printed "(unknown)" and exited 0. It now names the field problem and exits 1, for add, update, forget, restore and promote.
- **Stop gate, thanks and acknowledgements**: "Thanks! That worked. Now add X" made "Thanks!" and "That worked" into requirements that could never be verified, so the Stop gate kept blocking. Acknowledgements are no longer orders.
- **Stop gate, abbreviations**: "Fix the login bug, e.g. when the password is empty" was cut in two at `e.g.`. Abbreviations (`e.g.`, `i.e.`, `vs.`, `cf.`, `incl.` and others) no longer end a sentence.
- **Stop gate, pasted stack traces**: a stack trace pasted in a code fence without a language became several requirements. JavaScript and Python traces are now read as evidence, not orders.
- **Bug reports routed to verification**: a bug report that mentions checking ("the signup form doesn't validate email, please fix it", also in Vietnamese) got the verification playbook instead of bug-fix. A negated check is now read as a symptom.
- **Uninstall kept UKit instructions**: `ukit uninstall` in a project whose CLAUDE.md or AGENTS.md also held the owner's own text kept the whole file, about 24 KB of instructions pointing at removed hooks and scripts. It now removes the unchanged UKit sections and keeps the owner's text, byte-order mark and line endings.
- **Memory update flags**: `ukit memory --user update <id> --text "new"` saved the note as "--text new" (also on `add`). It now saves "new".
- **Memory update values**: `update <id> --status bogus` or `--scope bogus` printed "Updated" while the note was archived or moved to repo scope. Unknown values are now refused, as `add` already did.
- **Credential stores readable**: the secret-read guard let `Read` and `cat` print `~/.kube/config`, `~/.docker/config.json`, `_netrc` and `.pypirc`, which the write guard already protects. Reading them is now refused too.
- **Status memory count**: `ukit status` showed 0 user memory items after `ukit memory --user add`. It now counts them.
- **User playbooks in the CLI**: `ukit playbook show <id>` said a playbook in `~/.ukit/playbooks` was not routed (or named the built-in file instead), and `ukit mission reply-check --playbook <id>` called it unknown, although prompts are routed to it. Both now read the same user playbooks routing reads.
- **Diff user-layer count**: `ukit diff` listed `~/.ukit` files it would create or update, but its summary said `create=0, update=0`. It now prints a separate User layer count for those rows.
- **Codex reading a long AGENTS.md**: when a project already had its own AGENTS.md, the merged file could be over the 32 KiB Codex reads, so Codex silently dropped the UKit rules at the end. Install now raises `project_doc_max_bytes` in the project's `.codex/config.toml` (unless you set it yourself), says so, and uninstall takes it out again.
- **README and docs edits at the end of a turn**: fixing a typo in the README or adding a section to a named doc was refused at the end of the turn for missing test evidence (and, for "fix the typo", for a missing bug reproduction), then reported as not complete, although no test can check prose. When the turn only changed prose documents the request names, it now ends normally; any code or shell change still needs its check.
- **Private keys readable**: the secret-read guard let `Read` and `cat` print security-key SSH keys (`id_ed25519_sk`, `id_ecdsa_sk`), PuTTY keys (`.ppk`) and the GnuPG secret keyring (`secring.gpg`), which the write guard already protects. Reading them is now refused; their `.pub` halves still read.
- **Variable dumps**: bare `set`, `declare` and `typeset` print every shell variable, exported tokens included, but passed the secret guard while bare `env` was refused. They are now refused the same way; `set -e`, `declare -f` and a count-only `grep -c` still run.
- **Force push in a flag cluster**: `git push -uf origin main` and `git push origin "+main"` passed the dangerous command guard. A force switch inside a cluster and a quoted or leading `+refspec` are now caught; `git push -u` and dry runs still run.
- **Forced branch switch**: `git checkout -f` and `git switch -f|--force|--discard-changes <branch>` throw away every uncommitted change, like `git reset --hard`, but passed the guard. They are now deferred to a human; `git checkout -f -- <file>` and ordinary switches still run.
- **macOS disk erase**: `diskutil eraseDisk`, `eraseVolume`, `zeroDisk`, `partitionDisk`, `apfs deleteContainer` and `newfs_<fs> /dev/...` passed the guard that defers `mkfs` and `dd of=/dev/...`. They are now deferred too; `diskutil list`, `info` and `unmountDisk` still run.
- **More file printers**: `batcat` (bat on Debian and Ubuntu), `pr`, `fmt`, `expand`, `unexpand` and `iconv` printed `.env` and credential files past the secret guard. They are now refused on secret files like `cat`.

Entries for 1.0.0 through 5.3.1 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
