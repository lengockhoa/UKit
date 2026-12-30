# Changelog

All notable changes to UKit are documented here.

## 5.3.2 - 2026-12-30

### Fixes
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

Entries for 1.0.0 through 5.3.1 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
