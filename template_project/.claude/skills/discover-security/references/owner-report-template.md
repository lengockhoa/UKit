# Owner report template

Write in the owner's language, plain words, no jargon dumps. Keep it short; point to `.ukit/storage/security/reports/<id>/report.md` for detail.

1. **Verdict (one line):** assessment status + gate outcome. Example: "The check finished but is not a pass: 2 serious issues and vulnerability data was offline."
2. **What I found** (top 3-5): what is wrong, where, why it matters to the business, how sure we are (confirmed vs suspected).
3. **What I could not check:** missing tools, offline data, features needing a test URL, AI review pending. Never imply these are fine.
4. **What I propose** by class:
   - A safe fixes: files touched, tests added. One yes/no per batch.
   - B dependency updates: version moves, compatibility notes; majors need explicit approval.
   - C protected core/business logic: I will not change it; here is the task for your design.
   - D other bugs: reported only (NON_SECURITY_FINDINGS — NOT MODIFIED).
   - E unverified coverage.
5. **Ask once** per batch: "Apply batch <id> (fixes X in files Y)? yes/no". Do not re-ask approved batches.
6. **After work:** what was verified, what remains, and the standing caveat: repository evidence only; not a claim of absolute security or production state.
