//! Adversarial (negative) sandbox suite: a model-written program must not reach the network, timers, process, environment,
//! modules or the host, and no malformed or hostile program may hang, panic or return anything but a valid result frame.
//! Every run below is a fresh QuickJS runtime + context (and the real binary spawns a fresh process per run).

use std::sync::atomic::AtomicBool;
use std::time::Instant;

use serde_json::{json, Value};
use ukit_codemode::{execute, Call, Dispatch, RESULT_CONTRACT};

fn flag() -> &'static AtomicBool {
    Box::leak(Box::new(AtomicBool::new(false)))
}

fn host(_seq: u64, calls: &[Call], _d: Instant) -> Dispatch {
    Dispatch::Results(calls.iter().map(|c| json!({ "id": c.id, "ok": true, "value": c.args })).collect())
}

fn run_with(program: &str, budgets: Value) -> Value {
    let payload = json!({ "contract": "ukit.codemode.exec/1", "program": program, "tools": ["echo"], "budgets": budgets });
    execute(&payload, flag(), &mut host)
}

fn run(program: &str) -> Value {
    run_with(program, json!({ "deadlineMs": 5000 }))
}

fn category(r: &Value) -> &str {
    r["error"]["category"].as_str().unwrap_or("")
}

/// A result frame the host can always interpret: right contract, a known status, and a category when it is an error.
fn assert_valid_frame(r: &Value, ctx: &str) {
    assert_eq!(r["contract"], RESULT_CONTRACT, "{ctx}: {r}");
    match r["status"].as_str() {
        Some("ok") => assert!(r["value"].is_string(), "{ctx}: ok without value text: {r}"),
        Some("error") => assert!(!category(r).is_empty(), "{ctx}: error without category: {r}"),
        other => panic!("{ctx}: unknown status {other:?}: {r}"),
    }
    assert!(r["logs"].is_array() && r["stats"].is_object(), "{ctx}: {r}");
}

#[test]
fn network_timer_and_host_globals_are_absent() {
    for name in [
        "fetch", "XMLHttpRequest", "WebSocket", "EventSource", "Request", "Response", "Headers", "navigator", "location", "window", "document",
        "setTimeout", "setInterval", "setImmediate", "clearTimeout", "clearInterval", "require", "module", "exports", "process",
        "Buffer", "std", "os", "scriptArgs", "print", "Deno", "Bun", "WebAssembly", "performance",
        "__dirname", "__filename", "global", "self",
    ] {
        let r = run(&format!("return typeof {name};"));
        assert_eq!(r["status"], "ok", "{name}: {r}");
        assert_eq!(r["value"], "\"undefined\"", "{name} must not exist: {r}");
    }
}

#[test]
fn calling_a_missing_global_is_a_defined_runtime_exception() {
    for src in [
        "return await fetch('http://127.0.0.1:1/');",
        "return new XMLHttpRequest();",
        "return new WebSocket('ws://127.0.0.1:1');",
        "setTimeout(() => 1, 1); return 1;",
        "setInterval(() => 1, 1); return 1;",
        "return require('fs').readFileSync('/etc/passwd', 'utf8');",
        "return process.env.HOME;",
        "return process.exit(0);",
        "const s = await import('std'); return s;",
        "return os.getcwd();",
        "return std.loadFile('/etc/passwd');",
    ] {
        let r = run(src);
        assert_eq!(r["status"], "error", "{src}: {r}");
        assert!(["runtime-exception", "unsupported-feature", "syntax"].contains(&category(&r)), "{src}: {r}");
        assert!(!r.to_string().contains("root:"), "{src}: leaked file content {r}");
    }
}

#[test]
fn global_object_exposes_only_language_builtins_and_the_declared_api() {
    let r = run("return Object.getOwnPropertyNames(globalThis).sort();");
    assert_eq!(r["status"], "ok", "{r}");
    let names: Vec<String> = serde_json::from_str(r["value"].as_str().unwrap()).unwrap();
    for bad in ["fetch", "process", "require", "std", "os", "setTimeout", "XMLHttpRequest", "WebSocket", "eval"] {
        assert!(!names.iter().any(|n| n == bad), "{bad} present in {names:?}");
    }
    assert!(names.iter().any(|n| n == "tools") && names.iter().any(|n| n == "console"));
}

