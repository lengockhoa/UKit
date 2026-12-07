//! `hash`: content-hash an explicit list of files under a root in one bounded
//! batch. Same bytes-to-sha256 contract as the JS `hashFileContent` (streamed,
//! hex, `null` over the size cap). Paths resolve under `root` only: absolute
//! paths, `..`, empty/NUL segments and symlinks whose real path leaves the root
//! are reported per file with a reason instead of being read.

use std::fs;
use std::path::{Component, Path};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::discover::{hash_file, is_contained};
use crate::protocol::{error, PROTOCOL_VERSION};

/// Upper bound on files per request; the response is ~150 bytes per file.
pub const MAX_FILES: usize = 50_000;
/// Upper bound honoured for `maxBytes` regardless of what the caller asks.
pub const MAX_BYTES_CEILING: u64 = 64 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HashRequest {
    pub root: String,
    pub files: Vec<String>,
    #[serde(default = "default_max_bytes")]
    pub max_bytes: u64,
    #[serde(default)]
    pub threads: Option<usize>,
}

fn default_max_bytes() -> u64 {
    8 * 1024 * 1024
}

pub(crate) fn safe_relative(rel: &str) -> bool {
    if rel.is_empty() || rel.contains('\0') || rel.contains('\\') {
        return false;
    }
    Path::new(rel)
        .components()
        .all(|c| matches!(c, Component::Normal(_)))
}

fn result(
    path: &str,
    size: u64,
    mtime_ms: i64,
    sha: Option<String>,
    reason: Option<&str>,
) -> Value {
    let mut v = json!({ "path": path, "size": size, "mtimeMs": mtime_ms, "sha256": sha });
    if let Some(r) = reason {
        v["reason"] = json!(r);
    }
    v
}

fn hash_one(root: &Path, root_real: &Path, rel: &str, max_bytes: u64) -> Value {
    if !safe_relative(rel) {
        return result(rel, 0, -1, None, Some("invalid-path"));
    }
    let abs = root.join(rel);
    // symlink_metadata first so a dangling link is `missing`, not an error.
    let meta = match fs::metadata(&abs) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return result(rel, 0, -1, None, Some("missing"))
        }
        Err(_) => return result(rel, 0, -1, None, Some("unreadable")),
    };
    if !meta.is_file() {
        return result(rel, 0, -1, None, Some("not-file"));
    }
    let size = meta.len();
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(-1);
    match fs::canonicalize(&abs) {
        Ok(real) if is_contained(root_real, &real) => {}
        Ok(_) => return result(rel, size, mtime_ms, None, Some("symlink-escape")),
        Err(_) => return result(rel, size, mtime_ms, None, Some("unreadable")),
    }
    if size > max_bytes {
        return result(rel, size, mtime_ms, None, Some("too-large"));
    }
    match hash_file(&abs) {
        Some(sha) => result(rel, size, mtime_ms, Some(sha), None),
        None => result(rel, size, mtime_ms, None, Some("unreadable")),
    }
}

