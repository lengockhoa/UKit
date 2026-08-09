# Debugging Toolkit — Quick Reference

Compact restatement of the four phases in `SKILL.md`. Read the phases first; this table is for quick lookup during a session.

## Quick Reference

| Phase | Key Activities | Success Criteria |
|-------|---------------|------------------|
| **1. Root Cause** | Read errors, reproduce, trace stack backwards | Understand WHAT and WHY |
| **2. Pattern** | Find working examples, compare | Identify differences |
| **3. Hypothesis** | Form theory, test minimally | Confirmed or new hypothesis |
| **4. Implementation** | Create test, fix, verify | Bug resolved, tests pass |

## Root Cause Tracing (Deep Dive)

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
