//! `execute`: runs the planned batches of one test run. This op alone decides
//! what starts and when, how long it may take, what is stopped, which files run
//! a second time and when the run ends early. The caller only translates: asked
//! for a process it names the program and its arguments, told that one ended it
//! answers with what the framework's report says.
//!
//! The session is two-way NDJSON over protocol v2. Out: `progress` frames
//! (`limits`, `batch-start`, `need`, `started`, `output`, `events`, `ended`,
//! `batch-end`), then the result. In: `command` or `report` for the id of a
//! `need`, and `cancel`. A closed input means that the caller is gone: every
//! process tree is killed at once. Nothing is run through a shell, and no frame
//! repeats the environment a program was given.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use serde_json::{json, Value};

use crate::impact::Ctx;
use crate::process::{self, Limits};
use crate::protocol::{error, PROTOCOL_VERSION};

const TICK: Duration = Duration::from_millis(50);
/// How long the dispatcher may miss that a batch has ended.
const IDLE: Duration = Duration::from_millis(10);
const LOOK: Duration = Duration::from_millis(200);
const CANCEL_GRACE: Duration = Duration::from_millis(2_000);
const TIMEOUT_GRACE: Duration = Duration::from_millis(5_000);
/// A worker is rarely one process: the runner itself, the worker, and what a test starts.
const PROCESSES_PER_WORKER: u64 = 4;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecuteRequest {
    pub batches: Vec<Batch>,
    #[serde(default)]
    pub fail_fast: bool,
    /// Batches the project allows side by side.
    #[serde(default = "one")]
    pub parallel: u64,
    /// Workers inside one batch, and what one of them is expected to need.
    #[serde(default = "one")]
    pub workers: u64,
    #[serde(default)]
    pub worker_mb: u64,
    #[serde(default)]
    pub memory: Memory,
    #[serde(default)]
    pub reuse: Option<Reuse>,
}
fn one() -> u64 {
    1
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    pub index: u64,
    pub files: Vec<String>,
    /// The planner allows shared state between the files of this batch.
    #[serde(default)]
    pub reuse: bool,
    /// Names of resources only one batch at a time may use.
    #[serde(default)]
    pub exclusive: Vec<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Memory {
    pub critical_free_mb: u64,
    pub max_wait_ms: u64,
    pub poll_ms: u64,
}

/// Present when the project opted in to shared state and the adapter can do it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reuse {
    /// Why the adapter's manifest does not allow it after all.
    #[serde(default)]
    pub refused: Option<String>,
    pub max_actions: u64,
    pub max_rss_mb: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProcessSpec {
    cmd: String,
    args: Vec<String>,
    cwd: String,
    /// Added to the inherited environment; null removes a name.
    #[serde(default)]
    env: BTreeMap<String, Option<String>>,
    log: String,
    timeout_ms: u64,
    #[serde(default)]
    file_limit_ms: Option<u64>,
    #[serde(default)]
    events: Option<String>,
    #[serde(default)]
    scratch: Option<String>,
}

/// What the framework's report said about one process.
#[derive(Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
struct Report {
    complete: bool,
    cancelled: bool,
    /// One entry per failed result or collection error; null = it names no file.
    failures: Vec<Option<String>>,
    silent: Vec<String>,
    /// The first file that left its process changed, and the files in the order they ran.
    dirty_file: Option<String>,
    ran: Vec<String>,
    peak_mb: Option<f64>,
}
impl Report {
    fn failed(&self) -> u64 {
        self.failures.len() as u64 + u64::from(!self.complete)
    }
    fn clean(&self) -> bool {
        self.complete && self.failures.is_empty() && self.silent.is_empty()
    }
}

/// The processes that answer for a batch, each with the files it does not answer for.
struct Answer {
    report: Report,
    runs: Vec<(String, Vec<String>)>,
}

#[derive(Default)]
struct Worker {
    actions: u64,
    dirty: bool,
    rss_mb: Option<f64>,
    reused: u64,
    fallbacks: Vec<Value>,
    recycled: Option<String>,
}

struct Session<'a> {
    req: &'a ExecuteRequest,
    emit: &'a (dyn Fn(Value) + Sync),
    /// Stop what runs, start nothing more; `gone`: without any grace, nobody is listening.
    cancelled: AtomicBool,
    gone: AtomicBool,
    next_id: AtomicU64,
    waiting: Mutex<HashMap<String, Sender<Value>>>,
    worker: Mutex<Worker>,
    workers: u64,
}

