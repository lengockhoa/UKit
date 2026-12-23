# UVE kernel decisions (K1-K4)

Host: darwin arm64, 10 cores, Node 22. Raw data: `docs/release/evidence/impact-bench.json`
(`node scripts/native/bench-impact.mjs --real <imports.json> <tests-map.json>`) and
`docs/release/evidence/salsa-vs-explicit.json` (throwaway crate `scripts/native/salsa-probe`, outside the cargo workspace,
never linked into `ukit-native`). Single machine, single run per size (bench medians where stated); treat as indicative.

## Architecture
- One kernel: the existing `ukit-native` binary / `ukit-core` crate. New op `impact` + protocol v2 envelope; v1 requests unchanged
  (`protocol` stays 1 in the handshake for legacy loaders, `protocols:[1,2]` for v2 clients).
- **Selection authority = native `impact` op.** The JS twin (`index/lib/impact.mjs`) is a conservative fallback
  (`authority:"js-fallback-conservative"`, `fullRequired:true`, `provenUnaffected:[]`). Only native may carry `provenUnaffected`.
  Since the ops below exist, its proof is one input of `select`, which gives every test its class.
- **One kernel decides, JavaScript applies.** `select` classifies every test, stored passes included: it walks the reverse
  dependencies from the changed files, opens the evidence store itself and checks key, signature, age, schema and project.
  `schedule` turns ranked tests, their recorded cost and the resource limits into the executable batches of the run. Among
  tests of equal priority the longest chain starts first; a chain is one file, or all files of one exclusive resource, which can
  only run one after another. Each batch takes one link of a chain and fills the other lanes with free files. `judge` turns
  what the batches reported into the counts, the verdict and the receipt per file. `uve.mjs` and `test-batches.mjs` collect the
  facts, call the op and use its answer; `tests/consistency/kernelArchitectureGate.test.js` rejects a version that does not.
- **No API-based early cutoff for tests.** While the index is refreshed, rows that parse equal leave what is derived from them
  alone (`tests/trace/b48/l1-cutoff.test.js`). The choice of tests never uses that: its cutoff reuses only identical-content results (hash unchanged => file is not a seed). A changed file
  always propagates along reverse deps to every transitive dependent. Unindexed changes (fixtures, data, generators), dynamic or
  unresolved edges, config/lockfile/manifest changes, cold/invalid state => `uncertain` => full required.
- State (`<stateDir>/cache/`, disposable; history store is a sibling dir GC never touches): schema-2 JSON pointer
  `checkpoint-<projectId>.json` -> content-addressed segment `segments/<sha256>.json` (per-segment digest, producer/version,
  graphRevision, snapshotId, parserVersion, policyVersion kept as separate fields). Keys `<projectId>:<relpath>` (never absolute).
  Commit = segment tmp+fsync+rename, then under an O_EXCL owner lock compare-and-swap on generation, pointer tmp+fsync+rename.
  Loser reports `superseded`/`locked` and never overwrites. GC keeps current + last 3 generations + leased (reader-pinned,
  10 min TTL) segments + anything younger than 60 s. Recovery is graph state only: no test pass records are ever produced.
  Invalid pointer/segment/digest/schema/parser|policy version => cold rebuild with a named reason, never an error.

## Cost of the decisions of a run (`schedule`, `select`, `judge`)
Medians in ms of 9 rounds, process start included, synthetic projects on darwin-arm64, 1-minute load of 16.6 to 19.2. Raw samples:
`docs/release/evidence/v5-b48-l1-kernel-ops.json` (`node tests/trace/b48/l1-kernel-ops.mjs 9`).

| Test files | Cases | plan with `select` | plan without native: all tests run | `schedule` | same plan in JavaScript | `judge` | same verdict in JavaScript |
|---|---|---|---|---|---|---|---|
| 50 | 500 | 34.4 | 35.8 | 3.1 | 0.1 | 2.9 | 0.1 |
| 500 | 5000 | 120.9 | 152.7 | 6.6 | 0.4 | 8 | 0.9 |
| 2000 | 20000 | 432.6 | 603.7 | 21.5 | 1.6 | 27.3 | 3.9 |

