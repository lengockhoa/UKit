//! UKit "Universal Code Mode" engine: runs one model-written JavaScript program in a
//! locked-down QuickJS context. The program is the body of an async function; its only
//! capabilities are the declared `tools.*` (dispatched synchronously through a host
//! closure) and a bounded `console.log`. `wire` adapts this to the v2 NDJSON protocol.

pub mod wire;

use std::cell::{Cell, RefCell};
use std::collections::HashSet;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

use rquickjs::allocator::{Allocator, RustAllocator};
use rquickjs::context::intrinsic;
use rquickjs::context::EvalOptions;
use rquickjs::{Context, Ctx, Exception, Function, Promise, Runtime, Value};
use serde_json::{json, Map, Value as Json};

pub const CAPABILITY: &str = "codemode";
pub const EXEC_CONTRACT: &str = "ukit.codemode.exec/1";
pub const RESULT_CONTRACT: &str = "ukit.codemode.result/1";
const PRELUDE: &str = include_str!("prelude.js");
const MAX_LOG_BYTES: usize = 8 * 1024;
const MAX_MESSAGE_CHARS: usize = 512;
const MAX_TOOL_NAME: usize = 128;

#[derive(Clone, Debug)]
pub struct Budgets {
    pub heap_bytes: usize,
    pub stack_bytes: usize,
    pub deadline_ms: u64,
    pub max_tool_calls: u64,
    pub max_batch: usize,
    pub max_result_bytes: usize,
    pub max_program_bytes: usize,
    pub max_tool_result_bytes: usize,
    /// Interpreter CPU budget in ms (wall time minus time spent waiting for the host's tool results); 0 = no CPU budget.
    pub cpu_ms: u64,
}

impl Default for Budgets {
    fn default() -> Self {
        Budgets {
            heap_bytes: 64 << 20,
            stack_bytes: 1 << 20,
            deadline_ms: 60_000,
            max_tool_calls: 200,
            max_batch: 16,
            max_result_bytes: 32 * 1024,
            max_program_bytes: 64 * 1024,
            max_tool_result_bytes: 1 << 20,
            cpu_ms: 0,
        }
    }
}

/// One tool invocation handed to the host.
#[derive(Clone, Debug)]
pub struct Call {
    pub id: String,
    pub tool: String,
    pub args: Json,
}

/// What the host answers for one emitted batch.
pub enum Dispatch {
    /// Raw `results` array of the `tool-result` frame (validated by the engine).
    Results(Vec<Json>),
    Cancelled,
    TimedOut,
}

type HostBatch = (u64, Vec<Call>, Instant);

pub type DispatchFn<'a> = dyn FnMut(u64, &[Call], Instant) -> Dispatch + 'a;

const HALT_NONE: u8 = 0;
const HALT_CANCEL: u8 = 1;
const HALT_TIMEOUT: u8 = 2;
const HALT_INTERNAL: u8 = 3;
const HALT_CPU: u8 = 4;

struct Request {
    program: String,
    tools: Vec<String>,
    budgets: Budgets,
    validate_only: bool,
}

fn err_result(category: &str, message: impl AsRef<str>, line: Option<u64>) -> Json {
    let mut e = json!({ "category": category, "message": sanitize(message.as_ref()) });
    if let Some(l) = line {
        e["line"] = json!(l);
    }
    json!({ "contract": RESULT_CONTRACT, "status": "error", "error": e, "logs": [], "stats": empty_stats() })
}

fn empty_stats() -> Json {
    json!({ "initUs": 0, "runUs": 0, "toolCalls": 0, "batches": 0, "memoryUsedBytes": 0, "mallocBytes": 0, "peakApprox": 0 })
}

