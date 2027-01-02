//! v2 NDJSON adapter: request envelope in, progress frames out, tool results in via the inbox.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::{execute, Call, Dispatch, EXEC_CONTRACT};

pub const OP: &str = "codemode";

fn frame(req: &Value, status: &str, ok: bool, payload: Value, err: Option<(&str, String)>) -> Value {
    let mut f = json!({
        "v": 2, "type": "result",
        "requestId": req.get("requestId").cloned().unwrap_or(Value::Null),
        "candidateId": req.get("candidateId").cloned().unwrap_or(Value::Null),
        "projectId": req.get("projectId").cloned().unwrap_or(Value::Null),
        "snapshotId": req.get("snapshotId").cloned().unwrap_or(Value::Null),
        "status": status, "ok": ok, "payload": payload,
    });
    if let Some((code, message)) = err {
        f["error"] = json!({ "code": code, "message": message });
    }
    f
}

/// True when `req` is a v2 request for this op.
pub fn is_codemode(req: &Value) -> bool {
    req.get("v").and_then(|v| v.as_u64()) == Some(2)
        && req.get("op").or_else(|| req.get("action")).and_then(|v| v.as_str()) == Some(OP)
}

/// Handle one v2 `codemode` request; returns the final v2 result frame.
pub fn handle_v2(req: &Value, cancel: &'static AtomicBool, emit: &(dyn Fn(Value) + Sync), inbox: Option<&Receiver<Value>>) -> Value {
    let bad = |code: &str, m: String| frame(req, "infra-failure", false, Value::Null, Some((code, m)));
    for k in ["requestId", "candidateId"] {
        if !req.get(k).and_then(|x| x.as_str()).map_or(false, |s| !s.is_empty() && s.len() <= 256) {
            return bad("bad-request", format!("{k} must be a non-empty string (<=256)"));
        }
    }
    let payload = req.get("payload").cloned().unwrap_or_else(|| json!({}));
    let Some(contract) = payload.get("contract").and_then(|c| c.as_str()) else {
        return bad("bad-request", "payload.contract is required".into());
    };
    let major = contract
        .strip_prefix("ukit.codemode.exec/")
        .and_then(|r| r.split('.').next())
        .and_then(|m| m.parse::<u64>().ok());
    if major != Some(1) {
        return bad("version-mismatch", format!("contract {contract:?} is not supported (speaks {EXEC_CONTRACT})"));
    }
    let mut dispatch = |seq: u64, calls: &[Call], deadline: Instant| -> Dispatch {
        emit(json!({
            "type": "progress", "kind": "tool-call", "seq": seq,
            "calls": calls.iter().map(|c| json!({ "id": c.id, "tool": c.tool, "args": c.args })).collect::<Vec<_>>(),
        }));
        let Some(inbox) = inbox else { return Dispatch::Cancelled };
        loop {
            if cancel.load(Ordering::Relaxed) {
                return Dispatch::Cancelled;
            }
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Dispatch::TimedOut;
            }
            match inbox.recv_timeout(left.min(Duration::from_millis(100))) {
                Ok(m) => match m.get("type").and_then(|t| t.as_str()) {
                    Some("cancel") => return Dispatch::Cancelled,
                    Some("tool-result") if m.get("seq").and_then(|s| s.as_u64()) == Some(seq) => {
                        return Dispatch::Results(m.get("results").and_then(|r| r.as_array()).cloned().unwrap_or_default());
                    }
                    _ => {}
                },
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return Dispatch::Cancelled,
            }
        }
    };
    let result = execute(&payload, cancel, &mut dispatch);
    frame(req, "ok", true, result, None)
}
