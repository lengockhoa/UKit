//! `schedule`: turns the tests of one run, with their priorities, into the
//! batches that are executed, within the limits of the machine. One request,
//! one answer: it starts nothing and keeps nothing.
//!
//! Limits: files per batch and worker (`fileSlots`, a heavy file takes more
//! than one), cases per batch (`caseCap` of a file), predicted peak memory
//! (`memoryMb`), workers side by side, and resources only so many files may
//! use at the same time (`shared`). Priorities: `tier` (0 = failed last time
//! ... 5 = nothing known) and `rank` (place in the order of the plan). Among
//! equals the longest chain starts first: a chain is one file, or all files
//! of one exclusive resource, because those can only run one after another.
//!
//! It never drops a file: each one is in exactly one batch, or its cases are
//! spread over consecutive parts. `planBatches` in test-batches.mjs answers
//! the same request where no native binary runs; parity tests compare both.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet, VecDeque};

use serde::Deserialize;
use serde_json::{json, Value};

use crate::protocol::{error, PROTOCOL_VERSION};

pub const MAX_FILES: usize = 200_000;
const MAX_WORKERS: usize = 1024;
/// About what one more test process costs. Below that much gain the files of an
/// exclusive resource stay in the batch of the others.
const EXTRA_PROCESS_MS: f64 = 2000.0;
/// The tier of a file nothing is known about; lower runs earlier.
const REST: u32 = 5;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleFile {
    pub file: String,
    pub category: String,
    #[serde(default)]
    pub area: String,
    /// `None`: the number of cases is not known before the file runs.
    #[serde(default)]
    pub cases: Option<f64>,
    pub case_cap: f64,
    pub file_budget: f64,
    #[serde(default = "one")]
    pub weight: f64,
    #[serde(default)]
    pub known_mb: Option<f64>,
    pub est_mb: f64,
    #[serde(default)]
    pub ms: Option<f64>,
    /// Runs in a process of its own (it leaves state behind, e2e ...).
    #[serde(default)]
    pub alone: bool,
    /// Case ids that can be selected one by one; only those can be split.
    #[serde(default)]
    pub ids: Option<usize>,
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub risky: bool,
    #[serde(default = "rest")]
    pub tier: u32,
    #[serde(default)]
    pub rank: usize,
}

fn one() -> f64 {
    1.0
}
fn rest() -> u32 {
    REST
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Limits {
    pub workers: usize,
    pub file_slots: f64,
    pub memory_mb: f64,
    /// A batch is not closed for its duration below this much work.
    pub min_batch_ms: f64,
}

/// At most `most` of the files below `prefixes` may run at the same time.
#[derive(Deserialize)]
pub struct Shared {
    pub prefixes: Vec<String>,
    pub most: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleRequest {
    pub files: Vec<ScheduleFile>,
    pub limits: Limits,
    #[serde(default)]
    pub shared: Vec<Shared>,
    /// Files with one fixture key run together and no other file joins them.
    #[serde(default)]
    pub by_key: bool,
    /// The batches run in a worker that is kept, so risky files run alone.
    #[serde(default)]
    pub persistent: bool,
    #[serde(default)]
    pub split_oversized: bool,
    /// `rank` holds the order of a plan (0 for every file otherwise).
    #[serde(default)]
    pub ranked: bool,
    /// The rank of a batch that has no rank of its own.
    #[serde(default)]
    pub rank_end: usize,
}

#[derive(Clone, Default)]
struct Batch {
    files: Vec<usize>,
    cases: Option<f64>,
    categories: Vec<String>,
    mem_mb: Option<f64>,
    solo: bool,
    workers: Option<usize>,
    est_ms: Option<f64>,
    key: Option<String>,
    reuse: bool,
    /// part, of, first id, end id
    split: Option<(usize, usize, usize, usize)>,
    slots: f64,
    ms: f64,
    mems: Vec<f64>,
    ests: Vec<f64>,
    /// The longest chain that starts with this batch.
    chain: f64,
}

/// What is placed at once: a file, or short files of one chain in a row.
struct Link {
    files: Vec<(usize, f64)>,
    /// Which exclusive resource the files hold; `None` for a free file.
    holds: Option<usize>,
    /// This link and everything of its chain after it.
    chain: f64,
}

/// JavaScript orders strings by UTF-16 unit; both planners must agree.
pub(crate) fn text_order(a: &str, b: &str) -> Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}
fn number(a: f64, b: f64) -> Ordering {
    a.partial_cmp(&b).unwrap_or(Ordering::Equal)
}
fn largest_first(v: &[f64]) -> Vec<f64> {
    let mut s = v.to_vec();
    s.sort_by(|a, b| number(*b, *a));
    s
}

struct Planner<'a> {
    req: &'a ScheduleRequest,
    w: usize,
    cap: f64,
}