`schedule` and `judge` are in the kernel because one program has to be the authority for a run (UVE 504, 716), not because of time: no speed is gained,
they add 49 ms to a run of 2000 test files, which takes minutes. What `select` can save is the tests it leaves out, not planning time.
The size rule of the index (V5-16) is therefore not applied to them.

## Salsa vs explicit graph (decision: explicit graph, Salsa not adopted)
Same DAG (2 deps/node), one input changed at the root (worst case, everything affected):

| nodes | explicit closure | Salsa cold | Salsa 1-change recompute | Salsa RSS |
|---|---|---|---|---|
| 12k | 0.15 ms | 6 ms | 15 ms | 13 MB |
| 60k | 0.97 ms | 46 ms | 38 ms | 64 MB |
| 120k | 2.07 ms | 84 ms | 73 ms | 132 MB |

Salsa is 30-70x slower than the explicit traversal and costs ~1 KB/node resident, and in the kernel the closure is not the
bottleneck (below). Salsa's database lives in process memory; our process is one-shot per call (no daemon) so its memoization
would never be reused; persisting would need a custom snapshot (Salsa memory dumps are explicitly rejected, req. 654).
Lifetimes: a `#[salsa::tracked]` result belongs to the database that computed it, and inputs are changed through `&mut` access to
that database, so every reader must have finished or been cancelled first. UKit verifies several immutable snapshots and several projects at the same
moment, each in its own short process; that would need one database per snapshot (nothing shared, so nothing gained) or a
resident owner of all of them (rejected below). Files keyed by content and by project give that sharing without a lifetime rule.
The need here is one reverse closure over a file graph, about a page of code, so no general query framework is built or adopted.
Not added as a dependency.

## Kernel latency / memory (native binary, one-shot process)
- Init: `--handshake` spawn median 3.4 ms (min 2.2 ms, n=20).
- Per-call IPC, tiny project (20 tests): median 17.5 ms over 30 repeated invocations, first call 26 ms, peak RSS 3.5 MB.
- Synthetic, 3 test-imports/test, 2 deps/module, full request through stdin as NDJSON v2:

| tests | edges | request | cold | warm (checkpoint) | 1 change | peak RSS | JS twin cold / warm |
|---|---|---|---|---|---|---|---|
| 10k | 34k | 2.4 MB | 431 ms | 475 ms | 464 ms | 86-94 MB | 496 / 432 ms |
| 50k | 170k | 12.4 MB | 2106 ms | 2156 ms | 2400 ms | 431-461 MB | 2461 / 2297 ms |
| 100k | 340k | 25 MB | 4270 ms | 4311 ms | 4835 ms | 871-896 MB | 4540 / 4332 ms |

  Kernel-reported time is ~80% of wall (e.g. 336-352 ms of 430 ms at 10k): the cost is hashing 12k-220k files and resolving
  edges, not the graph walk and not JSON IPC (25 MB request fits in the remaining ~20%). Native is only ~1.1x faster than the JS
  twin here because both are bound by file hashing/reads on this machine; the native advantage is determinism and the single
  authority, not raw speed, at this scale. Linear scaling in tests; ~8.7 KB RSS per test at 100k.
- **Recovery cold vs warm: no measurable difference** (ratio 0.96-0.99): the checkpoint holds only identity hashes, and the
  workload re-hashes every file anyway to detect change. The checkpoint's value is correctness (classification new/deleted/
  modified/renamed, rename detection), not speed. A stat-based (size+mtime) shortcut would give speed but would weaken content
  identity; not adopted.
