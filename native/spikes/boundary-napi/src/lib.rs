use napi::bindgen_prelude::Buffer;
use napi_derive::napi;
use std::sync::atomic::AtomicBool;
use ukit_core::{impact::Ctx, protocol};

#[napi]
pub fn handshake() -> String {
    protocol::handshake().to_string()
}

/// One request, one answer: the bytes the program would read on stdin.
#[napi]
pub fn answer(request: Buffer) -> String {
    let cancel = AtomicBool::new(false);
    ukit_core::handle_request_ctx(&request, &Ctx { cancel: &cancel, emit: &|_| {} }).to_string()
}