impl Planner<'_> {
    fn file(&self, i: usize) -> &ScheduleFile {
        &self.req.files[i]
    }
    fn is_solo(&self, f: &ScheduleFile) -> bool {
        f.alone
            || (self.req.persistent && f.risky)
            || f.known_mb.map_or(false, |mb| mb >= self.req.limits.memory_mb / 2.0)
    }
    /// Only `workers` files run at once, so only that many peaks add up.
    fn predicted_mb(&self, mems: &[f64]) -> f64 {
        if self.w == 1 {
            return mems.iter().sum();
        }
        largest_first(mems).iter().take(self.w).sum()
    }
    fn fits(&self, b: &Batch, f: &ScheduleFile) -> bool {
        if b.slots + f.weight > self.cap {
            return false;
        }
        if let (Some(have), Some(more)) = (b.cases, f.cases) {
            if have + more > f.case_cap {
                return false;
            }
        }
        match f.known_mb {
            None => true,
            Some(mb) => {
                let mut mems = b.mems.clone();
                mems.push(mb);
                self.predicted_mb(&mems) <= self.req.limits.memory_mb
            }
        }
    }
    fn open(&self, f: &ScheduleFile) -> Batch {
        Batch { cases: f.cases.map(|_| 0.0), ..Batch::default() }
    }
    fn add(&self, b: &mut Batch, i: usize, ms: Option<f64>) {
        let f = self.file(i);
        b.files.push(i);
        b.slots += f.weight;
        b.cases = match (b.cases, f.cases) {
            (Some(x), Some(y)) => Some(x + y),
            _ => None,
        };
        if !b.categories.contains(&f.category) {
            b.categories.push(f.category.clone());
        }
        if let Some(mb) = f.known_mb {
            b.mems.push(mb);
            b.mem_mb = Some(b.mem_mb.unwrap_or(0.0) + mb);
        }
        b.ests.push(f.est_mb);
        b.ms += ms.unwrap_or(0.0);
    }
    /// As many files side by side as memory holds; at least one.
    fn side_by_side(&self, ests: &[f64]) -> usize {
        let (mut n, mut sum) = (0, 0.0);
        for mb in largest_first(ests).into_iter().take(self.w) {
            sum += mb;
            if n > 0 && sum > self.req.limits.memory_mb {
                break;
            }
            n += 1;
        }
        n
    }
    fn close(&self, mut b: Batch) -> Batch {
        if self.w > 1 {
            b.workers = Some(self.side_by_side(&b.ests));
            b.est_ms = (b.ms > 0.0).then_some(b.ms);
        }
        b
    }
    fn single(&self, i: usize) -> Batch {
        let f = self.file(i);
        Batch {
            files: vec![i],
            cases: f.cases,
            categories: vec![f.category.clone()],
            mem_mb: f.known_mb,
            solo: true,
            workers: (self.w > 1).then_some(1),
            ..Batch::default()
        }
    }
    /// Consecutive parts of one file that holds more cases than a batch may.
    fn parts(&self, i: usize) -> Vec<Batch> {
        let f = self.file(i);
        let (Some(ids), Some(cases)) = (f.ids, f.cases) else { return vec![] };
        if !self.req.split_oversized || ids == 0 || cases <= f.case_cap || cases <= f.file_budget {
            return vec![];
        }
        let of = (ids as f64 / f.case_cap).ceil().max(1.0) as usize;
        let size = (ids + of - 1) / of;
        (0..of)
            .map(|p| {
                let (from, to) = ((p * size).min(ids), ((p + 1) * size).min(ids));
                Batch {
                    cases: Some((to - from) as f64),
                    mem_mb: None,
                    split: Some((p + 1, of, from, to)),
                    ..self.single(i)
                }
            })
            .collect()
    }
    /// The exclusive resource of each file of the pool, where at least two of
    /// them hold it. Resources with a file in common count as one.
    fn holders(&self, pool: &[(usize, f64)]) -> Vec<Option<usize>> {
        let mut held: Vec<Option<usize>> = vec![None; pool.len()];
        for (r, s) in self.req.shared.iter().enumerate().filter(|(_, s)| s.most == 1) {
            let users: Vec<usize> =
                (0..pool.len()).filter(|&k| s.prefixes.iter().any(|p| self.file(pool[k].0).file.starts_with(p.as_str()))).collect();
            if users.len() < 2 {
                continue;
            }
            let joined: HashSet<usize> = users.iter().filter_map(|&k| held[k]).collect();
            for h in held.iter_mut() {
                if h.map_or(false, |x| joined.contains(&x)) {
                    *h = Some(r);
                }
            }
            for k in users {
                held[k] = Some(r);
            }
        }
        held
    }
    /// The pool as links, the longest chain first. `lane`: a lane with less
    /// work than this is not worth a batch, so short files of a chain are
    /// joined up to it.
    fn links(&self, pool: &[(usize, f64)], lane: f64) -> VecDeque<Link> {
        let mut held = self.holders(pool);
        let free: f64 = pool.iter().zip(&held).filter(|(_, h)| h.is_none()).fold(0.0, |sum, (f, _)| sum + f.1);
        if free - free / self.w as f64 <= EXTRA_PROCESS_MS {
            held.iter_mut().for_each(|h| *h = None);
        }
        let mut out: Vec<Link> = Vec::new();
        let mut last: HashMap<usize, (usize, Batch)> = HashMap::new();
        for (&(i, ms), &holds) in pool.iter().zip(&held) {
            if let Some((at, b)) = holds.and_then(|h| last.get_mut(&h)) {
                if b.ms < lane && self.fits(b, self.file(i)) {
                    out[*at].files.push((i, ms));
                    self.add(b, i, Some(ms));
                    continue;
                }
            }
            if let Some(h) = holds {
                let mut b = self.open(self.file(i));
                self.add(&mut b, i, Some(ms));
                last.insert(h, (out.len(), b));
            }
            out.push(Link { files: vec![(i, ms)], holds, chain: 0.0 });
        }
        let mut rest: HashMap<usize, f64> = HashMap::new();
        for l in out.iter_mut().rev() {
            let own = l.files.iter().fold(0.0, |sum, f| sum + f.1);
            l.chain = match l.holds {
                None => own,
                Some(h) => {
                    let sum = rest.entry(h).or_insert(0.0);
                    *sum += own;
                    *sum
                }
            };
        }
        out.sort_by(|a, b| number(b.chain, a.chain));
        out.into()
    }
    /// Batches run one after another, so a batch costs its fullest lane. The
    /// longest chain leads each batch; files of similar length fill the other
    /// lanes, so all lanes end at about the same time. Two links of one chain
    /// never share a batch: that would leave it with one worker.
    fn by_duration(&self, info: &[usize], out: &mut Vec<Batch>) {
        let mut known: Vec<f64> =
            info.iter().filter(|&&i| !self.is_solo(self.file(i))).filter_map(|&i| self.file(i).ms).collect();
        known.sort_by(|a, b| number(*a, *b));
        let median = known[known.len() / 2];
        let mut pool: Vec<(usize, f64)> = Vec::new();
        for &i in info {
            let f = self.file(i);
            if self.is_solo(f) {
                out.push(self.single(i));
            } else {
                pool.push((i, f.ms.unwrap_or(median * f.weight)));
            }
        }
        // A file of unknown length may be the longest of all.
        for b in out.iter_mut() {
            b.chain = self.file(b.files[0]).ms.unwrap_or(f64::INFINITY);
        }
        pool.sort_by(|a, b| number(b.1, a.1).then_with(|| text_order(&self.file(a.0).file, &self.file(b.0).file)));
        let floor = self.req.limits.min_batch_ms / self.w as f64;
        let mut todo = self.links(&pool, floor);
        while let Some(first) = todo.pop_front() {
            let mut b = self.open(self.file(first.files[0].0));
            b.chain = first.chain;
            // A row of short files needs the batch for itself.
            let row = first.files.len() > 1;
            for &(i, ms) in &first.files {
                self.add(&mut b, i, Some(ms));
            }
            let mut lanes = vec![0.0f64; self.w];
            lanes[0] = first.files[0].1;
            let mut longest = lanes[0];
            let mut held: Vec<usize> = first.holds.into_iter().collect();
            let mut later: Vec<Link> = Vec::new();
            while let Some(l) = if row { None } else { todo.pop_front() } {
                if l.files.len() > 1 || l.holds.map_or(false, |h| held.contains(&h)) {
                    later.push(l);
                    continue;
                }
                let (i, ms) = l.files[0];
                let at = (1..self.w).fold(0, |m, k| if lanes[k] < lanes[m] { k } else { m });
                let over = lanes[at] > 0.0 && lanes[at] + ms > longest.max(floor);
                if over || !self.fits(&b, self.file(i)) {
                    later.push(l);
                    break;
                }
                lanes[at] += ms;
                longest = longest.max(ms);
                held.extend(l.holds);
                self.add(&mut b, i, Some(ms));
            }
            for l in later.into_iter().rev() {
                todo.push_front(l);
            }
            out.push(self.close(b));
        }
        out.sort_by(|a, b| number(b.chain, a.chain));
    }
    fn in_order(&self, info: &[usize], out: &mut Vec<Batch>) {
        let mut ordered = info.to_vec();
        if self.req.by_key {
            ordered.sort_by(|&a, &b| {
                let (x, y) = (self.file(a), self.file(b));
                x.risky
                    .cmp(&y.risky)
                    .then_with(|| text_order(&x.key, &y.key))
                    .then_with(|| text_order(&x.file, &y.file))
            });
        }
        let mut cur: Option<Batch> = None;
        let mut group: Option<(bool, &str)> = None;
        for i in ordered {
            let f = self.file(i);
            if self.is_solo(f) {
                out.extend(cur.take().map(|b| self.close(b)));
                out.push(self.single(i));
                continue;
            }
            let own = Some((f.risky, f.key.as_str()));
            if cur.as_ref().map_or(true, |b| !self.fits(b, f) || (self.req.by_key && own != group)) {
                out.extend(cur.take().map(|b| self.close(b)));
                group = own;
                let mut b = self.open(f);
                b.reuse = self.req.persistent;
                b.key = self.req.by_key.then(|| f.key.clone());
                cur = Some(b);
            }
            if let Some(b) = cur.as_mut() {
                self.add(b, i, f.ms);
            }
        }
        out.extend(cur.map(|b| self.close(b)));
    }
    /// What matters most first; files of one directory stay together.
    fn prioritize(&self, batches: Vec<Batch>) -> Vec<Batch> {
        let files = &self.req.files;
        if !self.req.ranked && files.iter().all(|f| f.tier >= REST) {
            return batches;
        }
        let mut best_of: HashMap<&str, u32> = HashMap::new();
        for f in files {
            let e = best_of.entry(&f.area).or_insert(f.tier);
            *e = (*e).min(f.tier);
        }
        let place = |i: usize| {
            let f = &files[i];
            if f.tier < REST { (best_of[f.area.as_str()], f.area.as_str(), f.tier) } else { (9, "", REST) }
        };
        let mut keyed: Vec<((u32, usize), Batch)> = batches
            .into_iter()
            .map(|mut b| {
                if b.split.is_some() {
                    return ((REST, self.req.rank_end), b);
                }
                b.files.sort_by(|&x, &y| {
                    let (a, b) = (place(x), place(y));
                    a.0.cmp(&b.0).then_with(|| text_order(a.1, b.1)).then(a.2.cmp(&b.2))
                });
                let tier = b.files.iter().map(|&i| files[i].tier).min().unwrap_or(REST);
                let rank = b.files.iter().map(|&i| files[i].rank).min().unwrap_or(self.req.rank_end);
                ((tier, rank), b)
            })
            .collect();
        keyed.sort_by_key(|(k, _)| *k);
        keyed.into_iter().map(|(_, b)| b).collect()
    }
    /// Fewer workers where a batch holds more users of a resource than it allows.
    fn share(&self, b: &mut Batch) {
        let Some(workers) = b.workers.filter(|w| *w > 1) else { return };
        let mut room = workers;
        for s in &self.req.shared {
            let users = b
                .files
                .iter()
                .filter(|&&i| s.prefixes.iter().any(|p| self.file(i).file.starts_with(p.as_str())))
                .count();
            if users > s.most {
                room = room.min(s.most.max(1));
            }
        }
        b.workers = Some(room);
    }
    fn plan(&self) -> Vec<Batch> {
        let mut out = Vec::new();
        let mut info = Vec::new();
        for i in 0..self.req.files.len() {
            let parts = self.parts(i);
            if parts.is_empty() {
                info.push(i);
            }
            out.extend(parts);
        }
        let timed = info.iter().any(|&i| self.file(i).ms.is_some() && !self.is_solo(self.file(i)));
        if self.w > 1 && timed && !self.req.by_key {
            self.by_duration(&info, &mut out);
        } else {
            self.in_order(&info, &mut out);
        }
        let mut out = self.prioritize(out);
        for b in &mut out {
            self.share(b);
        }
        out
    }
}