- Real workload (this repo's own graph, 10,055 edges, 1,682 files, 666 tests-map entries): cold 99-174 ms (28.6 MB RSS),
  warm median 94 ms, `uncertain:false` when nothing changed; JS twin warm 91 ms.

## Other decisions
- JSON vs alternatives: keep JSON (NDJSON frames). IPC is not the measured bottleneck (see above). No binary protocol.
- Warm coordinator / daemon: **not adopted**. Spawn+handshake is 3.4 ms; per-call cost is dominated by file hashing that a
  resident process would also pay without a trusted watcher. No measured benefit => stay one-shot. Watchers not adopted either;
  content identity is authoritative.
- Without the kernel nothing is left out and no stored pass is reused: every test is required, with the reason
  `native-unavailable`. There is no second selector. The JS twin of `impact` still reports the closure for display and never
  proves a test unaffected. Batches and verdict have a JavaScript fallback, because a run has to be divided and judged on a host
  without the native file too; generated runs compare both, and the summary names the one that answered.
- **Stores of sibling worktrees.** A linked git worktree has the project identity of its repository. `select` reads the evidence
  stores of the other worktrees too, and accepts a pass from one of them only under the same key, signature, age, schema and
  project checks. It never writes there.
- **Sessions of one worktree that ask at the same moment.** They share one index build and one run of `impact` and `select`
  when program, request and rules are the same (`uve-inflight.mjs`). The answer is signed with the per-user key, and the waiting
  session takes it only when nothing the program reads changed since the first session asked; otherwise it asks for itself.
  Each session builds its own plan from the answer. Sessions in different worktrees do not share runs.
- **No stored reverse index.** `impact` and `select` build the reverse adjacency from the edges of the request and query it from
  the changed files, so a test the query does not return is never examined for reachability. The planner needs all import rows
  anyway for the evidence keys, and the edges travel with each request. An index the kernel would keep and update between
  requests is a second copy of the graph that can disagree with the import rows where a wrong answer skips a test. Not built;
  what it would save has not been measured.

## Who does what in a run (Capability #21)
The Director (the UKit skills and the mission runtime) decides that something is verified and for which goal. It hands over the
changed files and limits and reads the verdict; it cannot set one.

| Responsibility | Where | Not in the kernel |
|---|---|---|
| Dependency computation | import and test rows: the JavaScript index build (native discovery, hashing and comment stripping); reverse dependencies and closure: `impact`, `select`, `closure` | reading a source file into import rows (see below) |
| Impact selection | `impact`, `select` | nothing; without the kernel everything runs |
| Caching | `select` decides whether a stored pass counts | the evidence key of a test and writing the record |
| Scheduling | `schedule` divides the files into batches, `execute` starts the next one when a slot, its exclusive resources and the free memory allow it | the machine-wide slot a run waits for before it starts |
| Execution coordination | `execute` starts, watches, times out, cancels and repeats the test processes and ends their trees | the command line of a framework (its adapter) and reading its report |
| Evidence aggregation | `judge` counts the results, gives the verdict and names each file whose pass may be stored | reading the reporter files, writing the summary and the records of the files `judge` named |

The native program is therefore the controller of a run on every platform it is delivered for. The JavaScript loop in
`test-batches.mjs` runs only where there is no such program, or it is switched off (`UKIT_NATIVE=0`), older than the op, or not the
one delivered with the engine; `summary.execution` names which of the two ran and why. Both give the same verdicts
(`tests/trace/b48/l1-native-executor.test.js` compares them over every way a batch can end).

### How `execute` works
- **One session.** The request holds the batches, the limits and the rules for shared state. For each process the program asks
  for the command (`need`), and the caller answers with program, arguments, folder, changed environment, log file and time
  limits. After the process ended the caller reads the framework's report and answers what it says. The program decides
  everything else: order, side by side or not, time limits, repetition, early end. No shell is used and no message repeats the environment.
- **Trees.** Unix: every process leads a group of its own. Windows: every process is put in a job object before its first
  instruction runs, and closing the job ends what is in it. A leftover process is ended with its batch.
- **Ends.** Cancel line, SIGINT/SIGTERM/SIGHUP to the program, time limit: first a request to end, then the kill. When the caller
  dies its pipe closes and the program ends every tree at once. When the program itself dies, the caller ends the trees it was
  told about and the run is incomplete; it is never repeated another way.
- **Not covered:** on Unix, caller and program killed in the same instant leave the running batch behind until its own end.
- **Windows limits.** A run inside a job (a CI agent, a container) reads its memory, process, affinity and CPU limits and lowers
  the workers and the batches side by side to fit, never below one. Where the outer job forbids a nested one the tree is ended
  by `taskkill` and the run goes on.
- **Side by side.** `parallelBatches` in `.ukit/storage/test-batches.json` (default 1). Two batches that name the same exclusive
  resource never overlap. With a machine-wide worker lease it stays 1. The JavaScript loop always runs one at a time.

### Where the adapter ends and dependency computation begins (UVE:507)
The kernel is assigned "dependency computation, impact selection, caching, scheduling, execution coordination, and evidence
aggregation". Which imports one source file states is not part of that; three requirements say whose work it is:

- UVE:401: "Implement a stable language adapter interface for discovery, test execution, result collection, and dependency evidence."
  An import row is such evidence: one file in, the names it imports out. No other file is looked at to decide anything.
- UVE:561 and UVE:562: "Integrate UVE with UKit V5's canonical deterministic file intelligence capability rather than creating a
  competing parser infrastructure." and "Reuse existing parser and AST transformation facilities where they expose stable,
  sufficiently accurate interfaces." The index of UKit reads imports for every feature, so a reader in Rust would be the competing one.
- UVE:510: "Avoid maintaining separate Rust, TypeScript, and Python implementations of the same verification selection algorithm."
  So what follows from the rows is computed once, in Rust.

| From the rows | Program op | Without its answer |
|---|---|---|
| which files a test depends on; their content is the evidence key a stored pass is found by | `closure` | no key: nothing is reused and nothing is stored for later |
| which files the test runner loads for every test | `closure` | every test runs |
| whether anything depends on a changed test file, so that it affects only itself | `closure`, backwards | every test runs |
| what a file with an unprovable link can reach | `closure`, both ways | every test that would have been left out runs |
| which tests a change reaches, which stored pass counts, which test is left out | `impact`, `select` | every test runs |

`tests/trace/b48/l1-kernel-division.test.js` holds the rows fixed and changes only the program's answer: the result follows the answer.

What JavaScript still does with the graph can make a run larger or order it, never smaller: tests found by a changed file's name in
their text, tests a semantic opinion names (`applyImpactOpinion`), the ranking, the fault picker of a shadow run. The list of a Python
file's project imports (`uve-test-index.mjs`) says when its test cases are listed again; no decision to skip or reuse reads it.

## Digest and message formats (measured 2026-12-23)
Raw data: `docs/release/evidence/v5-b48-l1-digest-and-ipc-formats.json` (`tests/native/format-probe <dir>`, not shipped) and
`docs/release/evidence/v5-b48-l1-impact-memory.json` (`scripts/native/bench-impact-memory.mjs`).
- **SHA-256 stays the one digest.** Over the 613 files of `template_project` (9.4 MB): Node's SHA-256 6 ms, BLAKE3 in Rust 9 ms,
  the kernel's SHA-256 140 ms (its `sha2` build does not use the CPU's SHA instructions). BLAKE3 is much faster than the
  kernel's build but not than SHA-256 with those instructions, and Node has no BLAKE3, so the JS fallback and the kernel could
  no longer produce the same identity without a new dependency.
