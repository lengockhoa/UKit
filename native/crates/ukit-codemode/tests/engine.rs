use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::{json, Value};
use ukit_codemode::{execute, Call, Dispatch};

fn flag() -> &'static AtomicBool {
    Box::leak(Box::new(AtomicBool::new(false)))
}

/// Echo tool host: `echo` returns its args, `fail` errors, anything else returns null.
fn host(_seq: u64, calls: &[Call], _d: std::time::Instant) -> Dispatch {
    Dispatch::Results(
        calls
            .iter()
            .map(|c| match c.tool.as_str() {
                "fail" => json!({ "id": c.id, "ok": false, "error": { "category": "boom", "message": "it broke at /Users/x/secret/file.txt" } }),
                "big" => json!({ "id": c.id, "ok": true, "value": "x".repeat(5000) }),
                _ => json!({ "id": c.id, "ok": true, "value": c.args }),
            })
            .collect(),
    )
}

fn run_with(program: &str, tools: &[&str], budgets: Value, cancel: &'static AtomicBool) -> Value {
    let payload = json!({ "contract": "ukit.codemode.exec/1", "program": program, "tools": tools, "budgets": budgets });
    execute(&payload, cancel, &mut host)
}

fn run(program: &str, tools: &[&str]) -> Value {
    run_with(program, tools, json!({}), flag())
}

fn category(r: &Value) -> &str {
    r["error"]["category"].as_str().unwrap_or("")
}

#[test]
fn ok_program_returns_json_text() {
    let r = run("return {a: 1 + 2, b: [1,2]};", &[]);
    assert_eq!(r["status"], "ok", "{r}");
    assert_eq!(r["contract"], "ukit.codemode.result/1");
    assert_eq!(r["value"], "{\"a\":3,\"b\":[1,2]}");
    assert!(r["stats"]["memoryUsedBytes"].as_u64().unwrap() > 0);
}

#[test]
fn undefined_result_is_null_and_logs_are_returned() {
    let r = run("console.log('hi', {x: 1}); console.log(7);", &[]);
    assert_eq!(r["status"], "ok", "{r}");
    assert_eq!(r["value"], "null");
    assert_eq!(r["logs"], json!(["hi {\"x\":1}", "7"]));
}

#[test]
fn logs_are_bounded() {
    let r = run("for (let i = 0; i < 2000; i++) console.log('x'.repeat(100)); return 1;", &[]);
    assert_eq!(r["status"], "ok", "{r}");
    let total: usize = r["logs"].as_array().unwrap().iter().map(|l| l.as_str().unwrap().len()).sum();
    assert!(total <= 8192 + 32, "{total}");
    assert_eq!(r["logs"].as_array().unwrap().last().unwrap(), "[logs truncated]");
}

#[test]
fn tools_single_and_parallel() {
    let r = run(
        "const a = await tools.echo({n: 1});
         const [b, c] = await Promise.all(tools.parallel([{tool:'echo', args:{n:2}}, {tool:'echo', args:{n:3}}]));
         return [a.n, b.n, c.n];",
        &["echo"],
    );
    assert_eq!(r["status"], "ok", "{r}");
    assert_eq!(r["value"], "[1,2,3]");
    assert_eq!(r["stats"]["toolCalls"], 3);
    assert_eq!(r["stats"]["batches"], 2);
}

#[test]
fn tool_failure_rejects_with_category_and_no_paths() {
    let r = run("try { await tools.fail({}); } catch (e) { return [e.category, e.message]; }", &["fail"]);
    assert_eq!(r["status"], "ok", "{r}");
    let v: Value = serde_json::from_str(r["value"].as_str().unwrap()).unwrap();
    assert_eq!(v[0], "boom");
    assert!(!v[1].as_str().unwrap().contains("/Users"), "{v}");
}

#[test]
fn uncaught_tool_failure_is_runtime_exception() {
    let r = run("await tools.fail({});", &["fail"]);
    assert_eq!(category(&r), "runtime-exception", "{r}");
    assert_eq!(r["error"]["toolCategory"], "boom");
    assert!(!r["error"]["message"].as_str().unwrap().contains("/Users"));
}

#[test]
fn syntax_error_reports_line() {
    let r = run("const a = 1;\nconst b = ;\nreturn a;", &[]);
    assert_eq!(r["status"], "error", "{r}");
    assert_eq!(category(&r), "syntax", "{r}");
    assert_eq!(r["error"]["line"], 2, "{r}");
}

#[test]
fn runtime_exception_reports_line() {
    let r = run("const a = 1;\nthrow new Error('nope');", &[]);
    assert_eq!(category(&r), "runtime-exception", "{r}");
    assert_eq!(r["error"]["message"], "nope");
    assert_eq!(r["error"]["line"], 2, "{r}");
}

#[test]
fn validate_only_compiles_without_running() {
    let ok = execute(&json!({ "contract": "ukit.codemode.exec/1", "program": "return 1;", "validateOnly": true }), flag(), &mut host);
    assert_eq!(ok["status"], "ok", "{ok}");
    assert_eq!(ok["valid"], true);
    let bad = execute(&json!({ "contract": "ukit.codemode.exec/1", "program": "let = ;", "validateOnly": true }), flag(), &mut host);
    assert_eq!(category(&bad), "syntax", "{bad}");
    assert_eq!(bad["valid"], false);
}

