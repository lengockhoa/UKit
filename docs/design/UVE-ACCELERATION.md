# UVE Acceleration Layer (GPU-capable, CPU-authoritative)

Status: **design + measured spike (WP13)**. Nothing in this document ships in the npm package yet.
Spike: `native/spikes/ukit-accel/` (standalone Cargo project, outside the shipping `native/` workspace;
`native/crates/*` and `prebuilds/` are untouched). Raw numbers: `docs/release/evidence/uve-accel-bench-2026-12-07.json`.

## 1. What a GPU can and cannot do for UKit verification

Verification time in UKit is overwhelmingly spent in **processes**: node/vitest workers, git, file reads,
module loading, the test bodies themselves. None of that can run on a GPU, on any OS. A GPU only helps a
**data-parallel computation inside the UVE kernel** (the code that decides *which* tests to run).

Never GPU (by construction):

| Part | Why |
|---|---|
| Running tests (vitest/jest/pytest/go test workers) | Arbitrary user code in OS processes |
| git (diff, status, rev-parse), file walking, `stat`, reading file bytes | I/O + syscalls; the GPU cannot read the filesystem |
| sha256 of one file | Merkle–Damgård chain: block *k* depends on block *k-1*; strictly sequential per file |
| Import parsing / resolution, tests-map building | Branchy string work over variable-length text; CPU is the right device |
| Policy decisions (gate, isolation, evidence key, verdicts) | Control logic, tiny data; also must stay in one auditable place |
| Spawning the native binary, IPC, JSON (de)serialization | Host-side work |

GPU candidates (data-parallel, large uniform inputs):

| Op | Shape | Note |
|---|---|---|
| Reverse-reachability closure ("which tests are affected by these changed files") | Frontier expansion over CSR graph, bitset visited set | Measured in this spike (section 5) |
| Bulk content hashing of a large inventory | Parallel **across files** only (one lane per file); the per-file hash stays sequential | Bytes must first be read by the CPU and uploaded; I/O-bound in practice |
| Bulk stem/span matching for requirement tracing | N requirement stems × M source spans, bitset of hits | Only worthwhile at very large N×M |
| Coverage-map intersection | Bitset AND/popcount of changed-line masks vs per-test coverage masks | Natural fit, but needs coverage maps resident on device |

## 2. Architecture

```
 selection (uve.mjs planWithUve)  ── unchanged single source of truth ──┐
                                                                         │ asks for a closure/hash/match
 ukit-native kernel (Rust) ──► accel::dispatch(op, size) ──► CpuBackend  (always present, authoritative)
                                         │                └► GpuBackend  (wgpu: Metal / Vulkan / DX12) optional
                                         └─ reads ~/.ukit/machine-profile.json (break-even per op)
```

Rules:

1. **CPU backend is mandatory and authoritative.** Every op has a CPU implementation; the GPU backend is
   an optional accelerator compiled behind a cargo feature (`accel-gpu`) so the default binary has zero
   GPU dependencies.
2. **Bit-identical results.** Every accelerated op returns a set/bitset or digest, never a float. The
   closure is a set: insertion order and thread scheduling cannot change it (`atomicOr` is idempotent).
   The spike compares GPU and CPU outputs word for word on every run and exits with code 2 on any
   mismatch. In production the dispatcher additionally runs a **CPU shadow check** for the first N GPU
   calls per machine-profile entry (and on a random 1-in-K sample afterwards); one mismatch disables the
   GPU for that op in the profile permanently (until the hardware/driver/version key changes).
3. **Selection and scheduling are unchanged.** `planWithUve` → native `impact` → `buildPlan` stays the one
   canonical path. The accelerator is an implementation detail *inside* the native op; the plan, reasons,
   evidence keys and verdicts do not record or depend on which device computed the closure (only
   `metrics.device` for telemetry).
