# Capability 23 — owner spec directives (verbatim excerpts)

Source: owner prompts Part 2 and Part 3 (2027-01-02). Non-numbered directive sections that define recovery examples A–H, zero-accumulation, host protection, benchmark methodology, performance targets, model-switch matrix M01–M30, fallback/security/cross-check matrices, delivery artifacts, rollout, acceptance review, reconciliation, owner report and definition of done. Numbered requirements live in requirements.txt.

```text

CORE RUNTIME ENGINEERING DIRECTIVE
====================================================================

Universal Code Mode must be treated as an ephemeral execution
environment with strict ownership, bounded resources and independently
enforced authorization.

Generated programs are temporary execution instructions.

They are not permanent project artifacts.

They are not reusable source files unless the user explicitly requests
that a file be created.

They must not become an uncontrolled cache of generated code.

They must not remain alive after execution without an explicit,
authorized lifecycle requirement.

The runtime must be designed around a deterministic lifecycle:

CREATED
VALIDATED
AUTHORIZED
SCHEDULED
RUNNING
COMPLETED or FAILED or CANCELLED
RECONCILING when required
CLEANING
CLOSED

Every terminal pathway must reach resource reclamation or an explicitly
recorded cleanup failure with bounded recovery.

Never assume that successful JavaScript completion proves that all
nested operations have completed.

Never assume that an exception means an external side effect did not
occur.

Never assume that terminating a runtime automatically terminates all
child processes.

Never rely exclusively on garbage collection for operational cleanup.

====================================================================
INITIAL RESOURCE POLICY
====================================================================

Use the following values as provisional engineering defaults.

Benchmark and adjust them when justified by evidence.

JavaScript runtime memory budget: 64 MiB per execution.
Maximum concurrent script executions: 4 per host by default.
Default script wall-clock timeout: 60 seconds.
Default reduced-result budget: 32 KiB.
Maximum automatic script repair attempts: 1.
Default consecutive technical failure threshold: 2.
Default diagnostic error retention: 24 hours.
Default diagnostic storage ceiling: 50 MiB per installation.
Successful generated-program persistence: disabled.
Generated-program disk persistence: disabled by default.
Automatic cleanup: enabled.
Automatic fallback: enabled.
Automatic state reconciliation: enabled.
Automatic task continuation: enabled when safe.

These values are starting points.

Account separately for:

- JavaScript heap.
- Runtime engine memory.
- Host bridge memory.
- Tool result buffers.
- Native allocations.
- WebAssembly memory.
- Child process memory.
- Concurrent executions.
- Temporary files.
- Logs and database growth.
- Existing UKit workload.
- Other applications on the host.

Do not interpret a 64 MiB JavaScript heap limit as a guarantee of
64 MiB total process memory.

The scheduler must adapt to host resources.

====================================================================
RECOVERY CONTRACT
====================================================================

Every logical operation must support a state model equivalent to:

NOT_STARTED
AUTHORIZED
DISPATCHED
SUCCEEDED
FAILED_BEFORE_EFFECT
FAILED_AFTER_EFFECT
UNKNOWN
CANCELLED
DENIED
VERIFIED

A timeout or lost response after dispatch must normally become UNKNOWN
until available evidence resolves the actual outcome.

An UNKNOWN write must never be blindly repeated.

Recovery must distinguish:

MANDATORY FAILURE RECOVERY EXAMPLES
====================================================================

Example A — Invalid generated program.

The model produces JavaScript containing invalid syntax.

Expected behavior:

1. Reject the program before tool dispatch.
2. Determine whether a bounded repair is worthwhile.
3. Attempt no more than the configured repair allowance.
4. Use ordinary tool calling if repair is unsuitable or unsuccessful.
5. Continue the original task.
6. Do not ask the owner to repair the program.

Example B — Partial file modification.

A program reads ten files, modifies three files and crashes before
running verification.

Expected behavior:

1. Stop accepting new nested operations.
2. Establish the state of outstanding operations.
3. Inspect the actual modifications.
4. Preserve correct completed work.
5. Identify incomplete modifications.
6. Resume through ordinary execution when appropriate.
7. Run required verification.
8. Complete the task without duplicating modifications.

Example C — Lost response after an external write.

A tool dispatches an authorized external creation request.
The response is lost.

Expected behavior:

1. Mark the operation UNKNOWN.
2. Retain the minimum required operation identity.
3. Check existing authorized evidence.
4. Query the external state when authorized and supported.
5. Reuse an existing confirmed result.
6. Avoid creating a duplicate.
7. Continue independent work.
8. Ask only if a material unresolved ambiguity remains.

Example D — Memory limit exceeded.

A program attempts to process excessive intermediate data.

Expected behavior:

1. Terminate or interrupt the bounded execution.
2. Preserve the host process.
3. Reclaim runtime-owned resources.
4. Reduce result sizes or use streaming alternatives.
5. Continue using ordinary execution when appropriate.
6. Record bounded diagnostic information.
7. Avoid repeated memory-exhaustion loops.

Example E — Owner STOP.

The owner explicitly requests STOP while several operations are active.

Expected behavior:

1. Stop new dispatch immediately.
2. Propagate cancellation to owned active work.
3. Preserve user-owned resources.
4. Finish only necessary safe shutdown and bounded cleanup.
5. Record uncertain outstanding effects.
6. Do not switch to another execution strategy.
7. Do not resume the task automatically.
8. Return control to the owner.

Example F — Security hook rejection.

A nested operation is rejected by an existing authorization hook.

Expected behavior:

1. Preserve the rejection.
2. Do not retry the same prohibited action through another interface.
3. Identify independent permitted work.
4. Continue permitted work when useful.
5. Surface a genuine authorization dependency only when necessary.

Example G — Product test failure.

A program runs an authorized test suite.
The test suite reports a real software regression.

Expected behavior:

1. Preserve the failing test evidence.
2. Do not classify a product failure as a runtime malfunction.
3. Investigate and fix the underlying regression within scope.
4. Rerun the required verification.
5. Do not conceal the failure through strategy switching.

Example H — Host process termination.

The runtime host terminates unexpectedly during execution.

Expected behavior:

1. Recover only appropriately owned abandoned resources.
2. Reconcile outstanding operations.
3. Avoid deleting unrelated temporary files.
4. Avoid terminating unrelated processes.
5. Respect the latest user cancellation state.
6. Resume only authorized and safely recoverable work.
7. Preserve the integrity of the existing UKit installation.

====================================================================
ZERO-ACCUMULATION REQUIREMENT
====================================================================

After repeated successful execution, the system must demonstrate
bounded resource behavior.

The number of completed generated scripts must not cause proportional
growth in:

- Live JavaScript contexts.
- Live runtime threads.
- Open descriptors.
- Owned child processes.
- Temporary directories.
- Temporary JavaScript files.
- Pending promises.
- Execution callbacks.
- Retained program source.
- Diagnostic database size.
- Unbounded in-memory history.

A bounded cache or runtime allocator high-water mark may be acceptable
when measured, documented and demonstrated to stabilize.

A stable allocator reservation is different from live object leakage.

Measure both where technically possible.

Do not claim a memory leak has been resolved solely because the
operating system eventually reclaims resources after application exit.

Long-running UKit sessions must remain healthy without requiring
periodic application restarts.

====================================================================
HOST PROTECTION
====================================================================

The owner uses a Mac mini with 24 GB of memory that also runs existing
services, including Docker workloads.

Do not restart or stop the Mac mini.

Do not restart or stop unrelated Docker containers.

Do not restart or stop 9Router.

Do not restart or stop unrelated AI Gateway services.

Do not modify unrelated production configurations.

Do not terminate unrelated user processes.

Do not clear unrelated caches.

Do not remove unrelated project files.

Use isolated, bounded and authorized testing environments.

The feature must work on other developer machines independently.

Do not make the owner's Mac mini a mandatory execution server.

====================================================================
PART 2 ACCEPTANCE PRINCIPLES
====================================================================

The optimized runtime must be disposable.

The task state must survive recoverable runtime failures.

The ordinary execution pathway must remain available.

The recovery machinery must terminate.

The recovery machinery must preserve permissions.

The recovery machinery must preserve explicit owner STOP.

The cleanup machinery must never assume ownership of unrelated
resources.

All significant resource claims must be supported by measurements.

Do not begin implementation yet.

Acknowledge receipt of requirements 241–520 and wait for Part 3.
</pasted_content id="f4b6">
MANDATORY BENCHMARK METHODOLOGY
====================================================================

Pre-register benchmark methodology before collecting final results.

Use an immutable or reproducibly reset workload snapshot.

Ensure compared strategies receive equivalent task inputs.

Ensure compared strategies receive equivalent permissions.

Ensure compared strategies receive equivalent expected outputs.

Ensure compared strategies preserve equivalent verification coverage.

Ensure compared strategies use comparable model configurations where
technically possible.

Record model identity uncertainty when a gateway does not disclose
the actual upstream model.

Do not claim controlled same-model comparisons when the gateway may
have changed the underlying model without observable metadata.

Separate:

- Local runtime benchmarks.
- Host integration benchmarks.
- Deterministic simulated-provider benchmarks.
- Live provider benchmarks.
- Full end-to-end user-task benchmarks.

Do not combine these into misleading aggregate conclusions.

For meaningful short workloads, perform repeated measurements.

Use sufficient repetitions to establish useful variability estimates.

Separate cold-start measurements from warm execution.

Record median, high-percentile measurements, sample count and
measurement conditions.

Measure total token costs including:

- Additional tool definitions.
- Additional execution instructions.
- Generated program tokens.
- Tool feedback tokens.
- Program repair tokens.
- Failed optimization tokens.
- Recovery tokens.
- Final verification tokens.

Measure total elapsed time including:

- Model generation.
- Gateway delay.
- Runtime initialization.
- Program validation.
- Tool dispatch.
- Program execution.
- Result reduction.
- Cleanup.
- Recovery.
- Verification.

Do not remove failed optimization attempts from the benchmark.

Do not exclude fallback costs.

Do not optimize only the successful path.

====================================================================
INITIAL PERFORMANCE TARGETS
====================================================================

These targets are ambitious engineering objectives.

They are not permission to fabricate results or reduce correctness.

For suitable multi-operation workloads, investigate achieving:

- At least 30 percent fewer model round trips.
- At least 25 percent lower total token consumption.
- At least 20 percent lower end-to-end median execution time.
- At least 50 percent lower intermediate model-visible data.
- No material reduction in task correctness.
- No material regression in ordinary single-tool tasks.
- No sustained unbounded runtime resource growth.
- No residual owned temporary scripts after successful cleanup.
- No residual unauthorized owned background processes.
- No automatic repetition of unresolved non-idempotent effects.
- No requirement to restart the host application for routine cleanup.
- No requirement for the owner to manually recover ordinary failures.

Evaluate these targets separately for each workload class.

A workload showing negative benefit should influence automatic
strategy selection.

Do not force Code Mode onto unsuitable tasks simply to demonstrate
feature utilization.

If a target is missed:

1. Identify the primary bottleneck.
2. Inspect the relevant implementation.
3. Determine whether a practical improvement exists.
4. Implement proportionate improvements.
5. Repeat the relevant benchmark.
6. Report the measured remaining gap honestly.
7. Keep the affected optimization disabled by default when necessary.

====================================================================
100,000-PROGRAM SOAK TEST PROTOCOL
====================================================================

The long-running test is required to establish resource stability.

It must remain independent of the number of external paid LLM calls.

Use deterministic locally generated program inputs for the large
majority of execution cycles.

Do not issue 100,000 external model requests.

Do not issue 100,000 real external side effects.

Use isolated fixtures and controlled tool adapters.

Include a representative mixture of:

- Small successful programs.
- Medium successful programs.
- Empty results.
- Large bounded results.
- Filtered results.
- Parallel read operations.
- Sequential dependency chains.
- Validation failures.
- Unsupported feature failures.
- Tool exceptions.
- Resource-budget violations.
- Simulated timeout conditions.
- Cancellation.
- Partial execution.
- Recovery.
- Repeated runtime destruction.
- Repeated runtime initialization.

Use accelerated deadlines for dedicated timeout fixtures where valid.

Sample resource usage periodically.

At minimum collect:

- Resident memory.
- Runtime heap where available.
- Live execution-context count.
- Open file-descriptor count where available.
- Active owned-process count.
- Active owned-thread count where available.
- Outstanding asynchronous operation count.
- Owned temporary directory count.
- Owned temporary storage size.
- Journal size.
- Diagnostic log size.
- Execution throughput.
- Cleanup success count.
- Cleanup failure count.
- Recovery success count.
- Repeated failure signatures.

Perform a warm-up period before interpreting steady-state memory.

Compare multiple execution windows.

Separate transient allocation spikes from sustained retained growth.

Investigate any meaningful upward trend.

Do not use a final application restart to hide resource accumulation.

Do not force memory reclamation through unrelated host-wide cleanup.

Do not clear unrelated system caches.

Do not stop unrelated services.

Make the long-running test resumable where practical.

Keep expensive soak testing separate from the default fast verification
path when necessary.

Preserve repeatable release or scheduled verification coverage.

====================================================================
MODEL SWITCH VERIFICATION MATRIX
====================================================================

Implement realistic deterministic test doubles for model and gateway
transitions.

Exercise available authorized real-provider integrations separately.

Include at least the following scenarios:

M01. Same provider, same model, same account.
M02. Same provider, same model, rotated account.
M03. Same provider, different model.
M04. Different provider, compatible tool calling.
M05. Different provider, incompatible tool calling.
M06. Model alias remains unchanged while upstream changes.
M07. Reported model identity is missing.
M08. Reported model identity remains constant.
M09. Model generates malformed JavaScript.
M10. Model generates valid JavaScript with invalid arguments.
M11. Model refuses unsupported tool schemas.
M12. Model does not select the optimization tool.
M13. Model changes immediately before script generation.
M14. Model changes immediately after script generation.
M15. Model changes after a completed local execution.
M16. Model changes after a partial local execution.
M17. Model changes during script recovery.
M18. Model changes during independent verification.
M19. Gateway returns a transient failure.
M20. Gateway rotates through multiple models.
M21. Replacement model has a smaller context window.
M22. Replacement model produces incomplete tool arguments.
M23. Replacement model produces unnecessary repeated operations.
M24. Gateway becomes unavailable after local execution.
M25. Model capability improves after temporary suspension.
M26. A model alias is reassigned between sessions.
M27. Multiple agents share one alias simultaneously.
M28. Provider metadata conflicts with observed capabilities.
M29. Direct provider access is available without a gateway.
M30. Ordinary execution is required for the remaining session.

For every scenario verify:

- User objective preservation.
- Operation identity preservation.
- Completed-work preservation.
- Permission preservation.
- Correct fallback classification.
- No duplicated protected operation.
- No unnecessary program retention.
- No unbounded retry.
- No unauthorized routing change.
- Truthful compatibility reporting.

====================================================================
AUTOMATIC FALLBACK ACCEPTANCE MATRIX
====================================================================

Use the following expected policy unless verified system behavior
requires a documented equivalent.

Invalid script syntax:
Fallback immediately or after one justified bounded repair.

Missing runtime:
Fallback without requiring manual installation during the task.

Runtime crash:
Reconcile state, clean owned resources and fallback.

Unsupported model:
Suspend optimization for the affected capability scope.

Incompatible provider translation:
Fallback through the existing supported ordinary integration.

Temporary memory exhaustion:
Reduce pressure, reconcile and fallback when safe.

Infinite loop:
Interrupt, clean up, suspend unhealthy execution and fallback.

Output too large:
Use bounded reduction, streaming or ordinary execution.

Tool timeout:
Determine whether the operation may already have taken effect.

External write with missing response:
Treat as UNKNOWN and reconcile before considering repetition.

Ordinary product test failure:
Preserve evidence and investigate the actual product defect.

Permission denial:
Respect denial and do not route around it.

Explicit owner STOP:
Stop new work and perform only safe necessary cleanup.

Missing authorization:
Continue independent permitted work and identify the exact blocker.

No available working execution pathway:
Report the actual limitation without pretending completion.

====================================================================
SECURITY AND PERMISSION REGRESSION MATRIX
====================================================================

Validate defensive enforcement of existing authorization mechanisms.

Use controlled test fixtures, test doubles and explicitly owned
temporary resources.

Verify:

- Read-only work remains possible.
- Explicitly permitted writes remain possible.
- Protected paths remain protected.
- Sensitive files remain protected.
- Credentials remain redacted.
- Existing password protections remain active.
- Existing user-denied operations remain denied.
- Existing external-action boundaries remain active.
- Existing destructive-operation restrictions remain active.
- Script execution cannot grant itself additional authority.
- Nested tools receive their original authorization checks.
- Fallback preserves the original authorization decision.
- Cleanup cannot delete unrelated user files.
- Runtime shutdown cannot terminate unrelated processes.
- Concurrent users cannot access each other's execution data.
- Concurrent projects remain isolated.
- STOP remains effective during active execution.
- STOP remains effective during recovery.
- STOP remains effective during queued execution.
- STOP remains effective during parallel tool dispatch.
- STOP cannot be interpreted as a request to continue another way.
- Completion cannot trigger a historical forced-continuation loop.

If an integration cannot preserve existing authorization guarantees,
disable that integration until a supported safe solution exists.

Do not weaken protections to satisfy compatibility goals.

====================================================================
EXISTING CAPABILITY CROSS-CHECK
====================================================================

Inspect the actual UKit V5 implementation and reconcile Capability 23
with the existing capabilities.

At minimum evaluate the following relationships:

Capability 01:
Master intake must preserve the complete owner objective.

Capability 02:
Goal-first dispatch must preserve the ability to finish the task.

Capability 03:
Automatic decision mechanisms must avoid unnecessary owner questions.

Capability 04:
Parallel agents must share bounded host resources.

Capability 05:
Director and lanes must retain orchestration ownership.

Capability 06:
Playbooks and skills must avoid duplicate runtime instructions.

Capability 07:
Sol Review must preserve independent judgment and verification.

Capabilities 08–15:
Inspect the actual current repository definitions.
Do not invent missing names or responsibilities.
Document relevant integration requirements.

Capability 16:
Rust-native execution should reuse measured deterministic primitives.

Capability 17:
Project memory should retain useful knowledge without accumulating
generated script source or unnecessary transient execution data.

Capability 18:
Source intelligence should remain the preferred mechanism for existing
deterministic indexed source operations when beneficial.

Capability 19:
Telemetry should integrate without creating duplicate logging systems.

Capability 20:
Internal engineering execution should remain English-first, while the
owner-facing final report should remain Vietnamese.

Capability 21:
UVE must retain verification ownership, test integrity and performance
objectives.

Capability 22:
Hook protections, STOP behavior, conflict detection and authorization
boundaries must remain authoritative.

Capability 23:
Universal Code Mode must act as an optimization and reliability layer
that preserves the capabilities above.

Investigate current implementation names and requirements before
claiming any cross-capability relationship has been satisfied.

====================================================================
DELIVERY ARTIFACTS
====================================================================

Produce repository-appropriate engineering artifacts.

Avoid generating excessive documentation.

Prefer executable and maintainable artifacts.

Required outcomes include:

1. Production implementation.
2. Runtime adapter interfaces.
3. Authorized tool-dispatch integration.
4. Automatic execution strategy selection.
5. Model capability assessment.
6. 9Router-compatible integration behavior.
7. Resource-budget enforcement.
8. Automatic cleanup.
9. Automatic fallback.
10. Partial-operation reconciliation.
11. Bounded diagnostic telemetry.
12. Functional regression tests.
13. Failure-injection tests.
14. Long-running stability tests.
15. Reproducible performance benchmarks.
16. Model-switch verification matrix.
17. Compatibility evidence.
18. Installation and upgrade integration.
19. Rollback and disablement mechanisms.
20. Requirement traceability for all 800 identifiers.

Integrate artifacts into the existing repository structure.

Do not create an unnecessary parallel product hierarchy.

Do not generate hundreds of repetitive Markdown pages.

Do not install the full 800-item engineering specification into every
end-user agent context.

Maintain a compact operational documentation surface.

====================================================================
RELEASE AND ROLLOUT STRATEGY
====================================================================

Use the existing UKit versioning and delivery conventions.

Evaluate a staged rollout:

Stage 1:
Internal implementation with deterministic testing.

Stage 2:
Read-only optimized workloads.

Stage 3:
Supported bounded mixed workloads.

Stage 4:
Verified modification workflows with recovery protections.

Stage 5:
Automatic selection for demonstrated beneficial workloads.

Stage 6:
Broader availability after compatibility and stability evidence.

A staged implementation may be completed within the same controlled
engineering effort.

Do not delay completed safe work merely to create artificial phases.

Do not enable unverified high-risk optimization by default.

Keep unsupported combinations on ordinary execution.

Preserve existing user settings.

Preserve existing authentication.

Preserve existing owner decisions.

Preserve existing project data.

Preserve existing installed skills.

Preserve existing custom playbooks.

Preserve existing gateway connectivity.

Preserve existing STOP behavior.

Validate upgrade idempotency.

Validate rollback.

Validate failed-update recovery.

Verify existing users do not need to manually remove temporary
generated artifacts.

Verify ordinary users do not need to install Rust.

Verify ordinary users do not need to understand JavaScript runtimes.

Verify ordinary users do not need to edit gateway internals.

Do not publish externally, modify production infrastructure or perform
irreversible release actions without applicable authorization.

Complete all permitted release preparation independently.

====================================================================
INDEPENDENT ACCEPTANCE REVIEW
====================================================================

Before declaring completion, conduct an independent review of actual
implementation and actual execution evidence.

The reviewer must actively investigate whether:

- The optimization provides measurable value.
- Ordinary tasks have become slower.
- Model switching can corrupt task continuity.
- Hidden model identities create incorrect assumptions.
- Tool translation creates unsupported behavior.
- Generated programs accumulate on disk.
- Runtime contexts remain alive after completion.
- Child processes survive unexpectedly.
- Memory consumption grows under sustained workloads.
- Recovery can duplicate writes.
- Recovery can repeat external effects.
- Permission hooks can become inconsistent.
- STOP can become ineffective.
- Runtime failures can cause continuation loops.
- Project memory receives unnecessary transient content.
- Telemetry stores sensitive data.
- Verification evidence is lost through result reduction.
- Existing user customization is affected.
- Existing capabilities have degraded.
- Installation becomes unnecessarily complex.
- Unverified compatibility is presented as verified behavior.

Correct confirmed issues.

Repeat affected tests.

Repeat independent review for material corrections.

Do not create an infinite review cycle.

Terminate when acceptance criteria have been adequately established
or a clearly documented genuine blocker remains.

====================================================================
FINAL REQUIREMENT RECONCILIATION
====================================================================

Reconcile every numbered requirement from 001 through 800.

Verify there are exactly 800 unique identifiers.

Verify no identifiers are missing.

Verify no identifiers are duplicated.

Verify all PASS statuses have appropriate supporting evidence.

Verify BLOCKED statuses identify the precise dependency.

Verify NOT_APPLICABLE statuses have explicit technical justification.

Verify FAIL statuses include an actionable explanation.

Verify no pending status is silently treated as completion.

Differentiate:

- Designed.
- Implemented.
- Unit-tested.
- Integration-tested.
- End-to-end verified.
- Benchmarked.
- Independently reviewed.
- Release-ready.
- Released.

Do not collapse these distinctions into a single unsupported claim.

====================================================================
FINAL OWNER REPORT
====================================================================

Provide the final report in Vietnamese.

Keep the main report concise, understandable and decision-oriented.

Include:

A. Final implementation status.

B. What changed in UKit.

C. How Universal Code Mode selects execution strategies.

D. How ordinary execution remains available.

E. How 9Router model changes are handled.

F. Which model and gateway combinations were verified.

G. How temporary programs are disposed of.

H. How RAM and child processes are controlled.

I. How incomplete operations are reconciled.

J. How automatic fallback works.

K. How STOP and security hooks remain protected.

L. What happened during the 100,000-program stability test.

M. Actual performance before and after implementation.

N. Actual token consumption before and after implementation.

O. Actual request counts before and after implementation.

P. Actual memory consumption before and after implementation.

Q. Existing regression-test results.

R. Capability 21 integration results.

S. Capability 22 integration results.

T. Remaining limitations and unresolved blockers.

U. Requirement status totals for all 800 items.

V. Release readiness and rollback availability.

Provide evidence references using the existing repository conventions.

Do not present projected performance as measured performance.

Do not present simulated model compatibility as real-provider
compatibility.

Do not present unexecuted tests as successful tests.

Do not ask the owner to perform checks that you can perform yourself.

====================================================================
DEFINITION OF DONE
====================================================================

Capability 23 is complete only when the available implementation and
verification evidence establish the following:

1. UKit can continue to operate without Universal Code Mode.

2. Programmatic execution is selected when it provides justified value.

3. Ordinary tool calling remains available as a first-class pathway.

4. A generated program does not become permanent project clutter.

5. Completed executions release owned runtime resources.

6. Runtime failures do not require routine owner intervention.

7. Automatic fallback preserves completed verified work.

8. Unknown external effects are not blindly repeated.

9. Model changes through 9Router do not automatically invalidate
   completed task progress.

10. Observable model changes trigger appropriate capability reassessment.

11. Hidden model identity is handled honestly and conservatively.

12. Resource consumption remains bounded under sustained execution.

13. The feature does not depend on restarting the host application.

14. Existing authorization and security protections remain effective.

15. Explicit owner STOP remains authoritative.

16. Existing UKit capabilities remain operational.

17. UVE verification accuracy is preserved.

18. Sol Review maintains independent verification quality.

19. Installation and updates remain understandable and recoverable.

20. Performance improvements are supported by reproducible measurements.

21. All 800 requirements have been reconciled.

22. Material defects discovered during review have been corrected
    whenever technically achievable and authorized.

23. Remaining limitations are accurately disclosed.

====================================================================
FINAL EXECUTION COMMAND
====================================================================

Begin execution now.

Discover the actual repository state.

Read applicable project instructions.

Inspect existing implementation and previous engineering work.

Research current upstream behavior.

Establish a measurable baseline.

Create an integrated execution plan internally.

Allocate independent workstreams when beneficial.

Make evidence-based engineering decisions.

Implement the capability.

Integrate existing UKit functionality.

Preserve authorization and STOP.

Build the required verification infrastructure.

Run meaningful tests.

Inject controlled failures.

Measure actual performance.

Evaluate long-running resource stability.

Investigate unexpected results.

Correct discovered defects.

Repeat affected verification.

Conduct independent review.

Complete all authorized release preparation.

Reconcile the complete 800-requirement specification.

Return the verified Vietnamese owner report.

Do not stop at a proposal.

Do not stop at scaffolding.

Do not stop at a partially implemented runtime.

Do not stop because one optimization approach failed.

Change the approach when justified by evidence.

Continue independent useful work when a specific dependency is blocked.

Do not repeatedly ask the owner for routine engineering decisions.

Do not require manual cleanup for ordinary runtime failures.

Do not prioritize Code Mode utilization over successful task completion.

The owner should experience a faster, more reliable and more autonomous
UKit installation without needing to manage generated programs,
runtime resources, model compatibility or routine recovery.

END OF CAPABILITY 23 MASTER SPECIFICATION.
</pasted_content id="f4b6">
```