#[test]
fn infinite_loop_times_out() {
    let t = std::time::Instant::now();
    let r = run_with("while (true) {}", &[], json!({ "deadlineMs": 150 }), flag());
    assert_eq!(category(&r), "timeout", "{r}");
    assert!(t.elapsed().as_millis() < 3000);
}

#[test]
fn memory_blowup_is_memory() {
    let r = run_with("const a = []; while (true) a.push('x'.repeat(1000000));", &[], json!({ "heapBytes": 8 << 20 }), flag());
    assert_eq!(category(&r), "memory", "{r}");
}

// Many small allocations: the heap can run out while QuickJS builds the "out of memory" error itself, so the program's
// promise rejects with no exception value at all (macOS, observed in native-rust-ci). Still memory, never a program error.
#[test]
fn memory_blowup_in_small_steps_is_memory() {
    for _ in 0..3 {
        let r = run_with("const a = []; while (true) { a.push('x'.repeat(100000) + Math.random()); }", &[], json!({ "heapBytes": 8 << 20 }), flag());
        assert_eq!(category(&r), "memory", "{r}");
    }
}

// A program that really throws null is a program error, not memory exhaustion.
#[test]
fn throwing_null_is_not_memory() {
    let r = run_with("throw null;", &[], json!({ "heapBytes": 8 << 20 }), flag());
    assert_ne!(category(&r), "memory", "{r}");
}

#[test]
fn stack_overflow_is_stack() {
    let r = run("function f(n) { return f(n + 1) + 1; } return f(0);", &[]);
    assert_eq!(category(&r), "stack", "{r}");
}

#[test]
fn eval_and_function_constructors_are_blocked() {
    for src in [
        "return eval('1+1');",
        "return new Function('return 1')();",
        "return Function('return 1')();",
        "return (() => {}).constructor('return 1')();",
        "const A = Object.getPrototypeOf(async function () {}).constructor; return await new A('return 1')();",
        "const G = Object.getPrototypeOf(function* () {}).constructor; return new G('yield 1')().next();",
        "return [].constructor.constructor('return 1')();",
    ] {
        let r = run(src, &[]);
        assert_eq!(category(&r), "unsupported-feature", "{src} -> {r}");
    }
}

#[test]
fn eval_global_is_gone() {
    let r = run("return typeof globalThis.eval + typeof Function;", &[]);
    assert_eq!(r["value"], "\"undefinedfunction\"", "{r}");
}

#[test]
fn import_is_blocked() {
    for src in ["import fs from 'fs'; return 1;", "const m = await import('os'); return m;", "return typeof require + typeof std + typeof os + typeof setTimeout;"] {
        let r = run(src, &[]);
        if src.starts_with("return typeof") {
            assert_eq!(r["value"], "\"undefinedundefinedundefinedundefined\"", "{r}");
        } else {
            assert_eq!(category(&r), "unsupported-feature", "{src} -> {r}");
        }
    }
}

#[test]
fn host_function_is_not_reachable() {
    let r = run("return [typeof __ukit_call, typeof __ukit_log, Object.keys(globalThis).includes('__ukit_call')];", &[]);
    assert_eq!(r["value"], "[\"undefined\",\"undefined\",false]");
}

#[test]
fn output_too_large_includes_size() {
    let r = run_with("return 'y'.repeat(5000);", &[], json!({ "maxResultBytes": 1000 }), flag());
    assert_eq!(category(&r), "output-too-large", "{r}");
    assert!(r["error"]["message"].as_str().unwrap().contains("5002"), "{r}");
}

#[test]
fn tool_call_limit() {
    let r = run_with("let n = 0; for (let i = 0; i < 5; i++) { await tools.echo({i}); n++; } return n;", &["echo"], json!({ "maxToolCalls": 3 }), flag());
    assert_eq!(category(&r), "tool-call-limit", "{r}");
    assert_eq!(r["stats"]["toolCalls"], 3);
}

#[test]
fn unknown_tool_rejects_without_a_frame() {
    let mut frames = 0;
    let mut h = |s: u64, c: &[Call], d: std::time::Instant| {
        frames += 1;
        host(s, c, d)
    };
    let payload = json!({ "contract": "ukit.codemode.exec/1", "program": "await tools.parallel([{tool:'ghost', args:{}}])[0];", "tools": ["echo"] });
    let r = execute(&payload, flag(), &mut h);
    assert_eq!(category(&r), "unknown-tool", "{r}");
    assert_eq!(frames, 0);
}

#[test]
fn batch_limit_and_tool_result_limit() {
    let r = run_with("await tools.parallel([1,2,3].map(() => ({tool:'echo'})));", &["echo"], json!({ "maxBatch": 2 }), flag());
    assert_eq!(category(&r), "bad-request", "{r}");
    let r = run_with("await tools.big({});", &["big"], json!({ "maxToolResultBytes": 1000 }), flag());
    assert_eq!(category(&r), "output-too-large", "{r}");
}

