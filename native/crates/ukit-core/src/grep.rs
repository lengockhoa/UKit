//! `grep`: scan an explicit list of files under a root for a set of literal
//! needles in one bounded batch. Mirrors the JS content-lane probe exactly:
//! the file is decoded as lossy UTF-8 (like Node `readFile(.., 'utf8')`),
//! lower-cased, must contain EVERY needle somewhere, and a hit is a line
//! (1-based, split on `\n` only, so CRLF keeps its `\r`) containing every
//! needle. Needles are matched as given (the caller lower-cases them).
//! `size` is the byte length of the lossy-decoded text, which is what the JS
//! reference counts against its byte budget. Paths resolve under `root` only,
//! with the same containment rules as `hash`.

use std::fs;
use std::io::Read;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::discover::is_contained;
use crate::hash::safe_relative;
use crate::protocol::{error, PROTOCOL_VERSION};

pub const MAX_FILES: usize = 50_000;
pub const MAX_NEEDLES: usize = 64;
pub const MAX_NEEDLE_BYTES: usize = 4096;
/// Per-file read ceiling honoured regardless of `maxBytes`.
pub const MAX_BYTES_CEILING: u64 = 16 * 1024 * 1024;
/// Upper bound on reported lines per file.
pub const MAX_MATCHES_CEILING: usize = 100;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrepRequest {
    pub root: String,
    pub files: Vec<String>,
    pub needles: Vec<String>,
    /// Files larger than this are not read (reason `too-large`).
    #[serde(default = "default_max_bytes")]
    pub max_bytes: u64,
    #[serde(default = "default_matches")]
    pub max_matches_per_file: usize,
    #[serde(default)]
    pub threads: Option<usize>,
}

fn default_max_bytes() -> u64 {
    8 * 1024 * 1024
}

fn default_matches() -> usize {
    1
}

fn result(path: &str, size: u64, lines: Vec<usize>, reason: Option<&str>) -> Value {
    let mut v = json!({ "path": path, "size": size, "line": lines.first(), "lines": lines });
    if let Some(r) = reason {
        v["reason"] = json!(r);
    }
    v
}

fn fail(path: &str, reason: &str) -> Value {
    result(path, 0, Vec::new(), Some(reason))
}

/// First `cap` 1-based lines of `text` (already lower-cased) holding every needle.
fn matching_lines(lower: &str, needles: &[String], cap: usize) -> Vec<usize> {
    if !needles.iter().all(|n| lower.contains(n.as_str())) {
        return Vec::new();
    }
    lower
        .split('\n')
        .enumerate()
        .filter(|(_, line)| needles.iter().all(|n| line.contains(n.as_str())))
        .map(|(i, _)| i + 1)
        .take(cap)
        .collect()
}

