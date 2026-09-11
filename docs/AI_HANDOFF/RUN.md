Command: handoff-fullstack
Goal: Find and fix the root cause of UKit's image-reading (vision lane) failures — the model reads images fine, so the break is in UKit's own image pipeline.
Base: main
Phase: done
Cursor: Post-cycle direct fixes complete through 2.3.15 (native-first vision contract; commits 4f819ba 2.3.13, 2dfbe5e 2.3.14, then 2.3.15) — all vision suites green, published to npm
Next: (none — awaiting user test of 2.3.15: upgrade CLI, then `ukit install` in EACH project (UnicDB still on 2.3.9), then send an image in Claude Code and omp)
