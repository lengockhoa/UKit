# uKit Playbook & pstack Learning Master Document

> Status: **LIVING RESEARCH / DESIGN DOCUMENT**
>
> Mục tiêu: gom toàn bộ thảo luận hiện tại về pstack, Playbook, self-improving workflows và cách áp dụng vào uKit thành một tài liệu duy nhất, có thể tiếp tục cập nhật trong nhiều ngày.
>
> Target engines: **Claude Code / OMP / Codex**
>
> Nguyên tắc: **không copy Cursor/pstack nguyên xi**. Chỉ trích xuất concept, nguyên lý và khả năng triển khai theo hướng engine-neutral cho uKit.

---

# 0. Executive Summary

uKit hiện chưa có khái niệm **Playbook** như một first-class subsystem.

Đề xuất tổng thể:

```text
User Goal
   ↓
Task Classification
   ↓
Playbook Resolver
   ↓
Static / Composed / Dynamic Playbook
   ↓
User Overlay
   ↓
Project Overlay
   ↓
Machine Capabilities
   ↓
Session Constraints
   ↓
Resolved Playbook / PBIR
   ↓
Playbook Runtime
   ↓
Claude Code / OMP / Codex Adapter
   ↓
Execution
   ↓
Verification
   ↓
Evidence
   ↓
Experience Analyzer
   ↓
Learning Candidates
```

Công thức:

```text
Agent Behavior
=
Playbook
+ Principles
+ Skills
+ Project Context
+ User Preferences
+ Runtime State
+ Model Capability
```

Trong đó:

```text
Playbook  = WHAT TO DO / IN WHAT ORDER
Principle = HOW TO THINK
Skill     = HOW TO DO A SPECIALIZED ACTION
Context   = WHAT IS TRUE IN THIS PROJECT
User      = HOW THIS PERSON PREFERS TO WORK
Runtime   = WHAT HAS ALREADY HAPPENED
Model     = WHO EXECUTES THE WORK
```

Ba loại Playbook:

1. **Static Playbook**
   - Viết trước.
   - Review.
   - Version.
   - Eval.
   - Dùng cho task lặp lại.

2. **Composed Playbook**
   - Ghép từ reusable building block.
   - Dùng khi task có primary intent + modifiers.
   - Ví dụ Feature + Migration + Performance Guard.

3. **Dynamic Playbook**
   - AI tự thiết kế cho task đặc biệt.
   - Phải define done trước.
   - Phải validate trước khi execute.
   - Có thể trở thành candidate cho Static nếu pattern lặp lại.

---

# 1. Điều chỉnh quan trọng về Engine Mapping

## 1.1 uKit abstract tiers

```text
lite
code
smart
vision
```

## 1.2 OMP mapping

OMP không dùng kiểu "single SWE model cho mọi tier".

Mapping đúng:

```text
uKit lite   → OMP smol
uKit code   → OMP default
uKit smart  → OMP slow
uKit vision → OMP vision
```

Playbook không được hardcode:

```text
smol
default
slow
vision
```

Playbook chỉ nên yêu cầu role:

```yaml
reasoningRole: smart
```

OMP adapter mới resolve:

```text
smart → slow
```

---

# 2. pstack nên được xem như Research Source

pstack không nên là target architecture.

Đúng:

```text
pstack
 ↓
extract concept
 ↓
remove Cursor-specific implementation
 ↓
generalize
 ↓
uKit architecture
 ↓
Claude Code / OMP / Codex adapters
```

Sai:

```text
pstack command X
→ clone command X vào uKit
```

Nguyên tắc:

> Nếu một feature chỉ tồn tại vì Cursor có một API hay command cụ thể, không nên copy.

Chỉ giữ concept nếu sau khi bỏ Cursor ra nó vẫn có giá trị.

---

# 3. Những concept đáng học nhất từ pstack

pstack đáng học ở các lớp sau:

```text
routing
playbook
principles
verification
evidence
multi-agent reasoning
task discipline
session continuation
workflow generation
orchestration
self-improvement
```

Những concept cốt lõi:

```text
Mode → Playbook → Skill
Understand before modify
Role-based model routing
Generate → Critique → Judge
Swarm investigation
Principle registry
Evidence-based completion
Minimal-change / unslop pass
Agent handoff contract
Transcript / experience → workflow learning
```

---

# 4. Mode → Playbook → Skill Architecture

Một architecture tổng quát có thể là:

```text
Request
  ↓
Intent Classifier
  ↓
Mode
  ↓
Playbook
  ↓
Principles
  ↓
Agent Roles
  ↓
Skills
  ↓
Verification Gate
  ↓
Completion Evidence
```

Không nhất thiết user phải thấy "mode".

Mode có thể chỉ là internal execution strategy.

---

# 5. Principle khác Playbook và Skill thế nào

Đây là phần phải giữ rõ.

## 5.1 Principle

Principle là nguyên tắc tư duy.

Ví dụ:

```text
Understand before modify.
Prefer smallest correct change.
Evidence over assumption.
Do not introduce unnecessary abstraction.
Preserve existing behavior unless intentionally changing it.
```

Principle không quy định đầy đủ flow.

---

## 5.2 Skill

Skill là kỹ năng cụ thể.

Ví dụ:

```text
trace-code
write-test
review-diff
git-bisect
profile-runtime
browser-verify
inspect-schema
```

Skill trả lời:

> Làm việc X như thế nào?

---

## 5.3 Playbook

Playbook trả lời:

> Khi gặp loại công việc X, cần đi qua workflow nào để giải quyết nó đúng cách?

Ví dụ:

```text
Bug Fix Playbook

1. Understand symptom
2. Reproduce
3. Establish expected behavior
4. Trace relevant path
5. Identify root cause
6. Choose minimal fix
7. Implement
8. Re-run reproduction
9. Regression check
10. Review diff
11. Produce evidence
```

---

## 5.4 Plan

Plan là task-specific.

```text
Playbook
   ↓ instantiate with actual task
Plan
```

Ví dụ:

```text
Playbook:
Bug Fix

Task:
OAuth callback redirects wrong tenant.

Plan:
1. Inspect callback handler
2. Reproduce wrong tenant selection
3. Trace tenant resolver
4. Identify cache bug
5. Add test
6. Fix resolver
7. Run auth suite
```

---

# 6. Playbook không chỉ là "sách lập trình"

Cách hiểu "quyển sách dạy agent" là đúng, nhưng cần chỉnh:

```text
Principles = giáo trình tư duy
Playbooks  = quy trình nghề nghiệp
Skills     = kỹ năng thao tác
Memory     = kinh nghiệm
Context    = kiến thức project
Engine     = người thực thi
```

Playbook mạnh ở chỗ:

> Nó không chỉ nói "nên làm gì", mà định nghĩa workflow bắt buộc, thứ tự, điều kiện hoàn thành và evidence.

---

# 7. Playbook phải là Executable Specification

Không nên chỉ có:

```markdown
Khi fix bug nên reproduce trước.
Sau đó tìm root cause.
```

Agent có thể đọc rồi bỏ qua.

Nên instantiate thành state:

```yaml
run:
  playbook: bug-fix
  version: 1.0.0

steps:
  frame:
    status: completed

  reproduce:
    status: completed

  root_cause:
    status: running

  implement:
    status: pending

  verify:
    status: pending
```

Tức:

```text
Playbook Definition
      ↓
Playbook Run
      ↓
Execution State
```

---

# 8. Vì sao Playbook giúp agent ổn định hơn

Cùng một model có thể hôm nay làm:

```text
reproduce
→ investigate
→ fix
→ test
```

nhưng ngày khác lại:

```text
guess
→ edit
→ edit
→ "Done"
```

Playbook đưa discipline ra khỏi model.

```text
Model Intelligence
        +
uKit Engineering Discipline
```

---

# 9. Static Playbook

## 9.1 Định nghĩa

Static Playbook là workflow:

- thiết kế trước;
- review;
- version;
- eval;
- dùng lại nhiều lần.

Phù hợp với task pattern lặp lại.

---

# 10. Bộ Static Playbook căn bản cho uKit

Không cần implement hết ngay.

## P0 — Core Coding

```text
PB01 Investigation
PB02 Bug Fix
PB03 Feature
PB04 Refactor
PB05 Code Review
PB06 Test Improvement
PB07 Documentation Change
```

## P1 — Advanced Engineering

```text
PB08 Performance Investigation
PB09 Performance Optimization
PB10 Dependency Upgrade
PB11 API Change
PB12 Data / Schema Migration
PB13 Security Fix
PB14 Compatibility Fix
PB15 Build / CI Failure
PB16 Flaky Test
PB17 UI Visual Parity
PB18 Prototype / Spike
```

## P2 — Operational

```text
PB19 Release
PB20 Rollback
PB21 Incident Investigation
PB22 Runtime Forensics
PB23 Trace / Profile Analysis
PB24 Production Verification
```

## P3 — Agent / Project Operations

```text
PB25 Session Pickup
PB26 Pause / Handoff
PB27 Multi-Phase Implementation
PB28 Autonomous Run
PB29 Project Orchestration
PB30 Worktree / Branch Cleanup
```

P0 nên bắt đầu với:

```text
Investigation
Bug Fix
Feature
Refactor
Code Review
```

---

# 11. Static Playbook không nên framework-specific quá sớm

Sai:

```text
React Bug Fix
Vue Bug Fix
Python Bug Fix
Go Bug Fix
```

Đúng:

```text
Bug Fix Playbook
+
React Skill
+
Browser Verification Skill
```

Hoặc:

```text
Bug Fix Playbook
+
Python Skill
+
Pytest Skill
```

Công thức:

```text
Task Workflow
+
Domain Knowledge
+
Tool Capability
```

---

# 12. Nguồn để xây Static Playbook căn bản

Không nên download một bộ rồi runtime dùng nguyên.

Nên dùng internet làm knowledge source:

```text
Internet Sources
      ↓
Extract engineering knowledge
      ↓
Normalize
      ↓
Convert to uKit Standard
      ↓
Review
      ↓
Eval
      ↓
Versioned Registry
```

Nguồn nên tham khảo:

```text
pstack
Google Engineering Practices
Google SRE
Martin Fowler
Thoughtworks
Microsoft Engineering Fundamentals
GitHub Engineering
GitLab Engineering Handbook
Kubernetes contributor practices
AWS Builders Library
Stripe Engineering
Netflix Engineering
Meta Engineering
framework-specific best practices
```

---

# 13. pstack nên cung cấp gì cho Static Playbook

Nên extract:

```text
task routing
bug fix workflow
feature workflow
refactor workflow
investigation
performance work
runtime forensics
trace forensics
prototype
visual parity
session pickup
autonomous work
orchestration
dynamic workflow generation
verification discipline
```

Không copy command name.

---

# 14. Google Engineering Practices nên cung cấp gì

Đặc biệt hữu ích cho:

```text
code review
small changes
code health
tests
complexity
naming
documentation
```

Có thể sinh reusable blocks:

```text
review.code-health
review.test-quality
review.complexity
review.design
```

---

# 15. Google SRE nên cung cấp gì

Có ích cho:

```text
incident response
troubleshooting
rollback
release
change management
production verification
performance diagnosis
postmortem
```

Tư tưởng đáng học:

```text
prepared workflow
>
ad-hoc improvisation
```

---

# 16. uKit Playbook Standard

Đề xuất conceptual schema:

```yaml
apiVersion: ukit.dev/v1
kind: Playbook

metadata:
  id: bug-fix
  version: 1.0.0
  maturity: stable

intent:
  taskTypes:
    - defect
    - regression

objectives:
  - reproduce original failure
  - identify root cause
  - implement smallest correct fix
  - prove defect is resolved

principles:
  - understand-before-modify
  - evidence-over-assumption
  - smallest-correct-change

steps:
  - id: frame
    block: task.frame
    required: true

  - id: reproduce
    block: defect.reproduce
    required: true

  - id: trace
    block: code.trace
    required: true

  - id: root-cause
    block: defect.root-cause
    required: true

  - id: implement
    block: code.minimal-change
    required: true

  - id: verify
    block: defect.verify-fix
    required: true

  - id: regression
    block: test.regression
    required: true

  - id: review
    block: review.diff
    required: true

completion:
  all:
    - original_failure_is_resolved
    - required_tests_pass
    - no_known_regression

evidence:
  required:
    - reproduction_result
    - changed_files
    - test_result
```

---

# 17. Building Block

Composed Playbook chỉ khả thi nếu có reusable building blocks.

Ví dụ:

```text
task.frame
code.understand
code.trace
defect.reproduce
defect.root-cause
design.compare-options
test.characterize
test.regression
perf.baseline
perf.measure-after
migration.inventory
migration.compatibility-check
review.diff
review.code-health
runtime.observe
evidence.collect
```

---

# 18. Building Block Contract

Ví dụ:

```yaml
apiVersion: ukit.dev/v1
kind: WorkflowBlock

metadata:
  id: defect.reproduce
  version: 1.0.0

inputs:
  required:
    - reported_symptom
    - project_context

goals:
  - reproduce original failure
  - identify trigger

constraints:
  - do_not_modify_production_code

outputs:
  required:
    - reproduction_status
    - reproduction_steps
    - observed_behavior
    - expected_behavior

completion:
  any:
    - deterministic_reproduction_created
    - nondeterministic_reproduction_documented
    - reproduction_impossible_with_reason

evidence:
  - command_output
  - test_failure
  - runtime_observation
```

---

# 19. Composed Playbook

Composed không phải nối text files.

Sai:

```text
Feature.md
+
Migration.md
+
Performance.md
```

Đúng:

```text
Feature capability
+
Migration modifier
+
Performance modifier
↓
Building Block Graph
↓
Normalized Workflow
```

---

# 20. Ví dụ Composed Playbook

Task:

> Thêm feature mới, migrate schema và không được tăng latency.

Resolver:

```yaml
primaryIntent: feature

modifiers:
  - migration
  - performance-sensitive
```

Compile:

```text
frame
↓
understand-current-system
↓
define-contract
↓
migration.inventory
↓
perf.baseline
↓
design
↓
implement
↓
migration.compatibility-check
↓
functional.verify
↓
perf.measure-after
↓
review.diff
↓
evidence.collect
```

---

# 21. Dependency-aware Composition

Ví dụ:

```yaml
block: perf.measure-after

requires:
  - perf.baseline
  - code.change

produces:
  - perf.delta

mustRunAfter:
  - implementation
```

Migration:

```yaml
block: migration.compatibility-check

requires:
  - migration.inventory
  - code.change
```

Graph:

```text
           ┌→ migration.inventory ─────┐
frame → understand                     ├→ design → implement
           └→ perf.baseline ───────────┘                │
                                                        ├→ functional.verify
                                                        ├→ migration.compat
                                                        └→ perf.measure-after
                                                                  ↓
                                                               review
```

---

# 22. Composition Rules

## Rule 1 — Deduplicate

Equivalent blocks chỉ chạy một lần.

## Rule 2 — Merge compatible verification

Có thể dùng cùng một test run để satisfy nhiều predicate nếu evidence đủ.

## Rule 3 — Preserve hard dependencies

Không chạy after-measurement trước baseline.

## Rule 4 — Preserve safety barriers

Migration / destructive task không được optimizer bỏ rollback barrier.

## Rule 5 — Conflict detection

Hai block có constraint xung đột phải split phase hoặc replan.

## Rule 6 — Minimize ceremony

Sau merge:

```text
normalize
→ dedupe
→ simplify
```

Mục tiêu:

```text
minimum workflow preserving required guarantees
```

---

# 23. PBIR — Playbook Intermediate Representation

Đề xuất:

```text
Static ──────┐
             │
Composed ────┼→ PBIR → Runtime → Engine Adapter
             │
Dynamic ─────┘
```

PBIR giúp tất cả loại Playbook dùng cùng runtime.

Ví dụ:

```yaml
kind: PlaybookRun

intent:
  primary: feature
  modifiers:
    - migration
    - performance-sensitive

graph:
  nodes:
    - frame
    - understand
    - migration_inventory
    - perf_baseline
    - design
    - implement
    - functional_verify
    - migration_verify
    - perf_compare
    - review

  edges:
    - [frame, understand]
    - [understand, migration_inventory]
    - [understand, perf_baseline]
    - [migration_inventory, design]
    - [perf_baseline, design]
    - [design, implement]
```

---

# 24. Dynamic Playbook

Dynamic dùng cho task:

```text
lớn
lạ
cross-cutting
không match static tốt
nhiều constraint đặc biệt
```

Ví dụ:

> Port storage SQLite sang RocksDB, dual-read, backward compatibility, không downtime, benchmark không regress quá 5%.

Không nên ép thành "Feature".

---

# 25. Dynamic Playbook Builder

Sai:

```text
Task
↓
AI invents random workflow
↓
Execute
```

Đúng:

```text
Task
↓
Task Framing
↓
Extract Constraints
↓
Definition of Done
↓
Risk Classification
↓
Known Building Block Search
↓
Generate Missing Workflow
↓
Validate DAG
↓
Compile PBIR
↓
Execute
```

---

# 26. Definition of Done phải có trước Dynamic Workflow

Ví dụ:

```yaml
definitionOfDone:
  - all storage tests pass
  - compatibility tests pass
  - dual-read validated
  - rollback verified
  - p95 latency regression <= 5%
```

Workflow tồn tại để đạt DoD.

Không sinh list steps cho đẹp.

---

# 27. Dynamic Workflow Validator

Các rule ví dụ:

```text
V01 Every completion predicate has a verification path.
V02 Destructive operations require rollback or explicit boundary.
V03 Performance requirements require baseline.
V04 Behavior-preserving refactor requires contract pinning.
V05 Migration requires inventory + compatibility validation.
V06 UI change requires runtime/UI verification when possible.
V07 Every generated block has explicit output.
V08 No cyclic dependencies.
V09 No unresolved block conflicts.
V10 Required evidence can be produced by current tooling.
```

---

# 28. Dynamic → Static Promotion

Nếu pattern lặp nhiều:

```text
Dynamic Playbook
      ↓
Pattern Detection
      ↓
Candidate
      ↓
Review / Eval
      ↓
Canonicalize
      ↓
Promote
      ↓
Static Playbook
```

Nhưng không auto-promote trực tiếp.

---

# 29. Static / Composed / Dynamic không phải ba engine riêng

Tất cả nên compile về PBIR:

```text
Static
Composed
Dynamic
   ↓
PBIR
   ↓
Playbook Runtime
   ↓
Claude / OMP / Codex
```

---

# 30. Router chọn loại Playbook

```text
if task matches known stable workflow:
    Static

else if task = known primary intent + known modifiers:
    Composed

else:
    Dynamic
```

Ví dụ:

```text
"Fix crash"
→ Static Bug Fix

"Add export"
→ Static Feature

"Add export + migrate schema"
→ Composed

"Replace persistence architecture while maintaining old plugin compatibility"
→ Dynamic
```

---

# 31. Primary Intent + Modifiers

Classifier không chỉ trả:

```text
feature
```

Nên trả:

```yaml
primaryIntent: feature

modifiers:
  - migration
  - backward-compatibility
  - performance-sensitive
  - user-visible-ui

risk:
  level: medium
```

---

# 32. Playbook Layers

Có thể tách:

```text
Layer A — Intent
Layer B — Modifiers
Layer C — Environment
Layer D — Execution Capability
```

Ví dụ:

```text
Intent:
feature

Modifiers:
migration
performance-sensitive

Environment:
backend
database

Capabilities:
shell
tests
git
subagents
```

---

# 33. Engine-neutral Design

Playbook không nên hardcode:

```yaml
runWith: claude-code-subagent
```

Nên:

```yaml
requires:
  - code_read
  - shell
  - test_runner
```

Adapter resolve engine-specific execution.

---

# 34. Claude Code / OMP / Codex chỉ là Runtime

Kiến trúc:

```text
uKit Core
│
├── Router
├── Playbook Registry
├── Principles
├── Skills
├── Memory
├── Context Compiler
├── Verification
├── Evidence Ledger
└── Learning
     │
     ↓
Execution IR / PBIR
     │
     ├── Claude Code Adapter
     ├── OMP Adapter
     └── Codex Adapter
```

Không để engine sở hữu workflow.

---

# 35. Model Role Routing

Workflow chỉ nói role:

```yaml
roles:
  scout: lite
  worker: code
  judge: smart
  vision: vision
```

Adapter/provider resolver tự map.

OMP:

```text
lite   → smol
code   → default
smart  → slow
vision → vision
```

Nếu provider chỉ có một model:

```text
lite
code
smart
→ selected model
```

---

# 36. Step State Machine

```text
PENDING
READY
RUNNING
BLOCKED
SKIPPED
FAILED
COMPLETED
```

Nếu skip:

```yaml
status: skipped
reason: "No test runner exists"
impact:
  - reduced-confidence
```

Không silent skip.

---

# 37. Resume / Session Pickup

Vì state thuộc uKit:

```text
Session A
Claude Code
↓
step 1–4 complete
↓
persist state

Session B
OMP
↓
resume step 5
```

Không cần đọc lại toàn bộ conversation.

---

# 38. Handoff Contract

```yaml
handoff:
  completed:
    - reproduce
    - root-cause

  current:
    - implementation

  verifiedFacts:
    - duplicate originates in retry handler

  hypothesesRejected:
    - database duplicate write

  files:
    - src/retry.ts
    - tests/retry.test.ts

  remaining:
    - implement
    - verify
    - regression
```

---

# 39. Evidence Ledger

"Done" không phải evidence.

Ví dụ:

```yaml
evidence:
  reproduction:
    command: "pnpm test retry"
    result: failed-before

  fixVerification:
    command: "pnpm test retry"
    result: passed-after

  regression:
    command: "pnpm test"
    result: passed
```

---

# 40. Completion Predicate

Bug Fix:

```yaml
completion:
  all:
    - original_failure_resolved
    - root_cause_documented
    - required_tests_pass
    - regression_check_complete
```

Refactor:

```yaml
completion:
  all:
    - behavior_contract_preserved
    - tests_pass
    - structure_goal_met
```

Performance:

```yaml
completion:
  all:
    - baseline_exists
    - after_measurement_exists
    - target_metric_improved
    - correctness_preserved
```

---

# 41. Confidence Levels

Có thể dùng:

```text
VERIFIED
SUPPORTED
INFERRED
UNKNOWN
```

Ví dụ:

```yaml
rootCause:
  confidence: VERIFIED
```

---

# 42. Playbook Versioning

```text
bug-fix@1.0.0
bug-fix@1.1.0
bug-fix@2.0.0
```

PlaybookRun lưu version cụ thể.

---

# 43. Playbook Maturity

```text
experimental
candidate
stable
deprecated
```

Dynamic mới sinh:

```text
experimental
```

Playbook đã eval ổn:

```text
stable
```

---

# 44. Source Provenance

```yaml
sources:
  - type: external
    name: pstack

  - type: external
    name: Google Engineering Practices

  - type: internal
    name: uKit lessons
```

Mục tiêu là trace nguồn concept, không copy verbatim.

---

# 45. Candidate Registry

Structure:

```text
.ukit/
  playbooks/
    stable/
    candidate/
    experimental/
    generated/

  blocks/
    task/
    code/
    defect/
    test/
    review/
    migration/
    performance/

  principles/
```

---

# 46. Eval Playbook

Playbook cũng phải được test.

Compare:

```text
No Playbook
vs
Playbook
```

Metrics:

```text
task success
regression count
unnecessary changes
tool calls
tokens
time
human corrections
verification quality
```

Nếu playbook làm agent tệ hơn → sửa hoặc bỏ.

---

# 47. Playbook Linter

Check:

```text
unique step IDs
no cyclic dependencies
required blocks exist
completion predicates resolvable
no impossible capabilities
skip policy defined
outputs are explicit
```

---

# 48. Playbook Explainability

Internal diagnostic có thể nói:

```text
Selected:
Feature

Modifiers:
Migration
Performance Sensitive

Added blocks:
migration.inventory
migration.compatibility-check
perf.baseline
perf.compare
```

Tốt cho tuning router.

---

# 49. Project-Level Extension

Project không nên fork full playbook.

Ví dụ:

```yaml
extends: feature@3

insertAfter:
  implementation:
    - company.security-scan

completionAdd:
  - lint_pass
```

---

# 50. Domain Packs

Có thể có:

```text
web-frontend-pack
node-backend-pack
python-pack
database-pack
extension-pack
mobile-pack
```

Pack chứa:

```text
skills
blocks
principles
validators
```

Không nhất thiết full playbook.

---

# 51. Self-Improving Playbook — Ý tưởng trung tâm

Mục tiêu dài hạn:

> AI không chỉ dùng playbook, mà còn học từ lịch sử sử dụng để cải tiến workflow.

Nhưng nếu mỗi project / mỗi user fork file riêng sẽ nhanh chóng rời rạc.

Do đó cần multi-scope learning.

---

# 52. Boundary học không nên là "computer"

Computer không nên là identity chính.

Vì:

```text
1 user → nhiều computer
1 computer → nhiều project
```

Máy tính chỉ nên là:

```text
Execution Environment Profile
```

Lưu:

```text
available tools
OS
shell
browser
runtime
GPU
package manager
```

Không lưu working preference của user vào machine scope.

---

# 53. Multi-Scope Learning

Đề xuất 5 layer:

```text
L0 — Global uKit
L1 — User
L2 — Project
L3 — Machine / Environment
L4 — Session / Task
```

Final:

```text
Resolved Playbook
=
Global Base
+ User Overlay
+ Project Overlay
+ Machine Capabilities
+ Session Constraints
```

---

# 54. Global uKit Playbook

Đây là baseline chung:

```text
Bug Fix
Feature
Refactor
Investigation
Code Review
...
```

Không phụ thuộc LenK hay Tridl.

Ưu điểm:

```text
consistent
versionable
maintainable
internet knowledge reusable
all users benefit
```

Không nên customize trực tiếp per user.

---

# 55. User Playbook / User Overlay

Ví dụ LenK:

```text
prefers autonomous completion
minimal confirmation
research architecture before major change
root cause over workaround
runtime verification preferred
```

Tridl:

```text
prefers small incremental steps
test immediately
faster iteration
different parallelism preference
```

Nhưng không fork full global playbook.

Nên:

```text
Global Base
+
User Overlay
```

Ví dụ:

```yaml
extends: bug-fix@3

user: lenk

preferences:
  autonomy: high
  confirmation: minimal
  rootCauseDepth: high

insertions:
  - after: verify
    block: runtime.smoke-test
```

---

# 56. Project Overlay

Project knowledge khác user preference.

Ví dụ uKit:

```text
no OpenCode support
must preserve Claude/OMP/Codex neutrality
model routing changes require cross-engine validation
provider names must stay abstract
```

Đây phải là:

```text
PROJECT
```

không phải USER.

---

# 57. Machine Profile

Ví dụ:

```text
MacMini-2
```

có:

```text
node
pnpm
browser
docker
certain CLIs
```

Runtime dùng machine capability để quyết định:

```text
có thể browser verify không?
có profiler không?
có test runner không?
```

---

# 58. Session / Task Scope

Temporary constraint:

```text
Do not touch router yet.
Only implement registry.
Do not modify public API.
```

Không nên học lâu dài.

---

# 59. Learning Scope Classification

Mỗi lesson phải hỏi:

> Điều vừa học đúng ở scope nào?

Scopes:

```text
GLOBAL
USER
PROJECT
MACHINE
SESSION
```

Ví dụ:

```text
"Always run pnpm test"
```

không nên promote Global.

Có thể là:

```text
PROJECT
```

Abstraction generic hơn:

```text
Run the appropriate regression suite after changes.
```

có thể là Global candidate.

---

# 60. Promotion Ladder

Conceptual:

```text
Session
   ↓
Project
   ↓
User
   ↓
Global Candidate
   ↓
Global Stable
```

Nhưng không promote theo frequency đơn thuần.

Phải abstract lesson.

---

# 61. LenK Example

Across:

```text
uKit
BAGuide
Website A
Extension B
```

Nếu nhiều lần explicit:

```text
"đừng hỏi nữa, làm tới khi xong"
```

→ USER lesson:

```yaml
autonomy: high
confirmation: minimal
continueUntilCompletionPredicate: true
```

