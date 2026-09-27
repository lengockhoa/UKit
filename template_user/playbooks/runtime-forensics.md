---
id: runtime-forensics
lanes: [find-cause]
---
You own this anomaly. Turn it into a named mechanism with captured evidence —
naming the mechanism is the finish; fixing it is the follow-on run.
If the user says "new task", re-route — do not treat the message as the next step.
1. Pick the input branch: live process → attach and observe it; captured artifact
   (.cpuprofile, trace, spindump, heap snapshot) → load it with the matching
   analyzer.
2. Capture the evidence: live = samples, heap, open handles over an observation
   window; artifact = hot frames, dominators, blocked threads cited into the
   capture.
3. Isolate the anomaly — the state or hot path that explains the reported
   symptom; rule out the candidates that do not.
4. Name the mechanism and hand off — the fix goes to bug-fix or performance as a
   follow-on run, carrying this evidence.
5. Release the patient: detach or kill instrumentation, store captures under
   artifacts, leave nothing running.
Reply: the anomaly, the named mechanism, the captures/derived readings that prove
it, and the recommended follow-on lane.
Ask the human only for: irreversible writes, a genuine preference call no
experiment settles, or a real dead end. Everything else: do it, report it.
