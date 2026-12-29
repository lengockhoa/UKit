# Changelog

All notable changes to UKit are documented here.

## 5.2.99 - 2026-12-29

### Faster
- **Long missions**: the first prompt and the restore after a compaction no longer slow down with the size of the task store. Measured on this Mac: 3.7 s to 0.8 s with a 101 MiB store, 16-21 s to 3.3-4 s with 190 MiB. An oversized store is rewritten small, and the restore says what it left out.
- **Long pastes and commands** no longer push the prompt router, the mission capture, the file guard or auto-allow past their deadline.
- `ukit` loads only the module of the command that runs.

### Fixes
- **Test selection**: tests are no longer skipped when a git-ignored `.env` file, a linked or git-ignored package, a nearer `node_modules` folder, a Django settings module, a `conftest`/`pytest_plugins` entry or a further Python import form changes what they load. Python, Go and Rust tests are not handed to a JavaScript-only test script. Rust, JVM and PHPUnit tests are found in more forms, and a Rust test whose features are off no longer fails the whole batch: it is named as left out. What is remembered about the environment of a test changes only together with the verified state, so an interrupted or partly failed run no longer hides a test.
- **Memory**: `purge` and `forget` act on exactly the named record and name the kept copies. `export` and `status` say when a store cannot be read; an export no longer writes a partial file. A project backup and a user backup can share a folder, and a backup refuses a folder whose manifest it cannot read. Vietnamese notes are found when the question is typed without accents. Entries that an already finished migration dropped do not come back.
- **Install and uninstall**: comments, own entries and edited lists in `.omp/config.yml` are kept. A file with two keys of the same name, or with list, map or alias keys, is left as it is and the install says why. A linked `settings.json` stays a link. A rolled-back update is recorded as restored. For projects first installed with this version, uninstall keeps the owner's own settings even where they equal a UKit default. Uninstall names what it leaves in `.omp/config.yml` and `.claude/settings.local.json`.
- **Git hooks**: the index refresh block also runs when the owner's hook exits early, a linked hook and the mode of the file stay as they are, and uninstall takes the block out, gives the file back and names a hook it could not clean.
- **Secret files**: the guard also stops `git show`, `git diff`, `git log -p`, `git blame`, `git grep`, `jq`, `yq`, uploads with `curl`, `wget`, `scp` or `rsync`, and `python`/`node` one-liners that print or send a secret file. Everyday filters and metadata queries run. Secret values are masked in stored tool output, and renamed environment files stay out of the advisor's diff.
- **Windows**: hook commands run in PowerShell, Git Bash and sh, a refused tool call stays refused when the exit status is lost, the guard reads PowerShell commands, and project rules reach a session without bash.
- **Orders in the prompt**: publish, wait, ban and playbook choice are read better in English and Vietnamese; a report, a product name or a question is no longer taken for a publish order.
- **Stop orders and proof of tests**: short stop orders in English and Vietnamese ("stop it please", "dừng lại đi em") stop the work, while a stop word followed by a correction does not. More test runners and forms of a test command are recognised as proof, and a run that skipped its tests is not.
- **Missions and handoff**: a journal of several sessions keeps every event, a lock of a dead process is taken over, a reused job id ends the older job, and a hand-written `paused: yes` line pauses the run.
- **Worktrees**: landing carries force-added ignored files, and cleanup keeps a worktree that still holds files the landing left behind.
- **Safe Patch**: mixed line endings are kept line by line, and a multi-line anchor is found in a CRLF file.
- **Security scan**: version order for rpm, composer and SUSE/Red Hat releases is right, and a scan that could not load its rules or was cut off no longer closes findings.
- **Subfolders**: `ukit mission` and the other state commands run from a subfolder use the project installed above it, and a passing run counts only for the folder it ran in.
- **omp**: bash output stays beside a hook notice, the guard also checks the folder a bash call runs in, and model roles are read past blank lines and comments.
- **Hung shells**: the watcher ends a waiting loop only when it can prove that the loop waits for itself; every other suspicious loop is reported and left running.
- **Advisor**: a cancelled review says so, a repository without a first commit shows its changes, and refusals that arrive together are all counted.
- **Project documentation and comparison**: files that are present are no longer reported as removed, renamed files show both names, and Python dependencies, route files and workspace versions are kept. `npm` and `bun` checks run the project's own scripts.
- **Decision service**: the key and the state are not sent on to another address when the gateway answers with a redirect.
- **Skills**: Office files with very large parts no longer take gigabytes of memory; PDF forms on rotated pages, flattening and the field list are right; the UI skill reads the stack of workspace members; skills arrive with the files they point to.

### Smaller package
- Code, schema files and scratch tests that nothing installed uses are no longer shipped.

Entries for 1.0.0 through 5.2.98 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