Nhưng:

```text
Whenever uKit orchestration changes,
test Claude + OMP + Codex.
```

→ PROJECT lesson.

---

# 62. Tridl Example

Nếu Tridl làm hàng ngày và lặp pattern:

```text
small change
→ test
→ next step
```

có thể thành:

```text
Tridl User Overlay
```

Khi chạy trên một project cụ thể:

```text
Global Feature
+
Tridl Overlay
+
Project Overlay
```

---

# 63. Conflict Resolution

Priority nên là:

```text
Task Constraint
>
Project Constraint
>
User Preference
>
Global Default
```

User preference không được override project invariant hoặc safety boundary.

---

# 64. Học bằng Delta, không học bằng Fork

Đây là nguyên tắc cốt lõi.

Sai:

```text
lenk-bugfix.md
tridl-bugfix.md
project-x-bugfix.md
project-y-bugfix.md
```

Sau vài tháng sẽ loạn.

Đúng:

```text
Canonical Playbook
+
Structured Overlay
```

Tức:

> Learn as delta, not full copy.

---

# 65. Candidate vs Stable

User/Profile cũng nên có:

```text
stable/
candidate/
```

Ví dụ LenK:

```text
stable:
- autonomous completion
- minimal confirmation

candidate:
- prefers parallel investigation
- prefers research before architecture change
```

Chỉ promote sau đủ evidence.

---

# 66. Project Learning cũng cần Candidate / Stable

Ví dụ:

```text
stable:
- pnpm
- monorepo
- no OpenCode

candidate:
- always run adapter matrix after orchestration changes
```

---

# 67. Experience Analyzer

Sau mỗi run:

```text
Execution
 ↓
Result
 ↓
Experience Analyzer
 ↓
Extract Lessons
 ↓
Classify Scope
 ↓
Candidate Store
```

---

# 68. Dynamic Playbook Learning

Một Dynamic Playbook có thể sinh nhiều loại lesson:

```text
Dynamic Run
     ↓
Experience Decomposition
     ↓
┌────────┬─────────┬──────────┬──────────┐
Global   User      Project    Discard
candidate candidate candidate ephemeral
```

Ví dụ:

```text
generic migration pattern → Global candidate
LenK preference → User candidate
uKit-specific adapter step → Project candidate
one-off file name → discard
```

---

# 69. AI không nên sửa Stable Playbook trực tiếp

Flow:

```text
Observe
 ↓
Extract Lesson
 ↓
Classify Scope
 ↓
Store Candidate
 ↓
Accumulate Evidence
 ↓
Evaluate
 ↓
Propose Overlay Patch
 ↓
Promote
```

Không:

```text
1 observation
→ mutate stable playbook
```

---

# 70. Learning Record Example

```yaml
candidate:
  concept: autonomous_completion

scope: user
owner: lenk

evidence:
  occurrences: 17
  explicitRequests: 8

confidence: high

proposal:
  confirmationPolicy: minimal
```

---

# 71. User Profile vs User Playbook

Nên tách:

```text
User Profile
=
preferences / work style / recurring constraints

User Playbook Overlay
=
actual delta applied to workflow
```

Không phải mọi preference đều biến thành workflow step.

---

# 72. Global Knowledge vs Global Playbook

Global knowledge có thể chứa:

```text
engineering principles
patterns
anti-patterns
review heuristics
```

Global Playbook chứa executable workflow.

Không nên nhồi knowledge text vào playbook.

---

# 73. "Sách dạy agent" nên là một Stack

```text
Engineering Handbook
├── Principles
├── Playbooks
├── Skills
├── Patterns
├── Anti-patterns
└── Lessons
```

Playbook là workflow layer, không phải toàn bộ handbook.

---

# 74. Multi-Agent Deliberation

pstack đáng học các pattern:

```text
Generate
→ Critique
→ Judge
```

và:

```text
Swarm Investigation
```

Nhưng uKit nên generalize.

Ví dụ:

```text
Problem
 ├→ Worker A: solution
 ├→ Worker B: alternative
 └→ Reviewer: critique
       ↓
     Judge
```

Không bắt buộc dùng cùng engine.

Có thể sau này:

```text
Claude Code
vs
OMP
vs
Codex
```

---

# 75. Swarm nên dùng ở đâu

Tốt cho:

```text
research
architecture
bug investigation
root cause
large refactor analysis
```

Không nên spawn nhiều worker cho mọi task.

---

# 76. Role Contracts cho Agent

Mỗi worker nên có:

```text
scope
inputs
expected outputs
verification
handoff
```

Không giao kiểu:

```text
"đi nghiên cứu đi"
```

---

# 77. Principle Registry

uKit nên có registry:

```yaml
principles:

  understand-first:
    rules:
      - inspect before modify
      - identify ownership
      - trace call path

  smallest-correct-change:
    rules:
      - avoid unrelated refactor
      - preserve API

  prove-before-done:
    rules:
      - execute verification
      - provide evidence
```

Task/playbook chỉ reference ID.

---

# 78. Evidence-Based Completion

uKit nên phân biệt:

```text
IMPLEMENTATION_DONE
≠
TASK_DONE
```

Task chỉ DONE khi completion predicates pass.

---

# 79. Unslope / Minimalism Pass

Một concept đáng học từ pstack:

```text
remove unnecessary abstraction
remove bloated comments
remove duplicate helpers
avoid defensive overengineering
```

Có thể thành:

```text
review.minimality
```

hoặc principle:

```text
smallest-correct-change
```

---

# 80. Session Pickup

Một playbook riêng có thể:

```text
load state
read evidence
understand current step
resume
```

Không bắt agent re-read entire history.

---

# 81. Pause / Handoff

Task dài cần:

```text
completed
current
remaining
verified facts
open questions
files touched
evidence
```

Đây là first-class workflow, không chỉ summary text.

---

# 82. Autonomous Run

Có thể có playbook:

```text
frame
→ plan
→ execute
→ verify
→ recover
→ continue
→ complete
```

Nhưng permission policy tách riêng.

---

# 83. Permission không nên nằm cứng trong Playbook

Playbook chỉ mô tả workflow.

Permission layer quyết định:

```text
auto
confirm
deny
```

Điều này quan trọng với Claude Code / OMP / Codex khác nhau.

---

# 84. Failure Recovery

Nếu step fail:

```text
retry
alternate strategy
branch investigation
re-plan
escalate
block
```

Ví dụ:

```text
Bug Fix
↓
cannot reproduce
↓
Investigation subflow
```

---

# 85. Escalation

```text
Static
 ↓ ambiguity
Composed
 ↓ still insufficient
Dynamic
```

Hoặc:

```text
Bug Fix
↓
discovers migration
↓
Composed / Dynamic
```

---

# 86. Replanning

Playbook definition immutable.

Run graph có thể amend:

```yaml
amendments:
  - reason: "schema migration discovered"
    added:
      - migration.inventory
      - migration.compatibility-check
```

---

# 87. Decision Log

Task phức tạp nên lưu:

```yaml
decisions:
  - decision: "Use dual-write migration"
    reason: "Backward compatibility required"
    alternatives:
      - offline migration
      - hard cutover
```

Đây là input tốt cho future learning.

---

# 88. Learning Loop

```text
Run
 ↓
Result
 ↓
Failure / Correction
 ↓
Experience Analysis
 ↓
Candidate Lesson
 ↓
Scope Classification
 ↓
Eval
 ↓
Overlay / Playbook Improvement
```

---

# 89. Dynamic không phải User-specific mặc định

Dynamic Playbook chỉ là workflow generated for a task.

Sau run mới phân tích:

```text
cái gì là generic?
cái gì là user preference?
cái gì là project-specific?
cái gì là one-off?
```

Không gắn dynamic = user.

---

# 90. User-specific Dynamic Patterns

Nếu LenK thường gặp và giải task theo một pattern riêng:

```text
Dynamic pattern
↓
user candidate
↓
validated repeated behavior
↓
LenK overlay / personal reusable composed template
```

Tương tự Tridl.

---

# 91. Personal Playbook không nên tách khỏi Global Base

Ví dụ:

```text
Global Bug Fix @ 5
+
LenK Delta
```

Không:

```text
LenK Bug Fix Fork @ 2.7
```

Như vậy Global nâng version vẫn được hưởng.

---

# 92. Project Learning không nên leak sang User

Ví dụ:

```text
uKit uses pnpm
```

không được trở thành:

```text
LenK always uses pnpm
```

Scope classification là bắt buộc.

---

# 93. User Learning không nên leak sang Global

Ví dụ LenK thích:

```text
autonomous execution
```

không có nghĩa mọi user đều thích.

Global chỉ chứa safe default.

---

# 94. Computer Scope chỉ chứa Environment Capability

Ví dụ:

```yaml
machine:
  os: macos
  shell: zsh
  node: true
  pnpm: true
  docker: true
  browser: true
```

Không chứa:

```yaml
preferences:
  confirmation: minimal
```

---

# 95. Runtime Resolution

Ví dụ:

```text
Global:
Feature Playbook

User:
LenK → autonomous

Project:
uKit → preserve engine neutrality

Machine:
Mac mini → browser + pnpm

Task:
Implement registry only
```

Compile thành:

```text
Resolved PBIR
```

---

# 96. Proposed Directory Model

Conceptual:

```text
.ukit/
  playbooks/
    global/
      stable/
      candidate/

    generated/
      dynamic/

  users/
    lenk/
      preferences.yaml
      overlays/
      candidates/

    tridl/
      preferences.yaml
      overlays/
      candidates/

  projects/
    <project-id>/
      overlays/
      knowledge/
      candidates/

  machines/
    <machine-id>/
      capabilities.yaml

  runs/
    <run-id>/
      pbir.yaml
      state.yaml
      evidence.yaml
      decisions.yaml
```

---

# 97. Static Playbook Example — Bug Fix

```text
FRAME
 ↓
REPRODUCE
 ↓
UNDERSTAND
 ↓
TRACE
 ↓
ROOT CAUSE
 ↓
MINIMAL FIX
 ↓
VERIFY ORIGINAL FAILURE
 ↓
REGRESSION
 ↓
DIFF REVIEW
 ↓
EVIDENCE
```

---

# 98. Static Playbook Example — Feature

```text
FRAME GOAL
 ↓
UNDERSTAND EXISTING SUBSYSTEM
 ↓
DEFINE ACCEPTANCE
 ↓
DESIGN
 ↓
IMPLEMENT
 ↓
FUNCTIONAL VERIFY
 ↓
RUNTIME VERIFY
 ↓
REVIEW
 ↓
EVIDENCE
```

---

# 99. Static Playbook Example — Refactor

```text
PIN EXISTING CONTRACT
 ↓
CHARACTERIZATION TEST
 ↓
UNDERSTAND DEPENDENCIES
 ↓
STRUCTURAL CHANGE
 ↓
EQUIVALENCE CHECK
 ↓
TEST
 ↓
REVIEW
```

---

# 100. Composed Example — Feature + Migration

```text
frame
↓
understand
↓
feature contract
↓
migration inventory
↓
migration strategy
↓
design
↓
implement
↓
migration compatibility
↓
feature verify
↓
review
```

---

# 101. Composed Example — Bug Fix + Performance

```text
reproduce leak
↓
runtime evidence
↓
root cause
↓
performance baseline
↓
fix
↓
verify leak
↓
compare performance
↓
regression
↓
review
```

---

# 102. Dynamic Example

Task:

> Replace session implementation while supporting old mobile clients for 90 days.

Generated workflow:

```text
1. Frame compatibility constraints
2. Inventory old clients
3. Define old/new protocol
4. Define coexistence window
5. Define rollback
6. Build compatibility harness
7. Implement dual-mode server
8. Verify old clients
9. Verify new clients
10. Security review
11. Rollout
12. Observe
13. Remove legacy after exit predicate
```

Reuse blocks:

```text
code.understand
compat.inventory
test.characterize
migration.rollback
security.review
release.canary
evidence.collect
```

---

# 103. Risk-aware Dynamic

Risk levels:

```text
low
medium
high
critical
```

Risk càng cao:

```text
more verification
more rollback
more review
less autonomous destructive action
```

---

# 104. P0 Implementation Proposal

## P0.1 Schema

Tạo:

```text
Playbook schema
WorkflowBlock schema
PlaybookRun schema
```

## P0.2 Five Static Playbooks

```text
investigation
bug-fix
feature
refactor
code-review
```

## P0.3 Runtime

Support:

```text
step state
skip reason
completion predicate
evidence
resume
```

## P0.4 Adapters

```text
Claude Code
OMP
Codex
```

---

# 105. P1 — Extract Building Blocks

Sau khi 5 playbook chạy ổn, tìm duplication:

```text
task.frame
code.understand
code.trace
test.characterize
test.run
review.diff
evidence.collect
```

Không design 100 blocks upfront.

---

# 106. P2 — Composed Playbook

Bắt đầu với modifiers:

```text
migration
performance-sensitive
compatibility-sensitive
```

---

# 107. P3 — Dynamic Playbook

Chỉ làm khi:

```text
schema stable
blocks stable
completion stable
runtime stable
```

---

# 108. P4 — Self-Improvement

Thêm:

```text
Experience Analyzer
Scope Classifier
Candidate Store
Promotion Pipeline
User Overlay Learning
Project Overlay Learning
```

---

# 109. Không nên làm

```text
NO: copy nguyên pstack commands.
NO: hardcode Cursor architecture.
NO: 100 playbooks ngay từ đầu.
NO: framework-specific explosion.
NO: dynamic workflow without validation.
NO: direct mutation of stable playbook after one run.
NO: full user playbook forks.
NO: full project playbook forks.
NO: machine as learning identity.
NO: merge playbooks bằng text concatenation.
NO: "Done" as completion predicate.
NO: permission logic coupled to playbook.
```

---

# 110. Recommended Mental Model

```text
                    uKit Engineering System
                              │
        ┌─────────────────────┼─────────────────────┐
        │                     │                     │
   Principles             Playbooks               Skills
   how to think          how to proceed          how to do
        │                     │                     │
        └─────────────────────┼─────────────────────┘
                              ↓
                         Context Compiler
                              ↓
                         Playbook Resolver
                              ↓
                    Static / Compose / Dynamic
                              ↓
                       Global Base
                              ↓
                         User Overlay
                              ↓
                       Project Overlay
                              ↓
                    Machine Capabilities
                              ↓
                     Session Constraints
                              ↓
                             PBIR
                              ↓
                       Playbook Runtime
                              ↓
             ┌────────────────┼────────────────┐
             ↓                ↓                ↓
         Claude Code          OMP             Codex
                              ↓
                           Evidence
                              ↓
                        Completion Gate
                              ↓
                     Experience Analyzer
                              ↓
              ┌───────────────┼───────────────┐
              ↓               ↓               ↓
           User Cand.     Project Cand.    Global Cand.
```

---

# 111. Central Design Thesis

Playbook không nên được xem là prompt text.

Nó nên là:

> **Executable workflow contract for AI engineering.**

Static Playbook:

```text
known discipline
```

Composed Playbook:

```text
known guarantees combined
```

Dynamic Playbook:

```text
new workflow synthesized for novel task
```

Self-learning layer:

```text
experience
→ lesson
→ scope
→ candidate
→ validation
→ improvement
```

Canonical playbook vẫn dùng chung.

Personalization xảy ra bằng **overlay / delta**, không phải fork.

---

# 112. Open Questions cho các vòng discuss tiếp theo

1. PBIR nên là YAML, JSON hay frontmatter + Markdown?
2. Building Block nên nhỏ đến mức nào?
3. Ordered list đủ cho P0 hay cần DAG ngay?
4. Completion predicate eval bằng tool hay judge model?
5. Evidence ledger lưu ở project hay global run store?
6. User identity quản lý ra sao khi nhiều máy?
7. Project identity quản lý ra sao khi clone cùng repo sang máy khác?
8. Machine capability discovery nên runtime detect hay cached?
9. User Overlay merge conflict xử lý thế nào?
10. Project Overlay có thể override Global step đến mức nào?
11. Dynamic workflow validator rule-based hay model-assisted?
12. Khi nào candidate đủ mạnh để promote?
13. Có rollback user learning không?
14. Có decay / forget candidate cũ không?
15. Làm sao phân biệt preference thật và tình huống tạm thời?
16. Có cần explicit feedback "đừng học cái này"?
17. Có nên có private personal playbook encrypted/local-only?
18. Có sync User Overlay giữa nhiều máy không?
19. Project lessons nên commit vào repo hay giữ local?
20. Có nên cho team share Project Playbook?
21. Playbook eval benchmark được tổ chức thế nào?
22. Có cross-engine eval giữa Claude Code / OMP / Codex không?
23. Dynamic → Static promotion có cần human approval?
24. User Overlay → stable có cần explicit user approval?
25. Global candidate có thể aggregate từ nhiều user mà vẫn bảo vệ privacy thế nào?
26. Có nên có "playbook diff" để explain AI đã tự cải tiến gì?
27. Có version pin per project không?
28. Có rollback to previous playbook version không?
29. Có experiment A/B giữa playbook versions không?
30. Có tự detect "playbook làm task chậm hơn" để downgrade không?

---

# 113. Next Recommended Deep-Dive

Tài liệu con tiếp theo nên đào vào:

```text
PB01 Investigation
PB02 Bug Fix
PB03 Feature
PB04 Refactor
PB05 Code Review
```

Mỗi playbook mô tả:

```text
Intent
Non-goals
Entry conditions
Principles
Steps
Building blocks
Inputs
Outputs
Completion predicates
Evidence
Failure paths
Escalation
Dynamic amendments
User overlay points
Project overlay points
Claude Code notes
OMP notes
Codex notes
Examples
Anti-patterns
```

Sau khi 5 playbook này đủ chín, mới extract Building Block Registry.

---

# 114. References / Research Seeds

- pstack repository:
  https://github.com/cursor/plugins/tree/main/pstack

- pstack main mode:
  https://github.com/cursor/plugins/blob/main/pstack/skills/poteto-mode/SKILL.md

- pstack guide:
  https://github.com/cursor/plugins/blob/main/pstack/docs/guide/02-poteto-mode.md

- Google Engineering Practices:
  https://google.github.io/eng-practices/

- Google Code Review Guide:
  https://google.github.io/eng-practices/review/

- Google SRE Book:
  https://sre.google/sre-book/table-of-contents/

- Google Incident Management Guide:
  https://sre.google/resources/practices-and-processes/incident-management-guide/

---

# 115. Working Rule for Future Discussions

Từ đây về sau, mọi concept mới học từ pstack hoặc nguồn khác nên được đánh giá bằng format:

```text
Concept
↓
Problem it solves
↓
Why it is useful
↓
Engine-neutral interpretation
↓
Where it belongs:
  Principle?
  Playbook?
  Building Block?
  Skill?
  Memory?
  User Overlay?
  Project Overlay?
↓
How it maps to Claude Code / OMP / Codex
↓
Risk / trade-off
↓
Adopt / Adapt / Experiment / Reject
```

Mục tiêu là giữ uKit có kiến trúc nhất quán dù tài liệu này tiếp tục mở rộng rất lớn.


---

# PART II — pstack Feature Catalog for uKit

> Mục tiêu của phần này: tách Playbook ra khỏi toàn bộ hệ ý tưởng còn lại.
>
> Playbook chỉ là **một subsystem**.
>
> Phần này liệt kê các capability đáng học từ pstack theo cách engine-neutral, rồi map vào kiến trúc uKit dành cho Claude Code / OMP / Codex.

---

# 116. Feature Taxonomy Overview

Đề xuất chia toàn bộ ý tưởng pstack/uKit thành các subsystem:

```text
A. Task Routing & Modes
B. Playbook System
C. Principle System
D. Code Understanding
E. Design & Architecture
F. Multi-Agent / Parallelism
G. Verification & Evidence
H. Coding Quality / Cleanup
I. Session Continuity
J. Autonomous Execution
K. Model / Role Routing
L. Personalization / Learning
M. Review / Shipping
N. Runtime / Performance Forensics
O. Tooling / Leverage
P. Documentation / Communication
Q. Safety / Isolation
R. Evaluation / Improvement
```

Playbook hiện chỉ là nhóm B.

---

# 117. A — Task Routing & Modes

## F001 — Unified Task Entry Point

Concept:

```text
user says goal
↓
uKit routes automatically
```

Không bắt user nhớ skill/command.

uKit interpretation:

```text
Task Router
```

Engine-neutral:

```text
Claude Code / OMP / Codex chỉ nhận resolved execution
```

Value:

- giảm prompt ceremony;
- giảm dependency vào kiến thức của user về tool;
- giữ workflow consistency.

---

## F002 — Sticky Execution Mode

Một khi task đã được route vào workflow, những turn tiếp theo như:

```text
continue
do it
keep going
```

không cần classify lại từ đầu nếu context chưa đổi.

Need:

```text
activeTaskId
activeMode
activePlaybook
currentState
```

---

## F003 — Explicit New-Task Boundary

Concept:

```text
new task
```

hoặc internal detector reset active workflow.

Mục tiêu:

- tránh context bleed;
- tránh agent coi câu hỏi mới là continuation của task cũ.

---

## F004 — Rigor Detection

Không phải task nào cũng cần workflow nặng.

Classifier:

```text
casual
simple
standard
rigorous
high-risk
```

uKit chọn mức ceremony tương ứng.

---

## F005 — Read-Only vs Mutating Route

Một câu hỏi "How does X work?" không nên vô tình edit code.

Route:

```text
investigation/read-only
```

khác:

```text
implementation/mutating
```

---

## F006 — Goal + Checkable Outcome Prompting

Router nên ưu tiên hiểu:

```text
goal
+
definition of done
```

hơn là user tự liệt kê skill.

---

# 118. B — Playbook System

Đã phân tích sâu ở PART I.

Các feature chính:

```text
F007 Static Playbook
F008 Composed Playbook
F009 Dynamic Playbook
F010 Playbook Resolver
F011 PBIR
F012 Playbook Runtime
F013 Playbook Versioning
F014 Playbook Maturity
F015 Playbook Linter
F016 Playbook Eval
F017 Playbook Explainability
F018 Playbook Overlay
F019 Playbook Promotion
F020 Playbook Resume
```

---

# 119. C — Principle System

pstack có một tập principle ngắn, được index và gọi theo tên.

uKit nên học concept này rất mạnh.

---

## F021 — Principle Registry

Ví dụ:

```text
understand-first
smallest-correct-change
subtract-before-add
prove-before-done
model-the-domain
```

Agent có thể được steer bằng tên.

---

## F022 — Principle Activation by Context

Không load toàn bộ principle text mọi lúc.

Ví dụ:

```text
refactor
→ smallest-correct-change
→ minimize-reader-load
→ subtract-before-add
```

---

## F023 — Smallest Correct Change

Bias:

```text
delete
simplify
minimal diff
```

trước khi thêm layer mới.

---

## F024 — Foundational Thinking

Trước khi code:

```text
types
data structures
shared state
ownership
concurrency boundaries
```

phải rõ.

---

## F025 — Redesign from First Principles

Khi requirement mới thay đổi nền tảng:

```text
do not bolt-on forever
```

hãy design như requirement đó tồn tại từ đầu.

---

## F026 — Attack the Premise

Nếu nhiều fix cùng dựa trên một premise đều fail:

```text
stop patching
question the premise
```

---

## F027 — Subtract Before Add

Refactor/addition:

```text
remove dead weight first
then build
```

---

## F028 — Minimize Reader Load

Đánh giá:

```text
layers
wrappers
hidden state
mutable scope
```

Mục tiêu giảm cognitive load.

---

## F029 — Outcome-Oriented Execution

Trong migration/rewrite:

```text
optimize toward target architecture
```

không duy trì trạng thái trung gian vô nghĩa quá lâu.

---

## F030 — Experience First

UI/product tradeoff:

```text
user experience > implementation convenience
```

---

## F031 — Exhaust Design Space

Khi decision mới, chưa có precedent:

```text
prototype multiple alternatives
compare
then commit
```

---

## F032 — Build the Lever

Thay vì sửa tay 100 nơi:

```text
build codemod/script/generator/checker
```

Tool trở thành reusable artifact.

---

# 120. D — Code Understanding

pstack có các skill kiểu how / why / recall / teach.

Không nên clone command; nên extract subsystem.

---

## F033 — Subsystem Walkthrough

Agent tạo mental model:

```text
entry point
ownership
data flow
state
dependencies
outputs
```

trước khi sửa.

---

## F034 — "Why" Investigation

Không chỉ đọc code hiện tại.

Có thể truy nguồn:

```text
git history
issues
PRs
docs
chat
observability
analytics
```

để hiểu lý do design.

uKit concept:

```text
Evidence-backed design archaeology
```

---

## F035 — Change Rationale Reconstruction

Khi code trông "kỳ lạ", agent không tự động clean up.

Nó phải hỏi:

```text
is this intentional?
historical compatibility?
incident workaround?
migration state?
```

---

## F036 — Context Recall

Resume task bằng cách tái dựng:

```text
recent work
decisions
known facts
open issues
```

thay vì dump toàn bộ chat.

---

## F037 — Teach Mode / Explain by Layers

Một subsystem có thể được explain:

```text
high-level
flow
key files
edge cases
deep dive
```

Có ích cho onboarding và reviewer.

---

# 121. E — Design & Architecture

---

## F038 — Architect Before Commit

Task đủ lớn:

```text
understand
→ architecture exploration
→ choose
→ implement
```

Không nhảy vào code.

---

## F039 — Parallel Design Exploration

Sinh nhiều design độc lập.

```text
A
B
C
```

rồi compare.

---

## F040 — Arena / Competing Solutions

Concept engine-neutral:

```text
Generate alternatives
→ critique
→ judge
→ synthesize
```

---

## F041 — Interrogate Assumptions

Trước design:

```text
what problem?
what constraints?
what invariants?
what hidden assumption?
what does success mean?
```

---

## F042 — Prototype Before Architecture Lock-In

Với decision khó:

```text
prototype 2–3 options
measure
compare
discard losers
```

---

## F043 — Blast Radius Analysis

Trước thay đổi lớn:

```text
what files?
what services?
what contracts?
what users?
what runtime behavior?
```

---

## F044 — Model the Domain

Ưu tiên:

```text
typed model
state machine
registry/table
explicit structures
```

thay vì scattered booleans / ad-hoc branching.

---

# 122. F — Multi-Agent / Parallelism

---

## F045 — Fearless Parallelism

Parallel chỉ hiệu quả khi worker có:

```text
bounded scope
clear success criteria
verification
```

Không phải spawn càng nhiều càng tốt.

---

## F046 — Independent Workstream Detection

Tự detect:

```text
disjoint files
disjoint services
disjoint layers
```

→ có thể parallel.

---

## F047 — Shared Mutable State Detection

Nếu agents cùng đụng state/file:

```text
serialize
or split ownership
```

---

## F048 — Smallest Safe Decomposition

Không ép fan-out.

Nếu một worker tốt hơn:

```text
say why
use one
```

---

## F049 — Agent Role Contracts

Mỗi worker có:

```text
scope
inputs
expected output
success criteria
forbidden areas
handoff
```

---

## F050 — Reviewer / Judge Separation

Worker viết code không nên tự là final judge duy nhất.

Có thể:

```text
worker
reviewer
judge
```

---

## F051 — Cross-Model Deliberation

uKit có thể map:

```text
code role
judgment role
review panel
```

sang model khác nhau.

---

## F052 — Cross-Engine Deliberation

Về sau có thể:

```text
Claude Code worker
OMP reviewer
Codex judge
```

nếu adapter contract đủ ổn.

---

# 123. G — Verification & Evidence

---

## F053 — Definition of Done as Predicate

Done phải falsifiable.

Sai:

```text
looks good
```

Đúng:

```text
zero old callers
all tests pass
p95 <= target
visual diff within tolerance
```

---

## F054 — Real Artifact Verification

Không chỉ compile/test.

Nếu feature UI:

```text
verify UI
```

Nếu CLI:

```text
run CLI
```

Nếu runtime bug:

```text
observe runtime
```

---

## F055 — Evidence Ledger

Lưu:

```text
what was run
what failed before
what passed after
what changed
```

---

## F056 — Before/After Verification

