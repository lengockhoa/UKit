//! Thin CLI transport for ukit-core: one JSON request on stdin (or
//! `--handshake`), one JSON response on stdout. Exit 0 when the response is
//! `ok`, 2 for a typed error. No algorithm lives here.

use std::io::{Read, Write};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let response = if args.iter().any(|a| a == "--handshake") {
        ukit_core::protocol::handshake()
    } else {
        let mut raw = Vec::new();
        if let Err(e) = std::io::stdin().read_to_end(&mut raw) {
            ukit_core::protocol::error("io", format!("stdin: {e}"))
        } else {
            ukit_core::handle_request(&raw)
        }
    };
    let ok = response
        .get("ok")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let mut out = std::io::stdout().lock();
    let _ = serde_json::to_writer(&mut out, &response);
    let _ = out.write_all(b"\n");
    let _ = out.flush();
    std::process::exit(if ok { 0 } else { 2 });
}
