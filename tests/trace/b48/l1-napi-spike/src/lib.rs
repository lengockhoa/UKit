//! One Node-API function, `request(json) -> json`: the document the child process gets on stdin, answered by the same ukit-core entry point.
//! Hand-written declarations (N-API v1, stable ABI) so that the spike adds no dependency.
use std::os::raw::{c_char, c_void};
use std::ptr::null_mut;

type Env = *mut c_void;
type Value = *mut c_void;
type Callback = unsafe extern "C" fn(Env, *mut c_void) -> Value;
const AUTO_LENGTH: usize = usize::MAX;

extern "C" {
    fn napi_create_function(env: Env, name: *const c_char, len: usize, cb: Callback, data: *mut c_void, out: *mut Value) -> i32;
    fn napi_get_cb_info(env: Env, info: *mut c_void, argc: *mut usize, argv: *mut Value, this: *mut Value, data: *mut *mut c_void) -> i32;
    fn napi_get_value_string_utf8(env: Env, v: Value, buf: *mut c_char, cap: usize, len: *mut usize) -> i32;
    fn napi_create_string_utf8(env: Env, s: *const c_char, len: usize, out: *mut Value) -> i32;
    fn napi_throw_error(env: Env, code: *const c_char, msg: *const c_char) -> i32;
}

unsafe extern "C" fn request(env: Env, info: *mut c_void) -> Value {
    let (mut argc, mut arg, mut out, mut len) = (1usize, null_mut(), null_mut(), 0usize);
    if napi_get_cb_info(env, info, &mut argc, &mut arg, null_mut(), null_mut()) != 0
        || argc < 1
        || napi_get_value_string_utf8(env, arg, null_mut(), 0, &mut len) != 0
    {
        napi_throw_error(env, null_mut(), c"request(json) needs a string".as_ptr());
        return null_mut();
    }
    let mut buf = vec![0u8; len + 1];
    napi_get_value_string_utf8(env, arg, buf.as_mut_ptr().cast(), buf.len(), &mut len);
    buf.truncate(len);
    let answer = ukit_core::handle_request(&buf).to_string();
    napi_create_string_utf8(env, answer.as_ptr().cast(), answer.len(), &mut out);
    out
}

/// # Safety
/// Called once by node when the addon is loaded.
#[no_mangle]
pub unsafe extern "C" fn napi_register_module_v1(env: Env, _exports: Value) -> Value {
    let mut f = null_mut();
    napi_create_function(env, c"request".as_ptr(), AUTO_LENGTH, request, null_mut(), &mut f);
    f
}