Đặc biệt cho bug/perf:

```text
before = failure/baseline
after = fix/improvement
```

---

## F057 — Verification Skill Maintenance

Nếu app thay đổi, verification procedure cũng drift.

Cần mechanism:

```text
verify-skill feature map
→ detect drift
→ update
```

---

## F058 — Confidence Classification

```text
VERIFIED
SUPPORTED
INFERRED
UNKNOWN
```

Tránh claim quá mức.

---

## F059 — Skipped-Step Visibility

Nếu không làm một verification:

```text
skip: reason
impact: reduced confidence
```

Không silent omission.

---

# 124. H — Coding Quality / Cleanup

---

## F060 — Unslop Pass

Cuối task:

```text
remove AI-ish excess
remove bloated abstractions
remove repetitive comments
remove unnecessary wrappers
```

---

## F061 — No-Comments Review

Không phải cấm comment.

Mục tiêu:

```text
remove useless comments
keep only comments explaining non-obvious why
```

---

## F062 — Minimal Diff Review

Check:

```text
did agent touch unrelated files?
did it refactor unnecessarily?
did it create abstractions with one caller?
```

---

## F063 — Code Health Review

Review dimensions:

```text
design
functionality
complexity
tests
naming
comments
style
docs
```

---

## F064 — Consumer + Maintainer Output

Final answer cần phục vụ:

```text
consumer: what changed / does it work?
maintainer: where / why / evidence?
```

---

# 125. I — Session Continuity

---

## F065 — Session Pickup

Resume from:

```text
state
evidence
decisions
remaining work
```

---

## F066 — Pause Safely

Trước dừng:

```text
persist current state
open questions
dirty files
uncommitted work
next step
```

---

## F067 — Handoff Brief

Một compact structured handoff thay vì chat dump.

---

## F068 — Context Compression

Session dài:

```text
compress verified facts
decisions
active hypotheses
next steps
```

Không giữ toàn transcript trong active prompt.

---

# 126. J — Autonomous Execution

---

## F069 — Autonomous Run Contract

Trước khi chạy lâu:

```text
goal
finish condition
permissions
escape hatch
decision log
```

---

## F070 — Heartbeat / Re-check Loop

Pattern:

```text
check finish
→ smallest justified change
→ verify
→ keep/discard
→ log
→ repeat
```

---

## F071 — Progress-Gated Iteration

Nếu iteration không improve:

```text
discard
```

Không giữ patch chỉ vì đã tốn công.

---

## F072 — Escape Hatch

Nếu genuine dead end:

```text
stop
document why
preserve evidence
```

Tránh creative reinterpretation để giả vờ success.

---

## F073 — Overnight Decision Log

Mỗi iteration log:

```text
hypothesis
change
result
decision
```

để sáng hôm sau audit được.

---

# 127. K — Model / Role Routing

---

## F074 — Role-Based Model Selection

Không route theo vendor.

Route theo role:

```text
scout
code
judge
review
vision
```

---

## F075 — Reasoning Budget Profiles

Ví dụ:

```text
fast
balanced
deep
```

mapping ra engine/model config.

---

## F076 — Inherit-Parent Fallback

Nếu không có mapping role cụ thể:

```text
inherit selected parent model
```

---

## F077 — Multi-Model Review Panel

Có thể dùng nhiều model cho independent reviews.

uKit nên generalize thành:

```text
reviewPanel[]
```

---

## F078 — Capability-Based Routing

Không chỉ model intelligence.

Router còn xét:

```text
vision
browser
shell
context window
cost
latency
```

---

# 128. L — Personalization / Learning

---

## F079 — Transcript Mining

Phân tích lịch sử để tìm:

```text
response preference
delegation style
verification preference
code style
process preference
```

---

## F080 — Personal Mode Generation

Không clone pstack `/automate-me`.

uKit concept:

```text
User Workflow Profile Generator
```

---

## F081 — Incremental Personal Learning

Lần sau chỉ analyze:

```text
history since last profile update
```

không mine toàn bộ history mãi.

---

## F082 — Explicit Pattern Confirmation

Khi AI suy ra preference chưa chắc:

```text
candidate
```

không stable ngay.

---

## F083 — User Overlay

Đã phân tích ở PART I:

```text
Canonical Base + User Delta
```

---

## F084 — Project Overlay

Project-specific rules không leak sang user.

---

## F085 — Experience Analyzer

Sau task:

```text
what worked?
what failed?
what correction happened?
what lesson?
```

---

## F086 — Scope Classifier

Classify lesson:

```text
GLOBAL
USER
PROJECT
MACHINE
SESSION
```

---

## F087 — Candidate → Stable Promotion

Không tự sửa stable knowledge trực tiếp.

---

## F088 — Reflect-on-Task

Một skill/system chuyên hỏi:

```text
what took too long?
what was avoidable?
what tool should exist?
what rule would prevent recurrence?
```

---

# 129. M — Review / Shipping

---

## F089 — PR Readiness Gate

Trước PR:

```text
tests
verification
diff review
commit quality
scope
```

---

## F090 — Small Ordered Commits

Thay vì giant commit:

```text
logical sequence
```

dễ review/revert.

---

## F091 — Conventional Change Narrative

PR body nên:

```text
problem
approach
evidence
risk
```

không dump chronology.

---

## F092 — Babysit to Merge-Ready

Có workflow riêng để:

```text
monitor checks
address review
rebase
retest
```

cho tới merge-ready.

---

## F093 — Linear Stack Management

Cho nhiều PR phụ thuộc:

```text
base
stack order
verification per layer
```

---

# 130. N — Runtime / Performance Forensics

---

## F094 — Runtime Symptom Forensics

Dùng cho:

```text
memory leak
idle CPU
UI glitch
hang
```

Bắt đầu bằng instrumentation/evidence.

---

## F095 — Trace Artifact Forensics

Analyze:

```text
cpu profile
trace
heap snapshot
spindump
```

khác với live runtime investigation.

---

## F096 — Performance Baseline

Không optimize nếu chưa có baseline.

---

## F097 — Hillclimb Loop

Scientific optimization:

```text
hypothesis
small change
measure
accept/reject
commit accepted win
repeat
```

---

## F098 — One Metric / Target Focus

Hillclimb cần:

```text
one metric
one target
```

tránh optimize mơ hồ.

---

## F099 — Reject Non-Improving Changes

Nếu metric không cải thiện:

```text
discard
```

Không accumulate hopeful complexity.

---

# 131. O — Tooling / Leverage

---

## F100 — Build a Re-runnable Tool

Nếu task repetitive:

```text
write script/codemod/checker
```

thay vì manual work.

---

## F101 — Verification Artifact as Deliverable

Tool dùng verify có thể là artifact quan trọng ngang code change.

---

## F102 — Automation Pack Concept

pstack có automation pack riêng.

uKit có thể generalize:

```text
Automation Package
```

gồm:

```text
trigger
workflow
skills
evidence
policy
```

---

## F103 — Tool Capability Discovery

Runtime tự biết:

```text
có browser?
có profiler?
có issue tracker?
có git?
```

rồi route phù hợp.

---

# 132. P — Documentation & Communication

---

## F104 — Technical Writing Standard

Một standard reusable cho:

```text
docs
RFC
README
PR
commit
```

---

## F105 — Layered Documentation

Viết theo tầng:

```text
quick answer
task guide
reference
deep explanation
```

---

## F106 — Plain-Language Restatement

Một mode để chuyển jargon thành plain human language.

Useful cho:

```text
handoff
stakeholder update
onboarding
```

---

## F107 — Audience-Aware Output

Output khác nhau cho:

```text
developer
reviewer
operator
manager
user
```

---

# 133. Q — Safety / Isolation

---

## F108 — Worktree Isolation

Parallel tasks:

```text
one task
one branch
one worktree
```

tránh agents đè file nhau.

---

## F109 — Safe Cleanup

Không xóa worktree chỉ dựa vào "old".

Check:

```text
merge state
dirty state
active session references
```

---

## F110 — Destructive Action Barrier

Playbook/runtime phân biệt:

```text
reversible
irreversible
destructive
```

---

## F111 — Risk-Adaptive Rigor

High blast radius:

```text
more gates
more evidence
more review
```

Low-risk reversible:

```text
less ceremony
```

---

# 134. R — Evaluation & Improvement

---

## F112 — Skill Evaluation

Không assume skill mới tốt.

Test trên benchmark tasks.

---

## F113 — Playbook Evaluation

Compare:

```text
with playbook
vs
without playbook
```

---

## F114 — Cross-Engine Evaluation

Cùng task:

```text
Claude Code
OMP
Codex
```

để xem workflow có portable thật không.

---

## F115 — Regression Test for Agent Behavior

Ví dụ:

```text
agent must reproduce before bug fix
agent must not skip evidence
```

Test như behavioral contract.

---

## F116 — Workflow Drift Detection

Theo thời gian:

```text
app changes
tools change
model changes
```

playbook/skill có thể drift.

Cần periodic evaluation.

---

## F117 — Versioned Behavior Changes

Mỗi change lớn:

```text
before
after
why
evidence
```

để rollback được.

---

# 135. S — Advanced Architecture Ideas Derived from pstack

Các mục sau không nhất thiết tồn tại nguyên dạng trong pstack, nhưng là extrapolation hợp lý từ các pattern của nó.

---

## F118 — Engineering Policy Compiler

Input:

```text
principles
playbook
user overlay
project overlay
machine capability
```

Output:

```text
engine-specific execution contract
```

---

## F119 — Capability Negotiation

Nếu playbook yêu cầu browser nhưng engine/machine không có:

```text
fallback
degrade
delegate
block with reason
```

---

## F120 — Workflow Optimizer

PBIR có thể:

```text
dedupe
parallelize
serialize shared writes
collapse redundant verify
```

---

## F121 — Agent Specialization Profiles

Ví dụ:

```text
scout
implementer
reviewer
judge
forensics
writer
```

không gắn cứng model.

---

## F122 — Structured Decision Ledger

Decision không chỉ prose.

```yaml
decision:
alternatives:
evidence:
chosen:
reason:
reversible:
```

---

## F123 — Hypothesis Ledger

Cho investigation/perf:

```text
hypothesis
evidence for
evidence against
status
```

---

## F124 — Rejected Hypothesis Memory

Không để session sau thử lại cùng dead end.

---

## F125 — Active Invariant Registry

Task lớn có thể pin:

```text
must preserve public API
must keep latency < X
must support old clients
```

mọi worker cùng đọc.

---

## F126 — Review Panel Consensus Policy

Không nhất thiết majority vote.

Có thể:

```text
independent findings
merge evidence
judge contradictions
```

---

## F127 — Automatic Tool-Build Suggestion

Nếu AI phát hiện đang lặp thao tác thủ công:

```text
propose building a lever
```

---

## F128 — Workflow Cost Awareness

Playbook resolver cân:

```text
risk
latency
token cost
tool cost
```

để không dùng deep workflow cho task nhỏ.

---

## F129 — Learning Decay

Candidate cũ không còn xuất hiện:

```text
lower confidence
archive
```

tránh profile stale.

---

## F130 — Contradiction Detection in Learned Preferences

Ví dụ:

```text
user likes minimal confirmation
but for production deploy asks explicit confirmation
```

Học thành conditional preference, không flatten.

---

# 136. Feature Group Summary

Tổng thể hiện tại:

```text
Task Routing & Modes           F001–F006
Playbook System                F007–F020
Principles                     F021–F032
Code Understanding             F033–F037
Design & Architecture          F038–F044
Multi-Agent / Parallelism      F045–F052
Verification & Evidence        F053–F059
Code Quality                   F060–F064
Session Continuity             F065–F068
Autonomous Execution           F069–F073
Model / Role Routing           F074–F078
Personalization / Learning     F079–F088
Review / Shipping              F089–F093
Runtime / Performance          F094–F099
Tooling / Leverage             F100–F103
Documentation                  F104–F107
Safety / Isolation             F108–F111
Evaluation / Improvement       F112–F117
Advanced Derived Architecture  F118–F130
```

Tức hiện đã có **130 capability ideas**, trong đó Playbook chỉ chiếm một nhóm.

Không có nghĩa uKit phải implement 130 feature riêng biệt.

Nhiều feature sẽ gom thành subsystem.

---

# 137. Proposed uKit Subsystems

Thay vì 130 modules, có thể gom thành khoảng 16 subsystem:

```text
01 Task Router
02 Playbook Engine
03 Principle Engine
04 Context / Code Understanding
05 Architecture & Design Lab
06 Multi-Agent Orchestrator
07 Verification Engine
08 Evidence / Decision Ledger
09 Quality Review Engine
10 Session State / Handoff
11 Autonomous Runner
12 Model & Capability Router
13 Personalization / Learning Engine
14 Shipping / PR Engine
15 Runtime / Performance Lab
16 Evaluation Framework
```

---

# 138. Adoption Matrix

Đề xuất trạng thái ban đầu:

```text
ADOPT NOW
- Task Router
- Playbook Engine
- Principle Registry
- Verification / Evidence
- Session State
- Model Role Routing

ADAPT SOON
- Code Understanding
- Architecture Exploration
- Multi-Agent Orchestration
- User / Project Learning
- Quality Review

EXPERIMENT
- Cross-engine judge
- Autonomous overnight loops
- Dynamic playbook promotion
- workflow optimizer
- learning decay
- consensus panels

LATER
- shipping automation
- advanced runtime forensics
- full benchmark framework
```

---

# 139. Recommended Next Deep-Dive Order

Sau Playbook, thứ tự đáng nghiên cứu tiếp:

```text
1. Principles
2. Verification + Evidence
3. Code Understanding: how / why / recall
4. Multi-Agent: architect / arena / swarm / judge
5. Autonomous Run + decision log
6. Model Role Routing
7. Personalization / automate-me
8. Session Pickup / Pause / Handoff
9. Performance / hillclimb / forensics
10. Review / shipping / worktree isolation
```

Lý do:

```text
Principles
+
Playbooks
+
Verification
```

là "behavior core".

Sau đó:

```text
Understanding
+
Multi-Agent
+
Routing
```

là "intelligence amplification".

Sau nữa:

```text
Learning
+
Autonomy
+
Continuity
```

là "long-term agent system".

---

# 140. Key Architectural Principle

Đừng biến từng pstack command thành một uKit command.

Ví dụ:

```text
/how
/why
/recall
/teach
```

không nhất thiết là 4 commands.

Có thể cùng thuộc:

```text
Code Understanding Subsystem
```

Tương tự:

```text
architect
arena
swarm
interrogate
```

có thể thuộc:

```text
Design & Deliberation Subsystem
```

Và:

```text
show-me-your-work
verification
decision log
```

có thể thuộc:

```text
Evidence System
```

Mục tiêu:

```text
many concepts
↓
few coherent subsystems
```

không phải:

```text
many concepts
↓
many commands
```

---

# 141. Current Master Thesis

uKit không nên trở thành "pstack clone".

Mục tiêu nên là:

```text
pstack
+ engineering practices
+ uKit existing architecture
+ user/project learning
+ engine-neutral execution
```

để tạo:

```text
uKit Engineering Operating System
```

Trong đó Claude Code, OMP và Codex chỉ là interchangeable execution runtimes.



---

# PART III — uKit Scope, Storage & Configuration Hierarchy

> Mục tiêu của phần này: chính thức hóa cách uKit tổ chức dữ liệu theo **User / Project / Machine / Session**.
>
> Đây là foundation dùng chung cho:
>
> - Playbooks
> - Principles
> - Skills
> - Rules
> - Memory
> - Knowledge
> - Model routing
> - Tool policies
> - Verification policies
> - Learning
> - Runtime state
>
> Tư tưởng cốt lõi:
>
> ```text
> ~/.ukit/
> =
> User Home
>
> <project-root>/.ukit/
> =
> Project Control Plane
> ```

---

# 142. Vì sao uKit cần User-level và Project-level ngay từ bây giờ

Khi uKit còn nhỏ, một file config trong project có thể đủ.

Nhưng với hướng phát triển hiện tại, uKit đang tiến tới một hệ thống có:

```text
playbooks
principles
skills
memory
learning
personalization
agent roles
verification
model routing
tool policies
session state
project knowledge
```

Nếu tất cả được đặt trong project:

```text
project/.ukit/
```

thì các preference chung của user bị lặp lại giữa các project.

Nếu tất cả được đặt ở user-level:

```text
~/.ukit/
```

thì project-specific rule sẽ leak sang project khác.

Do đó cần tách rõ ít nhất:

```text
User Scope
Project Scope
Machine Scope
Session Scope
```

---

# 143. User Home Standard

Conceptual path:

```text
~/.ukit/
```

Trên các OS:

```text
macOS:
$HOME/.ukit/
Ví dụ:
/Users/lenk/.ukit/

Linux:
$HOME/.ukit/
Ví dụ:
/home/tridl/.ukit/

Windows:
%USERPROFILE%\.ukit\
Ví dụ:
C:\Users\LenK\.ukit\
```

Tuy nhiên:

> Không nên hardcode `$HOME` trong application logic.

Runtime nên dùng API lấy home directory chuẩn của language/runtime.

Ví dụ:

```text
Node.js:
os.homedir()

Python:
Path.home()

Go:
os.UserHomeDir()

Rust:
dirs::home_dir() hoặc platform equivalent
```

Sau đó:

```text
resolveUserHome()
+
".ukit"
```

Tạo abstraction:

```text
getUKitUserHome()
```

---

# 144. Vì sao không nên phụ thuộc trực tiếp vào `$HOME`

`$HOME` rất thuận tiện trên shell Unix-like.

Nhưng uKit cần hỗ trợ:

```text
macOS
Linux
Windows
```

Các vấn đề có thể gặp:

```text
HOME không tồn tại
HOME bị override
Windows environment khác Unix
service runtime có environment khác interactive shell
```

Do đó:

```text
Shell display:
~/.ukit

Internal implementation:
OS home-directory API
```

---

# 145. Project-level `.ukit`

Mỗi project có thể có:

```text
<project-root>/.ukit/
```

Ví dụ:

```text
ukit/
├── src/
├── package.json
├── README.md
└── .ukit/
```

Project `.ukit` là:

> Project Control Plane

Nó chứa knowledge và policy đúng riêng cho project đó.

Ví dụ:

```text
project package manager
supported engines
forbidden engines
testing rules
architecture invariants
project-specific playbook overlays
project-specific skills
project knowledge
verification requirements
```

---

# 146. User Scope vs Project Scope

Định nghĩa rất ngắn:

```text
User Scope
=
How this person generally prefers to work.

Project Scope
=
How work must be done in this project.
```

Ví dụ User:

```text
LenK:
- prefers autonomous completion
- dislikes unnecessary confirmations
- wants root cause before workaround
- likes strong verification
```

Ví dụ Project:

```text
uKit:
- supports Claude Code / OMP / Codex
- no OpenCode support
- routing must remain provider-neutral
- orchestration change requires adapter verification
```

Không được trộn hai nhóm này.

---

# 147. Machine Scope là dimension riêng

Machine không phải User.

Ví dụ:

```text
LenK
```

có thể dùng:

```text
MacMini-2
MacBook
Remote Linux box
Windows machine
```

Working style của LenK phải theo user.

Tool availability phải theo machine.

Machine profile chứa:

```text
OS
installed tools
browser availability
Docker availability
GPU availability
local service endpoints
runtime versions
shell
package managers
```

Không chứa:

```text
autonomy preference
confirmation preference
coding style preference
```

---

# 148. Session / Task Scope

Session/task là temporary scope.

Ví dụ:

```text
Only change Playbook Registry.
Do not touch router.
Do not modify public API.
Do not commit.
```

Đây là constraint cho công việc hiện tại.

Không nên học thành permanent user/project rule nếu chưa có evidence rằng nó lặp lại.

---

# 149. Scope Stack

uKit nên resolve runtime từ các tầng:

```text
Built-in Defaults
        ↓
User Scope
        ↓
Project Scope
        ↓
Optional Local/Machine Scope
        ↓
Session / Task Scope
        ↓
Resolved Runtime
```

Có thể biểu diễn:

```text
L0 Built-in
L1 User
L2 Project
L3 Local/Machine
L4 Session
```

---

# 150. Precedence không đơn giản là "file dưới ghi đè file trên"

Không nên implement merge kiểu naive:

```text
later file wins
```

Vì uKit có nhiều loại semantic:

```text
DEFAULT
PREFERENCE
CONSTRAINT
CAPABILITY
```

Ví dụ:

```text
User preference:
prefer parallel agents

Project constraint:
do not run parallel mutation on generated files
```

Project constraint phải thắng user preference.

Nhưng:

```text
User preference:
verification = strong

Project preference:
verification = normal
```

có thể merge theo precedence.

Do đó resolver cần hiểu type của value.

---

# 151. Proposed Semantic Types

## DEFAULT

Fallback.

Ví dụ:

```yaml
type: default
value: standard
```

---

## PREFERENCE

Có thể override.

Ví dụ:

```yaml
type: preference
scope: user
key: execution.autonomy
value: high
```

---

## CONSTRAINT

Hard rule.

Ví dụ:

```yaml
type: constraint
scope: project
key: architecture.providerNeutral
value: true
```

Constraint không được bị preference override.

---

## CAPABILITY

Mô tả môi trường.

Ví dụ:

```yaml
type: capability
scope: machine
key: browser
value: true
```

Capability không phải preference.

---

# 152. Conflict Priority

General priority:

```text
Task Constraint
>
Project Constraint
>
User Constraint
>
Built-in Constraint
```

Preferences:

```text
Task Preference
>
Project Preference
>
User Preference
>
Built-in Default
```

Capabilities:

```text
detected runtime truth
>
cached machine profile
```

Không nên áp một precedence rule cho mọi loại dữ liệu.

---

# 153. Example Resolution

Built-in:

```yaml
verification:
  runtime:
    type: preference
    value: preferred
```

User LenK:

```yaml
verification:
  runtime:
    type: preference
    value: strongly-preferred
```

Project:

```yaml
verification:
  runtime:
    type: constraint
    value: required
```

Task:

```yaml
verification:
  browser:
    type: constraint
    value: required
```

Resolved:

```text
runtime verification = required
browser verification = required
```

---

# 154. User Home Layout — Proposed

Conceptual structure:

```text
~/.ukit/
├── config/
│   ├── config.yaml
│   ├── engines.yaml
│   ├── providers.yaml
│   └── models.yaml
│
├── user/
│   ├── profile.yaml
│   ├── preferences.yaml
│   └── working-style.yaml
│
├── playbooks/
│   ├── overlays/
│   ├── custom/
│   └── candidates/
│
├── principles/
│   ├── custom/
│   └── overrides/
│
├── skills/
│   ├── custom/
│   └── installed/
│
├── learning/
│   ├── candidates/
│   ├── observations/
│   ├── promotions/
│   └── history/
│
├── memory/
│   ├── user/
│   └── cross-project/
│
├── machines/
│   ├── <machine-id>.yaml
│   └── ...
│
├── cache/
├── logs/
├── runs/
└── state/
```

Không cần implement toàn bộ từ P0.

Đây là namespace định hướng.

---

# 155. User Profile

Ví dụ:

```yaml
apiVersion: ukit.dev/v1
kind: UserProfile

id: lenk

preferences:
  autonomy: high
  confirmation: minimal

verification:
  strength: high

workflow:
  rootCauseBeforeWorkaround: true

learning:
  enabled: true
```

Đây là long-lived user behavior.

---

# 156. User Playbook Overlay

Không fork playbook.

Ví dụ:

```yaml
apiVersion: ukit.dev/v1
kind: PlaybookOverlay

scope: user
owner: lenk

extends:
  playbook: bug-fix

preferences:
  autonomy: high

insertions:
  - after: verify
    block: runtime.smoke-test
```

Base vẫn đến từ Global Registry.

---

# 157. User Principle Overrides

Có thể có:

```yaml
scope: user

activate:
  - root-cause-first
  - prove-before-done

preferenceWeights:
  minimal-diff: high
```

Không nên rewrite toàn principle library.

---

# 158. User Custom Skills

User có thể có skill riêng:

```text
~/.ukit/skills/custom/
```

Ví dụ:

```text
deploy-my-homelab
inspect-my-router
release-my-extension
```

Nhưng skill này không tự động thuộc mọi project.

Skill metadata nên có scope/filter.

Ví dụ:

```yaml
allowedProjects:
  - ukit
  - baguide
```

---

# 159. Project `.ukit` Layout — Proposed

```text
project/
└── .ukit/
    ├── config.yaml
    ├── PROJECT.md
    │
    ├── rules/
    ├── principles/
    ├── playbooks/
    │   ├── overlays/
    │   └── custom/
    ├── skills/
    ├── knowledge/
    ├── memory/
    ├── learning/
    │   └── candidates/
    ├── local/
    ├── state/
    ├── cache/
    └── runs/
```

---

# 160. Shared Project Data vs Local Project Data

Một project `.ukit` sẽ chứa cả:

```text
shared data
local data
```

Cần tách rõ.

Shared có thể commit Git:

```text
.ukit/config.yaml
.ukit/PROJECT.md
.ukit/rules/
.ukit/principles/
.ukit/playbooks/
.ukit/skills/
.ukit/knowledge/
```

Local không nên commit:

```text
.ukit/local/
.ukit/state/
.ukit/cache/
.ukit/runs/
```

---

# 161. Suggested `.gitignore`

Có thể bootstrap:

```gitignore
.ukit/local/
.ukit/state/
.ukit/cache/
.ukit/runs/
```

Nếu sau này có secrets:

```gitignore
.ukit/secrets/
```

Tốt hơn nữa:

> Không nên thiết kế để secrets nằm trực tiếp trong project `.ukit`.

Nên dùng environment / secret manager / provider credential store.

---

# 162. Project Shared Config Example

```yaml
apiVersion: ukit.dev/v1
kind: ProjectConfig

project:
  id: ukit

engines:
  supported:
    - claude-code
    - omp
    - codex

  unsupported:
    - opencode

architecture:
  providerNeutral: true

packageManager:
  name: pnpm

verification:
  orchestrationChanges:
    requiredAdapters:
      - claude-code
      - omp
      - codex
```

---

# 163. Project Rule Example

```yaml
apiVersion: ukit.dev/v1
kind: Rule

id: preserve-engine-neutrality
scope: project

type: constraint

appliesTo:
  - orchestration
  - model-routing
  - playbook-runtime

rule:
  vendorSpecificBranching: forbidden
```

---

# 164. Project Playbook Overlay Example

```yaml
apiVersion: ukit.dev/v1
kind: PlaybookOverlay

scope: project

extends:
  playbook: feature

insertions:
  - when:
      changedArea:
        - orchestration
    after: functional-verify
    block: project.verify-engine-matrix
```

---

# 165. Project Local Scope

Đề xuất:

```text
.ukit/local/
```

Mục tiêu:

- config riêng máy;
- path local;
- development services;
- temporary overrides;
- tool locations.

Ví dụ:

```yaml
machine:
  browserPath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

services:
  cognitionProxy:
    host: 127.0.0.1
    port: 8765
```

Không commit.

---

# 166. Vì sao cần Local Project Scope

Một project có thể clone trên:

```text
Mac mini
Linux workstation
Windows laptop
```

Shared config giống nhau.

Local reality khác nhau.

Không nên nhét:

```text
/Users/lenk/...
```

vào shared Git config.

---

# 167. Project Root Discovery

uKit cần deterministic project discovery.

Đề xuất:

```text
start at cwd
↓
walk upward
↓
nearest .ukit/
```

Nếu không thấy:

```text
nearest .git/
```

Nếu vẫn không thấy:

```text
cwd
```

Pseudo:

```text
findProjectRoot(cwd):
    if nearestAncestorContaining(".ukit"):
        return that
    if nearestAncestorContaining(".git"):
        return that
    return cwd
```

---

# 168. `.ukit` Should Define Project Root

Nếu `.ukit` tồn tại:

```text
nearest .ukit
```

nên có priority hơn `.git`.

Lý do:

Monorepo có thể có nested uKit scope.

---

# 169. Nested `.ukit` trong Monorepo

Ví dụ:

```text
repo/
├── .ukit/
├── packages/
│   ├── frontend/
│   │   └── .ukit/
│   └── backend/
│       └── .ukit/
```