/// Read one file under `root` as lossy UTF-8 with the shared containment and
/// size rules. `Err` carries the per-file reason (`grep`/`strip` report it).
pub(crate) fn read_contained(
    root: &Path,
    root_real: &Path,
    rel: &str,
    max_bytes: u64,
) -> Result<String, &'static str> {
    if !safe_relative(rel) {
        return Err("invalid-path");
    }
    let abs = root.join(rel);
    let meta = match fs::metadata(&abs) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err("missing"),
        Err(_) => return Err("unreadable"),
    };
    if !meta.is_file() {
        return Err("not-file");
    }
    match fs::canonicalize(&abs) {
        Ok(real) if is_contained(root_real, &real) => {}
        Ok(_) => return Err("symlink-escape"),
        Err(_) => return Err("unreadable"),
    }
    if meta.len() > max_bytes {
        return Err("too-large");
    }
    let mut bytes = Vec::new();
    let read = fs::File::open(&abs).and_then(|f| f.take(max_bytes + 1).read_to_end(&mut bytes));
    if read.is_err() {
        return Err("unreadable");
    }
    if bytes.len() as u64 > max_bytes {
        return Err("too-large");
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn grep_one(
    root: &Path,
    root_real: &Path,
    rel: &str,
    req: &GrepRequest,
    max_bytes: u64,
    cap: usize,
) -> Value {
    let text = match read_contained(root, root_real, rel, max_bytes) {
        Ok(t) => t,
        Err(reason) => return fail(rel, reason),
    };
    let size = text.len() as u64;
    if size == 0 {
        return result(rel, size, Vec::new(), None);
    }
    result(
        rel,
        size,
        matching_lines(&text.to_lowercase(), &req.needles, cap),
        None,
    )
}

pub fn grep(req: &GrepRequest) -> Value {
    if req.files.len() > MAX_FILES {
        return error(
            "bad-request",
            format!("too many files: {} > {MAX_FILES}", req.files.len()),
        );
    }
    if req.needles.is_empty()
        || req.needles.len() > MAX_NEEDLES
        || req
            .needles
            .iter()
            .any(|n| n.is_empty() || n.len() > MAX_NEEDLE_BYTES || n.contains('\n'))
    {
        return error(
            "bad-request",
            "needles must be 1..=64 non-empty single-line strings",
        );
    }
    let root = Path::new(&req.root);
    let Ok(root_real) = fs::canonicalize(root) else {
        return error(
            "root-unavailable",
            format!("cannot resolve root: {}", req.root),
        );
    };
    let max_bytes = req.max_bytes.min(MAX_BYTES_CEILING);
    let cap = req.max_matches_per_file.clamp(1, MAX_MATCHES_CEILING);
    let threads = req
        .threads
        .unwrap_or_else(|| {
            std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(4)
                .min(8)
        })
        .clamp(1, 16)
        .min(req.files.len().max(1));

    let next = AtomicUsize::new(0);
    let out: Mutex<Vec<Value>> = Mutex::new(vec![Value::Null; req.files.len()]);
    std::thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                if i >= req.files.len() {
                    break;
                }
                let r = grep_one(root, &root_real, &req.files[i], req, max_bytes, cap);
                out.lock().unwrap()[i] = r;
            });
        }
    });
    json!({ "ok": true, "protocol": PROTOCOL_VERSION, "files": out.into_inner().unwrap() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn tmpdir(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("ukit-grep-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    fn req(root: &Path, files: &[&str], needles: &[&str]) -> GrepRequest {
        GrepRequest {
            root: root.to_string_lossy().into(),
            files: files.iter().map(|s| s.to_string()).collect(),
            needles: needles.iter().map(|s| s.to_string()).collect(),
            max_bytes: 1024,
            max_matches_per_file: 1,
            threads: Some(2),
        }
    }

    #[test]
    fn finds_first_line_with_all_needles_case_insensitive_crlf_and_unicode() {
        let d = tmpdir("ok");
        fs::write(
            d.join("a.js"),
            "x\r\nthrow new Error('Cannot Read config')\r\n",
        )
        .unwrap();
        fs::write(d.join("u.js"), "xin chào\n// LỖI: không đọc được\n").unwrap();
        fs::write(d.join("scatter.js"), "cannot\nread\nconfig\n").unwrap();
        let v = grep(&req(
            &d,
            &["a.js", "u.js", "scatter.js"],
            &["cannot", "read", "config"],
        ));
        assert_eq!(v["files"][0]["line"], 2);
        assert!(
            v["files"][2]["line"].is_null(),
            "tokens on different lines are not a hit"
        );
        let v = grep(&req(&d, &["u.js"], &["lỗi", "không"]));
        assert_eq!(v["files"][0]["line"], 2);
        assert_eq!(
            v["files"][0]["size"],
            fs::metadata(d.join("u.js")).unwrap().len()
        );
    }

    #[test]
    fn invalid_utf8_counts_replacement_bytes_like_node() {
        let d = tmpdir("bin");
        fs::write(d.join("b.js"), [b'a', 0xff, 0xfe, b'\n', b'o', b'k']).unwrap();
        let v = grep(&req(&d, &["b.js"], &["ok"]));
        // two invalid bytes -> two U+FFFD (3 bytes each) + "a\nok"
        assert_eq!(v["files"][0]["size"], 1 + 6 + 1 + 2);
        assert_eq!(v["files"][0]["line"], 2);
    }

    #[test]
    fn caps_matches_and_scan_size_and_orders_results() {
        let d = tmpdir("cap");
        fs::write(d.join("m.js"), "hit\nhit\nno\nhit\nhit\n").unwrap();
        fs::write(d.join("e.js"), "").unwrap();
        let mut r = req(&d, &["m.js", "e.js"], &["hit"]);
        r.max_matches_per_file = 3;
        let v = grep(&r);
        assert_eq!(v["files"][0]["lines"], json!([1, 2, 4]));
        assert_eq!(v["files"][1]["size"], 0);
        assert!(v["files"][1]["line"].is_null());
        assert_eq!(v["files"][0]["path"], "m.js");
    }

    #[test]
    fn reasons_and_validation() {
        let d = tmpdir("reasons");
        fs::write(d.join("big.js"), vec![b'x'; 2000]).unwrap();
        fs::create_dir_all(d.join("sub")).unwrap();
        let v = grep(&req(
            &d,
            &["big.js", "nope.js", "sub", "../x", "/etc/passwd", ""],
            &["x"],
        ));
        for (i, reason) in [
            "too-large",
            "missing",
            "not-file",
            "invalid-path",
            "invalid-path",
            "invalid-path",
        ]
        .iter()
        .enumerate()
        {
            assert_eq!(v["files"][i]["reason"], *reason, "{i}");
        }
        assert_eq!(
            grep(&req(&d, &["big.js"], &[]))["error"]["code"],
            "bad-request"
        );
        assert_eq!(
            grep(&req(&d, &["big.js"], &["a\nb"]))["error"]["code"],
            "bad-request"
        );
        assert_eq!(
            grep(&req(&d.join("nope"), &["a"], &["a"]))["error"]["code"],
            "root-unavailable"
        );
    }

    #[cfg(unix)]
    #[test]
    fn escaping_symlink_is_not_read() {
        let d = tmpdir("link");
        let out = tmpdir("link-out");
        fs::write(out.join("s.js"), "secret").unwrap();
        fs::write(d.join("r.js"), "secret").unwrap();
        std::os::unix::fs::symlink(out.join("s.js"), d.join("esc.js")).unwrap();
        std::os::unix::fs::symlink(d.join("r.js"), d.join("in.js")).unwrap();
        let v = grep(&req(&d, &["esc.js", "in.js"], &["secret"]));
        assert_eq!(v["files"][0]["reason"], "symlink-escape");
        assert_eq!(v["files"][1]["line"], 1);
    }
}