/// Truncate and blank out anything that looks like a host path.
fn sanitize(msg: &str) -> String {
    let mut out = String::new();
    for (i, tok) in msg.split(' ').enumerate() {
        if i > 0 {
            out.push(' ');
        }
        let t = tok.trim_matches(|c: char| "'\"`()[]<>,;:".contains(c));
        let unix = t.starts_with('/') && t[1..].contains('/');
        let win = t.len() > 2 && t.as_bytes()[1] == b':' && (t.as_bytes()[2] == b'\\' || t.as_bytes()[2] == b'/') && t.as_bytes()[0].is_ascii_alphabetic();
        let unc = t.starts_with("\\\\");
        if unix || win || unc {
            out.push_str("<path>");
        } else {
            out.push_str(tok);
        }
    }
    out.chars().take(MAX_MESSAGE_CHARS).collect()
}

fn parse_request(payload: &Json) -> Result<Request, Json> {
    let bad = |m: &str| Err(err_result("bad-request", m, None));
    let Some(obj) = payload.as_object() else { return bad("payload must be an object") };
    let Some(program) = obj.get("program").and_then(|v| v.as_str()) else { return bad("program must be a string") };
    let mut b = Budgets::default();
    if let Some(bj) = obj.get("budgets") {
        let Some(bo) = bj.as_object() else { return bad("budgets must be an object") };
        let get = |k: &str, lo: u64, hi: u64, dst: &mut u64| -> Result<(), String> {
            if let Some(v) = bo.get(k).filter(|v| !v.is_null()) {
                let n = v.as_u64().filter(|n| *n >= lo && *n <= hi).ok_or_else(|| format!("budgets.{k} must be an integer in {lo}..={hi}"))?;
                *dst = n;
            }
            Ok(())
        };
        let mut heap = b.heap_bytes as u64;
        let mut stack = b.stack_bytes as u64;
        let mut deadline = b.deadline_ms;
        let mut calls = b.max_tool_calls;
        let mut batch = b.max_batch as u64;
        let mut res = b.max_result_bytes as u64;
        let mut prog = b.max_program_bytes as u64;
        let mut tres = b.max_tool_result_bytes as u64;
        let mut cpu = b.cpu_ms;
        let r = (|| {
            get("heapBytes", 1 << 20, 1 << 30, &mut heap)?;
            get("stackBytes", 64 << 10, 4 << 20, &mut stack)?; // the host thread stack is >= 8 MiB
            get("deadlineMs", 1, 3_600_000, &mut deadline)?;
            get("maxToolCalls", 0, 100_000, &mut calls)?;
            get("maxBatch", 1, 1024, &mut batch)?;
            get("maxResultBytes", 1, 64 << 20, &mut res)?;
            get("maxProgramBytes", 1, 16 << 20, &mut prog)?;
            get("maxToolResultBytes", 1, 256 << 20, &mut tres)?;
            get("cpuMs", 1, 3_600_000, &mut cpu)
        })();
        if let Err(m) = r {
            return bad(&m);
        }
        b = Budgets {
            heap_bytes: heap as usize,
            stack_bytes: stack as usize,
            deadline_ms: deadline,
            max_tool_calls: calls,
            max_batch: batch as usize,
            max_result_bytes: res as usize,
            max_program_bytes: prog as usize,
            max_tool_result_bytes: tres as usize,
            cpu_ms: cpu,
        };
    }
    if program.len() > b.max_program_bytes {
        return Err(err_result("program-too-large", format!("program is {} bytes, limit {}", program.len(), b.max_program_bytes), None));
    }
    if program.contains('\0') {
        return bad("program contains a NUL byte");
    }
    let mut tools = Vec::new();
    let mut seen = HashSet::new();
    if let Some(t) = obj.get("tools").filter(|v| !v.is_null()) {
        let Some(arr) = t.as_array() else { return bad("tools must be an array of names") };
        for n in arr {
            let Some(n) = n.as_str().filter(|n| !n.is_empty() && n.len() <= MAX_TOOL_NAME && *n != "parallel" && !n.contains('\0')) else {
                return bad("tools entries must be non-empty strings (<=128 bytes), not \"parallel\"");
            };
            if seen.insert(n.to_string()) {
                tools.push(n.to_string());
            }
        }
    }
    let validate_only = obj.get("validateOnly").and_then(|v| v.as_bool()).unwrap_or(false);
    Ok(Request { program: program.to_string(), tools, budgets: b, validate_only })
}