#[test]
fn cancel_flag_stops_a_running_program() {
    let c = flag();
    let c2: &'static AtomicBool = c;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(100));
        c2.store(true, Ordering::Relaxed);
    });
    let r = run_with("while (true) {}", &[], json!({}), c);
    assert_eq!(category(&r), "cancelled", "{r}");
}

#[test]
fn cancel_while_waiting_for_a_tool() {
    let mut h = |_: u64, _: &[Call], _: std::time::Instant| Dispatch::Cancelled;
    let payload = json!({ "contract": "ukit.codemode.exec/1", "program": "try { await tools.echo({}); } catch (e) {} return 1;", "tools": ["echo"] });
    let r = execute(&payload, flag(), &mut h);
    assert_eq!(category(&r), "cancelled", "{r}");
}

#[test]
fn request_validation() {
    let r = execute(&json!({ "contract": "ukit.codemode.exec/1", "program": "x".repeat(100), "budgets": { "maxProgramBytes": 10 } }), flag(), &mut host);
    assert_eq!(category(&r), "program-too-large", "{r}");
    let r = execute(&json!({ "contract": "ukit.codemode.exec/1", "program": "return 1;\0" }), flag(), &mut host);
    assert_eq!(category(&r), "bad-request", "{r}");
    let r = execute(&json!({ "contract": "ukit.codemode.exec/1", "program": "1", "tools": ["parallel"] }), flag(), &mut host);
    assert_eq!(category(&r), "bad-request", "{r}");
    let r = execute(&json!({ "contract": "ukit.codemode.exec/1", "program": "1", "budgets": { "deadlineMs": 0 } }), flag(), &mut host);
    assert_eq!(category(&r), "bad-request", "{r}");
}

#[test]
fn wire_rejects_unknown_contract_major() {
    use ukit_codemode::wire::handle_v2;
    let req = json!({ "v": 2, "requestId": "r", "candidateId": "c", "op": "codemode", "payload": { "contract": "ukit.codemode.exec/2", "program": "return 1;" } });
    let f = handle_v2(&req, flag(), &|_| {}, None);
    assert_eq!(f["ok"], false);
    assert_eq!(f["error"]["code"], "version-mismatch");
    let req = json!({ "v": 2, "requestId": "r", "candidateId": "c", "op": "codemode", "payload": { "contract": "ukit.codemode.exec/1", "program": "return 2;" } });
    let f = handle_v2(&req, flag(), &|_| {}, None);
    assert_eq!(f["ok"], true);
    assert_eq!(f["payload"]["value"], "2");
}

#[test]
fn cpu_budget_interrupts_busy_loop() {
    let started = std::time::Instant::now();
    let r = run_with("while (true) {}", &[], json!({ "cpuMs": 50, "deadlineMs": 30000 }), flag());
    assert_eq!(r["status"], "error", "{r}");
    assert_eq!(category(&r), "cpu", "{r}");
    assert!(started.elapsed().as_secs() < 10, "cpu budget must stop the loop long before the wall deadline");
}

#[test]
fn wall_timeout_stays_distinct_from_cpu() {
    let r = run_with("while (true) {}", &[], json!({ "deadlineMs": 100 }), flag());
    assert_eq!(category(&r), "timeout", "{r}");
}

#[test]
fn cpu_budget_is_validated() {
    let r = run_with("return 1;", &[], json!({ "cpuMs": 0 }), flag());
    assert_eq!(r["status"], "error", "{r}");
    let ok = run_with("return 1;", &[], json!({ "cpuMs": 5000 }), flag());
    assert_eq!(ok["status"], "ok", "{ok}");
}

#[test]
fn stats_report_memory_and_timing_fields() {
    let small = run("return 1;", &[]);
    let big = run("const a = []; for (let i = 0; i < 20000; i++) a.push('x'.repeat(50) + i); return a.length;", &[]);
    assert_eq!(big["status"], "ok", "{big}");
    let s = small["stats"]["memoryUsedBytes"].as_u64().unwrap();
    let b = big["stats"]["memoryUsedBytes"].as_u64().unwrap();
    assert!(b >= s, "{s} {b}");
    assert!(big["stats"]["initUs"].is_u64() && big["stats"]["runUs"].is_u64(), "{big}");
}

// Heap that peaked near the budget and was freed again is not exhaustion: a later bare `throw null` is a program error.
#[test]
fn throwing_null_after_freeing_a_large_heap_is_not_memory() {
    let src = "let a = []; for (let i = 0; i < 2; i++) { a.push(new Array(200000).fill(i)); } a = null; throw null;";
    let r = run_with(src, &[], json!({ "heapBytes": 8 << 20 }), flag());
    assert_ne!(category(&r), "memory", "{r}");
    assert!(r["stats"]["peakApprox"].as_u64().unwrap() > (8u64 << 20) / 10 * 8, "the program must have pushed the heap past 80%: {r}");
}
