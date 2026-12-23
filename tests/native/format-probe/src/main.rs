// format-probe <source dir>: content digests (SHA-256 as the kernel uses it, BLAKE3) over the real files of a tree, and the
// kernel's impact request in JSON, MessagePack and bincode at three plan sizes. Prints one JSON object; medians of 9 rounds.
use serde::{Deserialize, Serialize};
use sha2::Digest;
use std::{fs, path::Path, time::Instant};

#[derive(Serialize, Deserialize, PartialEq, Clone)]
struct Edge { from: String, to: String, kind: String }
#[derive(Serialize, Deserialize, PartialEq, Clone)]
struct Request { v: u32, request_id: String, op: String, root: String, files: Vec<String>, edges: Vec<Edge> }

fn walk(d: &Path, out: &mut Vec<Vec<u8>>) {
    let mut names: Vec<_> = fs::read_dir(d).unwrap().map(|e| e.unwrap().path()).collect(); names.sort();
    for p in names { if p.is_symlink() { continue } if p.is_dir() { walk(&p, out) } else if let Ok(b) = fs::read(&p) { out.push(b) } }
}
fn median(mut f: impl FnMut()) -> f64 {
    let mut t: Vec<f64> = (0..9).map(|_| { let s = Instant::now(); f(); s.elapsed().as_secs_f64() * 1e3 }).collect();
    t.sort_by(|a, b| a.partial_cmp(b).unwrap()); (t[4] * 1000.0).round() / 1000.0
}
fn request(tests: usize) -> Request {
    let mods = tests / 5; let mut files = vec![]; let mut edges = vec![];
    let e = |from: &str, to: String| Edge { from: from.into(), to, kind: "import".into() };
    for i in 0..mods { let f = format!("src/m{i}.js"); edges.push(e(&f, format!("./m{}", (i * 7 + 1) % mods))); edges.push(e(&f, format!("./m{}", (i * 13 + 5) % mods))); files.push(f); }
    for t in 0..tests { let f = format!("tests/t{t}.test.js"); for k in [t, t * 3 + 1, t * 11 + 2] { edges.push(e(&f, format!("../src/m{}.js", k % mods))); } files.push(f); }
    Request { v: 2, request_id: "b".into(), op: "impact".into(), root: "/p".into(), files, edges }
}
fn main() {
    let dir = std::env::args().nth(1).expect("source dir"); let mut files = vec![]; walk(Path::new(&dir), &mut files);
    let bytes: usize = files.iter().map(Vec::len).sum(); let mut sink = 0u8;
    let sha = median(|| for f in &files { sink ^= sha2::Sha256::digest(f)[0] });
    let b3 = median(|| for f in &files { sink ^= blake3::hash(f).as_bytes()[0] });
    let big = vec![7u8; 16 << 20];
    let sha_big = median(|| sink ^= sha2::Sha256::digest(&big)[0]); let b3_big = median(|| sink ^= blake3::hash(&big).as_bytes()[0]);
    let mut formats = vec![];
    for tests in [10_000usize, 50_000, 100_000] {
        let r = request(tests);
        let (j, m, b) = (serde_json::to_vec(&r).unwrap(), rmp_serde::to_vec_named(&r).unwrap(), bincode::serialize(&r).unwrap());
        assert!(serde_json::from_slice::<Request>(&j).unwrap() == r && rmp_serde::from_slice::<Request>(&m).unwrap() == r && bincode::deserialize::<Request>(&b).unwrap() == r);
        let cell = |bytes: usize, enc: f64, dec: f64| serde_json::json!({ "bytes": bytes, "encodeMs": enc, "decodeMs": dec });
        formats.push(serde_json::json!({ "tests": tests, "edges": r.edges.len(),
            "json": cell(j.len(), median(|| sink ^= serde_json::to_vec(&r).unwrap()[0]), median(|| sink ^= serde_json::from_slice::<Request>(&j).unwrap().v as u8)),
            "messagepack": cell(m.len(), median(|| sink ^= rmp_serde::to_vec_named(&r).unwrap()[0]), median(|| sink ^= rmp_serde::from_slice::<Request>(&m).unwrap().v as u8)),
            "bincode": cell(b.len(), median(|| sink ^= bincode::serialize(&r).unwrap()[0]), median(|| sink ^= bincode::deserialize::<Request>(&b).unwrap().v as u8)) }));
    }
    println!("{}", serde_json::json!({ "digest": { "files": files.len(), "bytes": bytes, "sha256Ms": sha, "blake3Ms": b3, "sha256Mb16Ms": sha_big, "blake3Mb16Ms": b3_big }, "ipc": formats, "sink": sink }));
}