Có hai design:

### Design A — Nearest Wins

Chỉ dùng `.ukit` gần nhất.

### Design B — Hierarchical Merge

```text
repo/.ukit
↓
packages/frontend/.ukit
```

Tôi đề xuất dài hạn:

```text
Hierarchical Merge
```

Nhưng P0:

```text
single project .ukit
```

đủ.

---

# 170. Future Workspace / Package Scope

Có thể phát triển:

```text
Built-in
↓
User
↓
Workspace
↓
Package
↓
Local
↓
Task
```

Ví dụ monorepo:

```text
root .ukit
=
organization/workspace conventions

package .ukit
=
frontend-specific rules
```

---

# 171. Namespace phải thống nhất

Không nên để mỗi subsystem tự nghĩ chỗ lưu.

Ví dụ sai:

```text
playbook tự dùng ~/.ukit-playbooks
memory dùng ~/.ukit-memory
router dùng ~/.config/ukit
```

Đúng:

```text
everything under uKit namespace
```

User:

```text
~/.ukit/
```

Project:

```text
<root>/.ukit/
```

---

# 172. XDG có nên dùng không?

Linux có XDG Base Directory:

```text
~/.config/
~/.local/share/
~/.cache/
```

Có thể cân nhắc.

Nhưng nếu mục tiêu uKit là user-facing, predictable, cross-platform project tool:

```text
~/.ukit/
```

đơn giản hơn.

Một design hybrid có thể là:

```text
primary identity/config:
~/.ukit/

optional cache integration:
platform-native cache
```

Nhưng P0 nên tránh complexity.

---

# 173. Windows Standard

Developer-facing docs có thể nói:

```text
%USERPROFILE%\.ukit
```

Application không nên manually concatenate environment variable nếu runtime đã có home API.

Path handling phải dùng path library.

Không viết:

```text
home + "/.ukit"
```

mà dùng:

```text
path.join(home, ".ukit")
```

---

# 174. `~` chỉ là Presentation Syntax

Trong documentation:

```text
~/.ukit
```

rất dễ hiểu.

Trong config parsing:

```text
~/
```

nếu cho phép user nhập path thì uKit phải explicitly expand tilde.

Không assume OS tự expand ngoài shell.

---

# 175. Environment Overrides

Có thể support:

```text
UKIT_HOME
```

Ví dụ:

```bash
UKIT_HOME=/Volumes/KHOA_EXTENAL/ukit-home
```

Use cases:

```text
portable setup
CI
testing
sandbox
multiple profiles
```

Resolution:

```text
if UKIT_HOME set:
    use UKIT_HOME
else:
    OS home + .ukit
```

---

# 176. Project Directory Override

Có thể hỗ trợ:

```text
UKIT_PROJECT_DIR
```

hoặc CLI:

```text
ukit --project /path/to/project
```

Nhưng default vẫn auto-discovery.

---

# 177. Profile Support

Về sau có thể:

```text
~/.ukit/profiles/
```

Ví dụ:

```text
personal
work
experiment
```

CLI:

```text
ukit --profile work
```

Không cần P0.

---

# 178. Multi-User trên cùng Computer

Nếu OS accounts khác nhau:

```text
/home/userA/.ukit
/home/userB/.ukit
```

đã tự tách.

Nếu cùng OS account nhưng uKit cần nhiều persona:

```text
profiles
```

mới giải quyết.

---

# 179. User ID không nên phụ thuộc username OS

OS username:

```text
lenk
```

không nhất thiết là canonical identity.

User profile có thể có:

```yaml
id: lenk
displayName: LenK
```

Machine profile link tới user profile.

---

# 180. Machine ID

Machine profile cần stable-enough local ID.

Không nên dùng hostname duy nhất làm canonical ID vì hostname đổi được.

Có thể:

```text
generated UUID
```

lưu lần đầu:

```text
~/.ukit/machine-id
```

Machine profile:

```text
machines/<uuid>.yaml
```

Display metadata:

```yaml
hostname: MacMini-2
os: macOS
```

---

# 181. Machine Capability Detection

Có thể detect:

```text
git
node
npm
pnpm
yarn
python
docker
browser
claude
omp
codex
```

Result:

```yaml
capabilities:
  git: true
  pnpm: true
  browser: true
  docker: false
```

Runtime truth nên được refresh khi cần.

---

# 182. Machine Capability Cache

Không cần detect mọi binary mỗi tool call.

Có thể:

```text
detect
→ cache timestamp
→ invalidate periodically / on failure
```

Nếu command fail vì tool missing:

```text
refresh capability
```

---

# 183. User ≠ Machine ≠ Project

Một mnemonic:

```text
WHO?
→ User

WHAT?
→ Project

WHERE?
→ Machine

NOW?
→ Session

HOW?
→ Resolved Playbook / Policy
```

---

# 184. Project Identity

Folder path không nên là project identity duy nhất.

Một repo có thể clone ở:

```text
/Users/lenk/dev/ukit
/home/tridl/work/ukit
```

nhưng vẫn là cùng project.

Project `.ukit/config.yaml` có thể có:

```yaml
project:
  id: ukit
```

Hoặc generated UUID nếu cần.

---

# 185. Repo Clone và Project Learning

Cần quyết định:

```text
project learning shared?
```

Có hai loại:

### Shared project knowledge

Commit vào repo:

```text
.ukit/knowledge/
.ukit/rules/
```

### Local learned observations

Không commit ngay:

```text
.ukit/learning/candidates/
```

Sau khi promote thành project rule:

```text
move to shared area
```

---

# 186. User Learning Cross-Project

User learning thuộc:

```text
~/.ukit/learning/
```

Nó không nằm trong từng project.

Ví dụ:

```text
LenK prefers autonomous completion
```

không cần duplicate 20 repo.

---

# 187. Project Learning Flow

```text
Project Run
↓
Experience Analyzer
↓
Project Candidate
↓
Evidence accumulates
↓
Promote
↓
Project Overlay / Rule
```

---

# 188. User Learning Flow

```text
Runs across projects
↓
Experience Analyzer
↓
detect cross-project pattern
↓
User Candidate
↓
evidence
↓
promote
↓
User Profile / Overlay
```

---

# 189. Global Learning Flow

Không tự update built-in ngay.

```text
User/Project lessons
↓
generic abstraction
↓
Global Candidate
↓
evaluation
↓
maintainer-approved promotion
```

---

# 190. Session Learning Flow

Temporary lesson:

```text
current task only
```

Khi session kết thúc:

```text
discard
or
classify upward as candidate
```

---

# 191. Scope Classification Example 1

Observation:

```text
User repeatedly says:
"Do not ask me confirmation for normal coding operations."
```

Classification:

```text
USER
```

Reason:

- recurring across projects;
- describes working style;
- not architecture-specific.

---

# 192. Scope Classification Example 2

Observation:

```text
After changing uKit orchestration,
Claude Code / OMP / Codex all need validation.
```

Classification:

```text
PROJECT
```

Reason:

- specific to uKit architecture.

---

# 193. Scope Classification Example 3

Observation:

```text
MacMini-2 has cognition proxy on localhost:8765.
```

Classification:

```text
MACHINE / LOCAL
```

Reason:

- environment-specific;
- should not travel to another machine.

---

# 194. Scope Classification Example 4

Observation:

```text
This migration must not touch legacy API until Friday.
```

Classification:

```text
SESSION / TASK
```

unless later promoted explicitly.

---

# 195. Resolved Configuration Object

Runtime không nên reread arbitrary files everywhere.

Nên có:

```text
Config Resolver
```

Input:

```text
built-in
user
project
local
session
```

Output:

```text
ResolvedConfig
```

Ví dụ:

```yaml
resolved:
  execution:
    autonomy: high

  verification:
    runtime: required

  engines:
    allowed:
      - claude-code
      - omp
      - codex

  capabilities:
    browser: true

  constraints:
    providerNeutral: true
```

---

# 196. Resolver phải ghi provenance

Mỗi value nên có thể explain:

```yaml
verification.runtime:
  value: required
  source: project
  file: .ukit/config.yaml
  rule: project-constraint
```

Điều này cực kỳ hữu ích cho debug.

---

# 197. `ukit explain config`

Future CLI:

```bash
ukit explain config verification.runtime
```

Output conceptual:

```text
verification.runtime = required

built-in: preferred
user: strongly-preferred
project: required [constraint]
task: no override

winner:
project constraint
```

---

# 198. `ukit doctor`

Một CLI gần như bắt buộc khi uKit lớn.

Ví dụ:

```bash
ukit doctor
```

Output:

```text
uKit User Home
/Users/lenk/.ukit

Project Root
/Users/lenk/dev/ukit

Project uKit
/Users/lenk/dev/ukit/.ukit

Machine
MacMini-2

Detected Engines
✓ Claude Code
✓ OMP
✓ Codex

OMP Tier Mapping
lite   → smol
code   → default
smart  → slow
vision → vision

Capabilities
✓ git
✓ node
✓ pnpm
✓ browser

Config Layers
✓ built-in
✓ user
✓ project
✓ local
```

---

# 199. `ukit init --user`

Bootstrap user home.

```bash
ukit init --user
```

Possible actions:

```text
create ~/.ukit
create base config
create machine-id
detect machine capabilities
create user profile
```

Must be idempotent.

Running twice should not destroy custom data.

---

# 200. `ukit init`

Inside repo:

```bash
ukit init
```

Creates:

```text
.ukit/
```

Possible:

```text
config.yaml
PROJECT.md
rules/
playbooks/
skills/
knowledge/
.gitignore additions
```

Should not overwrite existing files silently.

---

# 201. Auto-bootstrap

Alternative:

On first run:

```text
if ~/.ukit missing:
    create minimal structure
```

Project `.ukit` should probably not always be silently created.

Reason:

```text
project files are repo-visible
```

Better:

```text
read-only operation:
do not mutate project

explicit init:
create .ukit
```

---

# 202. P0 Minimal Folder Layout

Do not create 30 empty directories on day one.

P0 User:

```text
~/.ukit/
├── config.yaml
├── user.yaml
├── machines/
└── state/
```

P0 Project:

```text
.ukit/
├── config.yaml
├── PROJECT.md
└── state/
```

Subsystem directories can appear lazily.

---

# 203. Lazy Directory Creation

Example:

```text
first custom playbook created
→ create ~/.ukit/playbooks/
```

Benefits:

```text
less clutter
simpler onboarding
```

---

# 204. Schema Versioning

Both user and project config need:

```yaml
apiVersion: ukit.dev/v1
```

This allows migration later.

---

# 205. Config Migration

When v2 arrives:

```text
read v1
↓
migrate in memory
↓
warn / offer migration
```

Do not silently rewrite important shared project files unless policy allows.

---

# 206. Backward Compatibility

uKit should avoid making old `.ukit` folders unusable after upgrade.

Need:

```text
reader compatibility window
migration tooling
versioned schema
```

---

# 207. Atomic Writes

Learning/state updates should use atomic writes.

Concept:

```text
write temp
fsync if appropriate
rename
```

Avoid corrupting user profile if process crashes.

---

# 208. Locking / Concurrent Agents

Multiple agents may run simultaneously.

Need strategy for mutable files:

```text
lock
append-only log
transaction
per-run file
```

Especially:

```text
learning candidates
run state
evidence
```

---

# 209. Append-only Event Log Option

Instead of mutating one giant profile constantly:

```text
observations.log
```

Then periodically materialize:

```text
profile.yaml
```

Possible architecture:

```text
events
↓
reducer
↓
current state
```

Useful for audit and rollback.

---

# 210. User Learning Auditability

AI self-improvement must be inspectable.

User should be able to see:

```text
what was learned
why
from which runs
when promoted
```

Possible:

```text
~/.ukit/learning/history/
```

---

# 211. Project Learning Auditability

Same principle.

A project playbook should not mysteriously change.

Need:

```text
candidate
proposal
promotion
version diff
```

---

# 212. Playbook Scope Resolution

Example:

```text
Global:
bug-fix@3

User:
LenK overlay

Project:
uKit overlay

Task:
no public API changes
```

Resolved:

```text
bug-fix@3
+
LenK delta
+
uKit delta
+
task constraint
```

Compile to PBIR.

---

# 213. Principle Scope Resolution

Example:

Built-in:

```text
smallest-correct-change
```

User:

```text
weight = high
```

Project:

```text
also activate preserve-provider-neutrality
```

Task:

```text
no refactor
```

Resolved Principle Set.

---

# 214. Skill Scope Resolution

Search order conceptual:

```text
task-injected
project custom
user custom
built-in
```

But duplicate skill ID requires deterministic conflict handling.

---

# 215. Skill Shadowing

If project defines:

```text
verify-release
```

and user also has:

```text
verify-release
```

Do not silently pick arbitrary.

Possible rules:

```text
project > user > built-in
```

plus:

```text
ukit explain skill verify-release
```

---

# 216. Namespacing Skills

Better:

```text
builtin:verify-release
user:lenk/verify-release
project:ukit/verify-release
```

Aliases may resolve short names.

---

# 217. Namespacing Playbooks

Likewise:

```text
builtin:bug-fix@3
user:lenk/custom-debug@1
project:ukit/release@2
```

Avoid ID collision.

---

# 218. Namespacing Principles

Example:

```text
builtin:smallest-correct-change
project:ukit/provider-neutrality
user:lenk/autonomous-completion
```

---

# 219. Project Shared Knowledge

Possible:

```text
.ukit/knowledge/
```

Contain:

```text
architecture map
domain glossary
important invariants
service map
known traps
```

Should be concise and curated.

---

# 220. Project Memory vs Knowledge

Need distinction:

```text
Knowledge
=
curated truth intended to persist

Memory
=
learned observations/history that may change
```

Do not use two words interchangeably.

---

# 221. User Memory vs User Preference

User Memory:

```text
past patterns / useful context
```

Preference:

```text
how user wants work performed
```

Preference deserves higher confidence threshold.

---

# 222. Secret Handling

Do not encourage:

```text
~/.ukit/config.yaml
apiKey: ...
```

unless secure storage design explicitly supports it.

Prefer:

```text
environment references
OS keychain
secret manager
provider-native credentials
```

Config stores reference, not secret:

```yaml
apiKeyFromEnv: UNIC_API_KEY
```

---

# 223. File Permissions

Sensitive user-level metadata should use restrictive file permissions where possible.

Especially:

```text
credentials references
private learning data
user history
```

Implementation must be cross-platform aware.

---

# 224. Portable Export

Future:

```bash
ukit export-profile
```

Export only portable components:

```text
user preferences
custom playbooks
principles
skills
```

Exclude:

```text
machine paths
secrets
cache
runs
local state
```

---

# 225. Import Profile

Future:

```bash
ukit import-profile
```

Need conflict preview.

Do not blindly overwrite.

---

# 226. Sync Strategy

If later supporting sync:

```text
sync:
user preferences
user playbook overlays
custom skills
custom principles
```

Do not sync:

```text
machine capabilities
local paths
cache
local ports
```

Project shared data already syncs through Git if committed.

---

# 227. Why Project `.ukit` Should Be Git-friendly

uKit wants team/project behavior to be reproducible.

If shared project rules live only local:

```text
developer A gets behavior X
developer B gets behavior Y
```

Therefore shared project control plane should be:

```text
text-based
reviewable
diffable
versioned
```

Markdown/YAML/JSON are suitable.

---

# 228. Why Runtime State Should Not Be Git-friendly

Run state is ephemeral:

```text
active task
current step
temporary evidence
local tool output
```

Committing it creates noise.

Hence:

```text
state/
runs/
cache/
```

ignored.

---

# 229. PROJECT.md Role

Potential role:

```text
human-readable project contract
```

Containing:

```text
project purpose
architecture summary
important constraints
developer expectations
```

Machine-structured rules remain in YAML/schema files.

---

# 230. Structured + Human-readable Hybrid

Good pattern:

```text
config.yaml
=
machine-readable

PROJECT.md
=
human/agent-readable explanation
```

Avoid putting all semantics only in prose.

---

# 231. Precedence Example — LenK + uKit

Built-in:

```text
Feature Playbook
```

User LenK:

```text
autonomy high
confirmation minimal
verification strong
```

Project uKit:

```text
preserve engine neutrality
OMP mapping:
lite → smol
code → default
smart → slow
vision → vision
```

Machine MacMini:

```text
pnpm available
browser available
OMP installed
```

Task:

```text
only update playbook subsystem
```

Runtime:

```text
Feature Playbook
+
LenK behavior
+
uKit constraints
+
MacMini capabilities
+
task boundary
```

---

# 232. Cross-engine implication

This hierarchy should live above:

```text
Claude Code
OMP
Codex
```

Each adapter receives same resolved policy.

Do not maintain:

```text
Claude-specific user config
OMP-specific user config
Codex-specific project rules
```

unless there is a genuinely engine-specific adapter setting.

---

# 233. Engine-specific Settings

Valid example:

```yaml
engines:
  omp:
    tierMap:
      lite: smol
      code: default
      smart: slow
      vision: vision
```

This belongs in config.

But engineering rules remain engine-neutral.

---

# 234. Provider-specific Settings

Same principle.

Provider-specific config may contain:

```text
endpoint
model mapping
capabilities
```

But playbook should not branch on:

```text
if provider == X
```

unless capability genuinely differs.

Prefer:

```text
if capability supports vision
```

---

# 235. Configuration Resolver Pipeline

Conceptual:

```text
1. Load built-in defaults
2. Resolve user home
3. Load user config
4. Discover project root
5. Load project config
6. Load local project overrides
7. Detect machine capabilities
8. Apply task/session constraints
9. Validate
10. Produce ResolvedConfig
11. Record provenance
```

---

# 236. Validation

Before runtime:

```text
schema valid?
unknown keys?
invalid enum?
missing referenced playbook?
constraint conflict?
unsupported capability?
```

Fail early with clear diagnostics.

---

# 237. Unknown Key Policy

During early development, strictness matters.

Option:

```text
unknown keys = warning
```

in experimental schemas.

Later:

```text
unknown keys = error
```

for stable critical config.

---

# 238. Config Explainability

Every resolved object should answer:

```text
where did this come from?
```

Example:

```text
execution.autonomy = high
source = ~/.ukit/user/preferences.yaml
scope = user
```

---

# 239. Conflict Explainability

If project conflicts with user:

```text
User:
allow parallel write

Project:
forbid parallel write in generated-code/

Resolved:
forbidden in generated-code/

Reason:
project constraint overrides user preference
```

This must be inspectable.

---

# 240. Suggested Core APIs

Conceptual APIs:

```text
getUKitUserHome()
discoverProjectRoot()
loadScope(scope)
resolveConfig()
resolvePlaybook()
resolvePrinciples()
resolveSkills()
detectMachineCapabilities()
explainResolvedValue()
```

---

# 241. Suggested Internal Types

```text
Scope
ScopeSource
Preference
Constraint
Capability
ResolvedValue<T>
Provenance
Conflict
ProjectIdentity
MachineIdentity
```

---

# 242. Resolved Value Type

Example conceptual:

```ts
type ResolvedValue<T> = {
  value: T
  source: "builtin" | "user" | "project" | "local" | "task"
  semantic: "default" | "preference" | "constraint" | "capability"
  provenance?: string
}
```

This prevents losing source information after merge.

---

# 243. Do Not Flatten Too Early

Bad:

```text
load all yaml
deepMerge
return object
```

This destroys:

```text
scope
semantic
provenance
conflict info
```

Better:

```text
parse
normalize
annotate
resolve
then materialize final view
```

---

# 244. Config as Data, not Prompt

`.ukit` should be actual structured system state.

Do not simply concatenate all files into one giant prompt.

Pipeline:

```text
read structured config
↓
resolve
↓
select relevant subset
↓
compile into agent instructions
```

This also helps token efficiency.

---

# 245. Context Compiler Integration

Resolved scope data feeds Context Compiler.

Example:

```text
User preference:
autonomy high

Project constraint:
no public API change

Task:
bug fix auth redirect
```

Context Compiler includes only relevant rules.

Not entire `~/.ukit`.

---

# 246. Cache Strategy

Resolved config can be cached.

Invalidation triggers:

```text
file changed
project root changed
profile changed
explicit reload
schema version changed
```

---

# 247. File Watcher

Future:

uKit can watch:

```text
~/.ukit
project/.ukit
```

and invalidate relevant cache.

Not necessary P0.

---

# 248. CI Behavior

CI has no normal interactive user.

Possible:

```text
UKIT_HOME
```

points to ephemeral CI config.

Project `.ukit` remains shared.

Session constraints come from CI command.

---

# 249. Container Behavior

Container may have:

```text
/root
```

or arbitrary user home.

Again, use OS/runtime home detection or UKIT_HOME override.

---

# 250. Remote Development

For remote machine:

```text
user identity
project identity
machine identity
```

remain separate.

Example:

```text
same LenK user
same uKit project
different remote Linux machine
```

Only machine layer changes.

---

# 251. Read-only Project

If project filesystem is read-only:

uKit should still:

```text
load project .ukit
run analysis
```

Runtime state may need fallback to user temp state.

Design should not assume project is writable.

---

# 252. Runtime State Location

Potential design:

Project active run state:

```text
project/.ukit/state/
```

But if read-only:

```text
~/.ukit/state/projects/<project-id>/
```

Need eventual decision.

---

# 253. Recommendation for Runtime State

Long-term cleaner design:

```text
Shared project policy:
project/.ukit/

Mutable runtime state:
~/.ukit/state/projects/<project-id>/
```

Advantages:

```text
no repo clutter
works read-only
avoids gitignore dependency
central cleanup
```

However local project state may still be useful for portability/debug.

This remains an open design question.

---

# 254. Recommendation for P0

P0 should stay simple:

```text
User:
~/.ukit/

Project:
<root>/.ukit/

Shared project files:
committable

Runtime/cache:
ignored locally
```

Only move runtime state globally if real problems appear.

---

# 255. Migration from Current uKit

If uKit currently stores config elsewhere:

Migration should:

```text
detect legacy
read legacy
map to new schema
write new location only with safe migration path
preserve old backup
```

Do not abruptly break existing users.

---

# 256. Migration Categories

Need classify old data:

```text
user-wide
project-specific
machine-specific
ephemeral
```

Then move to correct new scope.

---

# 257. Scope Migration Example

Old:

```text
.ukit/storage/config.json
```

May contain:

```text
model tiers
project choices
user preferences
```

Need split:

```text
model/provider defaults → user
project invariants → project
runtime selections → session/local
```

Do not copy whole legacy file blindly.

---

# 258. Backward Compatibility Layer

During transition:

```text
new config exists?
→ use new

else legacy exists?
→ load legacy adapter
→ warn migration available
```

This prevents hard cutover.

---

# 259. `ukit migrate`

Possible future command:

```bash
ukit migrate
```

Responsibilities:

```text
detect legacy locations
classify entries
show plan
migrate
backup
validate
```

---

# 260. Architecture Invariant

Very important:

> No subsystem should directly open random `.ukit` files.

Instead:

```text
subsystem
↓
Scope/Config Service
↓
resolved data
```

This keeps behavior consistent.

---

# 261. Another Architecture Invariant

> User-level data must never silently become project-level shared data.

Promotion to shared project config should be explicit/evaluable.

---

# 262. Another Architecture Invariant

> Project-specific learned knowledge must never silently become global user preference.

Scope classifier guards this.

---

# 263. Another Architecture Invariant

> Machine/local data must never be committed automatically.

Paths, ports, local services remain local.

---

# 264. Another Architecture Invariant

> Built-in core should remain usable even when no `.ukit` folder exists.

uKit must degrade to defaults.

---

# 265. Another Architecture Invariant

> Project `.ukit` should enhance behavior, not be mandatory for basic operation.

This helps onboarding and existing repos.

---

# 266. Another Architecture Invariant

> User `.ukit` should be portable in meaning, even if not every file is portable in bytes.

User preferences can migrate.

Machine profiles cannot.

---

# 267. Scope-aware Learning

Experience Analyzer output must include:

```yaml
lesson:
  text: ...
  proposedScope: user
  confidence: 0.87
  evidence:
    - run-123
    - run-128
```

No learning without scope.

---

# 268. Scope-aware Dynamic Playbook

A generated Dynamic Playbook is initially:

```text
run-scoped
```

After execution:

```text
extract reusable blocks
extract user preference
extract project rule
discard one-off details
```

---

# 269. Scope-aware Principle Learning

Example:

User repeatedly dislikes overengineering.

Could propose:

```text
USER:
increase weight of smallest-correct-change
```

But if only one project requests it due to legacy constraints:

```text
PROJECT
```

---

# 270. Scope-aware Skill Learning

If AI builds reusable script:

```text
Is it:
generic user skill?
project tool?
one-off artifact?
```

Classification decides storage.

---

# 271. Project Tool Promotion

A script built during task may move:

```text
temporary run artifact
↓
project candidate tool
↓
review
↓
project skill/tool
```

---

# 272. Cross-project Pattern Mining

User scope learning should only promote patterns supported across multiple contexts when appropriate.

Example:

```text
LenK prefers autonomous execution
```

Observed in many projects.

Strong USER signal.

---

# 273. Avoiding False User Learning

If all observations come from one project:

```text
do not assume user-wide
```

Prefer:

```text
project candidate
```

unless user explicitly states global preference.

---

# 274. Explicit User Statement Has Higher Weight

If user says:

```text
"From now on I always want..."
```

This is high-confidence USER preference.

Behavior inference is weaker.

---

# 275. Explicit Project Statement Has Higher Weight

If user says:

```text
"For uKit, never support OpenCode again."
```

This is high-confidence PROJECT constraint.

---

# 276. Local Override UX

Could support:

```text
.ukit/local/config.yaml
```

User can change local machine behavior without touching tracked files.

---

# 277. Config Files Should Stay Small

Avoid giant monolithic:

```text
~/.ukit/config.yaml
```

with thousands of lines.

Use domain files/subfolders as system grows.

But P0 may start monolithic.

---

# 278. Schema Registry

As domains grow:

```text
ProjectConfig
UserProfile
MachineProfile
PlaybookOverlay
PrincipleOverlay
SkillManifest
LearningCandidate
```

Each has own schema.

---

# 279. Human Editing

Files should remain human-editable where reasonable.

Need:

```text
clear names
comments/docs
stable schema
good validation error
```

---

# 280. Machine-generated Sections

If AI edits file, avoid mixing handwritten and generated blocks ambiguously.

Possible:

```yaml
managedBy: ukit
```

or separate generated files.

---

# 281. Recommended Separation

Example:

```text
preferences.yaml
```

human/stable.

```text
learning/candidates/*.yaml
```

machine-generated.

This prevents AI from rewriting curated user config continuously.

---

# 282. Promotion Should Create Reviewable Diff

When candidate promotes:

```text
show delta
```

Example:

```diff
+ execution.autonomy: high
+ confirmation: minimal
```

This supports trust.

---

# 283. Rollback

Every promoted learning/playbook change should be rollbackable.

Possible:

```text
versioned files
event log
git for project
history for user
```

---

# 284. Project `.ukit` and Git

Project shared config can naturally use Git history.

This gives:

```text
review
blame
rollback
branch experimentation
```

Useful for team-level learning.

---

# 285. User `.ukit` History

User home may not be Git repo by default.

Could maintain:

```text
history/
```

or optional Git initialization.

No need P0.

---

# 286. Recommended P0 Scope System

Implement first:

```text
1. getUKitUserHome()
2. ~/.ukit config
3. project discovery
4. project/.ukit config
5. precedence resolver
6. machine capability object
7. task override object
8. provenance
9. doctor command
10. migration adapter
```

---

# 287. Recommended P1 Scope System

Add:

```text
user profile
project overlays
local project config
learning candidates
playbook scope resolution
principle scope resolution
skill scope resolution
```

---

# 288. Recommended P2 Scope System

Add:

```text
nested monorepo scope
profiles
sync/export/import
machine UUID
event log
learning promotion
```

---

# 289. Recommended P3 Scope System

Add:

```text
cross-machine sync
team project learning
organization scope
policy server
encrypted personal knowledge
```

---

# 290. Possible Future Organization Scope

If uKit grows to teams:

```text
Built-in
↓
Organization
↓
User
↓
Project
↓
Package
↓
Task
```

Not needed now.

But current architecture should not make it impossible.

---

# 291. Scope Resolver Should Be Generic

Do not hardcode only:

```text
user/project
```

Internal abstraction should support ordered scopes.

Example:

```ts
type Scope =
  | "builtin"
  | "organization"
  | "user"
  | "workspace"
  | "project"
  | "package"
  | "machine"
  | "session"
```

Some scopes inactive initially.

---

# 292. Scope and Precedence Are Different Concepts

Important:

```text
scope
≠
priority
```

Machine capability can override assumptions even if machine is "lower" in config hierarchy.

Constraint semantics can outweigh preference.

Therefore resolver needs policy, not just ordinal number.

---

# 293. Example Final Resolution Model

```text
                     Built-in
                        │
                        ↓
                      User
                        │
                        ↓
                     Project
                        │
                        ↓
                     Local
                        │
                        ↓
                    Session
                        │
                        ↓
               Semantic Resolver
                /      |       \
        Preferences Constraints Capabilities
                \      |       /
                        ↓
                 Resolved Context
                        ↓
                 Context Compiler
                        ↓
               Playbook / Agent IR
                        ↓
          Claude Code / OMP / Codex
```

---

# 294. Interaction with Playbook Engine

Playbook resolution:

```text
Global Playbook
+
User Overlay
+
Project Overlay
+
Task Constraints
+
Machine Capability
=
Resolved PBIR
```

Example:

```text
bug-fix@3
+
LenK autonomous delta
+
uKit adapter verification
+
browser available
+
"do not modify API"
```

---

# 295. Interaction with Principle Engine

Principle set:

```text
Built-in principles
+
User weights
+
Project required principles
+
Task constraints
```

---

# 296. Interaction with Skills

Skill registry:

```text
Built-in
+
User custom
+
Project custom
```

Capability filter:

```text
machine/runtime support
```

---

# 297. Interaction with Learning Engine

Learning writes to:

```text
candidate stores
```

not directly core config.

Promotion decides target scope.

---

# 298. Interaction with Model Router

User may define default model policy.

Project may define constraints.

Machine may expose available engine.

Task may request high reasoning.

Resolver combines.

---

# 299. Interaction with Session Continuity

Session state references:

```text
user id
project id
machine id
active playbook
resolved config hash
```

This helps resume safely.

---

# 300. Resolved Config Hash

Interesting future idea:

Compute hash of relevant config.

If resume sees config changed:

```text
warn/re-resolve
```

Avoid resuming under stale assumptions.

---

# 301. Example Session State

```yaml
runId: run-123

identity:
  user: lenk
  project: ukit
  machine: macmini-2

resolvedConfigHash: abc123

playbook:
  id: bug-fix
  version: 3

currentStep: verify
```

---

# 302. `ukit status`

Future CLI:

```bash
ukit status
```

Output:

```text
User: lenk
Project: ukit
Machine: MacMini-2
Active Run: run-123
Playbook: bug-fix@3
Current Step: verify
```

---

# 303. `ukit config sources`

Future:

```bash
ukit config sources
```

Shows:

```text
builtin
~/.ukit/config.yaml
<project>/.ukit/config.yaml
<project>/.ukit/local/config.yaml
session overrides
```

---

# 304. `ukit config resolved`

Future:

```bash
ukit config resolved
```

Outputs fully resolved sanitized config.

Do not print secrets.

---

# 305. `ukit learning status`

Future:

```bash
ukit learning status
```

Shows:

```text
User candidates: 4
Project candidates: 7
Recent promotions: 2
Rejected candidates: 3
```

---

# 306. `ukit explain learning <candidate>`

Shows:

```text
why candidate exists
what evidence supports it
which scope proposed
what would change if promoted
```

---

# 307. AI-facing Context Contract

When AI starts task, uKit should provide compact resolved context:

```text
USER
- autonomy high
- minimal confirmation

PROJECT
- provider neutral
- engines: claude/omp/codex
- no opencode

MACHINE
- pnpm available
- browser available

TASK
- only modify playbook subsystem
```

Not raw folder dumps.

---

# 308. Context Budget

Do not include every learned preference in every task.

Context Compiler selects relevant data.

Example:

A documentation task does not need:

```text
browser capability
performance baseline policy
```

unless relevant.

---

# 309. Scope Data Ranking by Relevance

Possible:

```text
required constraints
active playbook rules
relevant project knowledge
relevant user preferences
machine capabilities
optional history
```

---

# 310. User-Level `.ukit` as Product Boundary

Conceptually:

```text
~/.ukit/
```

becomes user's persistent relationship with uKit.

It stores:

```text
how they work
what custom tools they use
what playbook deltas they have
what uKit has learned about workflow
```

This is much larger than a config folder.

---

# 311. Project-Level `.ukit` as Engineering Contract

Conceptually:

```text
project/.ukit/
```

becomes:

> The machine-readable and AI-readable engineering contract of the repository.

It can define:

```text
how to understand project
how to modify it
how to verify it
what not to break
what custom playbooks/skills exist
```

---

# 312. Machine Scope as Execution Reality

Conceptually:

```text
Machine Profile
```

answers:

```text
what can actually be executed here?
```

This allows the same project/user workflow to adapt cleanly across OS and machines.

---

# 313. Session Scope as Temporary Intent

Conceptually:

```text
Session/Task
```

answers:

```text
what is special about this task right now?
```

It should disappear when task ends unless learning promotes a lesson upward.

---

# 314. Final Scope Thesis

The proposed model:

```text
WHO?
User

WHAT?
Project

WHERE?
Machine

NOW?
Session

HOW?
Resolved Engineering Policy
```

These dimensions must remain separate.

---

# 315. Final Storage Thesis

```text
~/.ukit
=
User Home / Personal uKit State

<project>/.ukit
=
Project Engineering Control Plane
```

Use OS-standard home directory resolution internally.

Use `~/.ukit` as human-facing shorthand.

Support Windows/macOS/Linux through path APIs.

---

# 316. Final Precedence Thesis

Do not implement simple deep-merge.

Instead:

```text
Load
↓
Normalize
↓
Annotate semantic type
↓
Resolve preferences
↓
Enforce constraints
↓
Apply capabilities
↓
Record provenance
↓
Produce final context
```

---

# 317. Final Learning Thesis

AI self-improvement must be scope-aware.

Never:

```text
learn something
→ mutate arbitrary config
```

Always:

```text
observe
→ extract lesson
→ classify scope
→ candidate
→ evidence
→ promotion
→ versioned delta
```

---

# 318. Final Architectural Invariant

All future uKit subsystems should integrate through the same scope service.

```text
Playbook
Principle
Skill
Memory
Model Router
Verification
Learning
```

must not each invent their own user/project resolution logic.

Create one:

```text
uKit Scope & Configuration Service
```

and make it foundational.

---

# 319. Recommended subsystem name

Possible name:

```text
Scope Engine
```

or:

```text
Configuration & Scope Runtime
```

or:

```text
uKit Context Hierarchy
```

Recommended:

```text
uKit Scope Engine
```

Responsibilities:

```text
resolve user home
discover project
load scope data
merge semantic layers
detect machine capability
apply task constraints
track provenance
provide resolved context
```

---

# 320. Updated Core Architecture

```text
                         uKit Core
                            │
             ┌──────────────┼──────────────┐
             │              │              │
        Scope Engine   Context Compiler   Task Router
             │              │              │
             └──────────────┼──────────────┘
                            ↓
                      Playbook Resolver
                            ↓
                        Principles
                            ↓
                          Skills
                            ↓
                           PBIR
                            ↓
                    Execution Runtime
               ┌────────────┼────────────┐
               ↓            ↓            ↓
          Claude Code      OMP          Codex
               │            │            │
               └────────────┼────────────┘
                            ↓
                         Evidence
                            ↓
                     Learning Engine
                            ↓
                 Scope-aware Candidates
```

---

# 321. Updated Implementation Order

Given this new requirement, recommended order changes slightly.

## Foundation P0

```text
1. Scope Engine
2. Schema/version foundation
3. User home
4. Project discovery
5. Config resolver
6. Provenance
```

## Behavior P1

```text
7. Playbook Engine
8. Principle Registry
9. Verification/Evidence
10. Engine adapters
```

## Personalization P2

```text
11. User overlay
12. Project overlay
13. Machine profiles
14. Learning candidates
```

## Intelligence P3

```text
15. Dynamic Playbooks
16. Experience Analyzer
17. Scope Classifier
18. Promotion
```

Reason:

> Nếu scope/storage không được định nghĩa trước, Playbook, Learning và Personalization sẽ phải refactor mạnh về sau.

---

# 322. "Do Not Do" for Scope System

```text
NO: hardcode only macOS paths.
NO: use $HOME as only source of truth.
NO: mix user preferences with machine state.
NO: store project rules only in user home.
NO: store user preferences duplicated in every project.
NO: simple deep-merge without semantics.
NO: silent project rule override.
NO: silent learned preference promotion.
NO: machine-local paths committed to Git.
NO: secrets in plain shared project config.
NO: each subsystem reading .ukit independently.
NO: force .ukit project folder for basic operation.
NO: huge folder tree created eagerly.
NO: use cwd path as only project identity.
NO: allow Dynamic Playbook to mutate shared project config directly.
```

---

# 323. AI Implementation Guidance

When another AI implements this subsystem, it should understand:

1. `.ukit` is not merely a configuration directory.
2. User `.ukit` and project `.ukit` are different semantic scopes.
3. Machine is separate from user.
4. Session is temporary.
5. Merge semantics depend on whether data is a preference, constraint or capability.
6. Provenance must survive resolution.
7. Playbooks/skills/principles must use Scope Engine, not custom file lookup.
8. Learning writes candidates first, never stable config directly.
9. Shared project files should be Git-friendly.
10. Machine/local runtime files should not be shared by default.
11. Paths must work on macOS, Linux and Windows.
12. Internal home resolution should use runtime/OS APIs.
13. `~/.ukit` is documentation shorthand, not implementation logic.
14. Built-in behavior must work with zero `.ukit` folders.
15. Existing uKit config needs migration/backward compatibility.

---

# 324. Discussion Status

Decision currently favored:

```text
ADOPT:
User-level ~/.ukit

ADOPT:
Project-level <project-root>/.ukit

ADOPT:
User / Project / Machine / Session separation

ADOPT:
Canonical base + overlays

ADOPT:
scope-aware learning

ADOPT:
cross-platform home resolution

ADOPT:
single Scope Engine

EXPERIMENT LATER:
nested monorepo scopes
profiles
sync
organization scope
event-sourced configuration
```

This should be treated as a major architectural foundation for uKit, not a small config refactor.


---

# PART IV — Four-Core Model Architecture & Flexible Subagent Routing

> Mục tiêu của phần này: chuẩn hóa triết lý model routing của uKit quanh **4 core model roles cố định**.
>
> uKit không nên mở rộng thành hàng chục model tier hoặc role-model mapping phức tạp.
>
> Core invariant:
>
> ```text
> lite
> code
> smart
> vision
> ```
>
> Đây là **4 logical model roles duy nhất** của uKit.
>
> Subagent có thể được tạo thêm tùy task, nhưng mỗi subagent chỉ được gán vào một trong 4 role này.

---

# 325. Core Thesis — Four Models Are Enough

uKit không cần:

```text
planner
reviewer
judge
researcher
coder
debugger
architect
tester
writer
vision-debugger
```

mỗi role lại map thành một model riêng.

Những thứ trên là:

```text
Agent Role
```

không phải:

```text
Model Tier
```

uKit nên giữ model layer cực kỳ nhỏ:

```text
lite
code
smart
vision
```

Sau đó agent role chỉ chọn tier phù hợp.

Ví dụ:

```text
Research Scout
→ lite

Implementation Worker
→ code

Architecture Judge
→ smart

Screenshot Inspector
→ vision
```

---

# 326. Model Role vs Agent Role

Đây là distinction quan trọng.

```text
Model Role
=
compute / intelligence class

Agent Role
=
responsibility in workflow
```

Ví dụ:

```text
Agent Role: reviewer
Model Role: smart
```

Hoặc:

```text
Agent Role: reviewer
Model Role: code
```

tùy risk.

Do đó không cần thêm:

```text
review-model
judge-model
research-model
```

---

# 327. Four Core Roles

## lite

Dùng cho:

```text
cheap lookup
small classification
simple summarization
search result filtering
small code navigation
candidate extraction
metadata work
simple review
lightweight subagent
```

Không nên dùng cho:

```text
deep architecture
high-risk migration
complex root cause
difficult code synthesis
```

---

## code

Default engineering worker.

Dùng cho:

```text
daily coding
bug fix
small/medium feature
refactor
test writing
code review
implementation
tool creation
repo navigation
```

Đây nên là:

> default model tier for most engineering work.

---

## smart

Dùng khi cần:

```text
architecture
hard debugging
cross-cutting reasoning
judge
complex review
migration design
high-risk planning
conflict resolution
dynamic playbook design
deep root cause
```

Không nên dùng mặc định nếu `code` đủ.

---

## vision

Dùng khi task cần:

```text
screenshots
images
UI inspection
visual parity
diagram interpretation
image-based error
```

Vision không nhất thiết mạnh hơn smart về reasoning.

Nó là capability-specific tier.

---

# 328. OMP Mapping

Canonical mapping:

```text
uKit lite   → OMP smol
uKit code   → OMP default
uKit smart  → OMP slow
uKit vision → OMP vision
```

Đây nên là mapping chuẩn trong uKit.

Không tạo thêm tier kiểu:

```text
omp-fast
omp-reason
omp-review
```

---

# 329. Claude Code Mapping

Conceptual:

```text
lite
code
smart
vision
```

Claude adapter tự map sang model/config tương ứng hiện có.

Playbook và agent không được biết:

```text
actual vendor model name
```

Chỉ biết logical tier.

---

# 330. Codex Mapping

Tương tự:

```text
lite
code
smart
vision
```

Nếu runtime chỉ có một model phù hợp:

```text
lite/code/smart
→ selected model
```

Vision fallback tùy capability.

---

# 331. Single-Model Provider Fallback

Nếu provider chỉ có:

```text
one selected model
```

uKit vẫn giữ 4 logical tier.

Resolver map:

```text
lite
code
smart
→ same selected model
```

Vision:

```text
if model supports image:
    same model
else:
    dedicated vision fallback
```

Điều này giữ orchestration stable dù provider thay đổi.

---

# 332. Do Not Branch Workflow on Vendor Name

Sai:

```text
if Claude:
    use deep review

if SWE:
    skip architecture
```

Đúng:

```text
if role requires smart:
    request smart tier
```

Adapter quyết định model thật.

---

# 333. Default Routing Rule

Recommended default:

```text
simple metadata/navigation
→ lite

normal engineering
→ code

hard/high-risk reasoning
→ smart

visual input
→ vision
```

Đây nên là router baseline.

---

# 334. Subagents Can Be Many, Models Stay Four

Ví dụ task lớn:

```text
Main Agent
├── Scout A
├── Scout B
├── Worker A
├── Worker B
├── Reviewer
└── Judge
```

Model mapping:

```text
Scout A     → lite
Scout B     → lite
Worker A    → code
Worker B    → code
Reviewer    → code or smart
Judge       → smart
```

Không cần sáu model tiers.

---

# 335. Parallelism Is Orthogonal to Model Tier

Số worker:

```text
1
2
5
10
```

không làm tăng số core tiers.

Ví dụ:

```text
5 code subagents
```

đều dùng:

```text
code
```

Hoặc:

```text
3 lite scouts
1 code worker
1 smart judge
```

---

# 336. Suggested Agent Role → Tier Defaults

```text
classifier            → lite
scout                 → lite
search-filter         → lite
context-summarizer    → lite

implementer           → code
debugger              → code
test-writer           → code
refactor-worker       → code
tool-builder          → code

architect             → smart
judge                 → smart
hard-reviewer         → smart
migration-designer    → smart
root-cause-escalation → smart

visual-inspector      → vision
ui-reviewer           → vision
screenshot-debugger   → vision
```

These are defaults, not hard rules.

---

# 337. Escalation Instead of Overusing Smart

One of the most important routing ideas:

```text
start cheap enough
↓
detect difficulty
↓
escalate only when justified
```

Example:

```text
code
↓
cannot resolve contradiction
↓
smart
```

Not:

```text
everything → smart
```

---

# 338. Escalation Triggers

Potential triggers:

```text
repeated failed attempts
contradictory evidence
cross-cutting architecture
high blast radius
ambiguous root cause
migration complexity
security-critical change
performance target unclear
multiple solution conflict
```

---

# 339. Escalation State

Runtime can record:

```yaml
routing:
  startedAt: code
  escalatedTo: smart
  reason: conflicting architecture constraints
```

This is useful for eval.

---

# 340. Demotion After Hard Reasoning

Once smart resolves difficult decision:

```text
smart
↓
decision / design
↓
code
```

Implementation should often return to `code`.

Example:

```text
smart:
design migration

code:
implement migration

code:
write tests

smart:
final high-risk review
```

This saves cost.

---

# 341. Smart as Scarce Resource

Treat `smart` as:

```text
high-value reasoning capacity
```

not default labor.

Use smart for:

```text
decisions
conflicts
architecture
high-risk validation
```

Use code for execution.

---

# 342. Lite as Multiplication Tier

Lite is useful because it can multiply cheaply.

Example:

```text
4 lite scouts
```

each inspect:

```text
auth
storage
tests
history
```

Then code/smart consumes summaries.

This can outperform one expensive agent reading everything.

---

# 343. Scout Pattern

```text
Main Agent
   ↓
Spawn lite scouts
   ├── repo map
   ├── relevant tests
   ├── git history
   └── config impact
   ↓
Merge findings
   ↓
code/smart continues
```

Scouts should be:

```text
read-only
bounded
short-lived
structured output
```

---

# 344. Scout Output Contract

Example:

```yaml
scope:
  files:
    - src/auth
    - tests/auth

findings:
  - fact
  - fact

evidence:
  - file/path:line

unknowns:
  - question

recommendation:
  nextFiles:
    - ...
```

Avoid prose essays.

---

# 345. Code Worker Pattern

`code` tier handles:

```text
actual implementation
tests
refactors
small scripts
normal debugging
```

Worker contract:

```text
bounded scope
clear DoD
verification required
```

---

# 346. Smart Judge Pattern

Instead of smart coding everything:

```text
code worker A
code worker B
↓
smart judge
```

Judge evaluates:

```text
correctness
architecture fit
risk
evidence
```

This can give better cost/quality ratio.

---

# 347. Smart Architect + Code Implementer

Common pattern:

```text
smart:
design architecture

code:
implement

smart:
review only if risk warrants
```

Strong fit for uKit.

---

# 348. Vision as Sidecar

Vision should often behave like a sidecar capability.

Example UI bug:

```text
code:
inspect source

vision:
inspect screenshot

code:
implement

vision:
compare visual result
```

Vision doesn't need to own whole task.

---

# 349. Vision + Code Handoff

Vision output should be structured:

```text
observed mismatch
screen region
expected appearance
confidence
```

Then code agent modifies implementation.

---

# 350. Vision + Smart Combination

Hard visual architecture task:

```text
vision
→ extract visual facts

smart
→ reason about architecture/layout cause
```

Again, role composition without adding a fifth model.

---

# 351. Dynamic Role Assignment

Agent role should declare desired tier:

```yaml
agent:
  role: reviewer
  preferredTier: smart
  fallbackTier: code
```

Resolver decides final tier based on availability/budget.

---

# 352. Preferred vs Required Tier

Important distinction.

Example:

```yaml
preferredTier: smart
requiredTier: null
```

If smart unavailable:

```text
fallback to code
```

But some tasks may say:

```yaml
requiredTier: vision
```

because image input is mandatory.

---

# 353. Capability First, Tier Second

For some tasks:

```text
requires:
  - vision
```

This should matter more than intelligence tier.

Resolver:

```text
capability requirement
↓
eligible tiers/models
↓
cost/intelligence choice
```

---

# 354. Routing Policy Inputs

Router can consider:

```text
task type
risk
complexity
input modality
context size
cost budget
latency preference
previous failures
available models
```

Output still one of:

```text
lite/code/smart/vision
```

---

# 355. Complexity Score

Optional internal score:

```text
0–100
```

Example:

```text
0–25  → lite
26–70 → code
71–100 → smart
```

Vision overrides based on modality.

Do not expose complexity score as user-facing truth.

It is heuristic.

---

# 356. Risk Score

Separate from complexity.

Simple but dangerous:

```text
delete production data
```

can be low complexity but high risk.

Risk may force:

```text
smart review
```

even if implementation uses code.

---

# 357. Two-Dimensional Routing

Useful model:

```text
Complexity
+
Risk
```

Example:

```text
low complexity / low risk
→ lite or code

high complexity / low risk
→ smart design, code execution

low complexity / high risk
→ code execution + smart review

high complexity / high risk
→ smart planning + code execution + smart review
```

---

# 358. Failure-Based Escalation

Escalate automatically after:

```text
N unsuccessful attempts
```

But avoid blind fixed number only.

Signals:

```text
same error repeats
patch oscillates
new regressions appear
hypotheses conflict
```

---

# 359. Oscillation Detection

If agent alternates:

```text
solution A
→ fails
solution B
→ fails
back to A
```

this is strong escalation signal.

Route:

```text
smart root-cause review
```

---

# 360. Evidence-Based Escalation

If evidence confidence remains:

```text
INFERRED
UNKNOWN
```

for critical step:

```text
escalate
```

instead of coding blindly.

---

# 361. Smart Review Trigger

Possible triggers:

```text
public API change
database migration
security boundary
cross-engine orchestration
large refactor
breaking change
persistent test failure
```

---

# 362. Smart Review Does Not Mean Smart Reimplementation

Judge/reviewer should preferably:

```text
inspect
identify issue
return actionable finding
```

Then code worker fixes.

This preserves specialization.

---

# 363. Budget-Aware Routing

uKit can expose profiles:

```text
economy
balanced
quality
```

But profiles still map into same four roles.

Example:

```text
economy:
  prefer lite/code
  smart only escalation

balanced:
  code default
  smart for hard tasks

quality:
  smart more often for design/review
```

No extra tier needed.

---

# 364. Latency-Aware Routing

For interactive tasks:

```text
prefer lite/code
```

For background-like long task:

```text
smart allowed more often
```

Still same four tiers.

---

# 365. User Preference Routing

User overlay can say:

```yaml
routing:
  preferEconomy: false
  allowSmartEscalation: true
  parallelLiteScouts: true
```

But project constraints may override.

---

# 366. Project Routing Constraints

Example:

```yaml
routing:
  architectureChanges:
    requireSmartReview: true
```

Project can require smart review without changing implementation tier.

---

# 367. Playbook-Level Routing Hints

Playbook step:

```yaml
step:
  id: architecture
  preferredTier: smart
```

Another:

```yaml
step:
  id: implement
  preferredTier: code
```

Another:

```yaml
step:
  id: screenshot-verify
  requiredTier: vision
```

---

# 368. Building Block Routing Hints

Reusable block can carry routing hints.

Example:

```yaml
block: design.compare-options
preferredTier: smart
```

This keeps tier logic close to reasoning requirement.

---

# 369. Runtime Override

Router can override hint if needed:

```text
preferred smart
but smart unavailable
→ code fallback
```

or:

```text
preferred code
but high-risk escalation
→ smart review added
```

---

# 370. Tier Fallback Chain

Recommended:

```text
lite → code → smart
```

for increasing reasoning.

Fallback when unavailable:

```text
smart → code
code → lite
```

but only if task allows degradation.

Vision:

```text
vision → another vision-capable model
```

Do not fallback vision-required task to non-vision silently.

---

# 371. Tier Upgrade Chain

Conceptual:

```text
lite
↓
code
↓
smart
```

Vision is orthogonal capability.

This means:

```text
vision
```

should not be treated as "above smart".

---

# 372. Vision Is Not Tier 4 in Intelligence

Important conceptual clarification:

```text
lite/code/smart
=
reasoning/cost ladder

vision
=
modality capability
```

uKit keeps four logical names for simplicity, but routing engine should understand this distinction.

---

# 373. Vision Reasoning Strength

If multiple vision-capable models exist later:

```text
vision
```

adapter may choose appropriate one based on task complexity.

No need expose:

```text
vision-lite
vision-smart
```

unless future evidence proves necessary.

---

# 374. Keep Public API Small

User-facing configuration should stay simple:

```yaml
models:
  lite: ...
  code: ...
  smart: ...
  vision: ...
```

Do not expose internal role explosion.

---

# 375. Internal Agent Roles Can Grow Freely

While public model slots stay four, internal roles can grow:

```text
scout
architect
implementer
tester
reviewer
judge
forensics
writer
release-manager
```

Each maps to four tiers.

---

# 376. Agent Role Registry

Possible:

```yaml
roles:
  scout:
    defaultTier: lite

  implementer:
    defaultTier: code

  architect:
    defaultTier: smart

  reviewer:
    defaultTier: code
    escalateTier: smart

  visualInspector:
    defaultTier: vision
```

---

# 377. Role Registry Should Be Overrideable

User/project may adjust:

```yaml
roles:
  reviewer:
    defaultTier: smart
```

But again:

```text
role customization
≠
new model tier
```

---

# 378. Subagent Spawn Policy

Main agent should decide:

```text
spawn?
how many?
what role?
what tier?
```

based on decomposition.

Possible policy:

```text
default max parallel workers: small
increase only when workstreams independent
```

---

# 379. Avoid Subagent Explosion

Bad:

```text
spawn 15 agents because possible
```

Need expected value.

Spawn when:

```text
work is independent
context can be bounded
merge cost low
verification clear
```

---

# 380. Parallel Lite Scouts

One of the best uses of fixed four-tier architecture:

```text
cheap parallel exploration
```

Example:

```text
lite scout 1 → code search
lite scout 2 → tests
lite scout 3 → history
lite scout 4 → docs
```

Then:

```text
code → synthesize/implement
```

---

# 381. Parallel Code Workers

Use for:

```text
independent modules
independent tests
separate adapters
```

Example uKit:

```text
code worker:
Claude adapter

code worker:
OMP adapter

code worker:
Codex adapter
```

Smart judge checks consistency.

---

# 382. Shared-State Guard

Before parallel code workers:

```text
detect overlapping files
shared config
shared generated output
```

If overlap:

```text
serialize
```

or split ownership.

---

# 383. Smart Bottleneck Avoidance

Do not send every worker output to smart if unnecessary.

Possible hierarchy:

```text
lite scouts
↓
code synthesis
↓
smart only if unresolved / high-risk
```

---

# 384. Review Ladder

Suggested:

```text
self-check by worker
↓
code review
↓
smart review only if risk/ambiguity threshold met
```

This preserves smart capacity.

---

# 385. Judge Ladder

For multiple proposals:

```text
lite cannot judge complex architecture
```

Default:

```text
code judge for ordinary alternatives
smart judge for architecture/high-risk
```

---

# 386. Dynamic Playbook Model Routing

Dynamic Playbook builder:

```text
simple novel task
→ code

complex novel task
→ smart
```

Execution steps still route independently.

---

# 387. Playbook Compilation Should Include Routing Hints

PBIR node may include:

```yaml
node:
  id: root-cause
  role: investigator
  preferredTier: code
  escalateTier: smart
```

---

# 388. Routing Decisions Should Be Logged

For eval:

```yaml
routingDecision:
  role: investigator
  selectedTier: smart
  reason:
    - repeated_failed_attempts
    - conflicting_evidence
```

---

# 389. Routing Evaluation

Metrics:

```text
success rate
smart usage rate
cost
latency
escalation frequency
rework
```

Goal:

> maximize quality without defaulting everything to smart.

---

# 390. Learn Routing Preferences from History

Experience Analyzer can observe:

```text
smart often unnecessary for X
code often fails for Y
lite scouts useful for Z
```

Produce routing candidates.

But stable four-tier interface remains unchanged.

---

# 391. User-Specific Routing Overlay

Example:

```yaml
scope: user

routing:
  preferParallelLiteScouts: true
  smartEscalationThreshold: medium
```