pub fn schedule(req: &ScheduleRequest) -> Value {
    let l = &req.limits;
    if req.files.len() > MAX_FILES {
        return error("payload-too-large", format!("{} files > {MAX_FILES}", req.files.len()));
    }
    if l.workers == 0 || l.workers > MAX_WORKERS {
        return error("schedule", format!("workers must be 1..={MAX_WORKERS}"));
    }
    if l.file_slots <= 0.0 || l.memory_mb <= 0.0 || l.min_batch_ms < 0.0 {
        return error("schedule", "a limit must be greater than zero");
    }
    let mut seen = HashSet::new();
    for f in &req.files {
        if !seen.insert(f.file.as_str()) {
            return error("schedule", format!("listed twice: {}", f.file));
        }
        if f.case_cap <= 0.0 || f.weight <= 0.0 {
            return error("schedule", format!("a limit must be greater than zero: {}", f.file));
        }
    }
    let planner = Planner { req, w: l.workers, cap: l.file_slots * l.workers as f64 };
    let batches: Vec<Value> = planner
        .plan()
        .iter()
        .enumerate()
        .map(|(n, b)| {
            let files: Vec<&str> = b.files.iter().map(|&i| req.files[i].file.as_str()).collect();
            let mut v = json!({ "index": n + 1, "files": files, "cases": b.cases, "categories": b.categories, "memMb": b.mem_mb, "solo": b.solo });
            if let Some(w) = b.workers {
                v["workers"] = json!(w);
            }
            if let Some(ms) = b.est_ms {
                v["estMs"] = json!(ms);
            }
            if let Some(k) = &b.key {
                v["affinityKey"] = json!(k);
            }
            if b.reuse {
                v["reuse"] = json!(true);
            }
            if let Some((part, of, from, to)) = b.split {
                v["split"] = json!({ "part": part, "of": of });
                v["ids"] = json!([from, to]);
            }
            v
        })
        .collect();
    json!({ "ok": true, "protocol": PROTOCOL_VERSION, "batches": batches })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan(req: Value) -> Value {
        schedule(&serde_json::from_value(req).unwrap())
    }
    fn file(name: &str, extra: Value) -> Value {
        let mut f = json!({ "file": name, "category": "unit", "area": "t", "cases": 1, "caseCap": 80, "fileBudget": 40, "estMb": 512 });
        for (k, v) in extra.as_object().unwrap() {
            f[k] = v.clone();
        }
        f
    }
    fn limits(workers: usize, slots: usize, mb: usize) -> Value {
        json!({ "workers": workers, "fileSlots": slots, "memoryMb": mb, "minBatchMs": 60000 })
    }
    fn files(v: &Value) -> Vec<Vec<String>> {
        v["batches"].as_array().unwrap().iter().map(|b| serde_json::from_value(b["files"].clone()).unwrap()).collect()
    }

    #[test]
    fn a_smaller_memory_limit_makes_smaller_batches_and_keeps_every_file() {
        let fs: Vec<Value> = (0..8).map(|i| file(&format!("t/{i}.js"), json!({ "knownMb": 200, "estMb": 200 }))).collect();
        let wide = plan(json!({ "files": fs, "limits": limits(1, 10, 1600) }));
        let tight = plan(json!({ "files": fs, "limits": limits(1, 10, 500) }));
        assert_eq!(files(&wide).len(), 1);
        assert_eq!(files(&tight).len(), 4);
        assert_eq!(files(&tight).concat().len(), 8);
    }

    #[test]
    fn workers_side_by_side_follow_memory_and_shared_resources() {
        let fs: Vec<Value> = (0..4).map(|i| file(&format!("t/{i}.js"), json!({ "estMb": 600 }))).collect();
        let at = |mb: usize, shared: Value| plan(json!({ "files": fs, "limits": limits(4, 10, mb), "shared": shared }))["batches"][0]["workers"].clone();
        assert_eq!(at(4000, json!([])), 4);
        assert_eq!(at(1300, json!([])), 2);
        assert_eq!(at(100, json!([])), 1);
        assert_eq!(at(4000, json!([{ "prefixes": ["t/"], "most": 1 }])), 1);
        assert_eq!(at(4000, json!([{ "prefixes": ["other/"], "most": 1 }])), 4);
    }

    #[test]
    fn the_best_tier_runs_first_and_a_state_leaving_file_runs_alone() {
        let r = plan(json!({ "files": [file("t/a.js", json!({})), file("t/b.js", json!({ "alone": true })), file("z/c.js", json!({ "area": "z", "tier": 0 }))], "limits": limits(1, 1, 1600) }));
        assert_eq!(files(&r), vec![vec!["z/c.js"], vec!["t/a.js"], vec!["t/b.js"]]);
        assert_eq!(r["batches"][2]["solo"], true);
    }

    #[test]
    fn a_file_over_its_budget_is_cut_into_parts_that_cover_every_case_once() {
        let r = plan(json!({ "files": [file("t/a.py", json!({ "cases": 101, "ids": 101, "caseCap": 40 }))], "limits": limits(2, 4, 1600), "splitOversized": true }));
        let ids: Vec<(u64, u64)> = r["batches"].as_array().unwrap().iter().map(|b| serde_json::from_value(b["ids"].clone()).unwrap()).collect();
        assert_eq!(ids, vec![(0, 34), (34, 68), (68, 101)]);
    }

    #[test]
    fn the_longest_chain_starts_first_and_leaves_the_other_lanes_to_free_files() {
        let long = |name: &str, ms: u64| file(name, json!({ "ms": ms }));
        let fs = vec![long("u/a.js", 90000), long("u/b.js", 40000), long("u/c.js", 40000), long("db/a.js", 50000), long("db/b.js", 50000), long("db/c.js", 50000)];
        let ask = |shared: Value| plan(json!({ "files": fs, "limits": limits(2, 10, 16000), "shared": shared }));
        let r = ask(json!([{ "prefixes": ["db/"], "most": 1 }]));
        assert_eq!(files(&r), vec![vec!["db/a.js", "u/a.js", "u/b.js"], vec!["db/b.js", "u/c.js"], vec!["db/c.js"]]);
        let side: Vec<u64> = r["batches"].as_array().unwrap().iter().map(|b| b["workers"].as_u64().unwrap()).collect();
        assert_eq!(side, vec![2, 2, 1]);
        assert_eq!(files(&ask(json!([])))[0], vec!["u/a.js", "db/a.js"]);
    }

    #[test]
    fn a_request_that_cannot_be_planned_is_a_typed_error() {
        let twice = plan(json!({ "files": [file("t/a.js", json!({})), file("t/a.js", json!({}))], "limits": limits(1, 1, 1) }));
        assert_eq!(twice["error"]["code"], "schedule");
        let none = plan(json!({ "files": [], "limits": limits(0, 1, 1) }));
        assert_eq!(none["error"]["code"], "schedule");
    }
}