- **JSON lines stay the message format.** MessagePack is up to 18% smaller and not faster to decode; bincode saves about 0.3 s of
  encode + decode on the largest request (100k tests), which itself takes more than 4 s, and cannot be read or typed by hand.
- **Memory:** about 0.9-1.5 KB per graph node and 1.8-2.1 KB per edge, request included
  (10k, 50k and 100k tests with 2 and 6 imports each; `docs/release/evidence/v5-b48-l1-impact-memory.json`). A request of 100k tests
  with 12 imports each is larger than the 64 MB request limit; the kernel refuses it and the caller uses the conservative JS plan.

## Program or Node addon (measured 2026-12-23; decision: program)
Raw data: `docs/release/evidence/uve-boundary.json` (`node scripts/bench/uve-boundary.mjs --addon <built library>`; the addon is
`native/spikes/boundary-napi`, the same `ukit-core` behind a NAPI-RS binding, not shipped). Medians of 30 rounds on an M4:

| | program (stdin/stdout) | NAPI-RS addon |
|---|---|---|
| new Node process, one small request (node alone 19 ms) | 49.9 ms | 48.4 ms |
| running Node, handshake | 3.07 ms | 0.005 ms |
| running Node, small request | 26.5 ms | 24.2 ms |
| running Node, 5000 tests | 181 ms | 145 ms |
| crates to keep up to date | 23 | 41 |
| file size | 0.70 MB | 0.70 MB |