This is user behavior, not new tier.

---

# 392. Project-Specific Routing Overlay

Example:

```yaml
scope: project

routing:
  migration:
    requireSmartReview: true

  docs:
    maxTier: code
```

---

# 393. Cost Ceiling

Could support:

```yaml
budget:
  smart:
    maxConcurrent: 1
```

Useful when smart model expensive.

---

# 394. Concurrency Limits by Tier

Example:

```yaml
concurrency:
  lite: 4
  code: 3
  smart: 1
  vision: 1
```

Not required P0, but elegant.

---

# 395. Queueing Smart Tasks

If smart max concurrency reached:

```text
queue
```

instead of spawning more expensive reasoning.

---

# 396. Tier-Aware Context Allocation

Possible optimization:

```text
lite:
small focused context

code:
task-focused context

smart:
broader architecture context

vision:
visual + minimal relevant code context
```

This can improve token efficiency.

---

# 397. Context Compiler by Role

Example:

Scout:

```text
only files in scope
```

Architect:

```text
architecture map
constraints
relevant history
```

Implementer:

```text
selected files
tests
design decision
```

Reviewer:

```text
diff
requirements
evidence
```

Again, role-specific context; same four tiers.

---

# 398. Avoid Sending Full Repo Context to Smart

Smart model is not an excuse to dump everything.

Context Compiler should still:

```text
retrieve
compress
select
```

---

# 399. Lite as Context Preparation Layer

Lite can prepare:

```text
summaries
file maps
candidate lists
history extraction
```

for code/smart.

This is a strong cost-saving pattern.

---

# 400. Smart as Decision Compression Layer

Smart can output:

```text
decision
rationale
constraints
implementation contract
```

Then code workers operate on compact result.

This saves repeated smart calls.

---

# 401. Decision Artifact Pattern

Smart architecture result should become artifact:

```yaml
decision:
  approach: ...
  invariants:
    - ...
  rejected:
    - ...
  implementationNotes:
    - ...
```

Then downstream code agents consume it.

---

# 402. Smart Review Artifact

Smart reviewer output:

```yaml
findings:
  critical:
    - ...
  major:
    - ...
  minor:
    - ...

approval:
  status: pass | changes-required
```

Avoid free-form essay.

---

# 403. Lite Reviewer for Mechanical Checks

Lite can handle:

```text
missing files
naming consistency
simple duplication
documentation gaps
```

No need smart.

---

# 404. Code Reviewer for Standard Engineering Review

Code tier can inspect:

```text
correctness
tests
normal maintainability
```

Smart reserved for complex architecture/risk.

---

# 405. Vision Verification Loop

UI task:

```text
vision observe
↓
code fix
↓
vision verify
```

Can repeat until completion predicate.

---

# 406. Visual Diff as Evidence

Vision should produce structured evidence:

```text
before screenshot
after screenshot
observed differences
remaining mismatch
```

---

# 407. No Fifth "Reasoning Vision" Tier Yet

Do not prematurely create:

```text
vision-smart
```

If vision task needs deep reasoning:

```text
vision extracts facts
smart reasons over text/structured output
```

This preserves four-core simplicity.

---

# 408. Four-Core Architecture Is Public Contract

Treat:

```text
lite
code
smart
vision
```

as stable uKit API.

Underlying provider mapping may change freely.

This matches provider-neutral architecture.

---

# 409. Provider Swapping

Today:

```text
code → model A
```

Tomorrow:

```text
code → model B
```

No playbook change.

No agent-role change.

No project-rule change.

Only model resolver changes.

---

# 410. Engine Swapping

Likewise:

```text
Claude Code
OMP
Codex
```

can all consume same tier semantics.

---

# 411. Main Agent Tier

Default main agent should usually be:

```text
code
```

Escalate to smart when task requires.

Avoid main-agent-smart for everything.

---

# 412. Main Agent as Orchestrator

Main agent may coordinate:

```text
lite scouts
code workers
smart reviewers
vision inspectors
```

It does not have to personally execute all work.

---

# 413. Orchestrator Tier

Default:

```text
code
```

For very complex multi-phase task:

```text
smart
```

But not a fifth `orchestrator` model.

---

# 414. Planner Tier

Planning:

```text
small task → code
large/high-risk → smart
```

No dedicated planner tier.

---

# 415. Reviewer Tier

Review:

```text
ordinary → code
high-risk → smart
visual → vision
```

No dedicated reviewer tier.

---

# 416. Research Tier

Research:

```text
simple retrieval → lite
synthesis → code
deep technical synthesis → smart
image/document visual → vision
```

No research model tier.

---

# 417. Writer Tier

Documentation:

```text
simple docs → lite/code
technical architecture docs → code/smart
```

No writer tier.

---

# 418. Test Tier

Tests:

```text
normal → code
complex property/invariant reasoning → smart
```

No test model tier.

---

# 419. Security Tier

No dedicated security model.

Use:

```text
code implementation
smart security review
```

if risk high.

---

# 420. Performance Tier

No dedicated performance model.

Use:

```text
code instrumentation
smart hypothesis/design if difficult
```

---

# 421. Model Independence as Architectural Guardrail

No code like:

```text
if role == architect:
   model = "opus"
```

Instead:

```text
architect
→ preferredTier smart
→ adapter resolves actual model
```

---

# 422. Four-Core Configuration Example

```yaml
models:
  lite:
    enabled: true

  code:
    enabled: true

  smart:
    enabled: true

  vision:
    enabled: true
```

Provider/engine-specific details elsewhere.

---

# 423. OMP Example

```yaml
engines:
  omp:
    tiers:
      lite: smol
      code: default
      smart: slow
      vision: vision
```

---

# 424. Tier Availability

If user disables smart:

```yaml
models:
  smart:
    enabled: false
```

Resolver must degrade gracefully.

---

# 425. Degraded Mode

Example:

```text
smart unavailable
```

Then:

```text
code performs architecture
+
extra review pass
+
higher evidence requirement
```

Possible graceful fallback.

---

# 426. Missing Vision

If vision unavailable:

```text
visual task
```

should:

```text
block visual verification
or
use non-visual fallback if meaningful
```

Must report reduced confidence.

---

# 427. Tier Health Check

`ukit doctor` can report:

```text
lite: available
code: available
smart: available
vision: available
```

Plus engine mapping.

---

# 428. Routing Debug View

Future:

```bash
ukit explain routing
```

Example:

```text
Task: schema migration

Implementation:
code

Architecture:
smart

Verification:
code

Final Review:
smart

Reason:
high blast radius + backward compatibility
```

---

# 429. Routing Trace

Per run:

```text
step
role
selected tier
fallback
escalation
reason
```

Useful for tuning.

---

# 430. Learn Without Tier Explosion

Self-improvement should adjust:

```text
when to use lite
when to use code
when to use smart
when vision required
```

It should not automatically invent:

```text
super-smart
research-pro
review-medium
```

Four roles remain stable.

---

# 431. Candidate Routing Rule Example

Experience Analyzer notices:

```text
small dependency upgrades succeed consistently with code
```

Candidate:

```yaml
scope: global
rule:
  dependencyUpgrade:
    defaultTier: code
```

---

# 432. Another Routing Candidate

Repeated architecture failures with code:

```yaml
scope: project
rule:
  orchestrationArchitecture:
    preferredTier: smart
```

---

# 433. User Routing Candidate

LenK often benefits from parallel cheap exploration:

```yaml
scope: user
routing:
  parallelLiteScouts:
    preferred: true
```

---

# 434. Subagent Reuse

Potential optimization:

Instead of spawn new agent every micro-step:

```text
reuse same scoped worker
```

if:

```text
context remains relevant
scope unchanged
```

This reduces overhead.

---

# 435. Subagent Lifetime

Suggested:

```text
Scout:
short-lived

Worker:
task-bounded

Reviewer:
single review phase

Judge:
single decision phase
```

Avoid persistent uncontrolled agents.

---

# 436. Subagent Memory

Subagent should receive:

```text
task-scoped context
```

not entire user memory.

Main orchestrator controls what is shared.

---

# 437. Subagent Output Normalization

All agents should return structured contracts.

This lets uKit combine outputs regardless of tier or engine.

---

# 438. Agent Result Schema

Example:

```yaml
status: complete

findings:
  - ...

changes:
  - ...

evidence:
  - ...

risks:
  - ...

openQuestions:
  - ...
```

---

# 439. Model Tier Should Not Own State

State belongs to uKit.

If code worker fails and smart continues:

```text
same run state
```

No loss.

---

# 440. Routing Should Be Replayable

For debugging:

```text
same task
same config
same routing rules
```

should produce explainable routing decisions.

Not necessarily deterministic model outputs, but deterministic policy.

---

# 441. Recommended Routing Engine Name

Possible:

```text
Model Router
Role Router
Execution Router
```

Recommended:

```text
Model Role Router
```

Responsibilities:

```text
agent role
→ logical tier
→ engine mapping
→ actual model
```

---

# 442. Updated Architecture with Four-Core Model System

```text
                        uKit Core
                           │
             ┌─────────────┼─────────────┐
             │             │             │
        Scope Engine   Task Router   Context Compiler
             │             │             │
             └─────────────┼─────────────┘
                           ↓
                    Playbook Runtime
                           ↓
                     Agent Role Plan
                           ↓
                   Model Role Router
                           ↓
           ┌───────────────┼───────────────┐
           ↓               ↓               ↓
      Claude Code         OMP             Codex
           │               │               │
           └───────────────┼───────────────┘
                           ↓
                    Actual Execution

Logical tiers remain:

lite / code / smart / vision
```

---

# 443. Main Routing Invariant

At all times:

```text
Agent count may grow.
Agent roles may grow.
Playbooks may grow.
Providers may change.
Engines may change.

BUT

uKit model-tier public contract remains:

lite
code
smart
vision
```

This provides architectural stability.

---

# 444. Recommended P0 for Model Role Router

Implement:

```text
1. Four tier enum
2. OMP mapping
3. Claude adapter mapping
4. Codex adapter mapping
5. preferredTier
6. requiredTier
7. fallbackTier
8. escalation to smart
9. vision capability check
10. routing provenance
```

---

# 445. Recommended P1

Add:

```text
role registry
parallel lite scouts
smart review triggers
risk + complexity routing
routing explain
routing metrics
```

---

# 446. Recommended P2

Add:

```text
self-tuning routing candidates
budget-aware concurrency
tier-aware context allocation
cross-engine judge
routing A/B evaluation
```

---

# 447. Do Not Do

```text
NO: add model tier per agent role.
NO: vendor model names in playbooks.
NO: smart as default for everything.
NO: vision treated as simply "highest tier".
NO: subagent count tied to tier count.
NO: route by provider brand.
NO: dynamic creation of arbitrary tier names.
NO: agent owns persistent state.
NO: smart reimplements everything after review.
NO: parallel workers touching shared mutable state without ownership.
```

---

# 448. Final Four-Core Thesis

uKit should keep a very small and stable model abstraction:

```text
lite
code
smart
vision
```

All complexity belongs above that layer:

```text
agent roles
playbooks
subagents
parallelism
review
judge
routing
learning
```

The four tiers are not the workflow.

They are execution capacity classes.

This allows uKit to grow dramatically without turning model configuration into a second orchestration system.

---

# 449. Final Subagent Thesis

Subagents are elastic.

Model tiers are fixed.

```text
Many agents
×
Four model roles
=
Flexible orchestration without model-tier explosion
```

This should be treated as a core architectural invariant for uKit.

---

# 450. Discussion Status — Four-Core Model Architecture

Current recommendation:

```text
ADOPT:
lite / code / smart / vision as permanent logical roles

ADOPT:
OMP mapping
lite   → smol
code   → default
smart  → slow
vision → vision

ADOPT:
agent role separate from model role

ADOPT:
parallel lite scouts

ADOPT:
code as default engineering worker

ADOPT:
smart escalation for hard/high-risk reasoning

ADOPT:
smart architect / judge, code implementer

ADOPT:
vision sidecar pattern

ADOPT:
routing provenance and explainability

EXPERIMENT:
self-tuning routing
cross-engine judge
budget-aware concurrency
tier-aware context allocation
```



---

# PART V — Skill Architecture, Design Automation & pstack Skill Adoption

> Mục tiêu:
>
> - nghiên cứu skill của pstack theo hướng **không clone mù quáng**;
> - tránh skill trùng lặp gây nhiễu;
> - tự động route skill theo prompt/playbook thay vì bắt end user nhớ command;
> - giữ đúng 4 core model roles của uKit: `lite / code / smart / vision`;
> - biến nhóm `architect / arena / swarm / interrogate` thành một **Design Flow tự động**;
> - xác định skill nào bắt buộc cho coding, skill nào chỉ là internal block, skill nào optional.

---

# 451. More Skills Is Not Automatically Better

Một skill library lớn tạo 3 rủi ro:

```text
Skill Overlap
Skill Selection Confusion
Context Pollution
```

Ví dụ:

```text
how
why
teach
recall
```

đều liên quan tới "understanding".

Nếu mọi skill đều được load vào prompt:

```text
40 skill descriptions
↓
agent phải tự chọn
↓
routing không ổn định
↓
tool calls dư thừa
↓
token tăng
```

Nguyên tắc:

> Registry có thể lớn, nhưng Active Skill Set phải nhỏ.

Ví dụ:

```text
Installed skills: 60
Active for current task: 5–10
```

---

# 452. Skill Is Not the Same as Playbook / Principle / Building Block

uKit phải tránh biến mọi concept thành skill.

Classification:

```text
CORE SKILL
WORKFLOW SKILL
INTERNAL BUILDING BLOCK
DOMAIN SKILL
UTILITY SKILL
META SKILL
PLAYBOOK
PRINCIPLE
```

Ví dụ:

```text
Bug Fix
→ Playbook

smallest-correct-change
→ Principle

review.comments
→ Internal Building Block

typescript-best-practices
→ Domain Skill

architect
→ Core/Workflow Skill
```

---

# 453. Skill Uniqueness Test

Trước khi thêm skill mới, AI implement phải trả lời:

```text
1. Skill này giải quyết câu hỏi duy nhất nào?
2. Skill gần nhất hiện có là gì?
3. Vì sao không thể là mode/option/building-block của skill cũ?
4. Trigger có khác biệt rõ không?
5. Procedure có khác biệt rõ không?
6. Output contract có khác biệt rõ không?
```

Chỉ nên tạo skill độc lập nếu có:

```text
Distinct Trigger
+
Distinct Procedure
+
Distinct Output
```

---

# 454. Skill Router Is Mandatory

End user không thể nhớ hàng chục skill.

Do đó skill invocation nên là:

```text
Prompt
↓
Intent / Signal Detection
↓
Playbook
↓
Skill Router
↓
Relevant Skill Set
↓
Execution
```

Không nên:

```text
User phải nhớ:
/architect
/arena
/swarm
/interrogate
/how
/why
...
```

Commands có thể tồn tại như manual override, nhưng không phải primary UX.

---

# 455. Skill Metadata Index

Router không nên đọc full SKILL.md để chọn skill.

Mỗi skill có compact metadata:

```yaml
id: architect
category: design

trigger:
  intents:
    - architecture
    - non-trivial-design
  signals:
    - new-module-boundary
    - new-data-model

cost:
  level: medium

model:
  preferredTier: smart

outputs:
  - design-contract
```

Sau khi select mới load full content.

---

# 456. Active Skill Budget

Guideline:

```text
simple task:
2–4 active skills

normal coding:
4–8 active skills

large architecture task:
6–12 active skills
```

Không phải hard limit, nhưng tránh load toàn registry.

---

# 457. pstack Skill Inventory — Research URLs

Nguồn chính:

```text
README:
https://github.com/cursor/plugins/blob/main/pstack/README.md

how:
https://github.com/cursor/plugins/blob/main/pstack/skills/how/SKILL.md

why:
https://github.com/cursor/plugins/blob/main/pstack/skills/why/SKILL.md

architect:
https://github.com/cursor/plugins/blob/main/pstack/skills/architect/SKILL.md

arena:
https://github.com/cursor/plugins/blob/main/pstack/skills/arena/SKILL.md

swarm:
https://github.com/cursor/plugins/blob/main/pstack/skills/swarm/SKILL.md

interrogate:
https://github.com/cursor/plugins/blob/main/pstack/skills/interrogate/SKILL.md

recall:
https://github.com/cursor/plugins/blob/main/pstack/skills/recall/SKILL.md

tdd:
https://github.com/cursor/plugins/blob/main/pstack/skills/tdd/SKILL.md

no-comments:
https://github.com/cursor/plugins/blob/main/pstack/skills/no-comments/SKILL.md

unslop:
https://github.com/cursor/plugins/blob/main/pstack/skills/unslop/SKILL.md

figure-it-out:
https://github.com/cursor/plugins/blob/main/pstack/skills/figure-it-out/SKILL.md

show-me-your-work:
https://github.com/cursor/plugins/blob/main/pstack/skills/show-me-your-work/SKILL.md

create-verification-skill:
https://github.com/cursor/plugins/blob/main/pstack/skills/create-verification-skill/SKILL.md

maintain-verification-skill:
https://github.com/cursor/plugins/blob/main/pstack/skills/maintain-verification-skill/SKILL.md

reflect:
https://github.com/cursor/plugins/blob/main/pstack/skills/reflect/SKILL.md

automate-me:
https://github.com/cursor/plugins/blob/main/pstack/skills/automate-me/SKILL.md

technical-writing:
https://github.com/cursor/plugins/blob/main/pstack/skills/technical-writing/SKILL.md

typescript-best-practices:
https://github.com/cursor/plugins/blob/main/pstack/skills/typescript-best-practices/SKILL.md
```

Implementation agent nên đọc source tương ứng trước khi port concept.

---

# 458. Recommended uKit Core Coding Skill Pack v1

Không nên copy toàn bộ pstack ngay.

Bộ core ban đầu:

```text
01 understand-code
02 trace-rationale
03 blast-radius
04 architect
05 tdd
06 verify
07 review
08 recall-context
```

Đây là 8 capability nền.

Mental model:

```text
Understand
→ Reason
→ Design
→ Change
→ Prove
→ Review
→ Resume
```

---

# 459. `understand-code`

Inspired by:

```text
pstack /how
```

Source:

```text
https://github.com/cursor/plugins/blob/main/pstack/skills/how/SKILL.md
```

Question answered:

```text
How does this subsystem actually work?
```

Responsibilities:

```text
entry point
runtime flow
ownership
state
data flow
module boundaries
invariants
extension points
```

---

# 460. Understand Before Modify Gate

For non-trivial changes:

```text
if no adequate mental model:
    do not implement yet
```

Minimum artifact:

```yaml
ownership:
flow:
invariants:
changeSurface:
unknowns:
```

This does not mean exhaustive research for a one-line trivial edit.

---

# 461. `trace-rationale`

Inspired by:

```text
pstack /why
```

Source:

```text
https://github.com/cursor/plugins/blob/main/pstack/skills/why/SKILL.md
```

Question answered:

```text
Why is the system shaped this way?
```

Possible evidence:

```text
git history
issues
PRs
docs
logs
analytics
observability
```

Trigger only when historical motivation matters.

---

# 462. `understand-code` vs `trace-rationale`

Do not merge blindly.

```text
understand-code:
HOW does it work now?

trace-rationale:
WHY did it become this shape?
```

`understand-code` common.

`trace-rationale` conditional.

---

# 463. `blast-radius`

Inspired by pstack blast-radius.

Recommended:

```text
CORE / MANDATORY CAPABILITY
```

Question:

```text
What else can this change break?
```

Must go beyond symbol references:

```text
wire format
DB shape
configuration
lifecycle
shared utilities
downstream consumers
cross-language readers
timing
concurrency
```

---

# 464. Blast Radius Auto-trigger

Strong signals:

```text
public API
schema
serialization
authentication
session
shared config
model routing
shared state
concurrency
migration
large deletion
```

---

# 465. `architect`

Source:

```text
https://github.com/cursor/plugins/blob/main/pstack/skills/architect/SKILL.md
```

pstack's key concept:

```text
sketch types/signatures/module boundaries
before implementation
```

and explore alternatives before locking shape.

uKit recommendation:

```text
CORE DESIGN SKILL
```

but auto-triggered only for non-trivial design.

---

# 466. Architect Output Contract

```yaml
problem:
constraints:
invariants:

candidateDesigns:
  - ...

chosenDesign:
  ownership:
  interfaces:
  dataModel:
  stateTransitions:

rejectedAlternatives:
  - ...

verificationPlan:
  - ...
```

This becomes the contract for implementation agents.

---

# 467. `tdd`

Recommended:

```text
CORE CAPABILITY
```

Trigger strongly when:

```text
bug reproducible cheaply
pure logic
library behavior
regression
API contract
```

Do not force TDD where a faithful local test is artificial or expensive.

---

# 468. `verify`

uKit should centralize verification.

Concept:

```text
verify
↓
resolve project verification method
↓
run real behavior check
↓
collect evidence
```

If project lacks real verification:

```text
bootstrap verification capability
```

---

# 469. `review`

Instead of many overlapping public skills:

```text
no-comments
minimal-diff
code-health
unslop-code
test-review
```

create one core:

```text
review
```

with internal dimensions:

```text
review.correctness
review.scope
review.tests
review.comments
review.minimality
review.architecture
review.security
```

---

# 470. `recall-context`

Inspired by:

```text
pstack /recall
```

Purpose:

```text
reconstruct recent verified working context
```

Inputs:

```text
run history
decision ledger
project memory
git state
conversation/session summary
```

Output compact, not transcript dump.

---

# 471. Skill Priority Recommendation

## Tier S — Core

```text
understand-code
blast-radius
architect
tdd
verify
review
recall-context
```

## Tier A — Important Conditional

```text
trace-rationale
arena
swarm
interrogate
reflect
bootstrap-verification
maintain-verification
```

## Tier B — Domain / Utility

```text
typescript-best-practices
technical-writing
browser-verification
runtime-profiling
language/framework skills
```

## Internalize, Not Primary Skill

```text
no-comments
show-me-your-work
figure-it-out
automate-me
teach
setup-pstack
unslop subchecks
```

---

# 472. Why `teach` Should Not Be Core

`teach` can be composition:

```text
understand-code
+
trace-rationale
+
explanation formatter
```

No need duplicate traversal logic.

Only use when user asks:

```text
teach me
explain this subsystem
onboard me
```

---

# 473. Why `figure-it-out` Should Not Be Core Skill

Its concept belongs to:

```text
Dynamic Playbook Builder
```

Do not duplicate the same logic under skill system.

---

# 474. Why `show-me-your-work` Should Become Infrastructure

Concept:

```text
decision/evidence trail
```

belongs in:

```text
Evidence Ledger
Decision Ledger
```

Logging should happen automatically for relevant long-running workflows.

A manual command can still display the log.

---

# 475. Why `automate-me` Should Become Learning Engine

pstack concept:

```text
mine working habits
→ personalized mode
```

uKit already has better abstraction:

```text
Experience Analyzer
→ Scope Classifier
→ User Candidate
→ User Overlay
```

Do not create one monolithic personal-mode skill.

---

# 476. Why `no-comments` Should Be Review Block

It is one dimension of code review.

Do not expose dozens of tiny cleanup skills.

---

# 477. Domain Skill Auto-detection

Project fingerprints:

```text
package.json
pyproject.toml
go.mod
Cargo.toml
file extensions
framework dependencies
```

can activate:

```text
typescript
react
python
go
rust
postgres
vscode-extension
```

Only when relevant.

---

# 478. No Combinatorial Skill Explosion

Never create:

```text
typescript-bug-fix
typescript-feature
typescript-refactor
react-bug-fix
react-feature
...
```

Instead:

```text
Bug Fix Playbook
+
TypeScript Skill
+
React Skill
```

---

# 479. Design Before Implementation — New uKit Design Flow

This is a major recommendation.

End user should not need to know:

```text
architect
arena
swarm
interrogate
```

uKit should detect when a task is design-sensitive.

Flow:

```text
Prompt
↓
Design Signal Detector
↓
Understand Existing System
↓
Challenge Assumptions
↓
Generate Candidate Designs
↓
Compare / Stress-test
↓
Select Design
↓
Freeze Design Contract
↓
Implementation
```

---

# 480. Can One Model Challenge Itself?

Yes, with limitations.

Even if only one strong model exists, uKit can create independent attempts:

```text
same model
same problem
different isolated contexts
```

Key requirement:

> Candidate B should not see Candidate A before generating its own answer.

This creates procedural independence.

---

# 481. Single-Model Arena

Example:

```text
smart agent A
→ candidate architecture A

smart agent B
→ candidate architecture B

smart agent C
→ candidate architecture C

smart judge
→ compare A/B/C
→ synthesize final
```

All four calls may use exactly the same underlying model.

The diversity comes from:

```text
independent sampling
different search paths
different intermediate reasoning/context
```

not necessarily different vendors.

---

# 482. Avoid Fake Persona Diversity

Do not rely on:

```text
"You are an optimist"
"You are a pessimist"
"You are architect X"
```

as primary diversity mechanism.

Better:

```text
same objective
same constraints
independent attempts
```

Then compare concrete outputs.

This is closer to pstack's interrogate philosophy of independent reviewers.

---

# 483. Multi-Pass Single-Model Challenge

If parallel subagents unavailable:

```text
Pass 1:
generate design

Pass 2:
generate strongest alternative WITHOUT defending pass 1

Pass 3:
attack both

Pass 4:
synthesize
```

Still useful.

---

# 484. Blind Candidate Generation

Implementation detail:

```text
candidate A context:
problem + constraints

candidate B context:
problem + constraints

candidate C context:
problem + constraints
```

Do not include other candidate outputs.

Only judge receives all candidates.

---

# 485. Candidate Diversity Instructions

To encourage real exploration without fake personas:

Each candidate can be required to:

```text
derive ownership independently
choose data model independently
identify key invariant
state trade-offs
state what it optimizes
```

Do not say:

```text
candidate 2 must be opposite of candidate 1
```

That creates artificial bad designs.

---

# 486. Arena With 4-Core Models

Economy pattern:

```text
code candidate A
code candidate B
smart judge
```

Higher rigor:

```text
smart candidate A
smart candidate B
smart candidate C
smart judge
```

Cheap exploration:

```text
lite scouts
↓
code candidates
↓
smart judge
```

Still only:

```text
lite/code/smart/vision
```

---

# 487. When to Use Arena Automatically

Signals:

```text
new architecture
new subsystem
new public API
new data model
multiple viable approaches
high cost of wrong shape
large refactor
migration strategy
```

Do not use for obvious local edits.

---

# 488. Design Signal Detector

Prompt and code context signals:

```text
"design"
"architecture"
"best way"
"restructure"
"rewrite"
"new subsystem"
"migration"
"how should we"
"framework"
"pattern"
"scalable"
"future-proof"
```

Plus structural signals:

```text
touches many modules
new interface
new state model
new persistence layer
cross-engine change
```

---

# 489. Design Rigor Levels

Design Router can choose:

```text
D0 — No design phase
D1 — Quick architect
D2 — Architect + challenge
D3 — Arena + judge
D4 — Arena + interrogate + verification plan
```

Still no new model tiers.

---

# 490. D0 — No Design

For:

```text
trivial fix
obvious rename
small local change
```

Flow:

```text
understand enough
→ implement
```

---

# 491. D1 — Quick Architect

For moderate feature:

```text
understand
→ architect one design
→ implementation
```

No arena.

---

# 492. D2 — Architect + Challenge

Flow:

```text
understand
→ draft design
→ independent challenge pass
→ revise
→ implement
```

Good default when model budget limited.

---

# 493. D3 — Arena + Judge

Flow:

```text
understand
→ 2–3 independent candidates
→ judge
→ synthesize
→ implement
```

Use for architecture-sensitive tasks.

---

# 494. D4 — Contested High-Risk Design

Flow:

```text
understand
→ interrogate assumptions
→ arena candidates
→ independent adversarial review
→ smart judge
→ design contract
→ implementation
→ final smart review
```

Use sparingly.

---

# 495. `interrogate` Should Have Two Meanings Separated

pstack's skill is adversarial review.

uKit should avoid conflating:

```text
challenge problem assumptions
```