struct Logs {
    lines: Vec<String>,
    bytes: usize,
    truncated: bool,
}

struct Shared {
    tools: HashSet<String>,
    budgets: Budgets,
    halt: Arc<AtomicU8>,
    seq: Cell<u64>,
    calls: Cell<u64>,
    batches: Cell<u64>,
    deadline: Instant,
    /// Nanoseconds spent blocked on the host (not interpreter CPU); subtracted from the CPU budget.
    waited_ns: Arc<AtomicU64>,
    logs: RefCell<Logs>,
    /// Tool batches go to the thread that called `execute`, which owns the host's dispatch closure.
    to_host: Sender<HostBatch>,
    from_host: Receiver<Dispatch>,
}

fn call_error(category: &str, message: &str) -> Json {
    json!({ "ok": false, "error": { "category": category, "message": message } })
}

impl Shared {
    fn host_call(&self, ctx: &Ctx<'_>, batch_json: &str) -> rquickjs::Result<String> {
        let throw = |m: &str| Err(Exception::throw_message(ctx, m));
        let Ok(Json::Array(items)) = serde_json::from_str::<Json>(batch_json) else { return throw("malformed batch") };
        if items.len() > self.budgets.max_batch {
            return throw("batch too large");
        }
        let mut out: Vec<Option<Json>> = vec![None; items.len()];
        let mut calls: Vec<(usize, Call)> = Vec::new();
        let seq = self.seq.get() + 1;
        for (i, it) in items.iter().enumerate() {
            let Some(tool) = it.get("tool").and_then(|t| t.as_str()) else { return throw("malformed batch") };
            if !self.tools.contains(tool) {
                out[i] = Some(call_error("unknown-tool", &format!("unknown tool: {}", sanitize(tool))));
            } else if self.calls.get() >= self.budgets.max_tool_calls {
                out[i] = Some(call_error("tool-call-limit", &format!("tool call limit {} reached", self.budgets.max_tool_calls)));
            } else {
                self.calls.set(self.calls.get() + 1);
                calls.push((i, Call { id: format!("c{seq}-{i}"), tool: tool.to_string(), args: it.get("args").cloned().unwrap_or(Json::Null) }));
            }
        }
        if !calls.is_empty() {
            self.seq.set(seq);
            self.batches.set(self.batches.get() + 1);
            let just: Vec<Call> = calls.iter().map(|(_, c)| c.clone()).collect();
            let wait_start = Instant::now();
            let answer = if self.to_host.send((seq, just.clone(), self.deadline)).is_ok() { self.from_host.recv().unwrap_or(Dispatch::Cancelled) } else { Dispatch::Cancelled };
            self.waited_ns.fetch_add(wait_start.elapsed().as_nanos() as u64, Ordering::Relaxed);
            match answer {
                Dispatch::Cancelled => {
                    self.halt.store(HALT_CANCEL, Ordering::SeqCst);
                    return throw("cancelled");
                }
                Dispatch::TimedOut => {
                    self.halt.store(HALT_TIMEOUT, Ordering::SeqCst);
                    return throw("interrupted");
                }
                Dispatch::Results(raw) => {
                    let Some(results) = validate_results(&just, &raw) else {
                        self.halt.store(HALT_INTERNAL, Ordering::SeqCst);
                        return throw("malformed tool-result");
                    };
                    let size: usize = results.iter().map(|r| r.to_string().len()).sum();
                    if size > self.budgets.max_tool_result_bytes {
                        let msg = format!("tool results are {size} bytes, limit {}", self.budgets.max_tool_result_bytes);
                        for (i, _) in &calls {
                            out[*i] = Some(call_error("output-too-large", &msg));
                        }
                    } else {
                        for ((i, _), r) in calls.iter().zip(results) {
                            out[*i] = Some(r);
                        }
                    }
                }
            }
        }
        let out: Vec<Json> = out.into_iter().map(|o| o.unwrap_or(Json::Null)).collect();
        Ok(Json::Array(out).to_string())
    }