/// What an enclosing job leaves for this run: (batches side by side, workers in a batch), never below one.
pub fn allowed(parallel: u64, workers: u64, worker_mb: u64, cores: u64, limits: Option<&Limits>) -> (u64, u64) {
    let (mut most, mut workers) = (u64::MAX, workers.max(1));
    if let Some(l) = limits {
        most = l.cores.map_or(most, |c| c.floor() as u64);
        if worker_mb > 0 {
            most = most.min(l.memory_mb.map_or(u64::MAX, |mb| mb / worker_mb));
        }
        most = most.min(l.processes.map_or(u64::MAX, |n| n / PROCESSES_PER_WORKER)).max(1);
        workers = workers.min(most);
    }
    (parallel.min(most.min(cores.max(1)) / workers).max(1), workers)
}

fn frame(event: &str, mut more: Value) -> Value {
    more["type"] = json!("progress");
    more["event"] = json!(event);
    more
}
fn locked<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}
fn now_ms() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64() * 1000.0)
}

pub fn execute(req: &ExecuteRequest, ctx: &Ctx, inbox: Option<&Receiver<Value>>) -> Value {
    let Some(inbox) = inbox else {
        return error("bad-request", "execute needs an open session (protocol v2 with its input kept open)");
    };
    process::watch_signals();
    let parent = process::ParentWatch::new();
    let limits = process::enclosing_limits();
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get() as u64);
    let (parallel, workers) = allowed(req.parallel, req.workers, req.worker_mb, cores, limits.as_ref());
    (ctx.emit)(frame("limits", json!({ "parallel": parallel, "workers": workers, "enclosingJob": limits.as_ref().map(Limits::json) })));
    let s = Session {
        req,
        emit: ctx.emit,
        cancelled: AtomicBool::new(false),
        gone: AtomicBool::new(false),
        next_id: AtomicU64::new(1),
        waiting: Mutex::new(HashMap::new()),
        worker: Mutex::new(Worker::default()),
        workers,
    };

    let mut pending: Vec<&Batch> = req.batches.iter().collect();
    let mut stopped: Option<Value> = None;
    std::thread::scope(|scope| {
        let (done_tx, done) = channel::<(u64, Option<bool>)>();
        let mut running: Vec<&Batch> = Vec::new();
        let mut memory = MemoryGate::default();
        loop {
            while let Ok((index, clean)) = done.try_recv() {
                running.retain(|b| b.index != index);
                match clean {
                    None => {
                        // Asked for, but never started: the batch did not run.
                        pending.extend(req.batches.iter().filter(|b| b.index == index));
                        stopped.get_or_insert(json!({ "reason": "cancelled", "batch": index }));
                    }
                    Some(false) if req.fail_fast && !s.cancelled.load(Ordering::Relaxed) => {
                        stopped.get_or_insert(json!({ "reason": "fail-fast", "batch": index }));
                    }
                    Some(_) => {}
                }
            }
            if ctx.cancel.load(Ordering::Relaxed) || process::signalled() {
                s.cancelled.store(true, Ordering::Relaxed);
            }
            if parent.lost() {
                s.leave();
            }
            if stopped.is_none() && s.cancelled.load(Ordering::Relaxed) {
                if let Some(b) = pending.first() {
                    stopped = Some(json!({ "reason": "cancelled", "batch": b.index }));
                }
            }
            if stopped.is_none() && (running.len() as u64) < parallel {
                let free = |b: &&Batch| !running.iter().any(|r| r.exclusive.iter().any(|x| b.exclusive.contains(x)));
                if let Some(at) = pending.iter().position(free) {
                    match memory.look(&req.memory, running.is_empty(), process::available_memory_mb) {
                        Gate::Open => {
                            let batch = pending.remove(at);
                            running.push(batch);
                            let (s, tx) = (&s, done_tx.clone());
                            scope.spawn(move || {
                                let _ = tx.send((batch.index, s.batch(batch)));
                            });
                            continue;
                        }
                        Gate::Wait => {}
                        Gate::Shut { free_mb, waited_ms } => {
                            stopped = Some(json!({ "reason": "memory", "batch": pending[at].index, "freeMb": free_mb, "waitedMs": waited_ms }));
                        }
                    }
                }
            }
            if running.is_empty() && (stopped.is_some() || pending.is_empty()) {
                break;
            }
            // Nothing below may delay an answer: a finished batch wakes nobody here, so the tick stays short.
            match inbox.recv_timeout(IDLE) {
                Ok(message) => s.receive(message),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => {
                    s.leave();
                    std::thread::sleep(IDLE);
                }
            }
        }
    });
    let mut not_run: Vec<u64> = pending.iter().map(|b| b.index).collect();
    not_run.sort_unstable();
    let w = locked(&s.worker);
    json!({
        "ok": true, "protocol": PROTOCOL_VERSION, "stopped": stopped, "notRun": not_run, "parallel": parallel, "workers": workers,
        "wasCancelled": s.cancelled.load(Ordering::Relaxed),
        "reuse": { "reusedBatches": w.reused, "fallbacks": w.fallbacks, "retired": w.dirty, "recycled": w.recycled },
    })
}