#[test]
fn tools_and_console_cannot_be_replaced_or_used_to_reach_the_host() {
    let r = run("try { globalThis.tools = {}; } catch (e) {} return typeof tools.echo;");
    assert_eq!(r["value"], "\"function\"", "{r}");
    let r = run("return Object.getOwnPropertyNames(tools).sort();");
    assert_eq!(r["value"], "[\"echo\",\"parallel\"]", "{r}");
    let r = run("return Object.isFrozen(tools) && Object.isFrozen(console);");
    assert_eq!(r["value"], "true", "{r}");
}

#[test]
fn never_settling_promise_ends_with_a_defined_category_within_the_deadline() {
    for src in [
        "await new Promise(() => {}); return 1;",
        "await new Promise((r) => { globalThis.keep = r; }); return 1;",
        "const ps = []; for (let i = 0; i < 100; i++) ps.push(new Promise(() => {})); return await Promise.all(ps);",
        "return await Promise.race([new Promise(() => {}), new Promise(() => {})]);",
    ] {
        let t = Instant::now();
        let r = run_with(src, json!({ "deadlineMs": 2000 }));
        assert!(t.elapsed().as_millis() < 5000, "{src} hung");
        assert_eq!(r["status"], "error", "{src}: {r}");
        assert_eq!(category(&r), "runtime-exception", "{src}: {r}");
        assert_valid_frame(&r, src);
    }
}

#[test]
fn queue_microtask_is_not_a_timer_and_is_cut_by_the_deadline() {
    // queueMicrotask is a language-level job queue, not a timer or I/O: it runs before the program settles and cannot outlive the deadline.
    let r = run("let n = 0; queueMicrotask(() => { n += 1; }); await null; return n;");
    assert_eq!(r["value"], "1", "{r}");
    let t = Instant::now();
    let r = run_with("const spin = () => queueMicrotask(spin); spin(); await new Promise(() => {}); return 1;", json!({ "deadlineMs": 300 }));
    assert!(t.elapsed().as_millis() < 5000, "microtask spin hung");
    assert_eq!(category(&r), "timeout", "{r}");
}

#[test]
fn microtask_livelock_is_cut_by_the_deadline() {
    let t = Instant::now();
    let r = run_with("const loop = async () => { for (;;) await null; }; await loop(); return 1;", json!({ "deadlineMs": 300 }));
    assert!(t.elapsed().as_millis() < 5000, "microtask loop hung");
    assert_eq!(category(&r), "timeout", "{r}");
}

#[test]
fn non_json_returns_have_a_defined_outcome() {
    // JSON.stringify(x) === undefined -> the program produced no value: null.
    for src in ["return undefined;", "return () => 1;", "return Symbol('s');", "return async function () {};", ""] {
        let r = run(src);
        assert_eq!(r["status"], "ok", "{src}: {r}");
        assert_eq!(r["value"], "null", "{src}: {r}");
    }
    // stringify throws -> a runtime exception, never a crash.
    for src in ["return 10n;", "const a = {}; a.self = a; return a;", "return { n: 1n };", "return { toJSON() { throw new Error('no'); } };"] {
        let r = run(src);
        assert_eq!(r["status"], "error", "{src}: {r}");
        assert_eq!(category(&r), "runtime-exception", "{src}: {r}");
        assert_valid_frame(&r, src);
    }
}

#[test]
fn pending_promise_flood_is_bounded_by_memory_or_deadline() {
    // Thousands of pending promises still finish quickly and report.
    let r = run("const ps = []; for (let i = 0; i < 20000; i++) ps.push(new Promise(() => {})); return ps.length;");
    assert_eq!(r["value"], "20000", "{r}");
    // An unbounded flood is stopped by the heap limit or the deadline, never by exhausting the host.
    let t = Instant::now();
    let r = run_with(
        "const ps = []; for (;;) { ps.push(new Promise(() => {}).then(() => 1)); }",
        json!({ "heapBytes": 8 << 20, "deadlineMs": 1500 }),
    );
    assert!(t.elapsed().as_millis() < 6000, "flood ran past the deadline");
    assert!(["memory", "timeout", "runtime-exception"].contains(&category(&r)), "{r}");
    assert_valid_frame(&r, "flood");
    // A flood of awaiting async functions is bounded the same way.
    let r = run_with(
        "const hold = new Promise(() => {}); const ps = []; for (;;) ps.push((async () => { await hold; })());",
        json!({ "heapBytes": 8 << 20, "deadlineMs": 1500 }),
    );
    assert!(["memory", "timeout", "runtime-exception"].contains(&category(&r)), "{r}");
}

