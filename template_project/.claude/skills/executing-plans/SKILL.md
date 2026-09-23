---
name: executing-plans
description: Use when partner provides a complete implementation plan to execute in controlled batches with review checkpoints - loads plan, reviews critically, executes tasks in batches, reports for review between batches
---

# Executing Plans

## Overview

Load plan, review critically, execute tasks in batches, report for review between batches.

**Core principle:** Batch execution with checkpoints for architect review.

**Announce at start:** "I'm using the executing-plans skill to implement this plan."

## The Process

### Step 1: Preflight, then Load and Review Plan
1. Read plan file
2. Run the preflight checklist — each ✓ needs a real check, not an assumption:

```
Plan received
✓ dependencies available   - referenced files/packages/tests exist
✓ instructions executable  - each step is a concrete action, not a question
✓ verification possible    - each step's check actually runs
✓ no contradictory steps   - no step conflicts with an earlier one
✓ no missing prerequisite  - nothing earlier is silently assumed done
✓ environment compatible   - required tools/versions installed
READY TO EXECUTE
```

3. If any ✓ fails: Raise it with your human partner before starting
4. If READY TO EXECUTE: Create TodoWrite and proceed

### Step 2: Execute Batch
**Default: First 3 tasks**

For each task:
1. Mark as in_progress
2. Follow each step exactly (plan has bite-sized steps)
3. Run verifications as specified
4. Mark as completed

### Step 3: Report
When batch complete:
- Show what was implemented
- Show verification output
- Say: "Ready for feedback."

### Step 4: Continue
Based on feedback:
- Apply changes if needed
- Execute next batch
- Repeat until complete

### Step 5: Complete Development

After all tasks complete and verified:
- Announce: "I'm using the finishing-a-development-branch skill to complete this work."
- **REQUIRED SUB-SKILL:** Use superpowers:finishing-a-development-branch
- Follow that skill to verify tests, present options, execute choice

## Blocker Classifier

**Classify every mid-batch blocker before reacting:**

```
BLOCKER TYPE
🟡 Recoverable        → retry/fallback, note it, continue
🟠 Planning defect     → return to Step 1 (Preflight), do not guess a fix
🔵 Missing information → ask the human partner, do not proceed on assumption
🔴 Hard stop           → execution unsafe/impossible, stop immediately, explain why
```

- Missing dependency → 🟠 · Test fails once → 🟡, repeatedly → 🔴
- Instruction unclear → 🔵 · Critical gap blocks starting → 🔴
- Partner revises the plan, or approach needs rethinking → return to Preflight

**Ask for clarification rather than guessing.**

## Remember
- Preflight before executing
- Follow plan steps exactly
- Don't skip verifications
- Reference skills when plan says to
- Between batches: just report and wait
- Classify blockers before reacting, don't guess
