// Reverse-reachability closure as level-synchronous bitset frontier expansion.
// Graph is the REVERSE import graph in CSR form: importers of node u are
// rev_idx[rev_off[u] .. rev_off[u+1]].  Result = visited bitset (seeds included).
// Bit-identical to the CPU BFS: the result is a set; insertion order is irrelevant
// and atomicOr is idempotent, so scheduling cannot change the answer.

struct Params { n: u32, words: u32, pad0: u32, pad1: u32 };

@group(0) @binding(0) var<storage, read> rev_off: array<u32>;
@group(0) @binding(1) var<storage, read> rev_idx: array<u32>;
@group(0) @binding(2) var<storage, read_write> visited: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read> cur: array<u32>;
@group(0) @binding(4) var<storage, read_write> next: array<atomic<u32>>;
// counters[0] = total nodes added, counters[1] = nodes added in the latest level
@group(0) @binding(5) var<storage, read_write> counters: array<atomic<u32>>;
@group(0) @binding(6) var<uniform> params: Params;

var<workgroup> wg_added: atomic<u32>;

// Zero the next frontier (it was the frontier two levels ago) and the per-level counter.
@compute @workgroup_size(256)
fn clear_next(@builtin(global_invocation_id) gid: vec3<u32>) {
  let w = gid.x;
  if (w == 0u) { atomicStore(&counters[1], 0u); }
  if (w < params.words) { atomicStore(&next[w], 0u); }
}

@compute @workgroup_size(256)
fn expand(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_index) lid: u32) {
  if (lid == 0u) { atomicStore(&wg_added, 0u); }
  workgroupBarrier();
  let u = gid.x;
  if (u < params.n) {
    let bit = 1u << (u & 31u);
    if ((cur[u >> 5u] & bit) != 0u) {
      let lo = rev_off[u];
      let hi = rev_off[u + 1u];
      var added = 0u;
      for (var k = lo; k < hi; k = k + 1u) {
        let v = rev_idx[k];
        let m = 1u << (v & 31u);
        let old = atomicOr(&visited[v >> 5u], m);
        if ((old & m) == 0u) {
          atomicOr(&next[v >> 5u], m);
          added = added + 1u;
        }
      }
      if (added != 0u) { atomicAdd(&wg_added, added); }
    }
  }
  workgroupBarrier();
  if (lid == 0u) {
    let a = atomicLoad(&wg_added);
    if (a != 0u) { atomicAdd(&counters[0], a); atomicAdd(&counters[1], a); }
  }
}