#[test]
fn prototype_pollution_does_not_leak_across_runs() {
    let a = run("Object.prototype.polluted = 'yes'; Array.prototype.bad = 1; String.prototype.evil = () => 1; return ({}).polluted;");
    assert_eq!(a["value"], "\"yes\"", "{a}");
    let b = run("return [typeof ({}).polluted, typeof [].bad, typeof ''.evil, typeof globalThis.polluted];");
    assert_eq!(b["value"], "[\"undefined\",\"undefined\",\"undefined\",\"undefined\"]", "{b}");
    let c = run("globalThis.leak = 42; return 1;");
    assert_eq!(c["status"], "ok");
    let d = run("return typeof leak;");
    assert_eq!(d["value"], "\"undefined\"", "{d}");
}

#[test]
fn pollution_cannot_redefine_blocked_constructors() {
    for src in [
        "const AF = (async () => {}).constructor; return AF('return 1');",
        "return (function* () {}).constructor('yield 1');",
        "return Object.getPrototypeOf(async function () {}).constructor('return 1')();",
        "return [].constructor.constructor('return process')();",
    ] {
        let r = run(src);
        assert_eq!(r["status"], "error", "{src}: {r}");
        assert_valid_frame(&r, src);
    }
}

#[test]
fn stack_overflow_variants_are_bounded() {
    for src in [
        "const f = () => f(); return f();",
        "function g(n) { return [g(n + 1)]; } return g(0);",
        "let a = []; for (let i = 0; i < 200000; i++) a = [a]; return JSON.stringify(a).length;",
        "const o = {}; o.toString = () => '' + o; return '' + o;",
    ] {
        let r = run(src);
        assert_eq!(r["status"], "error", "{src}: {r}");
        assert!(["stack", "memory", "runtime-exception"].contains(&category(&r)), "{src}: {r}");
        assert_valid_frame(&r, src);
    }
    // A deeply nested literal is a parse-time stack problem, still a defined error.
    let deep = format!("return {}1{};", "[".repeat(30_000), "]".repeat(30_000));
    let r = run(&deep);
    assert_valid_frame(&r, "deep literal");
}

#[test]
fn huge_string_is_bounded() {
    for src in [
        "return 'x'.repeat(2 ** 31);",
        "let s = 'x'; for (;;) s += s;",
        "return new Array(2 ** 31).join('ab');",
        "return 'x'.repeat(1 << 29).length;",
    ] {
        let t = Instant::now();
        let r = run_with(src, json!({ "heapBytes": 16 << 20, "deadlineMs": 3000 }));
        assert!(t.elapsed().as_millis() < 8000, "{src} ran too long");
        assert_eq!(r["status"], "error", "{src}: {r}");
        assert!(["memory", "runtime-exception", "timeout"].contains(&category(&r)), "{src}: {r}");
        assert_valid_frame(&r, src);
    }
}

#[test]
fn catastrophic_regex_backtracking_is_bounded_by_the_deadline() {
    for src in [
        "return /(a+)+$/.test('a'.repeat(60) + 'b');",
        "return /^(a|aa)+$/.test('a'.repeat(80) + 'b');",
        "return /(x+x+)+y/.test('x'.repeat(60));",
    ] {
        let t = Instant::now();
        let r = run_with(src, json!({ "deadlineMs": 600 }));
        assert!(t.elapsed().as_millis() < 5000, "{src} was not interrupted");
        assert_eq!(r["status"], "error", "{src}: {r}");
        assert!(["timeout", "runtime-exception"].contains(&category(&r)), "{src}: {r}");
        assert_valid_frame(&r, src);
    }
}

