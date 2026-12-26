use std::sync::atomic::AtomicBool;
use std::sync::mpsc::Receiver;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::closure::{closure, ClosureRequest};
use crate::discover::{discover, DiscoverRequest};
use crate::execute::{execute, ExecuteRequest};
use crate::grep::{grep, GrepRequest};
use crate::hash::{hash, HashRequest};
use crate::impact::{impact, Ctx, ImpactRequest};
use crate::judge::{judge, JudgeRequest};
use crate::mentions::{mentions, MentionsRequest};
use crate::schedule::{schedule, ScheduleRequest};
use crate::select::{select, SelectRequest};
use crate::strip::{strip, StripRequest};

/// Bumped on any incompatible request/response change. The JS loader refuses
/// an artifact whose handshake reports a different protocol.
pub const PROTOCOL_VERSION: u32 = 1;

pub const CAPABILITIES: &[&str] = &["discover", "hash", "grep", "strip", "impact", "schedule", "select", "judge", "execute", "mentions", "closure"];
/// Protocol versions this binary can speak. `protocol` in the handshake stays
/// 1 (legacy loaders compare it for equality); v2 clients read `protocols`.
pub const SUPPORTED_PROTOCOLS: &[u32] = &[1, 2];
pub const MAX_REQUEST_BYTES: usize = 64 * 1024 * 1024;

/// v2 status vocabulary and error taxonomy (the JS bridge mirrors both).
pub const STATUSES: &[&str] = &["ok", "incomplete", "infra-failure", "test-failure", "cancelled", "timeout"];
pub const ERROR_CODES: &[&str] = &[
    "startup", "bad-request", "unknown-op", "graph", "schedule", "worker", "evidence",
    "version-mismatch", "payload-too-large",
];

#[derive(Deserialize)]
struct Envelope {
    op: String,
    #[serde(default)]
    protocol: Option<u32>,
}

/// False on a processor without an instruction this build always uses; the caller then takes its JS path.
/// Only the Windows ARM64 build has such an instruction (SHA-256, see native/.cargo/config.toml).
pub fn processor_supported() -> bool {
    #[cfg(all(windows, target_arch = "aarch64", target_feature = "sha2"))]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn IsProcessorFeaturePresent(feature: u32) -> i32;
        }
        const ARM_V8_CRYPTO: u32 = 30;
        unsafe { IsProcessorFeaturePresent(ARM_V8_CRYPTO) != 0 } // SAFETY: takes and returns an integer, no memory is shared
    }
    #[cfg(not(all(windows, target_arch = "aarch64", target_feature = "sha2")))]
    true
}

pub fn handshake() -> Value {
    json!({
        "ok": true,
        "name": "ukit-native",
        "version": env!("CARGO_PKG_VERSION"),
        "protocol": PROTOCOL_VERSION,
        "capabilities": CAPABILITIES,
        "protocols": SUPPORTED_PROTOCOLS,
        "statuses": STATUSES,
        "errorCodes": ERROR_CODES,
        "maxRequestBytes": MAX_REQUEST_BYTES,
        "progress": true,
        "target": target_triple(),
    })
}

fn target_triple() -> String {
    format!(
        "{}-{}-{}",
        std::env::consts::ARCH,
        std::env::consts::OS,
        target_env()
    )
}

fn target_env() -> &'static str {
    if cfg!(target_env = "musl") {
        "musl"
    } else if cfg!(target_env = "gnu") {
        "gnu"
    } else if cfg!(target_env = "msvc") {
        "msvc"
    } else {
        "none"
    }
}

pub fn error(code: &str, message: impl Into<String>) -> Value {
    json!({ "ok": false, "protocol": PROTOCOL_VERSION, "error": { "code": code, "message": message.into() } })
}

/// Decode one JSON request and run it. Never panics on bad input: every
/// failure is a typed `{ok:false,error:{code}}` response.
pub fn handle_request(raw: &[u8]) -> Value {
    let cancel = AtomicBool::new(false);
    handle_request_ctx(raw, &Ctx { cancel: &cancel, emit: &|_| {} })
}

/// Full entry point: v2 envelopes (`"v":2`) get the v2 response frame, with
/// optional progress frames through `ctx.emit`; everything else is v1.
pub fn handle_request_ctx(raw: &[u8], ctx: &Ctx) -> Value {
    handle_session(raw, ctx, None)
}

/// The same for a transport that keeps its input open: `inbox` carries the lines after the request.
pub fn handle_session(raw: &[u8], ctx: &Ctx, inbox: Option<&Receiver<Value>>) -> Value {
    if raw.len() > MAX_REQUEST_BYTES {
        return error("payload-too-large", format!("request {} > {MAX_REQUEST_BYTES} bytes", raw.len()));
    }
    if let Ok(v) = serde_json::from_slice::<Value>(raw) {
        if v.get("v").and_then(|x| x.as_u64()).is_some() {
            return handle_v2(&v, ctx, inbox);
        }
    }
    handle_v1(raw, ctx, None)
}