    fn log(&self, line: &str) {
        let mut l = self.logs.borrow_mut();
        if l.truncated {
            return;
        }
        if l.bytes + line.len() > MAX_LOG_BYTES {
            let room = MAX_LOG_BYTES.saturating_sub(l.bytes);
            let mut cut = room.min(line.len());
            while !line.is_char_boundary(cut) {
                cut -= 1;
            }
            let part = line[..cut].to_string();
            l.bytes = MAX_LOG_BYTES;
            l.lines.push(part);
            l.lines.push("[logs truncated]".into());
            l.truncated = true;
        } else {
            l.bytes += line.len();
            l.lines.push(line.to_string());
        }
    }
}

/// Map the host's raw results to one normalized result per call, in call order. None when malformed.
pub fn validate_results(calls: &[Call], raw: &[Json]) -> Option<Vec<Json>> {
    if raw.len() != calls.len() {
        return None;
    }
    let mut out = Vec::with_capacity(calls.len());
    for c in calls {
        let r = raw.iter().find(|r| r.get("id").and_then(|i| i.as_str()) == Some(c.id.as_str()))?;
        let ok = r.get("ok")?.as_bool()?;
        if ok {
            out.push(json!({ "ok": true, "value": r.get("value").cloned().unwrap_or(Json::Null) }));
        } else {
            let e = r.get("error");
            let cat = e.and_then(|e| e.get("category")).and_then(|c| c.as_str()).unwrap_or("tool-error");
            let msg = e.and_then(|e| e.get("message")).and_then(|c| c.as_str()).unwrap_or("tool failed");
            out.push(call_error(&sanitize(cat)[..sanitize(cat).len().min(64)], &sanitize(msg)));
        }
    }
    Some(out)
}

fn wrap(program: &str, call: bool) -> String {
    format!("(async () => {{\n{program}\n}}){}", if call { "()" } else { "" })
}

/// Line of `program:L:C` in a stack, mapped back past the wrapper line.
fn stack_line(stack: &str) -> Option<u64> {
    let i = stack.find("program:")?;
    let rest = &stack[i + 8..];
    let n: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    let n: u64 = n.parse().ok()?;
    Some(n.saturating_sub(1).max(1))
}

const PASS_CATEGORIES: &[&str] = &["unknown-tool", "tool-call-limit", "unsupported-feature", "bad-request", "output-too-large"];

