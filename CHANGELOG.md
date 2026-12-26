# Changelog

All notable changes to UKit are documented here.

## 5.2.90 - 2026-12-26

### Fixes
- **`ukit mission guard` and mission plans keep a STOP for the session it was given in**: after new work was ordered in another session of the same project, these two commands no longer allow the stopped session to commit, push, publish or start a job. A caller whose session is unknown is refused as well, until the stopped session gets an order or "continue" is given anywhere.
- **More requests are read as what they are**: "run the unit and integration tests and tell me what fails" and "..., ok?" ask only for a report. "Tell me which failures you resolved" still orders the fixing, and so do "what you have fixed", "what you had to change", "what you deleted", "what got resolved" and "em đã làm gì để pass".
- **UKit recognizes an omp session in its shell again**: omp names the session `PI_SESSION_ID`; `ukit mission` and the Sol advisor looked only for `OMP_SESSION_ID`, so commands typed in omp ran as an unknown session.
- **`/ukit:ci-check` looks at GitHub once more right before it starts**: a run that began on the branch in the meantime stops a second start, and is never taken for the new run.

Entries for 1.0.0 through 5.2.89 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
