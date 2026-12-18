//! ukit-accel spike: is a GPU (wgpu: Metal / Vulkan / DX12) reverse-reachability closure
//! worth shipping in the UVE kernel?  Not part of the shipping native workspace.
//!
//!   ukit-accel probe                 -> JSON: CPU topology + every wgpu adapter/backend
//!   ukit-accel bench [--runs N] [--sizes a,b,..] [--seeds a,b,..]
//!                                    -> JSON: CPU vs GPU timings, GPU==CPU checked exactly
//!
//! Correctness contract: the closure is a SET (bitset). CPU and GPU results are compared
//! word-for-word; any mismatch aborts with exit code 2. Verification never depends on the device.

use rayon::prelude::*;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Instant;
use wgpu::util::DeviceExt;

// ------------------------------------------------------------------ synthetic graph

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // splitmix64 - deterministic, dependency-free
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: u64) -> u64 { self.next() % n.max(1) }
}

/// Reverse import graph in CSR form: importers of u = idx[off[u]..off[u+1]].
struct Csr { n: usize, off: Vec<u32>, idx: Vec<u32> }

/// DAG shaped like a source tree: node i imports 4..12 (avg 8) earlier nodes, 70% from a
/// local window (same package), 30% uniformly (shared utils / core). Returns the REVERSE CSR.
fn synth(n: usize, seed: u64) -> (Csr, usize) {
    let mut rng = Rng(seed);
    let mut fwd: Vec<(u32, u32)> = Vec::with_capacity(n * 8);
    for i in 1..n as u64 {
        let d = 4 + rng.below(9);
        for _ in 0..d {
            let t = if rng.below(10) < 7 { i - 1 - rng.below(i.min(256)) } else { rng.below(i) };
            fwd.push((i as u32, t as u32)); // i imports t
        }
    }
    fwd.sort_unstable();
    fwd.dedup();
    let edges = fwd.len();
    let mut deg = vec![0u32; n + 1];
    for &(_, t) in &fwd { deg[t as usize + 1] += 1; }
    for k in 0..n { deg[k + 1] += deg[k]; }
    let off = deg.clone();
    let mut fill = deg;
    let mut idx = vec![0u32; edges];
    for &(i, t) in &fwd { idx[fill[t as usize] as usize] = i; fill[t as usize] += 1; }
    (Csr { n, off, idx }, edges)
}

fn words(n: usize) -> usize { n.div_ceil(32) }

// ------------------------------------------------------------------ CPU implementations

fn cpu_seq(g: &Csr, seeds: &[u32]) -> Vec<u32> {
    let mut vis = vec![0u32; words(g.n)];
    let mut stack: Vec<u32> = Vec::new();
    for &s in seeds { if vis[s as usize >> 5] & (1 << (s & 31)) == 0 { vis[s as usize >> 5] |= 1 << (s & 31); stack.push(s); } }
    while let Some(u) = stack.pop() {
        for &v in &g.idx[g.off[u as usize] as usize..g.off[u as usize + 1] as usize] {
            let m = 1u32 << (v & 31);
            if vis[v as usize >> 5] & m == 0 { vis[v as usize >> 5] |= m; stack.push(v); }
        }
    }
    vis
}

/// Level-synchronous frontier expansion on all cores (same algorithm as the shader).
fn cpu_par(g: &Csr, seeds: &[u32]) -> Vec<u32> {
    let vis: Vec<AtomicU32> = (0..words(g.n)).map(|_| AtomicU32::new(0)).collect();
    let mut frontier: Vec<u32> = Vec::new();
    for &s in seeds {
        let m = 1u32 << (s & 31);
        if vis[s as usize >> 5].fetch_or(m, Ordering::Relaxed) & m == 0 { frontier.push(s); }
    }
    while !frontier.is_empty() {
        frontier = frontier.par_iter().flat_map_iter(|&u| {
            let vis = &vis;
            g.idx[g.off[u as usize] as usize..g.off[u as usize + 1] as usize].iter().copied().filter(move |&v| {
                let m = 1u32 << (v & 31);
                vis[v as usize >> 5].fetch_or(m, Ordering::Relaxed) & m == 0
            })
        }).collect();
    }
    vis.into_iter().map(|a| a.into_inner()).collect()
}

// ------------------------------------------------------------------ GPU implementation

struct Gpu { device: wgpu::Device, queue: wgpu::Queue, info: wgpu::AdapterInfo, clear: wgpu::ComputePipeline, expand: wgpu::ComputePipeline, layout: wgpu::BindGroupLayout }