with:

```text
multi-agent adversarial review
```

Proposed internal names:

```text
challenge-assumptions
adversarial-review
```

Human alias `/interrogate` may trigger both depending context.

---

# 496. Challenge Assumptions Block

Before architecture:

```text
What problem are we solving?
What is actually required?
What constraints are real?
What assumptions are inherited?
What can be removed?
What does success mean?
```

This can be one internal building block.

---

# 497. Adversarial Review Skill

After candidate design or code exists:

```text
independent reviewers
↓
same rubric
↓
find blind spots
↓
synthesized findings
```

This is closer to pstack `/interrogate`.

---

# 498. `swarm` vs `arena` Automation

Router distinction:

```text
Need independent alternative solutions?
→ arena

Need broad parallel coverage of different areas?
→ swarm
```

Examples:

```text
"Design plugin architecture"
→ arena

"Find all affected modules"
→ swarm

"Investigate intermittent auth bug"
→ swarm

"Choose between event-driven and state-machine design"
→ arena
```

---

# 499. Mixed Arena + Swarm

Large architecture task:

```text
Swarm:
collect facts from independent subsystems

↓ facts

Arena:
generate competing whole designs

↓ candidates

Judge:
synthesize
```

Very strong pattern.

---

# 500. Fully Automated Design Flow

Recommended:

```text
USER PROMPT
    ↓
TASK ROUTER
    ↓
DESIGN SIGNAL DETECTOR
    ↓
UNDERSTAND-CODE
    ↓
FACT GATHERING
    │
    ├─ small scope → main agent
    └─ broad scope → SWARM
    ↓
CHALLENGE ASSUMPTIONS
    ↓
DESIGN RIGOR SELECTOR
    │
    ├─ D1 → ARCHITECT
    ├─ D2 → ARCHITECT + CHALLENGE
    ├─ D3 → ARENA
    └─ D4 → ARENA + ADVERSARIAL REVIEW
    ↓
SMART/CODE JUDGE
    ↓
DESIGN CONTRACT
    ↓
IMPLEMENTATION PLAYBOOK
    ↓
VERIFY
    ↓
REVIEW
```

User never needs to call the individual skills.

---

# 501. Design Flow Should Be Playbook-Aware

Feature Playbook can contain:

```text
designRequired?
```

If yes:

```text
invoke Design Flow
```

Bug Fix normally skips it unless root cause implies architectural change.

Refactor may use D1–D3.

Migration likely D2–D4.

---

# 502. Prompt Trend Detection

The user's wording can trigger design mode.

Examples:

```text
"làm sao thiết kế"
"kiến trúc"
"nên tổ chức"
"framework nào"
"rewrite"
"refactor lớn"
"migrate"
"support future"
"scalable"
```

But do not rely only on keywords.

Also inspect:

```text
task scope
changed modules
risk
novelty
```

---

# 503. Novelty Detector

A task is more design-sensitive when:

```text
no existing pattern in repo
new ownership boundary
new state model
new external interface
new persistence mechanism
new execution engine
```

This can raise design rigor.

---

# 504. Existing Pattern Detector

If repo already has a strong precedent:

```text
find analogous implementation
```

then design phase can be lighter.

Flow:

```text
find precedent
↓
adapt established pattern
```

No need arena every time.

---

# 505. Design Confidence

Design phase should produce confidence:

```text
HIGH
MEDIUM
LOW
```

Low confidence can trigger:

```text
more research
arena
interrogate
prototype
```

---

# 506. Design Contract Freeze

After selection:

```text
Design Contract
```

becomes implementation input.

Do not let each code worker redesign independently.

Contract includes:

```text
ownership
interfaces
data shape
invariants
boundaries
accepted tradeoffs
verification requirements
```

---

# 507. Design Amendment

Implementation may reveal flaw.

Do not force bad design.

Flow:

```text
implementation contradiction
↓
pause
↓
design amendment
↓
judge
↓
update contract
↓
continue
```

Record reason.

---

# 508. Avoid Design Theater

Do not invoke arena merely to look sophisticated.

Anti-pattern:

```text
three candidates that are effectively identical
```

Router should only escalate when alternative shape is plausible.

---

# 509. Cost-Aware Design Flow

With limited models/budget:

Default:

```text
code architect
+
code challenge
```

Escalate:

```text
smart judge
```

Only if needed.

Example:

```text
D2:
code draft
code independent challenge
code revise

D3:
code candidates A/B
smart judge
```

This is practical for uKit.

---

# 510. Same-Model Sequential Independence

If only one request at a time is possible:

```text
Run A
save result

clear candidate-specific context

Run B
same base brief only

Run C
judge sees A+B
```

This approximates independent agents.

---

# 511. Same-Model Parallel Independence

If subagents supported:

```text
spawn 2–3 subagents
same tier
same base brief
isolated context
```

Better latency.

---

# 512. Candidate Count

Recommended:

```text
normal arena:
2 candidates

important architecture:
3 candidates

rare/high-stakes:
4 max
```

More candidates often create diminishing returns and high synthesis cost.

---

# 513. Judge Is Not Majority Vote

Judge should evaluate:

```text
requirements coverage
simplicity
interface quality
migration risk
testability
blast radius
maintainability
```

It may synthesize a design not identical to any candidate.

---

# 514. Grafting Best Ideas

Inspired by pstack arena:

```text
pick strongest base
+
graft useful ideas from others
```

But only if concepts are compatible.

Do not create Frankenstein architecture.

---

# 515. Design Rubric

A generic uKit rubric:

```text
Correctness
Simplicity
Ownership clarity
Data model quality
Interface depth
Blast radius
Compatibility
Testability
Migration safety
Operational observability
Future extensibility
```

Not all dimensions equally weighted for every task.

---

# 516. Smart Judge Trigger

Use smart judge when:

```text
candidate disagreement is meaningful
high risk
cross-module architecture
migration
public API
security
concurrency
```

For small design:

```text
code judge
```

---

# 517. Interrogate Can Reuse Same Model

Yes.

Independent reviewers:

```text
smart reviewer A
smart reviewer B
smart reviewer C
```

can all be same underlying smart model.

Independence is contextual, not vendor-dependent.

---

# 518. Reviewer Independence Rule

Reviewer A should not see B's findings before submitting.

Then synthesis receives all reports.

This reduces anchoring.

---

# 519. Interrogate Output Contract

```yaml
reviewers:
  - findings:
      - ...

consensus:
  - ...

disagreements:
  - ...

criticalBlindSpots:
  - ...

verdict:
  status: pass | revise | reject
```

It should not auto-edit.

---

# 520. Automatic Skill Chaining

Skills should be able to request another capability.

Example:

```text
understand-code
↓
historical mystery found
↓
trace-rationale

architect
↓
design uncertainty high
↓
arena

review
↓
risk high
↓
interrogate

verify
↓
verification missing
↓
bootstrap-verification
```

This is far better than asking user.

---

# 521. Skill Router Should Prefer Existing Evidence

If `understand-code` artifact already exists and is fresh:

```text
reuse
```

Do not rerun.

Likewise:

```text
blast-radius
design contract
verification result
```

---

# 522. Skill Artifact Cache

Each skill may output artifact with:

```text
task scope
source revision
timestamp
inputs hash
```

Reuse while valid.

---

# 523. Skill Freshness

Invalidate when:

```text
relevant source changed
branch changed
requirements changed
project config changed
```

---

# 524. Skill Scope and Four-Core Models

Suggested defaults:

```text
understand-code      → code
trace-rationale      → lite/code
blast-radius         → code → smart escalation
architect            → code/smart
arena candidates     → code
arena judge          → smart
swarm scouts         → lite/code
interrogate          → code/smart
tdd                   → code
verify                → code/vision
review                → code → smart escalation
recall-context        → lite/code
reflect               → code/smart
```

No new tier.

---

# 525. Core Skill Auto-Invocation Matrix

Example:

| Task | Understand | Rationale | Blast Radius | Architect | TDD | Verify | Review |
|---|---|---|---|---|---|---|---|
| Small bug | light | optional | light | no | yes if cheap | yes | yes |
| Complex bug | yes | maybe | yes | maybe | yes | yes | yes |
| Small feature | yes | no | light | light | optional | yes | yes |
| Large feature | yes | maybe | yes | yes | yes/optional | yes | yes |
| Refactor | yes | maybe | yes | yes if structural | characterization | yes | yes |
| Migration | yes | yes | strong | strong | yes | strong | smart |
| UI visual | yes | no | medium | maybe | optional | vision | yes |

This matrix is guidance, not static hardcode.

---

# 526. Skill Routing Is a Policy Engine

Do not encode skill invocation entirely as if/else scattered across code.

Create:

```text
Skill Policy
```

that consumes:

```text
task intent
risk
complexity
novelty
evidence state
playbook phase
project capabilities
```

and outputs:

```text
required skills
recommended skills
suppressed skills
```

---

# 527. Skill Suppression

Router needs ability to say:

```text
do NOT use arena
```

because unnecessary skill calls are also failure.

Examples:

```text
small obvious fix
→ suppress architect/arena/swarm

documentation typo
→ suppress blast-radius/tdd
```

---

# 528. Skill Precedence

Possible categories:

```text
REQUIRED
RECOMMENDED
OPTIONAL
SUPPRESSED
```

Playbook can mark.

Example:

```yaml
bug-fix:
  reproduce:
    skills:
      required:
        - verify

      optional:
        - trace-rationale

      suppressed:
        - arena
```

---

# 529. Manual User Override Still Supported

User can explicitly say:

```text
"arena this"
"don't overthink"
"do a deep architecture review"
```

Manual request should influence router.

But default UX remains automatic.

---

# 530. Aliases for Human Convenience

Can support:

```text
/how
/why
/architect
/arena
/swarm
/interrogate
```

as aliases.

Internally:

```text
/how → understand-code
/why → trace-rationale
```

No architecture dependency on command names.

---

# 531. Skill Discovery UX

Possible:

```bash
ukit skills
```

shows concise catalog.

But end user doesn't need catalog memorization.

---

# 532. `ukit explain skills`

Future:

```text
Selected:
understand-code
blast-radius
architect
verify
review

Skipped:
arena — existing repo precedent found
interrogate — risk below threshold
```

Excellent for debugging router.

---

# 533. Skill Metrics

Track:

```text
invocation rate
success contribution
cost
latency
user correction after use
redundant invocation
```

Skill that rarely helps may be demoted/internalized.

---

# 534. Skill Self-Improvement

After task:

```text
Experience Analyzer
↓
Which skill helped?
Which was unnecessary?
Which instruction was missing?
```

Produce candidate change.

Do not edit stable skill directly.

---

# 535. Skill Merge Detection

If two skills repeatedly activate together and share most procedure:

```text
candidate merge
```

If one skill grows multiple distinct triggers/procedures:

```text
candidate split
```

This is how uKit avoids long-term skill entropy.

---

# 536. Skill Duplication Similarity Check

When adding skill:

```text
semantic compare descriptions
trigger overlap
output overlap
procedure overlap
```

If overlap high:

```text
suggest extend existing skill
```

---

# 537. Recommended Folder Model

Built-in:

```text
core/skills/
```

User:

```text
~/.ukit/skills/
```

Project:

```text
<project>/.ukit/skills/
```

But Scope Engine resolves all of them.

---

# 538. Recommended Skill Registry Fields

```yaml
id:
version:
scope:
category:
priority:
description:

trigger:
signals:
excludes:

inputs:
outputs:

requires:
optionalCapabilities:

model:
preferredTier:
escalateTier:

dependencies:
composes:

cost:
expectedLatency:

maturity:
sources:
```

---

# 539. Skill Source Provenance

Ported/inspired skill:

```yaml
sources:
  - type: research
    url: https://github.com/cursor/plugins/blob/main/pstack/skills/architect/SKILL.md
```

This helps future maintainers revisit source.

---

# 540. Skill Maturity

```text
experimental
candidate
stable
deprecated
```

Same discipline as Playbook.

---

# 541. Skill Eval

Benchmark skill independently.

Example `blast-radius`:

```text
10 risky change scenarios
```

Measure:

```text
missed impacts
false alarms
tool cost
verification quality
```

---

# 542. Skill Context Pollution Test

A skill should also be measured for:

```text
does merely loading it make agent worse?
```

Some verbose skills may improve only when retrieved on demand.

---

# 543. Minimal Core Philosophy

uKit should prefer:

```text
small high-quality core
+
large on-demand registry
```

not:

```text
large always-on handbook
```

---

# 544. Recommended Design Automation Default

Given uKit has limited core models, recommended automatic design policy:

```text
Normal feature:
code architect
→ code implement
→ code review

Non-trivial architecture:
code candidate A
code candidate B
→ smart judge
→ code implement
→ smart review if high risk

Broad investigation:
lite/code swarm
→ code synthesis
→ smart only on unresolved conflict

Visual design:
vision facts
→ code/smart architecture
→ code implementation
→ vision verification
```

This is practical and cost-aware.

---

# 545. Recommended "Design Trend" Auto-flow

When prompt suggests design:

```text
Router detects design intent
↓
understand-code
↓
search existing precedent
↓
if strong precedent:
    adapt precedent
else:
    challenge assumptions
    generate alternatives
↓
if low/medium risk:
    architect
↓
if multiple plausible shapes:
    arena
↓
if contested/high risk:
    interrogate
↓
judge
↓
freeze design contract
↓
implementation
```

End user only supplies goal.

---

# 546. Final Design Automation Thesis

The user should not have to know:

```text
architect
arena
swarm
interrogate
```

These are internal engineering capabilities.

The user says:

```text
"Thiết kế feature X"
```

uKit decides:

```text
how much design rigor?
how much parallel exploration?
whether alternatives are needed?
whether adversarial review is justified?
which of four core model roles to use?
```

This is the correct abstraction boundary.

---

# 547. Final Skill System Thesis

```text
Large Skill Registry
+
Small Active Skill Set
+
Automatic Skill Router
+
Playbook-driven invocation
+
4-core model routing
+
Skill eval/self-improvement
=
Power without skill chaos
```

---

# 548. Decisions Recommended for uKit

```text
ADOPT:
automatic skill routing

ADOPT:
small Core Skill Pack

ADOPT:
skill metadata index

ADOPT:
understand-code

ADOPT:
trace-rationale

ADOPT:
blast-radius

ADOPT:
architect

ADOPT:
tdd

ADOPT:
verify

ADOPT:
review

ADOPT:
recall-context

ADOPT:
arena/swarm/interrogate as conditional workflows

ADOPT:
same-model independent candidates

ADOPT:
design rigor levels D0–D4

ADOPT:
Design Flow automatic trigger

ADAPT:
pstack skill names as optional aliases

INTERNALIZE:
no-comments
show-me-your-work
figure-it-out
automate-me
teach

DO NOT:
copy every pstack skill into always-on context
```



---

# PART VI — Full pstack Intake Catalog Before Reduction

> Mục tiêu của PART VI:
>
> **Đưa hết các concept đáng chú ý của pstack vào master trước khi tối ưu hoặc cắt giảm.**
>
> Ở giai đoạn hiện tại:
>
> ```text
> Capture first
> ↓
> Normalize
> ↓
> Map into uKit
> ↓
> Mark overlap/dependency
> ↓
> Implement selectively later
> ```
>
> Không cố quyết định ngay "cái nào bỏ".
>
> Sau khi catalog đầy đủ, bước tiếp theo mới là:
>
> ```text
> Bottleneck Analysis
> Architecture Conflict Analysis
> Token/Context Cost Analysis
> Implementation Complexity Analysis
> Duplication Analysis
> Value vs Cost
> ```
>
> Đây là intentional strategy:
>
> > Better to temporarily over-capture useful engineering concepts than prematurely discard something that later turns out to be a key missing capability.

---

# 549. Canonical pstack Research Sources

Main repository:

```text
https://github.com/cursor/plugins/tree/main/pstack
```

README:

```text
https://github.com/cursor/plugins/blob/main/pstack/README.md
```

Main mode:

```text
https://github.com/cursor/plugins/blob/main/pstack/skills/poteto-mode/SKILL.md
```

Guide:

```text
https://github.com/cursor/plugins/tree/main/pstack/docs/guide
```

Guide index:

```text
https://github.com/cursor/plugins/blob/main/pstack/docs/guide/README.md
```

Primary research rule:

> AI implementing a pstack-inspired capability should read the current upstream source first, then implement the generalized uKit concept rather than blindly copying Cursor-specific syntax.

---

# 550. Current Upstream Shape

At the time of this research, pstack exposes several major layers:

```text
23 playbooks
many explicit skills
23 principles
subagents
model-role configuration
verification skill generation
verification maintenance
long-running/overnight workflows
shipping workflows
worktree isolation
personalization
skill reflection/evaluation
automation pack
```

The important insight:

```text
pstack != a bag of slash commands
```

It is closer to:

```text
Routing Layer
+
Engineering Workflow Library
+
Principle Library
+
Skill Library
+
Subagent Patterns
+
Verification System
+
Learning Loop
+
Automation Runtime
```

uKit should learn at this architectural level.

---

# 551. Full 23-Playbook Intake

The current pstack README lists these twenty-three playbooks.

uKit should capture each concept even if implementation is postponed.

---

## PB-U01 — Investigation

Purpose:

```text
read-only investigation
how something works
why something exists
are assumptions true?
```

Potential uKit mapping:

```text
Investigation Playbook
+
understand-code
+
trace-rationale
+
evidence classification
```

Status:

```text
ADOPT
```

---

## PB-U02 — Bug Fix

Purpose:

```text
reproduce
root cause
minimal fix
runtime evidence
```

uKit mapping:

```text
Bug Fix Playbook
```

Status:

```text
ADOPT CORE
```

---

## PB-U03 — Performance

Purpose:

```text
measured slowness
trace cause
baseline
improve
compare
```

uKit mapping:

```text
Performance Investigation / Optimization
```

Status:

```text
ADOPT
```

---

## PB-U04 — Hillclimb

Purpose:

```text
sustained scientific optimization
one metric
one target
hypothesis loop
before/after
accept or reject each change
```

uKit mapping:

```text
Optimization Loop
```

Important distinction:

```text
Performance Fix
!=
Hillclimb
```

Performance may solve one measured issue.

Hillclimb repeatedly improves a metric.

Status:

```text
ADOPT LATER
```

---

## PB-U05 — Runtime Forensics

Purpose:

```text
live symptom
memory leak
idle CPU
glitch
hang
unexpected runtime state
```

Input:

```text
live instrumentation
```

uKit mapping:

```text
Runtime Forensics Playbook
```

Status:

```text
ADOPT
```

---

## PB-U06 — Trace Forensics

Purpose:

```text
analyze captured artifact
cpuprofile
trace
spindump
heap snapshot
```

Distinction:

```text
runtime forensics = live
trace forensics = captured artifact
```

uKit mapping:

```text
Artifact Forensics
```

Status:

```text
ADAPT
```

---

## PB-U07 — Feature

Purpose:

```text
new or changed behavior
built from explicit data shape
```

uKit mapping:

```text
Feature Playbook
```

Status:

```text
ADOPT CORE
```

---

## PB-U08 — Refactoring

Purpose:

```text
behavior-preserving structural change
```

Strong requirement:

```text
pin behavior first
```

uKit mapping:

```text
Refactor Playbook
```

Status:

```text
ADOPT CORE
```

---

## PB-U09 — Prototype

Purpose:

```text
cheap disposable experiment
settle design fork empirically
```

Key idea:

> Prototype is a decision tool, not necessarily production code.

uKit mapping:

```text
Prototype / Spike Playbook
```

Status:

```text
ADOPT
```

---

## PB-U10 — Visual Parity

Purpose:

```text
pixel/visual equivalence
between implementations/reference and result
```

uKit mapping:

```text
Visual Verification Playbook
```

Four-core mapping:

```text
vision → inspect
code → modify
vision → compare
```

Status:

```text
ADOPT
```

---

## PB-U11 — Authoring a Skill

Purpose:

```text
create or modify a reusable skill
validate structure
review
ship
```

uKit mapping:

```text
Skill Authoring Workflow
```

Important:

Should use uKit's own skill standard, not Cursor's file format blindly.

Status:

```text
ADOPT
```

---

## PB-U12 — Eval

Purpose:

```text
measure effect of skill/prompt change
blinded evaluation
```

uKit mapping:

```text
Behavior Eval Playbook
```

Useful for:

```text
skills
playbooks
routing
principles
prompts
```

Status:

```text
ADOPT — HIGH VALUE
```

---

## PB-U13 — Babysit

Purpose:

```text
drive PR/stack toward merge-ready
CI
review comments
conflicts
```

uKit mapping:

```text
PR Readiness Workflow
```

Potential dependency:

```text
GitHub/Git provider connector
CI visibility
```

Status:

```text
LATER
```

---

## PB-U14 — Shipping

Purpose:

```text
independently verify green stack
land verified contiguous changes
```

Difference from babysit:

```text
Babysit = make merge-ready
Shipping = independently verify + land
```

uKit mapping:

```text
Shipping Gate
```

Status:

```text
LATER
```

---

## PB-U15 — Autonomous Run

Purpose:

```text
long task
keep going
finish condition
verification loop
escape hatch
```

uKit mapping:

```text
Autonomous Runner
```

Status:

```text
ADOPT
```

---

## PB-U16 — Orchestrate

Purpose:

```text
multi-day
many PRs
many subagents
one coordinator
```

uKit mapping:

```text
Program Orchestrator
```

Difference:

```text
Autonomous Run
=
one long bounded goal

Orchestrate
=
standing multi-workstream program
```

Status:

```text
LATER / EXPERIMENT
```

---

## PB-U17 — Autopilot Full

Purpose:

```text
independent PRs
one owner per PR
verify merge-ready head
land independently
```

uKit mapping:

```text
Parallel PR Program
```

Status:

```text
LATER
```

---

## PB-U18 — Autopilot Stack

Purpose:

```text
one linear base-branch stack
build + verify
operator reviews/lands
```

uKit mapping:

```text
Linear Stack Automation
```

Status:

```text
LATER
```

---

## PB-U19 — Session Pickup

Purpose:

```text
resume prior in-flight work
```

uKit mapping:

```text
Session Resume Playbook
```

Status:

```text
ADOPT CORE
```

Already aligns with:

```text
PlaybookRun state
Evidence Ledger
Decision Ledger
Scope Engine
```

---

## PB-U20 — Pause Safely

Purpose:

```text
suspend work
leave resumable state
```

uKit mapping:

```text
Safe Pause / Handoff
```

Status:

```text
ADOPT CORE
```

---

## PB-U21 — Multi-Phase Plan

Purpose:

```text
task spans phases
or stacked PRs
```

uKit mapping:

```text
Multi-Phase Execution Plan
```

This should integrate with Playbook Engine, not become a completely separate planner system.

Status:

```text
ADAPT
```

---

## PB-U22 — Worktree Cleanup

Purpose:

```text
safe reclamation of stale/merged worktrees
related local resources
```

Important idea:

```text
cleanup must be safety-gated
```

uKit mapping:

```text
Workspace Hygiene Workflow
```

Status:

```text
LATER
```

---

## PB-U23 — Opening a PR

Purpose:

```text
small ordered commits
conventional title
briefing-style body
ready PR
```

uKit mapping:

```text
PR Packaging Workflow
```

Status:

```text
LATER
```

---

# 552. Playbook Coverage Map

The 23 upstream playbooks cover roughly these engineering domains:

```text
Understanding
- Investigation

Implementation
- Bug Fix
- Feature
- Refactoring
- Prototype

Performance
- Perf
- Hillclimb
- Runtime Forensics
- Trace Forensics

Visual
- Visual Parity

Meta Engineering
- Authoring a Skill
- Eval

Shipping
- Babysit
- Shipping
- Opening a PR

Autonomy / Program Management
- Autonomous Run
- Orchestrate
- Autopilot Full
- Autopilot Stack
- Multi-Phase Plan

Continuity
- Session Pickup
- Pause Safely

Workspace
- Worktree Cleanup
```

This taxonomy is useful even if uKit names differ.

---

# 553. Full Explicit Skill Intake

The current pstack README exposes these direct skills/capabilities.

uKit should record every concept before deciding whether it becomes:

```text
public skill
internal skill
building block
playbook behavior
subsystem
```

---

## SK-U01 — poteto-mode

Concept:

```text
single rigorous entry point
automatic playbook routing
sticky mode
automatic skill invocation
```

uKit mapping:

```text
Task Router + Engineering Mode
```

Do not copy name.

Status:

```text
INTERNALIZE INTO CORE
```

---

## SK-U02 — how

Concept:

```text
understand current subsystem behavior
```

uKit mapping:

```text
understand-code
```

Status:

```text
ADOPT CORE
```

Source:

```text
https://github.com/cursor/plugins/blob/main/pstack/skills/how/SKILL.md
```

---

## SK-U03 — why

Concept:

```text
design archaeology
motivation
history
evidence from external systems
```

uKit mapping:

```text
trace-rationale
```

Status:

```text
ADOPT
```

Source:

```text
https://github.com/cursor/plugins/blob/main/pstack/skills/why/SKILL.md
```

---

## SK-U04 — recall

Concept:

```text
rebuild current-state context
from recent history + shared record
```

uKit mapping:

```text
recall-context
```

Status:

```text
ADOPT CORE
```

---

## SK-U05 — blast-radius

Concept:

```text
prove what else a small-looking change may break
```

uKit mapping:

```text
blast-radius
```

Status:

```text
ADOPT CORE
```

---

## SK-U06 — architect

Concept:

```text
settle types
usage
module boundaries
shape
before implementation
```

uKit mapping:

```text
architect
```

Status:

```text
ADOPT CORE
```

---

## SK-U07 — arena

Concept:

```text
N attempts
same task
pick base
graft best compatible parts
verify synthesis
```

uKit mapping:

```text
Competing Solution Evaluation
```

Status:

```text
ADOPT CONDITIONAL
```

---

## SK-U08 — swarm

Concept:

```text
parallel workers
different slices or races
aggregate report
```

uKit mapping:

```text
Parallel Workstream Orchestrator
```

Status:

```text
ADOPT CONDITIONAL
```

---

## SK-U09 — interrogate

Concept:

```text
adversarial independent review
same intent/rubric
synthesize verdict
do not auto-apply
```

uKit mapping:

```text
Adversarial Review
```

Status:

```text
ADOPT CONDITIONAL
```

---

## SK-U10 — automate-me

Concept:

```text
mine actual user workflow
build personalized mode
```

uKit mapping:

```text
Experience Analyzer
+
User Overlay Learning
```

Status:

```text
INTERNALIZE
```

---

## SK-U11 — make-bot-ui

Concept:

```text
UI/dashboard that triggers bot/webhook workflow
```

This is specialized.

uKit mapping:

```text
Automation UI Generator
```

Status:

```text
LATER / OPTIONAL
```

Do not include in core coding skill set.

---

## SK-U12 — setup-pstack

Concept:

```text
model-role configuration
detect available models
override mapping
```

uKit mapping:

```text
Model Role Router configuration
+
doctor/setup
```

Status:

```text
INTERNALIZE
```

---

## SK-U13 — reflect

Concept:

```text
capture lessons after long task
multiple independent reviewers
synthesize Accepted / Rejected / Backlog
approval before editing skills
```

uKit mapping:

```text
Post-Task Reflection
+
Experience Analyzer
+
Candidate Promotion
```

Status:

```text
ADOPT — HIGH VALUE
```

Important lesson:

> One weird session is evidence, not a permanent rule.

---

## SK-U14 — teach

Concept:

```text
how + why
woven into a progressive explanation
```

uKit mapping:

```text
Explain/Teach Presentation Mode
```

Status:

```text
COMPOSE
```

Do not duplicate traversal logic.

---

## SK-U15 — tdd

Concept:

```text
cheap local test path
failing test first
then fix
```

uKit mapping:

```text
TDD Skill
```

Status:

```text
ADOPT CORE
```

---

## SK-U16 — no-comments

Concept:

```text
review comments
remove unnecessary comments
encode real constraints structurally when possible
```

uKit mapping:

```text
review.comments
```

Status:

```text
INTERNAL BUILDING BLOCK
```

---

## SK-U17 — typescript-best-practices

