//! Thin CLI transport for ukit-core. v1: one JSON request on stdin (EOF ends
//! it) or `--handshake`, one JSON response on stdout. v2: the request is the
//! first newline-terminated JSON line; the process then emits optional NDJSON
//! `{"type":"progress"}` frames and one final `{"type":"result"}` frame. While
//! it runs a `{"type":"cancel"}` line on stdin cancels it (status `cancelled`);
//! every other line, and the end of the input, goes to the op.
//! The v2 `codemode` op (ukit-codemode, QuickJS) is routed here; everything else goes to ukit-core.
//! Exit 0 when the response is `ok`, 2 otherwise. No algorithm lives here.

use std::io::{BufRead, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use ukit_core::impact::Ctx;
use ukit_core::protocol::{error, MAX_REQUEST_BYTES};

fn read_request(stdin: &mut std::io::StdinLock) -> Result<Vec<u8>, serde_json::Value> {
    let limit = MAX_REQUEST_BYTES as u64 + 1;
    let mut buf = Vec::new();
    if let Err(e) = stdin.by_ref().take(limit).read_until(b'\n', &mut buf) {
        return Err(error("io", format!("stdin: {e}")));
    }
    // A v1 request is a single JSON document (possibly multi-line): when the
    // first line is not complete JSON, keep reading to EOF.
    if serde_json::from_slice::<serde_json::Value>(&buf).is_err() && (buf.len() as u64) < limit {
        let rest = limit - buf.len() as u64;
        if let Err(e) = stdin.by_ref().take(rest).read_to_end(&mut buf) {
            return Err(error("io", format!("stdin: {e}")));
        }
    }
    if buf.len() > MAX_REQUEST_BYTES {
        return Err(error("payload-too-large", format!("request exceeds {MAX_REQUEST_BYTES} bytes")));
    }
    Ok(buf)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let out = Mutex::new(std::io::stdout());
    let cancel: &'static AtomicBool = Box::leak(Box::new(AtomicBool::new(false)));
    let response = if !ukit_core::protocol::processor_supported() {
        error("startup", "this processor has no SHA-256 instructions")
    } else if args.iter().any(|a| a == "--handshake") {
        ukit_core::protocol::handshake()
    } else {
        // The lock ends with this statement: the thread below needs it to see a cancel line while the op runs.
        let request = read_request(&mut std::io::stdin().lock());
        match request {
            Err(e) => e,
            Ok(raw) => {
                let is_v2 = serde_json::from_slice::<serde_json::Value>(&raw)
                    .ok()
                    .map_or(false, |v| v.get("v").is_some());
                let (to_op, inbox) = std::sync::mpsc::channel();
                if is_v2 {
                    std::thread::spawn(move || {
                        for line in std::io::stdin().lock().lines() {
                            let Ok(line) = line else { break };
                            let Ok(message) = serde_json::from_str::<serde_json::Value>(&line) else { continue };
                            if message["type"] == "cancel" {
                                cancel.store(true, Ordering::Relaxed);
                            }
                            let _ = to_op.send(message);
                        }
                    });
                }
                let emit = |frame: serde_json::Value| {
                    if let Ok(mut o) = out.lock() {
                        let _ = serde_json::to_writer(&mut *o, &frame);
                        let _ = o.write_all(b"\n");
                        let _ = o.flush();
                    }
                };
                let codemode = is_v2
                    .then(|| serde_json::from_slice::<serde_json::Value>(&raw).ok())
                    .flatten()
                    .filter(ukit_codemode::wire::is_codemode);
                match codemode {
                    Some(req) => ukit_codemode::wire::handle_v2(&req, cancel, &emit, Some(&inbox)),
                    None => ukit_core::handle_session(&raw, &Ctx { cancel, emit: &emit }, is_v2.then_some(&inbox)),
                }
            }
        }
    };
    // The handshake (`--handshake` and the stdin `{"op":"handshake"}` the JS loader sends) advertises the ops this binary
    // routes beyond ukit-core's own list.
    let mut response = response;
    if let Some(caps) = response.get_mut("capabilities").and_then(|c| c.as_array_mut()) {
        let cap = serde_json::json!(ukit_codemode::CAPABILITY);
        if !caps.contains(&cap) {
            caps.push(cap);
        }
    }
    let ok = response.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
    let mut o = out.lock().unwrap();
    let _ = serde_json::to_writer(&mut *o, &response);
    let _ = o.write_all(b"\n");
    let _ = o.flush();
    std::process::exit(if ok { 0 } else { 2 });
}
