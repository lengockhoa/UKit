//! `judge`: what a finished run proves. The caller started the processes and
//! read their reports; this op counts the results, says which planned tests
//! never answered, gives the verdict, and says for each file that had to run
//! whether it passed. A result that is missing never counts as a pass.

use std::collections::{HashMap, HashSet};

use serde::Deserialize;
use serde_json::{json, Map, Value};

use crate::protocol::PROTOCOL_VERSION;

const OUTCOMES: [&str; 6] = ["passed", "failed", "error", "skipped", "xfailed", "xpassed"];

/// Two cases with one id: the worse result stands for both.
fn severity(outcome: &str) -> u8 {
    match outcome {
        "skipped" | "xfailed" => 1,
        "xpassed" => 2,
        "failed" => 3,
        "error" => 4,
        _ => 0,
    }
}
fn is_failure(outcome: &str) -> bool {
    severity(outcome) >= 3
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    pub index: u64,
    #[serde(default)]
    pub complete: bool,
    #[serde(default)]
    pub exit: Option<i64>,
    pub files: Vec<String>,
    /// Files that could not be collected; null = the runner named none.
    #[serde(default)]
    pub file_errors: Vec<Option<String>>,
    /// id, file, outcome
    pub results: Vec<(String, Option<String>, String)>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Planned {
    pub index: u64,
    pub files: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JudgeRequest {
    pub files: Vec<String>,
    /// Every test id of the inventory; null when the runner lists only files.
    #[serde(default)]
    pub ids: Option<Vec<String>>,
    pub planned: Vec<Planned>,
    pub batches: Vec<Batch>,
    /// Data the run must not touch was changed.
    #[serde(default)]
    pub changed: bool,
    /// The run stopped before its last batch for a reason outside the tests.
    #[serde(default)]
    pub deferred: bool,
    #[serde(default)]
    pub fail_fast: bool,
    /// The files the selection said must run; they are judged one by one.
    #[serde(default)]
    pub expected: Vec<String>,
}

#[derive(Default)]
struct FileState {
    count: u64,
    passed: u64,
    failed: u64,
    collection: bool,
    incomplete: bool,
    bad_exit: bool,
}

pub fn judge(req: &JudgeRequest) -> Value {
    let mut outcome: HashMap<&str, &str> = HashMap::new();
    let mut counts: HashMap<&str, i64> = OUTCOMES.iter().map(|o| (*o, 0)).collect();
    let mut order: Vec<&str> = Vec::new(); // ids that failed, as they were reported
    let mut files: HashMap<&str, FileState> = HashMap::new();
    let mut file_errors = 0usize;
    for b in &req.batches {
        file_errors += b.file_errors.len();
        for f in &b.files {
            let s = files.entry(f).or_default();
            s.incomplete |= !b.complete;
            s.bad_exit |= b.exit != Some(0);
        }
        for f in b.file_errors.iter().flatten() {
            files.entry(f).or_default().collection = true;
        }
        for (id, file, o) in &b.results {
            if let Some(s) = file.as_deref().and_then(|f| files.get_mut(f)) {
                s.count += 1;
                s.passed += u64::from(o == "passed");
                s.failed += u64::from(is_failure(o));
            }
            if let Some(prev) = outcome.get(id.as_str()).copied() {
                if severity(o) <= severity(prev) {
                    continue;
                }
                *counts.entry(prev).or_default() -= 1;
                if is_failure(prev) {
                    order.retain(|x| x != id);
                }
            }
            outcome.insert(id, o);
            *counts.entry(o).or_default() += 1;
            if is_failure(o) {
                order.push(id);
            }
        }
    }
    let ran: HashSet<u64> = req.batches.iter().map(|b| b.index).collect();
    let not_run: Vec<u64> = req.planned.iter().map(|b| b.index).filter(|i| !ran.contains(i)).collect();
    // A file whose tests were divided over batches has not passed while one part is missing.
    for f in req.planned.iter().filter(|b| !ran.contains(&b.index)).flat_map(|b| &b.files) {
        if let Some(s) = files.get_mut(f.as_str()) {
            s.incomplete = true;
        }
    }
    let incomplete: Vec<u64> = req.batches.iter().filter(|b| !b.complete).map(|b| b.index).collect();
    let (mut lost, mut lost_files) = (Vec::new(), Vec::new());
    match &req.ids {
        Some(ids) => lost.extend(ids.iter().filter(|id| !outcome.contains_key(id.as_str()))),
        None => {
            let done: HashSet<&String> = req.batches.iter().filter(|b| b.complete).flat_map(|b| &b.files).collect();
            lost_files.extend(req.files.iter().filter(|f| !done.contains(f)));
        }
    }
    let failed = !order.is_empty() || file_errors > 0;
    let missing = req.files.is_empty() || !incomplete.is_empty() || !not_run.is_empty() || !lost.is_empty() || !lost_files.is_empty() || req.deferred;
    let verdict = if req.changed {
        "UNSAFE"
    } else if failed && ((req.fail_fast && !not_run.is_empty()) || !missing) {
        "FAIL"
    } else if missing {
        "INCOMPLETE"
    } else {
        "PASS"
    };

    let (mut passed, mut problems) = (Vec::new(), Vec::new());
    for f in &req.expected {
        let kind = match files.get(f.as_str()) {
            None => "missing-results",
            Some(s) if s.count == 0 => "missing-results",
            Some(s) if s.failed > 0 => "failed",
            Some(s) if s.collection => "collection-error",
            Some(s) if s.incomplete => "incomplete-batch",
            Some(s) if s.bad_exit => "invalid-batch-exit",
            Some(s) if s.passed == 0 => "no-passing-results",
            Some(_) => {
                passed.push(f);
                continue;
            }
        };
        problems.push(json!({ "file": f, "kind": kind }));
    }
    let receipt = if verdict == "PASS" && !problems.is_empty() { "INCOMPLETE" } else { verdict };
    let counts: Map<String, Value> = counts.into_iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
    json!({
        "ok": true, "protocol": PROTOCOL_VERSION, "verdict": verdict, "counts": counts, "reported": outcome.len(),
        "failedIds": order, "incomplete": incomplete, "notRun": not_run, "unaccounted": lost, "unaccountedFiles": lost_files,
        "receipt": { "verdict": receipt, "passed": passed, "problems": problems },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(change: impl Fn(&mut Value)) -> Value {
        let mut r = json!({ "files": ["a", "b"], "ids": ["a::1", "b::1"], "planned": [{ "index": 1, "files": ["a"] }, { "index": 2, "files": ["b"] }], "expected": ["a", "b"],
            "batches": [{ "index": 1, "complete": true, "exit": 0, "files": ["a"], "results": [["a::1", "a", "passed"]] }, { "index": 2, "complete": true, "exit": 0, "files": ["b"], "results": [["b::1", "b", "passed"]] }] });
        change(&mut r);
        judge(&serde_json::from_value(r).unwrap())
    }

    #[test]
    fn only_a_complete_clean_run_passes() {
        assert_eq!(ask(|_| {})["verdict"], "PASS");
        type Change = fn(&mut Value);
        let cases: [(&str, Change); 9] = [
            ("INCOMPLETE", |r| r["batches"][1]["complete"] = json!(false)),
            ("INCOMPLETE", |r| r["ids"].as_array_mut().unwrap().push(json!("b::2"))),
            ("INCOMPLETE", |r| r["deferred"] = json!(true)),
            ("INCOMPLETE", |r| r["files"] = json!([])),
            ("INCOMPLETE", |r| { r["batches"].as_array_mut().unwrap().pop(); r["ids"] = Value::Null; }),
            ("FAIL", |r| r["batches"][1]["results"][0][2] = json!("error")),
            ("FAIL", |r| r["batches"][1]["fileErrors"] = json!([null])),
            ("FAIL", |r| { r["failFast"] = json!(true); r["batches"].as_array_mut().unwrap().pop(); r["batches"][0]["results"][0][2] = json!("failed"); }),
            ("UNSAFE", |r| r["changed"] = json!(true)),
        ];
        for (i, (want, change)) in cases.into_iter().enumerate() {
            assert_eq!(ask(change)["verdict"], want, "case {i}");
        }
    }

    #[test]
    fn the_worse_result_of_one_id_counts_once() {
        let r = ask(|r| r["batches"][0]["results"] = json!([["a::1", "a", "passed"], ["a::1", "a", "failed"], ["a::1", "a", "error"], ["a::1", "a", "passed"]]));
        assert_eq!((r["counts"]["passed"].as_i64(), r["counts"]["failed"].as_i64(), r["counts"]["error"].as_i64()), (Some(1), Some(0), Some(1)));
        assert_eq!(r["failedIds"], json!(["a::1"]));
    }

    #[test]
    fn a_divided_file_passes_only_as_a_whole() {
        let whole = |r: &mut Value| {
            r["files"] = json!(["a"]);
            r["expected"] = json!(["a"]);
            r["planned"][1]["files"] = json!(["a"]);
            r["ids"] = json!(["a::1", "a::2"]);
            r["batches"][1]["files"] = json!(["a"]);
            r["batches"][1]["results"] = json!([["a::2", "a", "passed"]]);
        };
        assert_eq!(ask(whole)["receipt"]["passed"], json!(["a"]));
        let first = ask(|r| { whole(r); r["batches"][0]["results"][0][2] = json!("failed"); });
        assert_eq!(first["receipt"]["problems"][0]["kind"], "failed");
        let part = ask(|r| { whole(r); r["batches"].as_array_mut().unwrap().pop(); });
        assert_eq!(part["receipt"]["problems"][0]["kind"], "incomplete-batch");
    }
}