fn v2_frame(req: &Value, status: &str, ok: bool, payload: Value, err: Option<(&str, String)>) -> Value {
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

fn handle_v2(req: &Value, ctx: &Ctx, inbox: Option<&Receiver<Value>>) -> Value {
    let v = req.get("v").and_then(|x| x.as_u64()).unwrap_or(0);
    if v != 2 {
        return v2_frame(req, "infra-failure", false, Value::Null, Some(("version-mismatch", format!("request v{v}, native speaks 2"))));
    }
    let bad = |code: &str, msg: String| v2_frame(req, "infra-failure", false, Value::Null, Some((code, msg)));
    for k in ["requestId", "candidateId"] {
        if !req.get(k).map_or(false, |x| x.as_str().map_or(false, |s| !s.is_empty() && s.len() <= 256)) {
            return bad("bad-request", format!("{k} must be a non-empty string (<=256)"));
        }
    }
    let Some(op) = req.get("op").or_else(|| req.get("action")).and_then(|x| x.as_str()) else {
        return bad("bad-request", "missing op/action".into());
    };
    // Op payload = `payload` object; envelope ids are merged in for ops that use them.
    let mut payload = req.get("payload").cloned().unwrap_or_else(|| json!({}));
    let Some(obj) = payload.as_object_mut() else {
        return bad("bad-request", "payload must be an object".into());
    };
    for k in ["projectId", "snapshotId"] {
        if let Some(x) = req.get(k).filter(|x| !x.is_null()) {
            obj.entry(k).or_insert(x.clone());
        }
    }
    obj.insert("op".into(), json!(op));
    let raw = serde_json::to_vec(&payload).unwrap_or_default();
    let started = std::time::Instant::now();
    let out = handle_v1(&raw, ctx, inbox);
    if out.get("cancelled").and_then(|x| x.as_bool()) == Some(true) {
        return v2_frame(req, "cancelled", false, Value::Null, None);
    }
    if out.get("ok").and_then(|x| x.as_bool()) == Some(true) {
        let mut out = out;
        if let Some(o) = out.as_object_mut() {
            o.remove("protocol");
            o.insert("elapsedMs".into(), json!(started.elapsed().as_millis() as u64));
        }
        return v2_frame(req, "ok", true, out, None);
    }
    let code = out["error"]["code"].as_str().unwrap_or("worker");
    let msg = out["error"]["message"].as_str().unwrap_or("").to_string();
    let code = match code {
        "root-unavailable" | "io" => "startup",
        "protocol-mismatch" => "version-mismatch",
        c if ERROR_CODES.contains(&c) => c,
        _ => "worker",
    };
    bad(code, msg)
}

fn handle_v1(raw: &[u8], ctx: &Ctx, inbox: Option<&Receiver<Value>>) -> Value {
    let envelope: Envelope = match serde_json::from_slice(raw) {
        Ok(v) => v,
        Err(e) => return error("bad-request", format!("invalid request envelope: {e}")),
    };
    if let Some(p) = envelope.protocol {
        if p != PROTOCOL_VERSION {
            return error(
                "protocol-mismatch",
                format!("request protocol {p}, native {PROTOCOL_VERSION}"),
            );
        }
    }
    match envelope.op.as_str() {
        "handshake" => handshake(),
        "discover" => match serde_json::from_slice::<DiscoverRequest>(raw) {
            Ok(req) => discover(&req),
            Err(e) => error("bad-request", format!("invalid discover request: {e}")),
        },
        "hash" => match serde_json::from_slice::<HashRequest>(raw) {
            Ok(req) => hash(&req),
            Err(e) => error("bad-request", format!("invalid hash request: {e}")),
        },
        "grep" => match serde_json::from_slice::<GrepRequest>(raw) {
            Ok(req) => grep(&req),
            Err(e) => error("bad-request", format!("invalid grep request: {e}")),
        },
        "impact" => match serde_json::from_slice::<ImpactRequest>(raw) {
            Ok(req) => impact(&req, ctx),
            Err(e) => error("bad-request", format!("invalid impact request: {e}")),
        },
        "mentions" => match serde_json::from_slice::<MentionsRequest>(raw) {
            Ok(req) => mentions(&req),
            Err(e) => error("bad-request", format!("invalid mentions request: {e}")),
        },
        "strip" => match serde_json::from_slice::<StripRequest>(raw) {
            Ok(req) => strip(&req),
            Err(e) => error("bad-request", format!("invalid strip request: {e}")),
        },
        "schedule" => match serde_json::from_slice::<ScheduleRequest>(raw) {
            Ok(req) => schedule(&req),
            Err(e) => error("bad-request", format!("invalid schedule request: {e}")),
        },
        "select" => match serde_json::from_slice::<SelectRequest>(raw) {
            Ok(req) => select(req),
            Err(e) => error("bad-request", format!("invalid select request: {e}")),
        },
        "judge" => match serde_json::from_slice::<JudgeRequest>(raw) {
            Ok(req) => judge(&req),
            Err(e) => error("bad-request", format!("invalid judge request: {e}")),
        },
        "execute" => match serde_json::from_slice::<ExecuteRequest>(raw) {
            Ok(req) => execute(&req, ctx, inbox),
            Err(e) => error("bad-request", format!("invalid execute request: {e}")),
        },
        "closure" => match serde_json::from_slice::<ClosureRequest>(raw) {
            Ok(req) => closure(&req),
            Err(e) => error("bad-request", format!("invalid closure request: {e}")),
        },
        other => error("unknown-op", format!("unsupported op: {other}")),
    }
}