The sizes are those of the comparison. With execution and name counting the shipped program is 1.2 MB on macOS arm64.

The release profile stays at `opt-level = 3`: `"s"` for the dependencies with 2 for `ukit-core` and 3 for `sha2` makes the program 11% smaller at no measurable cost in time (macOS arm64 only, machine under load), about 0.44 MB in the package, which does not justify taking the speed records again.

Both give the same answers. The addon saves about 2 ms on a small request and up to a fifth on a large one, and nothing that can
be told apart where UKit calls the kernel most: hooks and commands are short Node processes that ask once. Against that saving:
18 more crates to review and update, a crash in the addon ends the host process, and a call cannot be stopped by ending a
process. The program needs no Node headers or ABI and serves every caller the same way, so it stays the only boundary.

## Not verified
- Windows/Linux binaries are built (zigbuild/xwin) but never executed here. Cross-platform fsync/rename/lock semantics (Windows
  rename over open file, O_EXCL on network drives) are unverified. Concurrency tested on macOS only.
- Numbers are one machine, small repetition counts; synthetic graphs have uniform fan-in and every test reachable from the
  changed module (worst case), not the real distribution.
- Progress frames: protocol and bridge support them, but `impact` currently emits a single `hash` progress frame only.
- v2 cancellation is a stdin `cancel` line + SIGKILL of the process group after a grace period; no ack frame yet.
- K5 (worker protocol/isolation): done since this list was written. The kernel starts and ends the test processes (`execute`); what a
  process reports is still read by the framework adapter. Contract and tests: `docs/release/uve-isolation.md`.
- The worker protocol (`uve-worker-protocol.mjs`) is JavaScript on both ends.
- `execute` was built for all targets; it was run here on macOS arm64 only.

## Syntax tree or pattern scanner for imports (2026-12-23, UVE:122, UVE:562)

Rule: where the project's own toolchain already reads the language reliably, UVE uses that program. A scanner of our own is used only
where no such program is at hand, and only as long as it reads no import less than a parser does.

| Question | What answers it |
|---|---|
| Which tests a pytest, Vitest, Jest or Playwright project has | the runner's own collection or listing |
| Which packages and test files a Go module has | `go list -json` |
| Which imports a JavaScript or TypeScript file has | the import scanner of the shipped index |
| Which files a Python module name can mean | a scanner that takes every project file with that name, so a wrong guess only widens the set |

A parser with a syntax tree for JavaScript is not part of Node. Taking one along means a new runtime dependency in every project that
installs UKit (the TypeScript compiler alone is 24 MB on disk). `scripts/bench/uve-import-parser.mjs` compares the scanner with two
parsers, Rollup's syntax tree and the TypeScript compiler, on this repository, ufo, defu and commander
(`docs/release/evidence/uve-import-parser.json`):

- Of 23,691 imports that the syntax tree names in 4,187 JavaScript files, the scanner misses none. That is the direction that matters: a
  missed import could leave a test out.
- It names 325 more than the parser, nearly all inside text that holds program code. They can only make a test run without need.
- The TypeScript compiler's quick import listing names two more, both inside a string; its result is not a syntax tree. In the 31
  TypeScript files of the three projects the scanner misses nothing.
- Scanner and syntax tree take about the same time (2.6 s and 2.7 s for the 4,015 files of this repository).

So a parser would cost a dependency and find no import more. `tests/release/uveImportParser.test.js` repeats the comparison on the code
of this repository; the first missed import fails it, and then this decision has to be made again.

Limits: equal results on four projects do not prove that a scanner is as good as a parser on every program. Python was not compared
with Python's own parser. Sol raised the first point; the answer is the repeated check, not a claim of equality.