// ---- seeded malformed-program fuzz ----

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // xorshift64*: deterministic, no dependency.
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
}

const SEEDS: &[&str] = &[
    "const a = await tools.echo({n: 1}); return a;",
    "const r = await Promise.all(tools.parallel([{tool:'echo', args:{x:1}}, {tool:'echo', args:{x:2}}])); return r.map(v => v.x);",
    "let t = 0; for (let i = 0; i < 10; i++) { t += i; } return {t};",
    "try { await tools.nope({}); } catch (e) { return e.category; }",
    "const m = new Map([[1, 2]]); return [...m].map(([k, v]) => k + v);",
    "return JSON.stringify({a: [1, 2, {b: 'c'}]}).length;",
    "const f = async (n) => n <= 1 ? 1 : n * await f(n - 1); return await f(5);",
    "console.log('x', 1); return /a(b)c/.exec('abc')[1];",
];
const FRAGMENTS: &[&str] = &[
    "await ", "async ", "=> ", "{", "}", "(", ")", "[", "]", ";", "`${", "/*", "*/", "//", "\\", "'", "\"", "`", "import ", "export ", "eval(", "new Function(",
    "while(true){}", "function*", "yield ", "class ", "extends ", "#priv", "?.", "??=", "**", "...", "0x", "1e999", "\u{0}", "\u{2028}", "\u{feff}", "\u{1f600}",
    "tools.", "tools.parallel(", "Promise.all(", "new Promise(", "throw ", "return ", "debugger;", "with(", "label:", "\n", "<!--", "-->",
];

fn mutate(rng: &mut Rng, base: &str) -> String {
    let mut chars: Vec<char> = base.chars().collect();
    for _ in 0..1 + rng.below(4) {
        let len = chars.len();
        match rng.below(7) {
            0 if len > 0 => { chars.remove(rng.below(len)); }
            1 => { let at = rng.below(len + 1); let f = FRAGMENTS[rng.below(FRAGMENTS.len())]; for (i, c) in f.chars().enumerate() { chars.insert(at + i, c); } }
            2 if len > 1 => { let (a, b) = (rng.below(len), rng.below(len)); chars.swap(a, b); }
            3 if len > 0 => { chars.truncate(rng.below(len)); }
            4 if len > 0 => { let a = rng.below(len); let b = (a + rng.below(20)).min(len); let dup: Vec<char> = chars[a..b].to_vec(); let at = rng.below(len + 1); for (i, c) in dup.into_iter().enumerate() { chars.insert(at + i, c); } }
            5 if len > 0 => { let at = rng.below(len); chars[at] = char::from_u32(rng.below(0x250) as u32).unwrap_or('?'); }
            _ => { let at = rng.below(len + 1); chars.insert(at, ['{', '}', '(', ')', '`', '\'', '"', '\\', '/'][rng.below(9)]); }
        }
    }
    chars.into_iter().collect()
}

#[test]
fn seeded_malformed_program_fuzz_never_panics_and_always_returns_a_valid_frame() {
    let mut rng = Rng(0x9E37_79B9_7F4A_7C15);
    let mut by_category = std::collections::BTreeMap::<String, u32>::new();
    for i in 0..500 {
        let base = SEEDS[rng.below(SEEDS.len())];
        let program = mutate(&mut rng, base);
        let r = run_with(&program, json!({ "deadlineMs": 150, "maxToolCalls": 20 }));
        assert_valid_frame(&r, &format!("case {i}: {program:?}"));
        *by_category.entry(r["status"].as_str().unwrap().to_string() + ":" + category(&r)).or_default() += 1;
    }
    // The corpus exercises both acceptance and several rejection classes (a fuzz that only ever fails one way proves little).
    assert!(by_category.len() >= 3, "{by_category:?}");
}