pub fn hash(req: &HashRequest) -> Value {
    if req.files.len() > MAX_FILES {
        return error(
            "bad-request",
            format!("too many files: {} > {MAX_FILES}", req.files.len()),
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
                let r = hash_one(root, &root_real, &req.files[i], max_bytes);
                out.lock().unwrap()[i] = r;
            });
        }
    });
    json!({ "ok": true, "protocol": PROTOCOL_VERSION, "files": out.into_inner().unwrap() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::io::Write;
    use std::path::PathBuf;

    fn tmpdir(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("ukit-hash-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    fn req(root: &Path, files: &[&str], max: u64) -> HashRequest {
        HashRequest {
            root: root.to_string_lossy().into(),
            files: files.iter().map(|s| s.to_string()).collect(),
            max_bytes: max,
            threads: Some(2),
        }
    }

    fn by_path<'a>(v: &'a Value, p: &str) -> &'a Value {
        v["files"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["path"] == p)
            .unwrap()
    }

    #[test]
    fn hashes_match_sha256_incl_empty_and_unicode_and_keep_order() {
        let d = tmpdir("ok");
        fs::File::create(d.join("a.js"))
            .unwrap()
            .write_all(b"hello")
            .unwrap();
        fs::File::create(d.join("empty.js")).unwrap();
        fs::create_dir_all(d.join("dir")).unwrap();
        fs::File::create(d.join("dir/tệp.md"))
            .unwrap()
            .write_all("xin chào".as_bytes())
            .unwrap();
        let v = hash(&req(&d, &["dir/tệp.md", "a.js", "empty.js"], 1024));
        assert_eq!(v["files"][0]["path"], "dir/tệp.md");
        assert_eq!(
            by_path(&v, "a.js")["sha256"],
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        );
        assert_eq!(
            by_path(&v, "empty.js")["sha256"],
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        let expect = Sha256::digest("xin chào".as_bytes());
        let hex: String = expect.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(by_path(&v, "dir/tệp.md")["sha256"], hex.as_str());
        assert_eq!(by_path(&v, "a.js")["size"], 5);
    }

    #[test]
    fn too_large_missing_not_file_and_invalid_paths_have_reasons() {
        let d = tmpdir("reasons");
        fs::File::create(d.join("big.js"))
            .unwrap()
            .write_all(&[b'x'; 100])
            .unwrap();
        fs::create_dir_all(d.join("sub")).unwrap();
        let v = hash(&req(
            &d,
            &[
                "big.js",
                "nope.js",
                "sub",
                "../x",
                "/etc/passwd",
                "a/../b",
                "",
            ],
            50,
        ));
        for (p, reason) in [
            ("big.js", "too-large"),
            ("nope.js", "missing"),
            ("sub", "not-file"),
            ("../x", "invalid-path"),
            ("/etc/passwd", "invalid-path"),
            ("a/../b", "invalid-path"),
            ("", "invalid-path"),
        ] {
            let f = by_path(&v, p);
            assert!(f["sha256"].is_null(), "{p}");
            assert_eq!(f["reason"], reason, "{p}");
        }
        assert_eq!(by_path(&v, "big.js")["size"], 100);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_escaping_root_is_not_read_but_inner_symlink_is() {
        let d = tmpdir("link");
        let outside = tmpdir("link-out");
        fs::File::create(outside.join("secret.js"))
            .unwrap()
            .write_all(b"secret")
            .unwrap();
        fs::File::create(d.join("real.js"))
            .unwrap()
            .write_all(b"hello")
            .unwrap();
        std::os::unix::fs::symlink(outside.join("secret.js"), d.join("esc.js")).unwrap();
        std::os::unix::fs::symlink(d.join("real.js"), d.join("inner.js")).unwrap();
        std::os::unix::fs::symlink(d.join("gone.js"), d.join("dangling.js")).unwrap();
        let v = hash(&req(&d, &["esc.js", "inner.js", "dangling.js"], 1024));
        assert!(by_path(&v, "esc.js")["sha256"].is_null());
        assert_eq!(by_path(&v, "esc.js")["reason"], "symlink-escape");
        assert!(by_path(&v, "inner.js")["sha256"].is_string());
        assert_eq!(by_path(&v, "dangling.js")["reason"], "missing");
    }

    #[test]
    fn bad_root_and_oversized_batches_are_typed_errors() {
        let d = tmpdir("bad");
        let v = hash(&req(&d.join("nope"), &["a.js"], 10));
        assert_eq!(v["error"]["code"], "root-unavailable");
        let many: Vec<String> = (0..=MAX_FILES).map(|i| format!("f{i}.js")).collect();
        let r = HashRequest {
            root: d.to_string_lossy().into(),
            files: many,
            max_bytes: 10,
            threads: None,
        };
        assert_eq!(hash(&r)["error"]["code"], "bad-request");
        assert_eq!(
            hash(&req(&d, &[], 10))["files"].as_array().unwrap().len(),
            0
        );
    }
}
