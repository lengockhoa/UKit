// Throwaway: Salsa 0.18 vs explicit reverse-graph on the same DAG workload (not shipped).
use salsa::Setter;
use std::time::Instant;

#[salsa::input]
struct Module { hash: u64, #[return_ref] deps: Vec<usize> }

#[salsa::input]
struct Graph { #[return_ref] modules: Vec<Module> }

#[salsa::db]
#[derive(Default, Clone)]
struct Db { storage: salsa::Storage<Self> }
#[salsa::db]
impl salsa::Database for Db { fn salsa_event(&self, _e: &dyn Fn() -> salsa::Event) {} }

// tainted(i) = hash differs from baseline OR any dep tainted.  baseline hash == 0 means "unchanged".
#[salsa::tracked]
fn tainted(db: &dyn salsa::Database, g: Graph, i: usize) -> bool {
    let m = g.modules(db)[i];
    if m.hash(db) != 0 { return true; }
    for &d in m.deps(db) { if tainted(db, g, d) { return true; } }
    false
}

fn build(n: usize) -> (Vec<Vec<usize>>, Vec<Vec<usize>>) {
    let mut deps = vec![vec![]; n]; let mut rev = vec![vec![]; n];
    for i in 1..n { for d in [(i.wrapping_mul(2654435761) >> 5) % i, (i.wrapping_mul(40503) >> 3) % i] { deps[i].push(d); rev[d].push(i); } }
    (deps, rev)
}

fn main() {
    for n in [12_000usize, 60_000, 120_000] {
        let (deps, rev) = build(n);
        // explicit
        let t = Instant::now();
        let mut seen = vec![false; n]; let mut st = vec![0usize]; seen[0] = true; let mut c = 0;
        while let Some(x) = st.pop() { c += 1; for &p in &rev[x] { if !seen[p] { seen[p] = true; st.push(p); } } }
        let explicit_us = t.elapsed().as_micros();
        // salsa
        let mut db = Db::default();
        let t = Instant::now();
        let mods: Vec<Module> = (0..n).map(|i| Module::new(&db, 0, deps[i].clone())).collect();
        let g = Graph::new(&db, mods.clone());
        let build_ms = t.elapsed().as_millis();
        let t = Instant::now();
        let cold = (0..n).filter(|&i| tainted(&db, g, i)).count();
        let cold_ms = t.elapsed().as_millis();
        mods[0].set_hash(&mut db).to(1);
        let t = Instant::now();
        let after = (0..n).filter(|&i| tainted(&db, g, i)).count();
        let incr_ms = t.elapsed().as_millis();
        let rss = std::process::Command::new("ps").args(["-o", "rss=", "-p", &std::process::id().to_string()]).output().map(|o| String::from_utf8_lossy(&o.stdout).trim().parse::<u64>().unwrap_or(0) / 1024).unwrap_or(0);
        println!("{{\"nodes\":{n},\"explicitClosureUs\":{explicit_us},\"explicitAffected\":{c},\"salsaInputBuildMs\":{build_ms},\"salsaColdMs\":{cold_ms},\"salsaColdTainted\":{cold},\"salsaOneChangeMs\":{incr_ms},\"salsaAfterTainted\":{after},\"processRssMB\":{rss}}}");
    }
}