4. **Automatic, per machine.** No user flag. The op uses the GPU only when
   `inventorySize > profile.ops[op].breakEven` on *this* machine and a GPU lease is granted (section 4).
   Missing/corrupt profile, no adapter, adapter error, timeout, lost device → CPU, silently, same result.

## 3. Machine capability profile (global, per user)

File: `~/.ukit/machine-profile.json` (override `UKIT_MACHINE_PROFILE`). Shared by every project on the
machine; written atomically (tmp + rename), read without locks.

```json
{
  "schema": 1,
  "key": "sha256(os|arch|cpuBrand|pCores|eCores|memBytes|gpu.name|gpu.backend|gpu.driver|ukitVersion|accelVersion)",
  "measuredAt": "2026-12-07T10:30:00Z",
  "cpu": { "brand": "Apple M4", "pCores": 4, "eCores": 6, "logical": 10, "memBytes": 25769803776 },
  "gpus": [ { "name": "Apple M4", "backend": "Metal", "deviceType": "IntegratedGpu", "driver": "", "maxStorageBufferBindingSize": 4294967295 } ],
  "ops": {
    "closure":  { "device": "cpu", "breakEvenNodes": null, "reason": "gpu never faster up to 250k nodes" },
    "hashBulk": { "device": "cpu", "breakEvenFiles": null, "reason": "not measured" }
  },
  "shadowChecks": { "closure": { "done": 0, "mismatches": 0 } }
}
```

- `breakEven*: null` means "GPU never won in the measured range" → always CPU.
- **Invalidation**: any change in the key (hardware, driver string, UKit or accel version) discards the
  `ops` section; the next idle opportunity re-measures. Linux P/E detection: `/sys/devices/cpu_core` +
  `cpu_atom` (Intel hybrid); Windows: `GetLogicalProcessorInformationEx` efficiency class; macOS:
  `hw.perflevel{0,1}.physicalcpu` (verified here).
- **Calibration** is a short (< 2 s) synthetic run of the spike's bench at a few sizes, executed only
  when (a) the profile key changed and (b) a UVE slot can be acquired at `priority: normal` with
  load average below the core count — never in the middle of a user's verification run.

## 4. Fit with the global resource coordinator (UVE 681–710)

`template_project/.claude/ukit/index/uve-slots.mjs` already provides a machine-wide, file-based
coordinator (`~/.ukit/uve/slots`, O_EXCL leases, exclusive `res-<hex>.res` resource leases, ownership-
verified stale reclaim, no daemon). The GPU becomes one more **exclusive resource**:

- Resource id `gpu:<adapterKey>`; the native op asks the JS side for it (passed in the request as
  `accel.gpuLease: true|false`) — the Rust side never takes locks of its own, keeping one coordinator.
- Lease is **try-acquire only, zero wait**: if another project/session holds the GPU, the op runs on CPU
  immediately (same result). A verification run is never queued behind the GPU.
- Lease lifetime = one op call (milliseconds); stale reclaim uses the existing ownership rules.
- Integrated GPUs (Apple, Intel iGPU) share memory bandwidth with the CPU; the coordinator's memory
  admission (`memoryAdmits`) counts uploaded buffer bytes against the lease's `memEstimateMb`.

## 5. Measured: reverse-reachability closure, Apple M4 (Metal)

Setup: synthetic DAG, out-degree 4..12 (avg about 8; 70% local window, 30% uniform), reverse CSR. Seeds come from
the lower half of the graph (core/library files), so closures are large (the hard case). Three engines see the
same seeds: CPU sequential DFS, CPU rayon level-synchronous frontier, GPU WGSL level-synchronous frontier
(`atomicOr` bitset, 16 levels per submit). Median of 7 runs (5 runs for the extended range). **GPU == CPU
word for word on every run (no mismatch in 165 compared runs).** The machine was shared (load average about 11
on 10 cores), so absolute ms are noisy; the ratios are what matters.

Adapter: `Apple M4`, backend `Metal`, IntegratedGpu (4P + 6E CPU cores, 24 GiB unified memory).
GPU device init (instance + adapter + device + 2 pipelines): **9–14 ms per process**.

