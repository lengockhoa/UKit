use serde::Deserialize;
use serde_json::{json, Value};

use crate::discover::{discover, DiscoverRequest};
use crate::grep::{grep, GrepRequest};
use crate::hash::{hash, HashRequest};
use crate::strip::{strip, StripRequest};

/// Bumped on any incompatible request/response change. The JS loader refuses
/// an artifact whose handshake reports a different protocol.
pub const PROTOCOL_VERSION: u32 = 1;

pub const CAPABILITIES: &[&str] = &["discover", "hash", "grep", "strip"];

#[derive(Deserialize)]
struct Envelope {
    op: String,
    #[serde(default)]
    protocol: Option<u32>,
}

pub fn handshake() -> Value {
    json!({
        "ok": true,
        "name": "ukit-native",
        "version": env!("CARGO_PKG_VERSION"),
        "protocol": PROTOCOL_VERSION,
        "capabilities": CAPABILITIES,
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
        "strip" => match serde_json::from_slice::<StripRequest>(raw) {
            Ok(req) => strip(&req),
            Err(e) => error("bad-request", format!("invalid strip request: {e}")),
        },
        other => error("unknown-op", format!("unsupported op: {other}")),
    }
}