enum Gate {
    Open,
    Wait,
    Shut { free_mb: u64, waited_ms: u64 },
}
/// Before a batch starts there must be memory for it. Waiting is bounded, and what runs already may finish first.
#[derive(Default)]
struct MemoryGate {
    since: Option<Instant>,
    next: Option<Instant>,
}
impl MemoryGate {
    fn look(&mut self, m: &Memory, idle: bool, probe: impl Fn() -> Option<u64>) -> Gate {
        let now = Instant::now();
        if self.next.map_or(false, |at| now < at) {
            return Gate::Wait;
        }
        let low = if m.critical_free_mb == 0 { None } else { probe().filter(|free| *free < m.critical_free_mb) };
        let Some(free_mb) = low else {
            *self = MemoryGate::default();
            return Gate::Open;
        };
        let since = *self.since.get_or_insert(now);
        let waited = now - since;
        if idle && waited >= Duration::from_millis(m.max_wait_ms) {
            return Gate::Shut { free_mb, waited_ms: waited.as_millis() as u64 };
        }
        self.next = Some(now + Duration::from_millis(m.poll_ms.max(1)));
        Gate::Wait
    }
}

impl Session<'_> {
    fn leave(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
        self.gone.store(true, Ordering::Relaxed);
    }
    fn receive(&self, message: Value) {
        match message["type"].as_str() {
            Some("cancel") => self.cancelled.store(true, Ordering::Relaxed),
            Some("command" | "report") => {
                if let Some(to) = message["id"].as_str().and_then(|id| locked(&self.waiting).get(id).cloned()) {
                    let _ = to.send(message);
                }
            }
            _ => {}
        }
    }

    /// One batch from its first process to its last. None = cancelled before anything ran.
    fn batch(&self, batch: &Batch) -> Option<bool> {
        (self.emit)(frame("batch-start", json!({ "batch": batch.index, "files": batch.files.len() })));
        let answer = self.in_clean_state(batch, &batch.files, false)?;
        let clean = answer.report.clean();
        (self.emit)(frame("batch-end", json!({
            "batch": batch.index, "complete": answer.report.complete, "clean": clean, "failed": answer.report.failed(),
            "runs": answer.runs.iter().map(|(id, without)| json!({ "id": id, "without": without })).collect::<Vec<_>>(),
        })));
        Some(clean)
    }

    /// Files of one process share it. When a file left it changed, the results of the files after it say nothing about them:
    /// they run again, once together, then one process per file, so the work stays linear in the number of files.
    fn in_clean_state(&self, batch: &Batch, files: &[String], again: bool) -> Option<Answer> {
        let mut first = self.with_reuse_gate(batch, files)?;
        let later: Vec<String> = match &first.report.dirty_file {
            Some(dirty) if first.report.complete => {
                let from = first.report.ran.iter().position(|f| f == dirty).map_or(usize::MAX, |i| i + 1);
                first.report.ran.iter().skip(from).filter(|f| *f != dirty).cloned().collect()
            }
            _ => Vec::new(),
        };
        if later.is_empty() {
            return Some(first);
        }
        if self.cancelled.load(Ordering::Relaxed) {
            return Some(unfinished(first));
        }
        let mut rest: Option<Answer> = None;
        let groups: Vec<&[String]> = if again { later.chunks(1).collect() } else { vec![&later] };
        for group in groups {
            let Some(next) = self.in_clean_state(batch, group, true) else {
                rest = rest.map(unfinished);
                break;
            };
            let complete = next.report.complete;
            rest = Some(match rest {
                None => next,
                Some(before) => join(before, next),
            });
            if !complete {
                break;
            }
        }
        let Some(rest) = rest else { return Some(unfinished(first)) };
        let redo: HashSet<&String> = later.iter().collect();
        first.report.failures.retain(|f| f.as_ref().map_or(true, |f| !redo.contains(f)));
        first.report.silent.retain(|f| !redo.contains(f));
        if let Some(run) = first.runs.last_mut() {
            run.1 = later;
        }
        Some(join(first, rest))
    }

    /// Shared state is trusted only when the outcome is clean. Anything else is run again in a new process, whose result counts;
    /// when that one is cleaner, the worker is retired and every later batch starts fresh.
    fn with_reuse_gate(&self, batch: &Batch, files: &[String]) -> Option<Answer> {
        let fresh = |s: &Self| s.process(batch, files, false);
        let Some(policy) = self.req.reuse.as_ref().filter(|_| batch.reuse) else { return fresh(self) };
        let fallback = |mut entry: Value| {
            entry["index"] = json!(batch.index);
            locked(&self.worker).fallbacks.push(entry);
        };
        if let Some(why) = &policy.refused {
            fallback(json!({ "reason": format!("reuse refused: {why}") }));
            return fresh(self);
        }
        {
            let mut w = locked(&self.worker);
            let recycle = if w.dirty {
                Some("dirty: hygiene check found a leak".to_string())
            } else if w.actions >= policy.max_actions {
                Some(format!("actions {} >= {}", w.actions, policy.max_actions))
            } else {
                w.rss_mb.filter(|mb| *mb >= policy.max_rss_mb as f64).map(|mb| format!("rss {mb} MB >= {} MB", policy.max_rss_mb))
            };
            if let Some(why) = recycle {
                w.recycled.get_or_insert(why);
                drop(w);
                return fresh(self);
            }
        }
        let reused = self.process(batch, files, true)?;
        {
            let mut w = locked(&self.worker);
            w.reused += 1;
            w.actions += files.len() as u64;
            w.rss_mb = reused.report.peak_mb;
        }
        if reused.report.clean() || reused.report.cancelled {
            return Some(reused);
        }
        let Some(second) = fresh(self) else { return Some(unfinished(reused)) };
        let (was, is) = (reused.report.failed(), second.report.failed());
        let reason = if is < was {
            locked(&self.worker).dirty = true;
            "contamination: fresh process is cleaner than reused worker"
        } else {
            "reused batch not clean; fresh process confirms the same outcome"
        };
        fallback(json!({ "reason": reason, "reusedFailures": was, "freshFailures": is }));
        Some(second)
    }

    /// One process: ask for its command, run it, and ask what its report says. None = cancelled before it started.
    fn process(&self, batch: &Batch, files: &[String], reuse: bool) -> Option<Answer> {
        let id = format!("p{}", self.next_id.fetch_add(1, Ordering::Relaxed));
        let (tx, answers) = channel();
        locked(&self.waiting).insert(id.clone(), tx);
        (self.emit)(frame("need", json!({ "id": id, "batch": batch.index, "files": files, "reuse": reuse, "workers": self.workers })));
        let mut started = false;
        let report = loop {
            match answers.recv_timeout(TICK) {
                Ok(m) if m["type"] == "report" => break Some(serde_json::from_value(m).unwrap_or_default()),
                Ok(m) if !started => {
                    started = true;
                    let ended = match serde_json::from_value::<ProcessSpec>(m) {
                        Ok(spec) => self.run(&id, &spec),
                        Err(e) => json!({ "error": format!("unusable command: {e}") }),
                    };
                    let mut ended = frame("ended", ended);
                    ended["id"] = json!(id);
                    (self.emit)(ended);
                }
                Ok(_) => {}
                Err(_) if self.gone.load(Ordering::Relaxed) => break started.then(Report::default),
                Err(_) if !started && self.cancelled.load(Ordering::Relaxed) => break None,
                Err(_) => {}
            }
        };
        locked(&self.waiting).remove(&id);
        report.map(|report| Answer { report, runs: vec![(id, Vec::new())] })
    }

    fn run(&self, id: &str, spec: &ProcessSpec) -> Value {
        let begun = Instant::now();
        let mut cmd = Command::new(&spec.cmd);
        cmd.args(&spec.args).current_dir(&spec.cwd);
        for (name, value) in &spec.env {
            match value {
                Some(v) => cmd.env(name, v),
                None => cmd.env_remove(name),
            };
        }
        let (mut child, tree) = match File::create(&spec.log).and_then(|log| process::start(&mut cmd, log)) {
            Ok(x) => x,
            Err(e) => return json!({ "error": format!("spawn {}: {e}", spec.cmd), "ms": begun.elapsed().as_millis() as u64 }),
        };
        (self.emit)(frame("started", json!({ "id": id, "pid": child.id(), "contained": tree.contained() })));
        let (tx, exited) = channel();
        std::thread::spawn(move || {
            let _ = tx.send(child.wait());
        });

        let timeout = Duration::from_millis(spec.timeout_ms);
        let mut events = spec.events.as_deref().map(Events::new);
        let (mut asked, mut timed_out, mut cancelled) = (false, false, false);
        let mut force: Option<Instant> = None;
        let mut overdue: Option<Value> = None;
        let (mut looked, mut said, mut size) = (begun, begun, 0u64);
        let status = loop {
            match exited.recv_timeout(TICK) {
                Ok(status) => break status,
                Err(RecvTimeoutError::Disconnected) => break Err(std::io::Error::new(std::io::ErrorKind::Other, "the process was lost")),
                Err(RecvTimeoutError::Timeout) => {}
            }
            let now = Instant::now();
            if self.gone.load(Ordering::Relaxed) {
                cancelled = true;
                tree.kill();
                continue;
            }
            let mut stop = |grace| {
                asked = true;
                tree.ask_to_end();
                force = Some(now + grace);
            };
            if !cancelled && self.cancelled.load(Ordering::Relaxed) {
                cancelled = true;
                stop(CANCEL_GRACE);
            } else if !timed_out && !cancelled && now - begun >= timeout {
                timed_out = true;
                stop(TIMEOUT_GRACE);
            }
            if now - looked >= LOOK {
                looked = now;
                if let Some(e) = &mut events {
                    self.forward(id, e.read());
                    if let Some(late) = spec.file_limit_ms.filter(|_| !timed_out && !cancelled).and_then(|limit| e.overdue(now_ms(), limit)) {
                        overdue = Some(late);
                        timed_out = true;
                        stop(TIMEOUT_GRACE);
                    }
                }
                let bytes = std::fs::metadata(&spec.log).map_or(size, |m| m.len());
                if bytes != size && now - said >= Duration::from_secs(1) {
                    (size, said) = (bytes, now);
                    (self.emit)(frame("output", json!({ "id": id, "bytes": bytes })));
                }
            }
            if force.map_or(false, |at| now >= at) {
                tree.kill();
                force = Some(now + TIMEOUT_GRACE);
            }
        };
        if tree.contained() {
            tree.kill(); // servers and workers it left behind: the next batch starts clean
        }
        if let Some(e) = &mut events {
            self.forward(id, e.read());
        }
        let gone = (0..if asked || tree.contained() { 40 } else { 1 }).any(|_| tree.gone() || { std::thread::sleep(TICK); false });
        if self.gone.load(Ordering::Relaxed) {
            remove_scratch(spec);
        }
        let mut out = json!({
            "timedOut": timed_out, "cancelled": cancelled, "overdue": overdue, "treeGone": gone, "asked": asked,
            "bytes": std::fs::metadata(&spec.log).map_or(0, |m| m.len()), "ms": begun.elapsed().as_millis() as u64,
        });
        match status {
            Ok(status) => {
                let exit = process::exit_of(status);
                out["code"] = json!(exit.code);
                out["signal"] = json!(exit.signal);
            }
            Err(e) => out["error"] = json!(e.to_string()),
        }
        out
    }

    fn forward(&self, id: &str, list: Vec<Value>) {
        if !list.is_empty() {
            (self.emit)(frame("events", json!({ "id": id, "list": list })));
        }
    }
}