/// Turn a caught JS value into (category, message, line, toolCategory).
fn classify<'a>(ctx: &Ctx<'a>, v: Value<'a>, halt: u8, cancel_flag: bool, compile: bool) -> (String, String, Option<u64>, Option<String>) {
    let mut message = String::new();
    let mut line = None;
    let mut name = String::new();
    let mut cat: Option<String> = None;
    if let Some(obj) = v.as_object() {
        if let Some(ex) = obj.as_exception() {
            message = ex.message().unwrap_or_default();
            line = ex.stack().as_deref().and_then(stack_line);
        }
        name = obj.get::<_, Option<String>>("name").ok().flatten().unwrap_or_default();
        cat = obj.get::<_, Option<String>>("category").ok().flatten();
    } else if let Some(s) = v.as_string() {
        message = s.to_string().unwrap_or_default();
    } else if let Ok(Some(s)) = ctx.json_stringify(v.clone()) {
        message = s.to_string().unwrap_or_default();
    }
    let lower = message.to_lowercase();
    let mut tool_cat = None;
    let category = if lower.contains("out of memory") {
        "memory"
    } else if halt == HALT_CPU {
        "cpu"
    } else if lower.contains("interrupted") || halt == HALT_TIMEOUT || halt == HALT_CANCEL {
        if halt == HALT_CANCEL || (halt == HALT_NONE && cancel_flag) { "cancelled" } else { "timeout" }
    } else if lower.contains("stack size") {
        "stack"
    } else if let Some(c) = cat.as_deref().filter(|c| PASS_CATEGORIES.contains(c)) {
        match c {
            "unknown-tool" => "unknown-tool",
            "tool-call-limit" => "tool-call-limit",
            "unsupported-feature" => "unsupported-feature",
            "bad-request" => "bad-request",
            _ => "output-too-large",
        }
    } else if lower.contains("eval is not defined")
        || lower.contains("module")
        || lower.contains("import")
        || lower.contains("export")
    {
        "unsupported-feature"
    } else if name == "SyntaxError" || (compile && name.is_empty()) {
        "syntax"
    } else {
        tool_cat = cat;
        "runtime-exception"
    };
    (category.to_string(), message, line, tool_cat)
}

fn has_module_syntax(program: &str) -> bool {
    program.lines().any(|l| {
        let t = l.trim_start();
        ["import ", "import{", "import*", "import\"", "import'", "export "].iter().any(|p| t.starts_with(p))
    })
}

fn is_cancelled(halt: &AtomicU8, cancel: &AtomicBool) -> bool {
    halt.load(Ordering::SeqCst) == HALT_CANCEL || cancel.load(Ordering::Relaxed)
}

/// Run one `ukit.codemode.exec/1` payload. Program failure is data: the return value is
/// always a `ukit.codemode.result/1` object. `dispatch` answers tool batches.
pub fn execute(payload: &Json, cancel: &'static AtomicBool, dispatch: &mut DispatchFn<'_>) -> Json {
    // The engine runs on its own thread and asks this one (which owns `dispatch`) to answer each tool batch, so no borrow has to
    // outlive its scope. The thread's stack covers the QuickJS stack limit the request may raise (budgets.stackBytes).
    let stack = parse_request(payload).map_or(Budgets::default().stack_bytes, |r| r.budgets.stack_bytes);
    let (to_host, batches) = channel::<HostBatch>();
    let (answer, from_host) = channel::<Dispatch>();
    let owned = payload.clone();
    let worker = std::thread::Builder::new()
        .name("codemode-engine".into())
        .stack_size(stack.saturating_add(8 << 20))
        .spawn(move || run_engine(&owned, cancel, to_host, from_host));
    let Ok(worker) = worker else { return err_result("internal", "engine thread could not start".to_string(), None) };
    while let Ok((seq, calls, deadline)) = batches.recv() {
        if answer.send(dispatch(seq, &calls, deadline)).is_err() {
            break;
        }
    }
    drop(answer);
    worker.join().unwrap_or_else(|_| err_result("internal", "engine thread panicked".to_string(), None))
}

/// The Rust global allocator, recording the live and the peak bytes QuickJS holds. QuickJS enforces the heap limit before it
/// calls the allocator; this only observes. When the heap runs out while QuickJS builds the "out of memory" error itself, the
/// program's promise rejects with a bare null and no message (seen on macOS); the peak is what still shows the heap was full.
struct PeakAllocator {
    live: usize,
    limit: usize,
    peak: Arc<AtomicUsize>,
    refused: Arc<AtomicBool>,
}

impl PeakAllocator {
    /// Refuse (and remember that we did) an allocation that would take the live bytes past the heap budget.
    fn over(&self, extra: usize) -> bool {
        if self.live.saturating_add(extra) > self.limit {
            self.refused.store(true, Ordering::SeqCst);
            return true;
        }
        false
    }

