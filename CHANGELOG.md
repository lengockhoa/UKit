# Changelog

All notable changes to UKit are documented here.

## 5.3.0 - 2026-12-30

### Compaction and tokens
- **240k window**: the shipped context window is now 240,000 tokens. Context tiers: best up to 150k, OK up to 180k, mandatory trimming at 210k, stop at 240k. Claude Code gets a 220k auto-compaction window (it compacts around 187k-207k, before the stop line) and omp compacts at 200k; Codex keeps its own setting unless you set another window. Projects that still carry the old shipped 200k or 250k values are moved to the new ones on `ukit update`; values you set yourself stay, including a tier you typed that equals one of the new numbers.
- **Less text on every turn**: the prompt hook adds a median of 1.8k characters per prompt, down from 3.9k. The worker brief, the skill list, the playbook text and the final-report duties are given in full once per context epoch (start, compaction, rewind, omp branch change); later prompts get a short line that names the file with the full text. `CLAUDE.md` and `AGENTS.md` are about 6k characters smaller with no rule dropped.
- **Hook entry cap**: the host cuts the output of each session start entry. The owner rules now have an entry of their own, the restored task is kept within 10,000 characters (open-task lines and a standing STOP stay whole), and a long handoff run no longer pushes the rules out.
- **Report for the owner**: when a session keeps compacting, UKit says once an hour at most how often it happened and what each option would give. `ukit status --compact` prints the same report at any time. It never changes a setting.
- **Window per project**: `compact.contextWindowTokens` in `.ukit/storage/config.json` (100,000 to 1,000,000) sets the context window and survives updates.
- **Long results**: one Bash result kept word for word is limited to 8,000 characters; the whole text is stored first and the marker prints the command that shows the rest.

### Completion gate
- A single verified order is no longer refused again and again at the end of a turn: the gate refuses at most once per owner prompt, and a passing check run after the last edit is accepted.
- Orders joined in one prompt (also in Vietnamese) are still counted and caught, and a pure check sentence is not taken for a work order.
- The refusal names earlier owner prompts that are still open, and a "go on" prompt with nothing to resume adopts the earlier work.

### Gate evidence
- Output that was piped or masked (`| tail`, `|| true`, `&`) no longer counts as strict proof that a test passed, and filtered output (`| grep`, `| head`, `| awk`, `| sed`) that hides the test totals is not a check. `node -p`, `--print` and `--eval` that only read a file are not a check either.

### Other fixes
- **Compressed output**: failures of every common test and build tool keep their name, place and final line; UTF-16 output keeps its errors; pictures and read files are left alone.
- **Secret files and commands**: the guard also sees reads through variables, groups, pipes, heredocs, `exec`, printing editors, the clipboard and `openssl`; orders not to commit, push or publish also hold `gh release upload`, merges and other publish tools.
- **omp**: a call that cannot be checked is refused and an earlier refusal stays.
- **Install, update and uninstall**: line endings and the byte order mark of settings files are kept, and an invalid settings file is saved before it is replaced. `ukit diff` names the files an install would delete.
- **Code index**: SQL, C#, Go, Java, PHP and Rust names, names with accents and imports through aliases are found.
- **Records and memory**: log rows are neither read twice nor lost after a failed write, and a memory export includes every record.
- **STOP orders**: a one-sentence "stop, do not ..." is read as a STOP and keeps its ban, and a STOP is answered even while the mission lock is busy.
- **Speed**: a long prompt against thousands of recorded requirements takes tenths of a second instead of 4-6 s, and `ukit` loads only the module of the command that runs.
- **Smaller package**: unused lifecycle timers and a crash writer of the observability store are gone.

Entries for 1.0.0 through 5.2.99 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
