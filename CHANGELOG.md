# Changelog

All notable changes to UKit are documented here.

## 5.2.90 - 2026-12-26

### Fixes
- **`ukit mission guard` and mission plans keep a STOP for the session it was given in**: after new work was ordered in another session of the same project, these two commands no longer allow the stopped session to commit, push, publish or start a job. A caller whose session is unknown is refused as well, until the stopped session gets an order or "continue" is given anywhere.
- **More requests are read as what they are**: "run the unit and integration tests and tell me what fails", "..., ok?" and "chạy test rồi báo lại những gì hỏng" ask only for a report ("những" was read as "nhưng"). "Tell me which failures you resolved" still orders the fixing, and so do "what you have fixed", "what you had to change", "what you deleted", "what got resolved" and "em đã làm gì để pass". An order that follows a ban after a comma counts now: "do not touch the old files, fix the login bug", "không đụng các file cũ, sửa lỗi login"; a list of bans ("do not edit code, add files, or commit") still orders nothing.
- **UKit recognizes an omp session in its shell again**: omp names the session `PI_SESSION_ID`; `ukit mission` and the Sol advisor looked only for `OMP_SESSION_ID`, so commands typed in omp ran as an unknown session.
- **`/ukit:ci-check` looks at GitHub once more right before it starts**: a run that began on the branch in the meantime stops a second start, and is never taken for the new run.
- **`/ukit:uiux` no longer leaves its browser profile in the temp folder**: the browser's helper processes can write for a moment after it ended, which made the removal fail or brought the folder back. The removal now goes on until the folder stays gone.

Entries for 1.0.0 through 5.2.89 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