    fn grew(&mut self, p: *mut u8) -> *mut u8 {
        if !p.is_null() {
            // SAFETY: p is non-null and was just returned by RustAllocator.alloc/calloc/realloc, so it carries RustAllocator's header.
            self.live += unsafe { RustAllocator::usable_size(p) };
            self.peak.fetch_max(self.live, Ordering::Relaxed);
        }
        p
    }
}

// This type only refuses (returns null, which QuickJS handles as out of memory) and counts bytes; every block comes from RustAllocator.
// SAFETY: alloc/calloc/realloc/dealloc/usable_size delegate to RustAllocator unchanged, so its size and 8-byte alignment hold (u64, QuickJS's largest value).
unsafe impl Allocator for PeakAllocator {
    fn alloc(&mut self, size: usize) -> *mut u8 {
        if self.over(size) {
            return std::ptr::null_mut();
        }
        let p = RustAllocator.alloc(size);
        self.grew(p)
    }

    fn calloc(&mut self, count: usize, size: usize) -> *mut u8 {
        if self.over(count.saturating_mul(size)) {
            return std::ptr::null_mut();
        }
        let p = RustAllocator.calloc(count, size);
        self.grew(p)
    }

    // SAFETY: QuickJS frees only pointers this allocator returned, and every one of those came from RustAllocator, so it can free it.
    unsafe fn dealloc(&mut self, ptr: *mut u8) {
        if ptr.is_null() {
            return;
        }
        self.live = self.live.saturating_sub(RustAllocator::usable_size(ptr));
        RustAllocator.dealloc(ptr)
    }

    // SAFETY: QuickJS reallocates only pointers this allocator returned (from RustAllocator); null goes to alloc, and a refusal leaves it intact.
    unsafe fn realloc(&mut self, ptr: *mut u8, new_size: usize) -> *mut u8 {
        if ptr.is_null() {
            return self.alloc(new_size);
        }
        let old = RustAllocator::usable_size(ptr);
        if self.over(new_size.saturating_sub(old)) {
            return std::ptr::null_mut(); // the old block is untouched
        }
        let p = RustAllocator.realloc(ptr, new_size);
        if p.is_null() {
            return p; // the old block is untouched
        }
        self.live = self.live.saturating_sub(old);
        self.grew(p)
    }

    // SAFETY: QuickJS asks only about pointers this allocator returned, all from RustAllocator, whose header this reads.
    unsafe fn usable_size(ptr: *mut u8) -> usize {
        RustAllocator::usable_size(ptr)
    }
}