/// The caller cannot do it any more. Only a directory next to the log of this very process is removed.
fn remove_scratch(spec: &ProcessSpec) {
    if let Some(dir) = spec.scratch.as_deref().map(Path::new) {
        if dir.is_absolute() && dir.parent().is_some() && dir.parent() == Path::new(&spec.log).parent() {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

/// The run was cancelled before the process whose result was to count: what is known so far proves nothing.
fn unfinished(mut a: Answer) -> Answer {
    a.report.complete = false;
    a.report.cancelled = true;
    a
}

fn join(mut a: Answer, b: Answer) -> Answer {
    a.runs.extend(b.runs);
    a.report.complete = b.report.complete;
    a.report.cancelled = b.report.cancelled;
    a.report.failures.extend(b.report.failures);
    a.report.silent.extend(b.report.silent);
    a
}

/// Lines a running batch adds to its events file. A line that is still being written waits for the next look.
struct Events {
    path: String,
    at: u64,
    open: Vec<(String, f64)>,
    last: Option<f64>,
}
impl Events {
    fn new(path: &str) -> Self {
        Events { path: path.to_string(), at: 0, open: Vec::new(), last: None }
    }
    fn read(&mut self) -> Vec<Value> {
        let mut buf = Vec::new();
        let read = File::open(&self.path).and_then(|mut f| {
            f.seek(SeekFrom::Start(self.at))?;
            f.read_to_end(&mut buf)
        });
        let Some(end) = read.ok().and_then(|_| buf.iter().rposition(|b| *b == b'\n')) else { return Vec::new() };
        self.at += end as u64 + 1;
        let list: Vec<Value> = buf[..end].split(|b| *b == b'\n').filter_map(|l| serde_json::from_slice(l).ok()).collect();
        for e in &list {
            let at = e["at"].as_f64();
            self.last = at.or(self.last);
            let Some(file) = e["file"].as_str() else { continue };
            match e["event"].as_str() {
                Some("file-start") => {
                    self.open.retain(|(f, _)| f != file);
                    self.open.extend(at.map(|at| (file.to_string(), at)));
                }
                Some("file-end") => self.open.retain(|(f, _)| f != file),
                _ => {}
            }
        }
        list
    }
    /// The test file that has been running longer than one file may. Loading counts: with nothing started, the time since the last event does.
    fn overdue(&self, now: f64, limit_ms: u64) -> Option<Value> {
        let limit = limit_ms as f64;
        if let Some((file, at)) = self.open.iter().find(|(_, at)| now - at > limit) {
            return Some(json!({ "file": file, "ms": now - at }));
        }
        let last = self.last.filter(|at| self.open.is_empty() && now - at > limit)?;
        Some(json!({ "file": null, "ms": now - last }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_enclosing_job_lowers_what_runs_side_by_side_but_never_below_one() {
        let job = |memory_mb, processes, cores| Limits { memory_mb, processes, cores };
        assert_eq!(allowed(8, 1, 512, 16, None), (8, 1));
        assert_eq!(allowed(8, 1, 512, 4, None), (4, 1));
        assert_eq!(allowed(8, 1, 512, 16, Some(&job(Some(1024), None, None))), (2, 1));
        assert_eq!(allowed(8, 1, 512, 16, Some(&job(None, Some(12), None))), (3, 1));
        assert_eq!(allowed(8, 1, 512, 16, Some(&job(None, None, Some(1.5)))), (1, 1));
        assert_eq!(allowed(8, 4, 512, 16, Some(&job(Some(1024), None, None))), (1, 2));
        assert_eq!(allowed(8, 4, 512, 16, Some(&job(Some(100), Some(1), Some(0.2)))), (1, 1));
        assert_eq!(allowed(8, 1, 512, 16, Some(&job(None, None, None))), (8, 1));
    }

    #[test]
    fn low_memory_waits_a_bounded_time_and_other_batches_may_finish_first() {
        let m = Memory { critical_free_mb: 200, max_wait_ms: 0, poll_ms: 1 };
        let gate = || MemoryGate::default();
        assert!(matches!(gate().look(&m, true, || Some(200)), Gate::Open));
        assert!(matches!(gate().look(&m, true, || None), Gate::Open));
        assert!(matches!(gate().look(&m, true, || Some(199)), Gate::Shut { free_mb: 199, .. }));
        assert!(matches!(gate().look(&m, false, || Some(199)), Gate::Wait));
        let patient = Memory { max_wait_ms: 60_000, ..m };
        assert!(matches!(gate().look(&patient, true, || Some(199)), Gate::Wait));
        assert!(matches!(gate().look(&Memory::default(), true, || Some(0)), Gate::Open));
    }

    #[test]
    fn a_file_is_overdue_by_its_own_start_and_loading_by_the_last_event() {
        let mut e = Events::new("none");
        assert_eq!(e.overdue(1e12, 10), None);
        e.last = Some(100.0);
        assert_eq!(e.overdue(105.0, 10), None);
        assert_eq!(e.overdue(111.0, 10).unwrap()["file"], Value::Null);
        e.open.push(("a".into(), 100.0));
        assert_eq!(e.overdue(150.0, 10).unwrap()["file"], "a");
    }

    #[cfg(unix)]
    mod session {
        use super::super::*;

        /// Runs a request against a caller that answers every frame with `reply(frame, process number)`.
        fn run(req: Value, reply: impl Fn(&Value, u64) -> Option<Value> + Sync) -> (Value, Vec<Value>) {
            let (tx, inbox) = channel();
            let tx = Mutex::new(tx);
            let frames = Mutex::new(Vec::new());
            let emit = |f: Value| {
                let n = f["id"].as_str().map_or(0, |id| id[1..].parse().unwrap());
                if let Some(mut m) = reply(&f, n) {
                    m["id"] = f["id"].clone();
                    tx.lock().unwrap().send(m).unwrap();
                }
                frames.lock().unwrap().push(f);
            };
            let cancel = AtomicBool::new(false);
            let out = execute(&serde_json::from_value(req).unwrap(), &Ctx { cancel: &cancel, emit: &emit }, Some(&inbox));
            (out, frames.into_inner().unwrap())
        }
        fn sh(script: &str) -> Value {
            json!({ "type": "command", "cmd": "/bin/sh", "args": ["-c", script], "cwd": "/", "log": "/dev/null", "timeoutMs": 60_000 })
        }
        fn passed() -> Value {
            json!({ "type": "report", "complete": true })
        }
        fn of<'a>(frames: &'a [Value], event: &str) -> Vec<&'a Value> {
            frames.iter().filter(|f| f["event"] == event).collect()
        }

        #[test]
        fn a_run_reports_every_step_and_never_the_environment() {
            let (out, frames) = run(json!({ "batches": [{ "index": 1, "files": ["a"] }, { "index": 2, "files": ["b"] }] }), |f, _| match f["event"].as_str() {
                Some("need") => {
                    let mut c = sh("test \"$TOKEN\" = hidden-value && test -z \"$HOME\" && exit 3");
                    c["env"] = json!({ "TOKEN": "hidden-value", "HOME": null });
                    Some(c)
                }
                Some("ended") => Some(passed()),
                _ => None,
            });
            assert_eq!((out["stopped"].clone(), out["notRun"].clone()), (Value::Null, json!([])));
            let steps: Vec<&str> = frames.iter().map(|f| f["event"].as_str().unwrap()).collect();
            let one = ["batch-start", "need", "started", "ended", "batch-end"];
            assert_eq!(steps, [&["limits"][..], &one, &one].concat());
            assert!(of(&frames, "ended").iter().all(|f| f["code"] == 3 && f["treeGone"] == true));
            assert!(!json!([out, frames]).to_string().contains("hidden-value"));
        }

        #[test]
        fn a_process_over_its_limit_is_stopped_with_everything_it_started() {
            let (_, frames) = run(json!({ "batches": [{ "index": 1, "files": ["a"] }] }), |f, _| match f["event"].as_str() {
                Some("need") => {
                    let mut c = sh("sleep 60 & sleep 60");
                    c["timeoutMs"] = json!(100);
                    Some(c)
                }
                Some("ended") => Some(json!({ "type": "report", "complete": false })),
                _ => None,
            });
            let e = of(&frames, "ended")[0];
            assert_eq!((&e["timedOut"], &e["cancelled"], &e["signal"], &e["treeGone"]), (&json!(true), &json!(false), &json!(15), &json!(true)));
        }

        #[test]
        fn cancel_stops_what_runs_and_starts_nothing_more() {
            let (out, frames) = run(json!({ "batches": [{ "index": 1, "files": ["a"] }, { "index": 2, "files": ["b"] }] }), |f, _| match f["event"].as_str() {
                Some("need") => Some(sh("sleep 60")),
                Some("started") => Some(json!({ "type": "cancel" })),
                Some("ended") => Some(json!({ "type": "report", "complete": false, "cancelled": true })),
                _ => None,
            });
            assert_eq!((out["stopped"]["reason"].clone(), out["notRun"].clone()), (json!("cancelled"), json!([2])));
            assert_eq!(of(&frames, "started").len(), 1);
            assert_eq!(of(&frames, "ended")[0]["cancelled"], true);
        }

        #[test]
        fn fail_fast_stops_after_the_first_batch_that_is_not_clean() {
            let req = json!({ "failFast": true, "batches": [{ "index": 1, "files": ["a"] }, { "index": 2, "files": ["b"] }, { "index": 3, "files": ["c"] }] });
            let (out, _) = run(req, |f, n| match f["event"].as_str() {
                Some("need") => Some(sh("exit 0")),
                Some("ended") => Some(if n == 2 { json!({ "type": "report", "complete": true, "silent": ["b"] }) } else { passed() }),
                _ => None,
            });
            assert_eq!((out["stopped"].clone(), out["notRun"].clone()), (json!({ "reason": "fail-fast", "batch": 2 }), json!([3])));
        }

        #[test]
        fn batches_with_one_exclusive_resource_never_overlap_and_others_may() {
            let req = json!({ "parallel": 3, "batches": [
                { "index": 1, "files": ["a"], "exclusive": ["db"] }, { "index": 2, "files": ["b"], "exclusive": ["db"] }, { "index": 3, "files": ["c"] }] });
            let (_, frames) = run(req, |f, _| match f["event"].as_str() {
                Some("need") => Some(sh("sleep 0.2")),
                Some("ended") => Some(passed()),
                _ => None,
            });
            let at = |event: &str, batch: u64| frames.iter().position(|f| f["event"] == event && f["batch"] == batch).unwrap();
            assert!(at("batch-end", 1) < at("batch-start", 2));
            if of(&frames, "limits")[0]["parallel"].as_u64() > Some(1) {
                assert!(at("batch-start", 3) < at("batch-end", 1));
            }
        }

        #[test]
        fn files_after_one_that_left_changes_run_again_and_only_that_result_counts() {
            let files = |f: &Value| f["files"].clone();
            let (_, frames) = run(json!({ "batches": [{ "index": 1, "files": ["a", "b", "c", "d"] }] }), |f, n| match (f["event"].as_str(), n) {
                (Some("need"), _) => Some(sh("exit 0")),
                (Some("ended"), 1) => Some(json!({ "type": "report", "complete": true, "failures": ["c"], "ran": ["a", "b", "c", "d"], "dirtyFile": "a" })),
                (Some("ended"), 2) => Some(json!({ "type": "report", "complete": true, "ran": ["b", "c", "d"], "dirtyFile": "b" })),
                (Some("ended"), _) => Some(passed()),
                _ => None,
            });
            assert_eq!(of(&frames, "need").into_iter().map(files).collect::<Vec<_>>(), [json!(["a", "b", "c", "d"]), json!(["b", "c", "d"]), json!(["c"]), json!(["d"])]);
            let end = of(&frames, "batch-end")[0];
            assert_eq!((&end["clean"], &end["failed"]), (&json!(true), &json!(0)));
            assert_eq!(end["runs"], json!([{ "id": "p1", "without": ["b", "c", "d"] }, { "id": "p2", "without": ["c", "d"] }, { "id": "p3", "without": [] }, { "id": "p4", "without": [] }]));
        }

        #[test]
        fn a_failure_with_shared_state_is_repeated_once_and_retires_the_worker_when_fresh_is_cleaner() {
            let req = json!({ "reuse": { "maxActions": 50, "maxRssMb": 1024 }, "batches": [{ "index": 1, "files": ["a"], "reuse": true }, { "index": 2, "files": ["b"], "reuse": true }] });
            let (out, frames) = run(req, |f, n| match f["event"].as_str() {
                Some("need") => Some(sh("exit 0")),
                Some("ended") => Some(if n == 1 { json!({ "type": "report", "complete": true, "failures": ["a"] }) } else { passed() }),
                _ => None,
            });
            assert_eq!(of(&frames, "need").iter().map(|f| f["reuse"] == true).collect::<Vec<_>>(), [true, false, false]);
            assert_eq!(of(&frames, "batch-end")[0]["runs"][0]["id"], "p2");
            assert_eq!((&out["reuse"]["retired"], &out["reuse"]["reusedBatches"]), (&json!(true), &json!(1)));
            assert!(out["reuse"]["fallbacks"][0]["reason"].as_str().unwrap().starts_with("contamination"));
        }

        #[test]
        fn a_failure_in_a_fresh_process_is_never_repeated() {
            let (_, frames) = run(json!({ "batches": [{ "index": 1, "files": ["a"], "reuse": true }] }), |f, _| match f["event"].as_str() {
                Some("need") => Some(sh("exit 1")),
                Some("ended") => Some(json!({ "type": "report", "complete": true, "failures": ["a"] })),
                _ => None,
            });
            assert_eq!(of(&frames, "need").len(), 1);
            assert_eq!(of(&frames, "batch-end")[0]["failed"], 1);
        }

        #[test]
        fn a_program_that_cannot_start_is_an_answer_not_a_crash() {
            let (_, frames) = run(json!({ "batches": [{ "index": 1, "files": ["a"] }] }), |f, _| match f["event"].as_str() {
                Some("need") => Some(json!({ "type": "command", "cmd": "/no/such/program", "args": [], "cwd": "/", "log": "/dev/null", "timeoutMs": 1000 })),
                Some("ended") => Some(json!({ "type": "report", "complete": false })),
                _ => None,
            });
            assert!(of(&frames, "ended")[0]["error"].as_str().unwrap().starts_with("spawn /no/such/program"));
        }
    }
}