| nodes | edges | seeds | CPU seq ms | CPU rayon ms | GPU query ms (graph resident) | graph upload ms | GPU cold (query+upload) | winner |
|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1k | about 8k | 1 / 10 / 100 | 0.012 / 0.018 / 0.019 | 0.27–0.37 | 3.41 / 3.48 / 3.47 | 1.57 | about 5.0 | CPU 180x |
| 10k | about 80k | 1 / 10 / 100 | 0.145 / 0.168 / 0.168 | 0.76–0.81 | 3.46 / 3.57 / 3.52 | 1.60 | about 5.1 | CPU 20x |
| 50k | about 400k | 1 / 10 / 100 | 0.53 / 0.80 / 0.85 | 1.4–2.1 | 3.56 / 3.88 / 3.71 | 1.79 | about 5.5 | CPU 4–7x |
| 100k | about 800k | 1 / 10 / 100 | 1.44 / 1.66 / 1.74 | 2.4–3.3 | 3.54 / 3.83 / 4.55 | 1.98 | about 5.8 | CPU 2–2.5x |
| 250k | about 2M | 1 / 10 / 100 | 2.65 / 4.13 / 4.26 | 3.6–6.6 | 3.83 / 5.21 / 5.19 | 3.08 | about 8.3 | CPU 1.2–1.4x |
| 500k | about 4M | 1 / 10 / 100 | 6.89 / 8.31 / 8.96 | 8.2–12.1 | 5.32 / 5.63 / 5.57 | 6.55 | about 12 | GPU query 1.3–1.6x; cold CPU |
| 1M | about 8M | 1 / 10 / 100 | 11.8 / 17.7 / 18.9 | 13.9–22.6 | 7.26 / 7.04 / 7.69 | 9.12 | about 16.4 | GPU query 1.6–2.5x; cold even |
| 2M | about 16M | 1 / 10 / 100 | 34.0 / 38.9 / 38.2 | 42.0–42.5 | 11.3 / 10.2 / 10.3 | 19.7 | about 30.5 | GPU query 3–3.8x; cold 1.1–1.3x |
| 4M | about 32M | 1 / 10 / 100 | 52.4 / 67.4 / 72.0 | 48.1–76.4 | 13.8 / 16.0 / 18.3 | 34.8 | about 51 | GPU query 3.5–4x; cold 1.0–1.4x |

Findings:

- **GPU fixed floor is about 3.4 ms per query** (submit + counter readback per 16 levels + bitset download), no
  matter how small the graph. A CPU DFS over 10k nodes takes 0.15 ms.