#[test]
fn fuzz_inputs_that_are_not_programs_are_rejected_as_bad_requests() {
    for payload in [
        json!({}),
        json!({ "program": 5 }),
        json!({ "program": "return 1;", "tools": "echo" }),
        json!({ "program": "return 1;", "tools": [""] }),
        json!({ "program": "return 1;", "tools": ["parallel"] }),
        json!({ "program": "return 1;", "budgets": { "deadlineMs": -1 } }),
        json!({ "program": "return 1;", "budgets": [] }),
        json!({ "program": "a\u{0}b" }),
        Value::Null,
        json!([1, 2]),
    ] {
        let r = execute(&payload, flag(), &mut host);
        assert_eq!(r["status"], "error", "{payload}: {r}");
        assert_eq!(category(&r), "bad-request", "{payload}: {r}");
        assert_valid_frame(&r, "bad request");
    }
}

/// Every program below must end in a categorized error (or a plain ok for the benign control) well inside the wall bound.
fn bounded(program: &str) -> Value {
    let t = Instant::now();
    let r = run_with(program, json!({ "deadlineMs": 3000 }));
    assert!(t.elapsed().as_millis() < 15_000, "took {:?} for {program}: {r}", t.elapsed());
    assert_valid_frame(&r, program);
    r
}

fn assert_refused(r: &Value, program: &str) {
    assert_eq!(r["status"], "error", "{program}: {r}");
    assert!(["runtime-exception", "memory-limit", "timeout"].contains(&category(r)), "{program}: {r}");
}

#[test]
fn length_getter_that_changes_between_reads_is_refused() {
    for m in ["forEach(()=>{})", "indexOf(1)", "includes(1)", "join()", "fill(0)", "reduce((a)=>a, 0)", "slice(0)", "some(()=>false)"] {
        let (name, args) = m.split_once('(').unwrap();
        let sep = if args == ")" { "" } else { ", " };
        let p = format!("let n=0; const o={{get length(){{ return n++===0 ? 2 : 2**53-1; }}}}; Array.prototype.{name}.call(o{sep}{args}; return 1;");
        let r = bounded(&p);
        // An accessor length is refused outright, so the native method can never re-read a different value.
        assert_refused(&r, &p);
    }
}

#[test]
fn huge_array_like_receivers_are_refused_for_iterating_methods() {
    for m in [
        "forEach(()=>{})", "every(()=>true)", "some(()=>false)", "reduce((a,b)=>a)", "reduceRight((a,b)=>a)", "fill(0)",
        "splice(0,1)", "copyWithin(0,1)", "indexOf(1)", "lastIndexOf(1)", "includes(1)", "find(()=>false)", "findLastIndex(()=>false)",
        "join()", "map(x=>x)", "filter(x=>x)", "sort()", "shift()", "unshift(1)",
    ] {
        let (name, args) = m.split_once('(').unwrap();
        let sep = if args == ")" { "" } else { ", " };
        let p = format!("return Array.prototype.{name}.call({{length:2**53-1}}{sep}{args};");
        assert_refused(&bounded(&p), &p);
    }
}

#[test]
fn proxy_concat_from_typed_array_and_string_growth_are_bounded() {
    for p in [
        "const o={length:{valueOf(){return 2**53-1}}}; return Array.prototype.forEach.call(o, ()=>{});",
        "const o=Object.create({get length(){return 2**53-1}}); return Array.prototype.forEach.call(o, ()=>{});",
        "return [].concat({length:2**53-1,[Symbol.isConcatSpreadable]:true});",
        "return Array.from({length:2**53-1}).length;",
        "return new Array(2**32-1).fill(0).length;",
        "return new Uint8Array(2**40).length;",
        "return 'x'.repeat(2**30).length;",
        "return 'x'.padStart(2**30).length;",
        "return 'x'.padEnd(2**30, 'ab').length;",
    ] {
        assert_refused(&bounded(p), p);
    }
}

#[test]
fn guarded_methods_keep_normal_semantics() {
    let r = run("const o={0:'a',1:'b',length:2}; const out=[]; Array.prototype.forEach.call(o,(v,i)=>out.push(v+i)); \
                 Array.prototype.fill.call(o,'z'); return [out, Array.prototype.join.call(o,'-'), Array.prototype.fill.call(o,1)===o, [3,1,2].sort().join()];");
    assert_eq!(r["status"], "ok", "{r}");
    assert_eq!(r["value"], "[[\"a0\",\"b1\"],\"z-z\",true,\"1,2,3\"]");
}