fn gpu_init() -> Result<Gpu, String> {
    let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor { backends: wgpu::Backends::all(), ..Default::default() });
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance, force_fallback_adapter: false, compatible_surface: None,
    })).map_err(|e| format!("no adapter: {e}"))?;
    let info = adapter.get_info();
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        label: Some("ukit-accel"), required_features: wgpu::Features::empty(), required_limits: adapter.limits(),
        memory_hints: wgpu::MemoryHints::Performance, trace: wgpu::Trace::Off,
    })).map_err(|e| format!("request_device: {e}"))?;
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("closure"), source: wgpu::ShaderSource::Wgsl(include_str!("closure.wgsl").into()) });
    let ro = |b: u32| wgpu::BindGroupLayoutEntry { binding: b, visibility: wgpu::ShaderStages::COMPUTE, ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Storage { read_only: true }, has_dynamic_offset: false, min_binding_size: None }, count: None };
    let rw = |b: u32| wgpu::BindGroupLayoutEntry { binding: b, visibility: wgpu::ShaderStages::COMPUTE, ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Storage { read_only: false }, has_dynamic_offset: false, min_binding_size: None }, count: None };
    let uni = wgpu::BindGroupLayoutEntry { binding: 6, visibility: wgpu::ShaderStages::COMPUTE, ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None }, count: None };
    let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: None, entries: &[ro(0), ro(1), rw(2), ro(3), rw(4), rw(5), uni] });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: None, bind_group_layouts: &[&layout], push_constant_ranges: &[] });
    let mk = |entry: &str| device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor { label: Some(entry), layout: Some(&pl), module: &module, entry_point: Some(entry), compilation_options: Default::default(), cache: None });
    let clear = mk("clear_next");
    let expand = mk("expand");
    Ok(Gpu { device, queue, info, clear, expand, layout })
}

/// Graph resident on the device (uploaded once per inventory snapshot).
struct GpuGraph { off: wgpu::Buffer, idx: wgpu::Buffer, n: u32, words: u32 }

fn gpu_upload_graph(gpu: &Gpu, g: &Csr) -> GpuGraph {
    let s = wgpu::BufferUsages::STORAGE;
    let idx: &[u32] = if g.idx.is_empty() { &[0] } else { &g.idx };
    GpuGraph {
        off: gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("off"), contents: bytemuck::cast_slice(&g.off), usage: s }),
        idx: gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("idx"), contents: bytemuck::cast_slice(idx), usage: s }),
        n: g.n as u32, words: words(g.n) as u32,
    }
}

const LEVELS_PER_SUBMIT: u32 = 16;