- **Break-even on this machine (Apple M4 / Metal), closure op:**
  - graph already resident on the device, warm device: about **300k–500k nodes** (GPU wins from 500k).
  - per-call graph upload (today's one-shot `ukit-native` process model): about **2M nodes**, only by 1.1–1.3x.
  - per-call upload **plus** device init (9–14 ms): not reached; up to 4M nodes this case is at best even.
- The rayon frontier version is slower than the plain sequential DFS at every size here: closure is
  memory-bound with tiny per-node work, so thread sync costs more than it saves. The right CPU baseline is
  the sequential DFS.

### Today's real UKit inventory (this repo, same machine, same session)

Measured with `native/spikes/ukit-accel/measure-real.mjs` (read-only, `persist=false`) using the shipping
`prebuilds/darwin-arm64/ukit-native` 0.1.0 through `UKIT_NATIVE_BIN`:

| inventory | value |
|---|---|
| indexed files | 2,997 |
| import edges | 10,394 |
| test files mapped | 688 |
| largest real closure (top hub file changed) | 1,434–1,644 files reached |
| bare closure compute (JS DFS) | **0.10–0.20 ms** |
| native `impact` op, internal `metrics.ms` | 51–57 ms |
| native `impact` op, `elapsedMs` | 58–65 ms |
| `resolveImpact` end to end (spawn, IPC, handshake) | 94–97 ms |

The closure itself is **about 0.2% of the native op's time** here. The rest is content hashing, state checks
and process/IPC overhead, and the GPU cannot touch any of those. This repo is about **100–170x below** the
resident-graph break-even and about 700x below the per-call break-even. The earlier
`impact-bench.json` (10k/50k-test synthetic inventories: 352 / 1,736 ms kernel time) shows the same thing.
Most of that time is hashing and I/O. A closure over 60k nodes costs about 1 ms on the CPU per this bench.

## 6. Other candidate ops (not measured; expected outcome)

- **Bulk hashing**: per-file sha256 is sequential, so a GPU can only run one lane per file. The bytes must
  first be read from disk by the CPU and copied to the device. For source files (KBs each) the work is
  bound by I/O and the copy, and the CPU's SHA-2 instructions (ARMv8 SHA2, x86 SHA-NI) hash at GB/s per core.
  Expected: no win on any machine. Not worth a spike before the closure result changes.
- **Stem/span matching, coverage intersection**: bitset AND/popcount is GPU-friendly, but the inputs
  (requirements × spans, tests × covered lines) for real repos are 10^3–10^5 elements. That is the same
  regime where the closure lost by 20–180x. They should be revisited only together with the closure,
  once there is a resident device (section 7).

## 7. Recommendation

**Do not ship the GPU path in the npm package now.** Evidence:

1. Real inventories (this repo: 3k files; largest synthetic UKit bench: 60k nodes) are 100x or more below the
   measured break-even of about 500k nodes, and that break-even holds only with a warm, resident device.
2. `ukit-native` is a one-shot process by design (UVE-KERNEL-DECISIONS: warm coordinator/daemon not
   adopted). Each call would pay device init (9–14 ms) plus graph upload, which pushes the break-even past 4M nodes.
3. The closure is about 0.2% of the native op's cost. Even a GPU that cost nothing would save about 0.2 ms out of about 95 ms.
4. Adding `wgpu` adds a large dependency tree (Metal/Vulkan/DX12 backends, naga) to 9 prebuild targets
   and grows the binary size and the supply-chain surface. That cost buys no measured benefit.

When to revisit:

- a user inventory with ≥ 500k nodes in the import graph **and** a resident kernel process (daemon/LSP-style)
  that keeps the device and graph uploaded. Both conditions must hold. The machine profile (section 3) is
  the mechanism that would decide this per machine automatically.
- Better wins first: the measured cost is hashing and I/O. Incremental hashing (stat-gated), fewer
  spawns, and a smaller request payload are all CPU-side and help every machine.

## 8. What was verified vs not

| Claim | Status |
|---|---|
| wgpu 25 builds offline-capable (deps fetched once) and runs on macOS arm64 / Metal | verified (Apple M4) |
| GPU closure == CPU closure, bit for bit, 1k–4M nodes, 1/10/100 seeds | verified on Metal only |
| Break-even numbers | Apple M4 only; integrated GPU with unified memory (no PCIe copy) |
| Linux / Vulkan | **unverified**: not built or run |
| Windows / DX12 or Vulkan | **unverified**: not built or run |
| Discrete GPUs (PCIe upload costs more, compute is faster) | **unverified**: break-even could move either way |
| Bulk hashing, stem matching, coverage intersection on GPU | not implemented; expectations only (section 6) |
| Machine profile file, dispatcher, GPU lease in `uve-slots` | design only; no code |

Reproduce:

```bash
cd native/spikes/ukit-accel
PATH=$HOME/.cargo/bin:$PATH cargo build --release
./target/release/ukit-accel probe
./target/release/ukit-accel bench --runs 7                       # 1k..250k nodes, 1/10/100 seeds
./target/release/ukit-accel bench --runs 5 --sizes 500000,1000000,2000000,4000000
node measure-real.mjs ../../.. 7                                 # needs .cache/index (refresh-index.mjs)
```
