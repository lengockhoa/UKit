---
name: debugging-toolkit
description: Comprehensive debugging methodology combining systematic investigation (4 phases) with deep-dive root cause tracing - use for runtime bugs, crashes, and unexpected behavior (not test writing) to ensure root cause is found before fixing
---

# Debugging Toolkit

## Overview

Random fixes waste time and create new bugs. Quick patches mask underlying issues. This toolkit combines systematic investigation with deep tracing techniques.

**Core principle:** ALWAYS find root cause before attempting fixes. Symptom fixes are failure.

**The Iron Law:**
```
NO FIXES WITHOUT ROOT CAUSE INVESTIGATION FIRST
```

## When to Use

Use for ANY technical issue:
- Test failures
- Bugs in production
- Unexpected behavior
- Performance problems
- Build failures

**Especially when:**
- Under time pressure (emergencies make guessing tempting)
- "Just one quick fix" seems obvious
- Bug appears deep in the stack trace

## The Four Phases

You MUST complete each phase before proceeding to the next.

### Phase 1: Root Cause Investigation

**BEFORE attempting ANY fix:**

1. **Read Error Messages Carefully**
   - Don't skip past errors or warnings
   - Read stack traces completely
   - Note line numbers, file paths, error codes

2. **Reproduce Consistently**
   - Can you trigger it reliably?
   - What are the exact steps?
   - If not reproducible → gather more data, don't guess

3. **Check Recent Changes**
   - What changed that could cause this?
   - Git diff, recent commits
   - New dependencies, config changes

4. **Root Cause Tracing (Deep Dive)**

   **Use when error is deep in call stack:**

   **The Tracing Process:**
   1. **Observe Symptom:** `Error: git init failed in /packages/core`
   2. **Find Immediate Cause:** `execFile('git', ['init'], { cwd: '' })`
   3. **Trace Upwards:**
      - Who called this? `WorktreeManager`
      - With what arguments? `projectDir = ''`
   4. **Find Original Trigger:**
      - Where did empty string come from? `setupCoreTest()` returned empty `tempDir`
   5. **Fix at Source:** Fix `setupCoreTest`, NOT the immediate caller.

   **Instrumentation:**
   If manual tracing fails, add logging *before* the failure:
   ```js
   console.error('DEBUG context:', {
     arg: someArg,
     stack: new Error().stack // crucial!
   });
   ```

5. **Gather Evidence in Multi-Component Systems**
   - Log what enters/exits each component boundary
   - Verify environment/config propagation

### Phase 2: Pattern Analysis

**Find the pattern before fixing:**

1. **Find Working Examples**
   - Locate similar working code in same codebase
   - What works that's similar to what's broken?

2. **Compare Against References**
   - Read reference implementation COMPLETELY
   - Don't skim - read every line

3. **Identify Differences**
   - What's different between working and broken?
   - List every difference, however small

### Phase 3: Hypothesis and Testing

**Scientific method:**

1. **Form Single Hypothesis**
   - State clearly: "I think X is the root cause because Y"
   - Write it down

2. **Test Minimally**
   - Make the SMALLEST possible change to test hypothesis
   - One variable at a time

3. **Verify Before Continuing**
   - Did it work? Yes → Phase 4
   - Didn't work? Form NEW hypothesis (don't stack fixes)

### Phase 4: Implementation

**Fix the root cause, not the symptom:**

1. **Create Failing Test Case**
   - Simplest possible reproduction
   - Automated test if possible
   - **MUST** have before fixing

2. **Implement Single Fix**
   - Address the root cause identified
   - ONE change at a time
   - No "while I'm here" improvements

3. **Verify Fix**
   - Test passes now?
   - No other tests broken?

4. **If Fix Doesn't Work**
   - STOP
   - Count: How many fixes have you tried?
   - If ≥ 3: **STOP and question the architecture**
   - Discuss with your human partner before attempting Fix #4

## Red Flags - STOP and Follow Process

If you catch yourself thinking:
- "Quick fix for now, investigate later"
- "Just try changing X and see if it works"
- "It's probably X, let me fix that"
- "One more fix attempt" (when already tried 2+)

**ALL of these mean: STOP. Return to Phase 1.**

## Quick Reference

| Phase | Key Activities | Success Criteria |
|-------|---------------|------------------|
| **1. Root Cause** | Read errors, reproduce, trace stack backwards | Understand WHAT and WHY |
| **2. Pattern** | Find working examples, compare | Identify differences |
| **3. Hypothesis** | Form theory, test minimally | Confirmed or new hypothesis |
| **4. Implementation** | Create test, fix, verify | Bug resolved, tests pass |