/// One closure query: upload seeds, iterate levels in batches, download the visited bitset.
fn gpu_closure(gpu: &Gpu, gg: &GpuGraph, seeds: &[u32]) -> (Vec<u32>, u32) {
    let d = &gpu.device;
    let w = gg.words as usize;
    let mut init = vec![0u32; w];
    for &s in seeds { init[s as usize >> 5] |= 1 << (s & 31); }
    let st = wgpu::BufferUsages::STORAGE;
    let visited = d.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("visited"), contents: bytemuck::cast_slice(&init), usage: st | wgpu::BufferUsages::COPY_SRC });
    let a = d.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("fa"), contents: bytemuck::cast_slice(&init), usage: st });
    let b = d.create_buffer(&wgpu::BufferDescriptor { label: Some("fb"), size: (w * 4) as u64, usage: st, mapped_at_creation: false });
    let counters = d.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("counters"), contents: bytemuck::cast_slice(&[0u32; 4]), usage: st | wgpu::BufferUsages::COPY_SRC });
    let params = d.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("params"), contents: bytemuck::cast_slice(&[gg.n, gg.words, 0, 0]), usage: wgpu::BufferUsages::UNIFORM });
    let bg = |cur: &wgpu::Buffer, next: &wgpu::Buffer| d.create_bind_group(&wgpu::BindGroupDescriptor { label: None, layout: &gpu.layout, entries: &[
        wgpu::BindGroupEntry { binding: 0, resource: gg.off.as_entire_binding() },
        wgpu::BindGroupEntry { binding: 1, resource: gg.idx.as_entire_binding() },
        wgpu::BindGroupEntry { binding: 2, resource: visited.as_entire_binding() },
        wgpu::BindGroupEntry { binding: 3, resource: cur.as_entire_binding() },
        wgpu::BindGroupEntry { binding: 4, resource: next.as_entire_binding() },
        wgpu::BindGroupEntry { binding: 5, resource: counters.as_entire_binding() },
        wgpu::BindGroupEntry { binding: 6, resource: params.as_entire_binding() },
    ] });
    let groups = [bg(&a, &b), bg(&b, &a)];
    let rb_ctr = d.create_buffer(&wgpu::BufferDescriptor { label: None, size: 16, usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
    let wg_nodes = gg.n.div_ceil(256);
    let wg_words = gg.words.div_ceil(256);
    let mut level = 0u32;
    loop {
        let mut enc = d.create_command_encoder(&Default::default());
        for _ in 0..LEVELS_PER_SUBMIT {
            let g = &groups[(level & 1) as usize];
            let mut p = enc.begin_compute_pass(&Default::default());
            p.set_bind_group(0, g, &[]);
            p.set_pipeline(&gpu.clear);
            p.dispatch_workgroups(wg_words, 1, 1);
            drop(p);
            let mut p = enc.begin_compute_pass(&Default::default());
            p.set_bind_group(0, g, &[]);
            p.set_pipeline(&gpu.expand);
            p.dispatch_workgroups(wg_nodes, 1, 1);
            drop(p);
            level += 1;
        }
        enc.copy_buffer_to_buffer(&counters, 0, &rb_ctr, 0, 16);
        gpu.queue.submit([enc.finish()]);
        let c = read_u32(gpu, &rb_ctr);
        if c[1] == 0 { break; } // latest level added nothing => frontier empty => fixpoint
    }
    let rb = d.create_buffer(&wgpu::BufferDescriptor { label: None, size: (w * 4) as u64, usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
    let mut enc = d.create_command_encoder(&Default::default());
    enc.copy_buffer_to_buffer(&visited, 0, &rb, 0, (w * 4) as u64);
    gpu.queue.submit([enc.finish()]);
    (read_u32(gpu, &rb), level)
}

fn read_u32(gpu: &Gpu, buf: &wgpu::Buffer) -> Vec<u32> {
    let slice = buf.slice(..);
    slice.map_async(wgpu::MapMode::Read, |r| r.expect("map"));
    gpu.device.poll(wgpu::PollType::Wait).expect("poll");
    let v = bytemuck::cast_slice::<u8, u32>(&slice.get_mapped_range()).to_vec();
    buf.unmap();
    v
}

// ------------------------------------------------------------------ probe

fn sysctl(k: &str) -> Option<Value> {
    let o = std::process::Command::new("sysctl").args(["-n", k]).output().ok()?;
    if !o.status.success() { return None; }
    let s = String::from_utf8_lossy(&o.stdout).trim().to_string();
    Some(s.parse::<u64>().map(Value::from).unwrap_or(Value::from(s)))
}

fn probe() -> Value {
    let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor { backends: wgpu::Backends::all(), ..Default::default() });
    let adapters: Vec<Value> = instance.enumerate_adapters(wgpu::Backends::all()).into_iter().map(|a| {
        let i = a.get_info();
        let l = a.limits();
        json!({ "name": i.name, "backend": format!("{:?}", i.backend), "deviceType": format!("{:?}", i.device_type),
                "vendor": i.vendor, "device": i.device, "driver": i.driver, "driverInfo": i.driver_info,
                "maxStorageBufferBindingSize": l.max_storage_buffer_binding_size, "maxComputeWorkgroupsPerDimension": l.max_compute_workgroups_per_dimension })
    }).collect();
    let mut cpu = json!({ "logical": std::thread::available_parallelism().map(|n| n.get()).unwrap_or(0), "os": std::env::consts::OS, "arch": std::env::consts::ARCH });
    if cfg!(target_os = "macos") {
        for (k, key) in [("brand", "machdep.cpu.brand_string"), ("pCores", "hw.perflevel0.physicalcpu"), ("eCores", "hw.perflevel1.physicalcpu"), ("memBytes", "hw.memsize")] {
            if let Some(v) = sysctl(key) { cpu[k] = v; }
        }
    }
    json!({ "tool": "ukit-accel", "wgpu": "25", "cpu": cpu, "adapters": adapters })
}

// ------------------------------------------------------------------ bench

fn median(mut v: Vec<f64>) -> f64 { v.sort_by(|a, b| a.partial_cmp(b).unwrap()); let n = v.len(); if n % 2 == 1 { v[n / 2] } else { (v[n / 2 - 1] + v[n / 2]) / 2.0 } }
fn ms(t: Instant) -> f64 { t.elapsed().as_secs_f64() * 1e3 }
fn r3(x: f64) -> f64 { (x * 1000.0).round() / 1000.0 }
fn popcount(v: &[u32]) -> u64 { v.iter().map(|w| w.count_ones() as u64).sum() }

fn arg<'a>(args: &'a [String], k: &str) -> Option<&'a str> { args.iter().position(|a| a == k).and_then(|i| args.get(i + 1)).map(|s| s.as_str()) }
fn list(s: &str) -> Vec<usize> { s.split(',').filter_map(|x| x.trim().parse().ok()).collect() }

fn bench(args: &[String]) -> Result<Value, String> {
    let runs: usize = arg(args, "--runs").and_then(|s| s.parse().ok()).unwrap_or(7).max(5);
    let sizes = list(arg(args, "--sizes").unwrap_or("1000,10000,50000,100000,250000"));
    let seed_counts = list(arg(args, "--seeds").unwrap_or("1,10,100"));
    let t = Instant::now();
    let gpu = gpu_init()?;
    let gpu_init_ms = ms(t);
    let mut rows = Vec::new();
    for &n in &sizes {
        let t = Instant::now();
        let (g, edges) = synth(n, 0xC0FFEE ^ n as u64);
        let build_ms = ms(t);
        // graph upload is a one-time cost per inventory snapshot; measured separately (median)
        let mut up = Vec::new();
        let mut gg = None;
        for _ in 0..runs { let t = Instant::now(); let x = gpu_upload_graph(&gpu, &g); gpu.queue.submit([]); gpu.device.poll(wgpu::PollType::Wait).ok(); up.push(ms(t)); gg = Some(x); }
        let gg = gg.unwrap();
        for &k in &seed_counts {
            let mut rng = Rng(0xBEEF ^ (n as u64) << 8 ^ k as u64);
            // seeds drawn from the lower half (library/core files) so closures are non-trivial;
            // every run uses a different seed set; all three engines see the same seeds.
            let seed_sets: Vec<Vec<u32>> = (0..runs).map(|_| (0..k).map(|_| rng.below((n / 2).max(1) as u64) as u32).collect()).collect();
            gpu_closure(&gpu, &gg, &seed_sets[0]); // warm pipelines / driver caches
            let (mut seq, mut par, mut gq, mut levels, mut reach) = (vec![], vec![], vec![], vec![], vec![]);
            for s in &seed_sets {
                let t = Instant::now(); let a = cpu_seq(&g, s); seq.push(ms(t));
                let t = Instant::now(); let b = cpu_par(&g, s); par.push(ms(t));
                let t = Instant::now(); let (c, lv) = gpu_closure(&gpu, &gg, s); gq.push(ms(t));
                if a != b || a != c {
                    return Err(format!("MISMATCH n={n} seeds={k}: seq={} par={} gpu={}", popcount(&a), popcount(&b), popcount(&c)));
                }
                levels.push(lv as f64); reach.push(popcount(&a) as f64);
            }
            let (ms_seq, ms_par, ms_gpu, ms_up) = (median(seq), median(par), median(gq), median(up.clone()));
            let cpu_best = ms_seq.min(ms_par);
            rows.push(json!({
                "nodes": n, "edges": edges, "seeds": k, "runs": runs, "graphBuildMs": r3(build_ms),
                "medianReached": median(reach), "medianLevelsDispatched": median(levels),
                "cpuSeqMs": r3(ms_seq), "cpuParMs": r3(ms_par), "cpuBestMs": r3(cpu_best),
                "gpuQueryMs": r3(ms_gpu), "gpuGraphUploadMs": r3(ms_up), "gpuColdMs": r3(ms_gpu + ms_up),
                "gpuVsCpuBestQuery": r3(cpu_best / ms_gpu), "gpuVsCpuBestCold": r3(cpu_best / (ms_gpu + ms_up)),
                "identical": true,
            }));
            eprintln!("n={n:>6} seeds={k:>3} seq={ms_seq:>8.3} par={ms_par:>8.3} gpu={ms_gpu:>8.3} (+upload {ms_up:.3}) reached~{}", rows.last().unwrap()["medianReached"]);
        }
    }
    Ok(json!({ "tool": "ukit-accel bench", "probe": probe(), "adapterUsed": { "name": gpu.info.name, "backend": format!("{:?}", gpu.info.backend) },
               "gpuInitMs": r3(gpu_init_ms), "levelsPerSubmit": LEVELS_PER_SUBMIT, "graph": "synthetic DAG, out-degree 4..12 (avg~8), 70% local window 256 / 30% uniform; reverse CSR",
               "timing": "wall clock; gpuQueryMs = seed upload + all level dispatches + per-batch counter readback + visited-bitset download; graph upload reported separately (once per inventory snapshot)",
               "rows": rows }))
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(|s| s.as_str()) {
        Some("probe") => println!("{}", serde_json::to_string_pretty(&probe()).unwrap()),
        Some("bench") => match bench(&args) {
            Ok(v) => println!("{}", serde_json::to_string_pretty(&v).unwrap()),
            Err(e) => { eprintln!("ukit-accel: {e}"); std::process::exit(2); }
        },
        _ => { eprintln!("usage: ukit-accel probe | bench [--runs N] [--sizes a,b] [--seeds a,b]"); std::process::exit(1); }
    }
}
