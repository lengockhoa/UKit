# .omp/AGENTS.md — thin import, not a copy

This file exists only so omp's native `.omp/AGENTS.md` provider (priority 100) does not shadow the
project-root `AGENTS.md` (agents-md provider, priority 10) with duplicated content. omp resolves `@`
imports relative to this file's own directory, so the single import line below pulls in the real,
single-source-of-truth project instructions from the repo root. Do not inline root `AGENTS.md`'s body
here — that would make root `AGENTS.md` stop loading on omp and let the two drift silently.

@../AGENTS.md
