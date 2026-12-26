# Changelog

All notable changes to UKit are documented here.

## 5.2.91 - 2026-12-26

### Fixes
- **The check at the end of a turn helps instead of sending the agent around**: it names the command that failed, accepts that a requested behaviour was already there, and asks for a last message that stands on its own (the finding and the exact proposal again when a decision is needed). One small order that was changed and then checked by a passing test closes its item; orders UKit can tell apart need more than one passing test. A check program named by the owner counts as the test.
- **"Repair ..." and "Khắc phục ..." are orders to fix**: they get the bug-fix playbook like "Fix ..." and "Sửa ...". "Do not change anything yet" with a question, or "just tell me why", gets an answer only; "Fix X. Do not publish." stays an order. File names such as `check.js` are no longer read as the word "check".
- **Code comments and test names stay English for a Vietnamese prompt**, unless the owner asks for another language or the file already uses one. Replies stay Vietnamese.
- **The file guard follows `cd`**, also into `~/...`, and reads what a `trap` runs: every write in a command is judged by the folder that is current at that place.
- **`ukit memory` says why a proposed rule needs a look**, lets you approve it, and warns when two projects share a name.
- **`test-batches run --changed` lists flaky tests** in its report; three patterns of the test audit were corrected.
- **A published version is not published a second time under another id**, and a reply that hands a routine command back to the owner is flagged.
- **Code search names the index snapshot** its answer comes from.
- **A busy machine no longer loses the playbook of a prompt**: the router used to give up after 3 seconds; it now has 8.
- **A message that only asks to wait no longer lifts a STOP**: "Do not push. Continue to hold." keeps it; "Do not push. Fix the login page." lifts it.

Entries for 1.0.0 through 5.2.90 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
