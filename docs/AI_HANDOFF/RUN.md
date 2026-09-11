Command: handoff-fullstack
Goal: Find and fix the root cause of UKit's image-reading (vision lane) failures — the model reads images fine, so the break is in UKit's own image pipeline.
Base: main
Phase: R4.5
Cursor: batch A verdicts in — 008 approved_minor; 006 changes_requested (discovery prefilter early-stops on prose false positive) → fix round 1 in flight in .worktrees/task-006; batch B (007, 009 reviews) queued behind the fix to avoid verification race on extract-image.mjs
Next: copy-back fix round 1 → commit → re-review 006 + review 007 in one batch of 2 → review 009