fn run_engine(payload: &Json, cancel: &'static AtomicBool, to_host: Sender<HostBatch>, from_host: Receiver<Dispatch>) -> Json {
    let t0 = Instant::now();
    let req = match parse_request(payload) {
        Ok(r) => r,
        Err(e) => return e,
    };
    let b = req.budgets.clone();
    let peak = Arc::new(AtomicUsize::new(0));
    let refused = Arc::new(AtomicBool::new(false));
    let rt = match Runtime::new_with_alloc(PeakAllocator { live: 0, limit: b.heap_bytes, peak: peak.clone(), refused: refused.clone() }) {
        Ok(rt) => rt,
        Err(e) => return err_result("internal", format!("runtime: {e}"), None),
    };
    // The allocator enforces the budget (and records a refusal); QuickJS's own limit sits a little higher so it never refuses first
    // and the refusal stays observable. QuickJS's bookkeeping counts a few bytes more per block than the allocator's usable size.
    rt.set_memory_limit(b.heap_bytes.saturating_add(b.heap_bytes / 8 + (256 << 10)));
    rt.set_max_stack_size(b.stack_bytes);
    let deadline = t0 + Duration::from_millis(b.deadline_ms);
    let halt = Arc::new(AtomicU8::new(HALT_NONE));
    let waited_ns = Arc::new(AtomicU64::new(0));
    {
        let halt = halt.clone();
        let waited = waited_ns.clone();
        let cpu_budget = Duration::from_millis(b.cpu_ms);
        let cpu_on = b.cpu_ms > 0;
        rt.set_interrupt_handler(Some(Box::new(move || {
            if halt.load(Ordering::Relaxed) != HALT_NONE || cancel.load(Ordering::Relaxed) {
                return true;
            }
            let now = Instant::now();
            if now >= deadline {
                return true;
            }
            if cpu_on {
                let busy = now.duration_since(t0).saturating_sub(Duration::from_nanos(waited.load(Ordering::Relaxed)));
                if busy >= cpu_budget {
                    let _ = halt.compare_exchange(HALT_NONE, HALT_CPU, Ordering::SeqCst, Ordering::SeqCst);
                    return true;
                }
            }
            false
        })));
    }
    // No Eval-free compile path exists in QuickJS (the host's own compile needs the Eval
    // intrinsic), so the prelude removes eval/Function instead. No Proxy/WeakRef/Performance,
    // no module loader, no std/os modules, no timers.
    type Intrinsics = (
        intrinsic::Eval,
        intrinsic::Date,
        intrinsic::RegExpCompiler,
        intrinsic::RegExp,
        intrinsic::Json,
        intrinsic::MapSet,
        intrinsic::TypedArrays,
        intrinsic::Promise,
    );
    let ctx = match Context::custom::<Intrinsics>(&rt) {
        Ok(c) => c,
        Err(e) => return err_result("internal", format!("context: {e}"), None),
    };
    let shared = Rc::new(Shared {
        tools: req.tools.iter().cloned().collect(),
        budgets: b.clone(),
        halt: halt.clone(),
        seq: Cell::new(0),
        calls: Cell::new(0),
        batches: Cell::new(0),
        deadline,
        waited_ns,
        logs: RefCell::new(Logs { lines: Vec::new(), bytes: 0, truncated: false }),
        to_host,
        from_host,
    });
    let mut run_started = Instant::now();
    let init_us = t0.elapsed().as_micros() as u64;

    let outcome: Result<Option<String>, (String, String, Option<u64>, Option<String>)> = ctx.with(|ctx| {
        macro_rules! fail {
            ($v:expr, $c:expr) => {
                classify(&ctx, $v, halt.load(Ordering::SeqCst), cancel.load(Ordering::Relaxed), $c)
            };
        }
        let internal = |m: String| ("internal".to_string(), m, None, None);
        let opts = |name: &str| {
            let mut o = EvalOptions::default();
            o.filename = Some(name.to_string());
            o
        };
        if req.validate_only {
            // Compile the wrapper without calling it. No tools/prelude: nothing can reach the host.
            return match ctx.eval_with_options::<Value, _>(wrap(&req.program, false), opts("program")) {
                Ok(_) => Ok(None),
                Err(_) => Err(fail!(ctx.catch(), true)),
            };
        }
        let sh = shared.clone();
        let call = match Function::new(ctx.clone(), move |c: Ctx<'_>, batch: String| sh.host_call(&c, &batch)) {
            Ok(f) => f,
            Err(e) => return Err(internal(format!("host fn: {e}"))),
        };
        let sh = shared.clone();
        let log = match Function::new(ctx.clone(), move |line: String| sh.log(&line)) {
            Ok(f) => f,
            Err(e) => return Err(internal(format!("host fn: {e}"))),
        };
        let prelude: Function = match ctx.eval_with_options(PRELUDE, opts("prelude")) {
            Ok(f) => f,
            Err(_) => return Err(internal("prelude failed to compile".into())),
        };
        if prelude.call::<_, ()>((call, log, req.tools.clone(), b.max_batch as u64)).is_err() {
            return Err(internal("prelude failed to run".into()));
        }
        run_started = Instant::now();
        let promise: Promise = match ctx.eval_with_options(wrap(&req.program, true), opts("program")) {
            Ok(p) => p,
            Err(_) => return Err(fail!(ctx.catch(), true)),
        };
        // Every tool call is synchronous, so one drain settles the program or proves it never will.
        if let Err(e) = ctx.drain_jobs() {
            return Err(match e.into_value(&ctx) {
                Ok(v) => fail!(v, false),
                Err(_) => internal("a queued job failed".into()),
            });
        }
        match promise.result::<Value>() {
            Some(Ok(v)) => match ctx.json_stringify(v) {
                Ok(s) => Ok(s.and_then(|s| s.to_string().ok())),
                Err(_) => Err(fail!(ctx.catch(), false)),
            },
            Some(Err(_)) => Err(fail!(ctx.catch(), false)),
            None => {
                let h = halt.load(Ordering::SeqCst);
                if h == HALT_INTERNAL {
                    return Err(internal("malformed tool-result frame".into()));
                }
                Err(("runtime-exception".into(), "program never settled: a promise was left pending".into(), None, None))
            }
        }
    });
    let run_us = run_started.elapsed().as_micros() as u64;
    let usage = rt.memory_usage();
    let h = halt.load(Ordering::SeqCst);

    let mut result = match outcome {
        Err((category, message, line, tool_cat)) => {
            // Static import/export is a syntax error inside a function body; name it for what it is.
            let category = if category == "syntax" && has_module_syntax(&req.program) { "unsupported-feature".to_string() } else { category };
            // An allocation failure can surface as a null/empty exception value (no message to classify): that is memory
            // exhaustion only when the allocator actually refused an allocation, not when the heap merely peaked high once.
            let exhausted = refused.load(Ordering::SeqCst);
            let category = if category == "runtime-exception" && exhausted && matches!(message.trim(), "" | "null" | "undefined") { "memory".to_string() } else { category };
            // A cancel/timeout that the program swallowed still stops the run.
            let mut r = err_result(&category, message, line);
            if let Some(tc) = tool_cat {
                r["error"]["toolCategory"] = json!(sanitize(&tc));
            }
            r
        }
        Ok(_) if h == HALT_CPU => err_result("cpu", "run stopped: the CPU budget was exhausted", None),
        Ok(_) if h == HALT_CANCEL || h == HALT_TIMEOUT || is_cancelled(&halt, cancel) => {
            err_result(if is_cancelled(&halt, cancel) { "cancelled" } else { "timeout" }, "run stopped before the program finished", None)
        }
        Ok(None) if req.validate_only => json!({ "contract": RESULT_CONTRACT, "status": "ok", "valid": true, "logs": [], "stats": empty_stats() }),
        Ok(v) => {
            let text = v.unwrap_or_else(|| "null".to_string());
            if text.len() > b.max_result_bytes {
                err_result("output-too-large", format!("result is {} bytes, limit {}", text.len(), b.max_result_bytes), None)
            } else {
                json!({ "contract": RESULT_CONTRACT, "status": "ok", "value": text, "logs": [], "stats": empty_stats() })
            }
        }
    };
    if req.validate_only && result["status"] == "error" {
        result["valid"] = json!(false);
    }
    let logs = std::mem::take(&mut shared.logs.borrow_mut().lines);
    result["logs"] = json!(logs);
    result["stats"] = json!({
        "initUs": init_us,
        "runUs": run_us,
        "toolCalls": shared.calls.get(),
        "batches": shared.batches.get(),
        "memoryUsedBytes": usage.memory_used_size,
        "mallocBytes": usage.malloc_size,
        "peakApprox": (usage.malloc_size.max(usage.memory_used_size)).max(peak.load(Ordering::Relaxed) as i64),
    });
    // Teardown: context first, then the runtime, before the caller writes the result.
    drop(shared);
    drop(ctx);
    drop(rt);
    let _ = Map::<String, Json>::new();
    result
}