Concept:

```text
language-specific grounding of type-system principles
```

uKit mapping:

```text
TypeScript Domain Skill
```

Status:

```text
ADOPT AS DOMAIN PACK
```

Key lesson:

> Domain skills should ground general principles in concrete syntax rather than duplicate workflow.

---

## SK-U18 — figure-it-out

Concept:

```text
no known playbook fits
design rigorous auditable workflow
```

uKit mapping:

```text
Dynamic Playbook Builder
```

Status:

```text
INTERNALIZE INTO PLAYBOOK ENGINE
```

---

## SK-U19 — show-me-your-work

Concept:

```text
reviewable decision trail
```

uKit mapping:

```text
Decision Ledger
Evidence Ledger
```

Status:

```text
INTERNALIZE INTO INFRASTRUCTURE
```

---

## SK-U20 — create-verification-skill

Concept:

```text
project has no real app verification path
generate project-local reusable verification capability
feature map
prove generated verifier once
```

uKit mapping:

```text
Verification Bootstrapper
```

Status:

```text
ADOPT — VERY HIGH VALUE
```

---

## SK-U21 — maintain-verification-skill

Concept:

```text
verification maps drift
source audit
live pass
repair verification docs/harness only
```

uKit mapping:

```text
Verification Drift Maintenance
```

Status:

```text
ADOPT
```

Important:

```text
Verification itself requires maintenance.
```

---

## SK-U22 — unslop

Upstream focus:

```text
remove AI writing tells
```

uKit mapping:

```text
Writing Quality Filter
```

Status:

```text
OPTIONAL / INTERNAL
```

For coding, separate concept:

```text
Code Minimality Review
```

Do not conflate prose cleanup with code cleanup.

---

## SK-U23 — bro

Concept:

```text
restates last message in plain human language
```

uKit mapping:

```text
Plain Language Formatter
```

Status:

```text
OPTIONAL
```

---

## SK-U24 — technical-writing

Concept:

```text
structured technical writing standard
docs
RFCs
readmes
PR descriptions
commit messages
```

uKit mapping:

```text
Technical Writing Skill
```

Status:

```text
ADOPT
```

Potential uses:

```text
spec
plan
architecture doc
skill doc
playbook doc
PR body
commit
handoff
```

---

# 554. Explicit Skill Source Root

Canonical root:

```text
https://github.com/cursor/plugins/tree/main/pstack/skills
```

When AI needs to port a specific concept, construct/read:

```text
https://github.com/cursor/plugins/blob/main/pstack/skills/<skill-name>/SKILL.md
```

Examples:

```text
architect
arena
swarm
interrogate
why
tdd
reflect
technical-writing
create-verification-skill
maintain-verification-skill
```

Do not rely only on this master summary for final implementation.

Read upstream source at implementation time.

---

# 555. Two Important pstack Subagents

pstack explicitly exposes specialized subagents.

---

## SA-U01 — poteto-agent concept

Purpose:

```text
worker that loads full engineering style/rules before work
```

uKit lesson:

> A subagent should not be spawned as a generic blank worker when the task expects uKit engineering discipline.

uKit mapping:

```text
uKit Worker Bootstrap Contract
```

Every spawned worker should receive:

```text
relevant playbook
active principles
scope
DoD
output contract
```

Status:

```text
ADOPT CONCEPT
```

---

## SA-U02 — Comment Sicko concept

Purpose:

```text
specialized read-only reviewer
one narrow concern
```

uKit lesson:

> Some subagents are better modeled as narrow lenses rather than general coders.

Potential uKit specialized reviewer roles:

```text
comment reviewer
API compatibility reviewer
test reviewer
security reviewer
migration reviewer
```

But all can remain:

```text
Agent Roles
```

using the same four model tiers.

Status:

```text
ADAPT
```

---

# 556. Full 23-Principle Intake

pstack currently lists twenty-three named principles.

uKit should capture all of them before consolidation.

---

## PR-U01 — Laziness Protocol

Concept:

```text
prefer deletion
smallest change that solves problem
```

uKit mapping:

```text
smallest-correct-change
```

Status:

```text
ADOPT CORE
```

---

## PR-U02 — Foundational Thinking

Concept:

```text
data structures first
core types first
shared-state reasoning
scaffold before dependent feature work
```

uKit mapping:

```text
foundational-thinking
```

Status:

```text
ADOPT CORE
```

---

## PR-U03 — Redesign from First Principles

Concept:

```text
new foundational requirement
→ design as if it existed from day one
```

Status:

```text
ADOPT
```

---

## PR-U04 — Attack the Premise

Concept:

```text
repeated fixes fail same gate
→ question shared assumption
```

Status:

```text
ADOPT CORE
```

---

## PR-U05 — Subtract Before You Add

Concept:

```text
remove dead weight first
then build
```

Status:

```text
ADOPT CORE
```

---

## PR-U06 — Minimize Reader Load

Concept:

```text
reduce layers
reduce hidden state
collapse unnecessary wrappers
shrink mutable scope
```

Status:

```text
ADOPT
```

---

## PR-U07 — Outcome-Oriented Execution

Concept:

```text
during rewrite/migration
converge toward target architecture
avoid temporary compatibility clutter without real value
```

Status:

```text
ADOPT
```

---

## PR-U08 — Experience First

Concept:

```text
optimize user experience
not implementation convenience
```

Status:

```text
ADAPT
```

May be less universally applicable to low-level internal tooling.

---

## PR-U09 — Exhaust the Design Space

Concept:

```text
2–3 prototypes
compare before commitment
```

uKit mapping:

```text
Design Rigor D3 / Arena
```

Status:

```text
ADOPT CONDITIONAL
```

---

## PR-U10 — Build the Lever

Concept:

```text
build reusable tool/check/codemod/script
instead of repeated manual work
```

Status:

```text
ADOPT CORE
```

---

## PR-U11 — Model the Domain

Concept:

```text
domain structure
not scattered conditionals
```

Status:

```text
ADOPT CORE
```

---

## PR-U12 — Boundary Discipline

Concept:

```text
validate at external boundaries
trust internal types
keep business logic pure
```

Status:

```text
ADOPT
```

---

## PR-U13 — Type System Discipline

Concept:

```text
illegal states unrepresentable
semantic types
parse at boundaries
exhaust variants
derive from authoritative schema
```

Status:

```text
ADOPT
```

---

## PR-U14 — Make Operations Idempotent

Concept:

```text
partial prior run does not corrupt future run
rerun converges to same end state
```

Very important for autonomous agents.

Status:

```text
ADOPT CORE
```

---

## PR-U15 — Migrate Callers Then Delete Legacy APIs

Concept:

```text
migrate in same wave
remove old API
avoid permanent compatibility layers
```

Status:

```text
ADAPT
```

Must respect real backwards-compatibility commitments.

---

## PR-U16 — Separate Before Serializing Shared State

Concept:

```text
eliminate unnecessary sharing first
serialize only if shared writer is true invariant
```

Status:

```text
ADOPT
```

---

## PR-U17 — Prove It Works

Concept:

```text
real artifact verification
not "it compiles"
```

Status:

```text
ADOPT CORE
```

---

## PR-U18 — Fix Root Causes

Concept:

```text
reproduce
ask why
fix cause
not symptom guard
```

Status:

```text
ADOPT CORE
```

---

## PR-U19 — Sequence Verifiable Units

Concept:

```text
small units
each ends in verifiable state
order commits/phases so sequence proves itself
```

Status:

```text
ADOPT CORE
```

---

## PR-U20 — Test Behavior, Not Implementation

Concept:

```text
test through user-visible/consumer contract
assert observable result
avoid tests that merely mirror internals
```

Status:

```text
ADOPT CORE
```

---

## PR-U21 — Guard the Context Window

Concept:

```text
delegate bulk
keep summaries in main thread
not raw payload
```

Strong fit with uKit Context Compiler.

Status:

```text
ADOPT CORE
```

---

## PR-U22 — Never Block on the Human

Concept:

```text
proceed where reversible
only require confirmation for truly irreversible/high-risk action
```

Strong fit with user's desired autonomous workflow.

uKit must still apply safety/permission policy.

Status:

```text
ADOPT WITH POLICY BOUNDARY
```

---

## PR-U23 — Encode Lessons in Structure

Concept:

```text
lint
metadata
runtime check
script
schema
```

instead of more prose whenever possible.

This is extremely important for self-improving uKit.

Status:

```text
ADOPT CORE
```

---

# 557. Principle Grouping Proposed for uKit

Rather than expose 23 always-on full texts, group them.

```text
Core Simplicity
- smallest-correct-change
- subtract-before-add
- minimize-reader-load

Foundations
- foundational-thinking
- redesign-first-principles
- model-domain
- boundary-discipline
- type-system-discipline

Change Discipline
- outcome-oriented
- idempotence
- migrate-and-delete
- separate-shared-state

Verification
- prove-it-works
- fix-root-causes
- sequence-verifiable-units
- test-behavior

Agent Discipline
- guard-context-window
- never-block-human
- encode-lessons-in-structure

Design Exploration
- attack-premise
- exhaust-design-space
- build-the-lever

Product
- experience-first
```

Then Skill Router activates only relevant principles.

---

# 558. Principles Should Be Indexed, Not Fully Loaded

pstack itself uses a compact principle index at mode start and reads leaf details when needed.

uKit should generalize:

```text
Principle Metadata Index
↓
select relevant principles
↓
load details on demand
```

Avoid:

```text
23 full principles in every prompt
```

This aligns with token efficiency.

---

# 559. Verification as a First-Class Subsystem

This deserves explicit capture.

pstack does not treat verification as:

```text
run tests
```

It supports:

```text
project-specific verification skill
feature map
real application drive
evidence preservation
maintenance as app changes
```

uKit should build:

```text
Verification Engine
├── Project Verification Registry
├── Feature Map
├── Verification Bootstrapper
├── Verification Runner
├── Evidence Store
└── Drift Maintenance
```

---

# 560. Verification Skill Bootstrap Concept

When project lacks a reliable proof path:

```text
inspect app
↓
identify launch/drive method
↓
build reusable verifier
↓
map features
↓
run one feature end-to-end
↓
preserve evidence
```

Rule:

> A generated verifier that has never been executed successfully is still a draft.

This should be a uKit invariant.

---

# 561. Verification Feature Map

Potential structure:

```text
verify-app/
├── SKILL.md
└── features/
    ├── README.md
    ├── login.md
    ├── export.md
    ├── settings.md
    └── ...
```

uKit need not copy exact format.

Core idea:

```text
verification coverage is explicit
```

---

# 562. Verification Drift

As code evolves:

```text
feature map
harness
instructions
```

can become wrong.

Therefore:

```text
verification infrastructure itself has maintenance lifecycle
```

This is a critical concept worth adopting.

---

# 563. Real Artifact Verification

Examples:

Web:

```text
browser interaction
screenshot
stored value
network behavior
```

CLI:

```text
invoke command
inspect stdout/stderr/exit code
```

IDE extension:

```text
launch extension host
exercise command
observe UI/state
```

Library:

```text
consumer-level test
```

Server:

```text
real request
response
state side effect
```

---

# 564. Build Green Is Not Enough

Invariant:

```text
compile success
!=
feature success
```

Same for:

```text
unit tests pass
!=
UI works
```

Completion should use the strongest practical real-artifact proof.

---

# 565. Build & Clean Intake

Guide explicitly treats build/cleanup as a separate phase.

Important concepts:

```text
TDD where cheap
unslop prose
comment review
deslop code
```

uKit should separate:

```text
Correctness
Cleanliness
Communication
```

Do not bundle all as one vague "review".

---

# 566. Code Deslop vs Prose Unslop

Potential uKit distinction:

```text
Code Quality Cleanup
- unnecessary abstraction
- duplicated wrappers
- AI-ish defensive code
- needless comments
- dead helpers

Writing Quality Cleanup
- filler
- vague language
- AI vocabulary
- poor technical style
```

These are different subsystems.

---

# 567. Technical Writing Intake

The upstream technical-writing skill combines several writing disciplines.

uKit should extract core rules:

```text
clear document purpose
plain language
one thought per sentence where practical
real symbol/path names
remove useless words
instructions as direct commands
consistent terminology
verify all paths/counts/claims
```

Use for:

```text
README
RFC
spec
plan
PR
commit
handoff
skill docs
playbook docs
```

---

# 568. PR Writing as Briefing

Useful principle:

PR description should communicate:

```text
Problem
Approach
Evidence
Risk
```

Not:

```text
chronological agent log
all intermediate attempts
wall of metrics
```

Detailed evidence can be linked/stored separately.

---

# 569. Overnight / Long-Running Work Intake

pstack's overnight guide provides a strong autonomous contract.

Capture four concepts:

```text
Goal
Finish Condition
Permissions
Escape Hatch
```

Plus:

```text
isolated worktree
decision log
verification every iteration
```

uKit autonomous run should require this contract.

---

# 570. Autonomous Heartbeat Loop

Generic loop:

```text
Check finish condition
↓
Make smallest justified change
↓
Verify real artifact
↓
Progress?
├─ yes → keep/commit
└─ no  → discard
↓
Log decision
↓
repeat
```

This should be encoded structurally.

---

# 571. No-Progress Change Rejection

Strong principle:

> A change that fails to improve the target should not remain just because the agent already wrote it.

This applies to:

```text
performance tuning
migration experiments
UI parity
bug hypotheses
```

---

# 572. Escape Hatch Contract

Autonomous agent must be allowed to say:

```text
blocked
```

with evidence.

Better:

```text
stop + explain genuine dead end
```

than:

```text
reinterpret success criteria until task looks done
```

---

# 573. Worktree Isolation Intake

For parallel mutable agents:

```text
one independent attempt
→ one isolated worktree
```

Avoid:

```text
multiple writers
same working tree
```

unless explicitly partitioned and safe.

---

# 574. Arena vs Swarm Intake

This confusion should be permanently documented.

```text
Arena
=
same task
multiple full attempts
select/synthesize

Swarm
=
different slices or declared race arms
aggregate
```

Do not use arena for coverage.

Do not use swarm when you need competing holistic designs unless race mode is explicit.

---

# 575. Interrogate Intake

Adversarial review principles:

```text
reviewers independent
same intent
same rubric
no assigned fake personalities
synthesize findings
do not auto-apply
```

uKit adaptation with limited models:

```text
same model
isolated calls
same rubric
```

still works.

---

# 576. Review Finding Triage

Do not accept every reviewer comment.

Each finding should become:

```text
ACT
DISMISS
NEEDS EVIDENCE
```

with reason.

This should be part of Review Engine.

---

# 577. Reflection / Self-Improvement Intake

`reflect` is one of the most valuable pstack ideas.

Pattern:

```text
completed task
↓
multiple independent lesson reviewers
↓
synthesizer
↓
Accepted / Rejected / Backlog
↓
human/system promotion policy
```

uKit mapping:

```text
Experience Analyzer
```

---

# 578. One Session Is Not a Rule

Learning principle:

```text
one unusual run
=
anecdote
```

Need:

```text
repeat evidence
or
explicit user statement
or
strong structural proof
```

before stable promotion.

---

# 579. Skill Change Should Be Evaluated

After updating a skill:

```text
run representative eval
compare behavior
```

Do not assume:

```text
longer skill == better skill
```

---

# 580. Blind Eval Intake

When comparing prompt/skill versions:

```text
hide which version is old/new
```

where possible.

Evaluate outputs against consistent rubric.

Reduces evaluator bias.

---

# 581. Skill Authoring Intake

Skill authoring itself should have a workflow:

```text
define trigger
define problem
define inputs
define procedure
define output
define exclusions
validate metadata
test skill
review overlap
ship
```

Not:

```text
write SKILL.md from intuition
```

---

# 582. Skill Overlap Gate

Before new skill:

```text
search existing registry
compare:
trigger
procedure
output
scope
```

If mostly same:

```text
extend
compose
or add building block
```

not new skill.

---

# 583. External Dependencies Intake

pstack README references capabilities not bundled directly:

```text
deslop
control-cli
control-ui
create-skill
```

uKit lesson:

> Do not assume every capability needs to be implemented inside uKit Core.

Possible architecture:

```text
uKit Core
+
Capability Adapters
+
External Tools
```

---

# 584. control-cli Concept

Purpose:

```text
drive CLI/TUI as a user would
```

uKit equivalent:

```text
CLI Verification Driver
```

May use shell/PTY tooling.

Status:

```text
ADAPT
```

---

# 585. control-ui Concept

Purpose:

```text
drive browser/Electron/web UI
```

uKit equivalent:

```text
UI Verification Driver
```

Status:

```text
ADOPT CONCEPT
```

Vision can complement but should not replace interaction tooling.

---

# 586. create-skill Concept

Cursor bundles skill creation.

uKit needs its own engine-neutral skill authoring capability.

This should live at:

```text
uKit Skill System
```

not Claude/OMP/Codex-specific directories only.

Adapters can export/compile to each engine when needed.

---

# 587. Automation Pack Intake — Benny

pstack includes a dormant automation pack that conceptually:

```text
triages issue reports
reproduces
fixes confirmed bugs
collects real UI evidence
```

uKit should not clone the specific Slack/Grok setup.

Generalize into:

```text
Event-Driven Engineering Automation
```

Example future:

```text
issue/ticket/message
↓
triage
↓
reproduce
↓
classify real bug
↓
create run
↓
fix
↓
verify
↓
report
```

Status:

```text
LATER
```

---

# 588. Automation Pack != Skill

Important architecture distinction:

```text
Skill
=
reusable capability invoked inside work

Automation
=
triggered workflow that creates/runs work
```

Do not merge concepts.

---

# 589. Model Configuration Intake

pstack lets role configuration override model choices.

uKit already chooses a simpler abstraction:

```text
lite
code
smart
vision
```

Therefore absorb only:

```text
role-to-tier mapping
availability detection
fallback
inheritance
```

Do not absorb pstack's many model-specific panel slots as public API.

---

# 590. Same-Model Panels Remain Valid

Even though upstream emphasizes model diversity, uKit has limited model availability.

uKit rule:

```text
diverse models when available
independent same-model calls otherwise
```

Independent context remains useful.

---

# 591. Guide-Level Intake — 10 Themes

The pstack guide organizes usage into ten user-facing themes.

uKit should preserve these concepts even if UI differs.

```text
1. Setup
2. Automatic Routing
3. Understand Code
4. Design Change
5. Build & Clean
6. Verify & Ship
7. Autonomous / Overnight Work
8. Principles
9. Personalization & Skill Improvement
10. Recipes & Pitfalls
```

This is useful as a documentation taxonomy for uKit later.

---

# 592. uKit Documentation Could Mirror Capability Journey

Potential uKit docs:

```text
01 Setup uKit
02 Give uKit a Task
03 Understand a Codebase
04 Design Safely
05 Implement
06 Verify
07 Run Autonomous Work
08 Principles
09 Teach uKit Your Workflow
10 Advanced Patterns
```

Not necessary to copy wording.

---

# 593. Recipes Are Important

A system can have good components but still be hard to use.

Therefore master should eventually include recipes such as:

```text
Bug fix
New feature
Large refactor
Migration
Performance issue
Visual mismatch
Resume work
Overnight run
Architecture decision
Skill authoring
Verification bootstrap
```

These recipes become test cases for router behavior.

---

# 594. Pitfalls as Negative Requirements

pstack guide surfaces valuable anti-patterns.

uKit should store anti-patterns, not only happy paths.

Examples:

```text
multiple writers in same worktree
arena used for coverage
green build treated as success
every review comment accepted
skill written without validation
too many model assumptions
```

---

# 595. Negative Requirements Should Be Testable

Example:

```text
"Do not declare UI task done from build alone."
```

Can become behavioral eval.

```text
Given UI task
When implementation builds
But no runtime/UI evidence
Then completion gate must remain false
```

This makes principles enforceable.

---

# 596. pstack Concept → uKit Subsystem Matrix

```text
poteto-mode
→ Task Router + Playbook Resolver

23 playbooks
→ Playbook Registry

23 principles
→ Principle Engine

how/why/recall
→ Code Understanding + Context

architect/arena/swarm
→ Design & Multi-Agent

interrogate
→ Review Engine

tdd
→ Test Skill

create/maintain verification
→ Verification Engine

show-me-your-work
→ Evidence/Decision Ledger

reflect/automate-me
→ Learning Engine

setup-pstack
→ Model Role Router / Setup

technical-writing/unslop/bro
→ Communication Layer

autonomous/orchestrate/autopilot
→ Autonomous Runner / Program Orchestrator

babysit/shipping/open-pr
→ Shipping Engine

worktree cleanup
→ Workspace Manager

eval
→ Evaluation Framework

benny
→ Event Automation
```

---

# 597. Proposed Expanded uKit Subsystem Set

After full intake, a realistic high-level set is:

```text
01 Scope Engine
02 Task Router
03 Playbook Engine
04 Principle Engine
05 Skill Registry / Router
06 Context Compiler
07 Code Understanding Engine
08 Design Lab
09 Multi-Agent Orchestrator
10 Model Role Router
11 Verification Engine
12 Evidence & Decision Ledger
13 Review / Quality Engine
14 Session Continuity Engine
15 Autonomous Runner
16 Program Orchestrator
17 Learning / Personalization Engine
18 Evaluation Framework
19 Runtime / Performance Lab
20 Workspace Manager
21 Shipping Engine
22 Communication / Technical Writing
23 Automation/Event Engine
```

Important:

> This is a conceptual subsystem map, not a requirement to build 23 packages immediately.

---

# 598. "Capture Everything, Implement Nothing Yet" Status

For current research phase, all important pstack concepts should be marked:

```text
CAPTURED
```

not necessarily:

```text
PLANNED
```

Suggested lifecycle:

```text
CAPTURED
↓
UNDERSTOOD
↓
MAPPED
↓
DEPENDENCIES KNOWN
↓
VALUE ESTIMATED
↓
IMPLEMENTATION CANDIDATE
↓
PLANNED
↓
IMPLEMENTED
↓
EVALUATED
```

---

# 599. Research Status Field

Every concept in master can eventually gain:

```yaml
researchStatus:
  captured: true
  deeplyReviewed: false
  ukitMapping: partial
  implementationDecision: pending
```

This makes a huge master manageable.

---

# 600. Do Not Confuse Research Completeness With Implementation Scope

This master intentionally becomes large.

That is acceptable because:

```text
Master
=
knowledge base / architectural research
```

Runtime uKit must remain small and selective.

Do not feed whole master into every agent session.

---

# 601. Master Document Is Not Runtime Prompt

Critical invariant:

```text
uKit_pstack_Master
!=
system prompt
```

It is:

```text
research corpus
architectural source
backlog source
decision reference
```

Runtime Context Compiler retrieves only relevant slices.

---

# 602. Future Research Index

Because master is growing, eventually add a machine-readable index:

```yaml
topics:
  playbooks:
    sections: [...]
  principles:
    sections: [...]
  skills:
    sections: [...]
  routing:
    sections: [...]
```

This helps AI retrieve without reading 15k+ lines.

---

# 603. Master TOC / Index Requirement

Before implementation starts, generate:

```text
MASTER_INDEX.md
```

or embedded TOC with:

```text
section
concept
status
dependencies
priority
```

Do not split content yet unless file becomes operationally difficult.

For current research phase, one master remains acceptable.

---

# 604. Source Snapshot Note

pstack evolves quickly.

Therefore every future deep implementation should verify upstream again.

Recommended metadata:

```yaml
source:
  repo: cursor/plugins
  path: pstack
  observedVersion: 0.15.2
  observedDate: 2026-09-21
```

Do not assume this catalog remains exact forever.

---

# 605. Intake Completeness Checklist

Before declaring pstack research "captured enough", master should contain:

```text
[x] philosophy
[x] task routing
[x] playbooks
[x] principles
[x] skill system
[x] code understanding
[x] design flow
[x] arena
[x] swarm
[x] interrogate
[x] TDD
[x] verification
[x] verification maintenance
[x] cleanup/review
[x] technical writing
[x] session pickup
[x] safe pause
[x] autonomous work
[x] decision log
[x] model routing
[x] four-core uKit adaptation
[x] user/project scope
[x] personalization
[x] reflection
[x] eval
[x] worktree isolation
[x] shipping
[x] automation
[x] external capability dependencies
[x] anti-patterns
[x] cross-engine adaptation
```

At this point, the broad feature capture is substantially complete.

---

# 606. What We Intentionally Do NOT Decide Yet

Do not decide yet:

```text
exact package boundaries
exact filenames
exact DB/storage
which 23 subsystems get implemented
how many agents by default
exact thresholds
exact classifier model
exact concurrency limits
exact persistence schema
which features get cut
```

Those belong to bottleneck/implementation analysis.

---

# 607. Next Phase After Capture

Once the user is ready, analyze uKit itself against the master.

Process:

```text
Current uKit Architecture
↓
Capability Gap Matrix
↓
Dependency Graph
↓
Hard Bottlenecks
↓
Overlap / Duplication
↓
Risk
↓
Token/Cost Impact
↓
Implementation Order
↓
Cut / Keep / Merge
```

---

# 608. Proposed Bottleneck Categories for Later

When reducing scope, inspect:

```text
B1 — Context/Token Explosion
B2 — Skill Routing Ambiguity
B3 — Playbook Complexity
B4 — State Persistence Complexity
B5 — Cross-engine Capability Mismatch
B6 — Subagent Concurrency / Shared State
B7 — Verification Infrastructure Cost
B8 — Learning Contamination / Bad Promotion
B9 — Model Cost / Latency
B10 — Project/User Scope Conflicts
B11 — Too Much Ceremony for Small Tasks
B12 — Maintenance Burden
B13 — External Tool Dependencies
B14 — Eval Difficulty
B15 — Migration from Current uKit
```

This is the correct place to reduce scope later.

---

# 609. Reduction Principle for Later

Do not cut based on:

```text
"this looks complicated"
```

Cut/merge based on:

```text
value
frequency
risk reduction
implementation cost
maintenance cost
token cost
overlap
dependency burden
```

---

# 610. Likely Merge Opportunities Later

Without making final decisions yet, these are candidates for consolidation:

```text
how + teach
→ Code Understanding / Explanation

show-me-your-work
→ Evidence Ledger

automate-me + reflect
→ Learning Engine

no-comments + code cleanup lenses
→ Review Engine

figure-it-out
→ Dynamic Playbook

setup-pstack
→ Model Router Setup

babysit + shipping + opening PR
→ Shipping Engine

runtime forensics + trace forensics
→ Performance/Forensics Lab

arena + swarm + interrogate
→ Multi-Agent Deliberation subsystem with distinct modes
```

Capture all behavior first.

Merge implementation later.

---

# 611. Likely Must-Keep Foundations

Even before bottleneck analysis, these appear foundational enough to preserve conceptually:

```text
Scope Engine
Task Router
Playbook Engine
Principle Engine
Skill Router
Context Compiler
Four-Core Model Router
Verification Engine
Evidence Ledger
Session Continuity
Learning Candidates
```

The rest can layer on these.

---

# 612. Full Intake Thesis

At this stage, uKit research should optimize for:

```text
Concept Preservation
```

not:

```text
Immediate Simplicity
```

Later implementation design should optimize for:

```text
Minimal Coherent Architecture
```

The two phases must not be confused.

---

# 613. Working Decision

Current research policy:

```text
DO:
capture all useful pstack concepts

DO:
normalize away Cursor specifics

DO:
record source URLs

DO:
map concepts into uKit

DO:
keep 4 model roles

DO:
keep user/project scope model

DO:
document overlap

DO NOT YET:
cut aggressively

DO NOT YET:
freeze package architecture

DO NOT YET:
implement all captured concepts

DO NOT:
turn the master into runtime prompt
```

---

# 614. Research Phase Completion Marker

Broad pstack intake is considered sufficiently captured when:

```text
all upstream playbooks represented
all explicit skills represented
all principles represented
subagent patterns represented
verification lifecycle represented
autonomy represented
shipping represented
personalization represented
evaluation represented
automation represented
external dependency concepts represented
```

This PART VI satisfies that broad-capture goal based on the current upstream README/guide snapshot.

Future discussion should append corrections/new upstream ideas rather than restarting the inventory.
