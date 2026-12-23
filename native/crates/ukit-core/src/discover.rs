//! `discover`: one bounded batch that enumerates project files, stats them,
//! enforces root containment through symlinks, and content-hashes them.
//!
//! Semantics mirror the JS discovery in `index-core.mjs` (git ls-files tracked +
//! untracked-not-ignored, extension filter, excluded build dirs; contained
//! walk fallback when git is unavailable). The extension/dir policy is passed
//! in by the caller so it has exactly one source of truth (the JS constants).

use std::collections::HashSet;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};

use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::protocol::{error, PROTOCOL_VERSION};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoverRequest {
    pub root: String,
    pub extensions: Vec<String>,
    #[serde(default)]
    pub excluded_dirs: Vec<String>,
    #[serde(default = "default_deadline")]
    pub deadline_ms: u64,
    #[serde(default = "default_true")]
    pub hash: bool,
    #[serde(default = "default_max_hash_bytes")]
    pub max_hash_bytes: u64,
    #[serde(default)]
    pub threads: Option<usize>,
    /// Test/diagnostic switch: skip git and use the contained walk.
    #[serde(default)]
    pub no_git: bool,
}

fn default_deadline() -> u64 {
    30_000
}
fn default_true() -> bool {
    true
}
fn default_max_hash_bytes() -> u64 {
    8 * 1024 * 1024
}

struct Budget {
    started: Instant,
    deadline: Duration,
}

impl Budget {
    fn remaining(&self) -> Option<Duration> {
        self.deadline
            .checked_sub(self.started.elapsed())
            .filter(|d| !d.is_zero())
    }
    fn expired(&self) -> bool {
        self.remaining().is_none()
    }
}

struct Policy {
    extensions: HashSet<String>,
    excluded: HashSet<String>,
}

impl Policy {
    fn wants_file(&self, rel: &str) -> bool {
        let name = rel.rsplit('/').next().unwrap_or(rel);
        match name.rfind('.') {
            Some(i) if i > 0 || name.len() > 1 => {
                self.extensions.contains(&name[i..].to_ascii_lowercase())
            }
            _ => false,
        }
    }
}

#[derive(Clone)]
struct Entry {
    rel: String,
    mtime_ms: i64,
    size: u64,
    sha256: Option<String>,
}

pub fn discover(req: &DiscoverRequest) -> Value {
    let budget = Budget {
        started: Instant::now(),
        deadline: Duration::from_millis(req.deadline_ms.max(1)),
    };
    let root = PathBuf::from(&req.root);
    let root_real = match fs::canonicalize(&root) {
        Ok(p) => p,
        Err(e) => return error("root-unavailable", format!("{}: {e}", req.root)),
    };
    let policy = Policy {
        extensions: req
            .extensions
            .iter()
            .map(|e| e.to_ascii_lowercase())
            .collect(),
        excluded: req.excluded_dirs.iter().cloned().collect(),
    };

    let mut source = "git";
    let candidates = if req.no_git {
        None
    } else {
        git_candidates(&root, &policy, &budget)
    };
    let listed = match candidates {
        Some(list) => list,
        None => {
            source = "walk";
            match walk_candidates(&root, &root_real, &policy, &budget) {
                Ok(list) => list,
                Err(code) => return timeout_error(code, &budget),
            }
        }
    };
    let enumerated_ms = budget.started.elapsed().as_secs_f64() * 1000.0;
    if budget.expired() {
        return timeout_error("enumerate", &budget);
    }

    let threads = req
        .threads
        .unwrap_or_else(|| {
            std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(4)
        })
        .clamp(1, 16);
    let entries = match stat_and_hash(
        &root,
        &root_real,
        listed,
        req.hash,
        req.max_hash_bytes,
        threads,
        &budget,
    ) {
        Some(e) => e,
        None => return timeout_error("stat-hash", &budget),
    };

    let mut hashed_bytes: u64 = 0;
    let mut hash_skipped = 0usize;
    let files: Vec<Value> = entries
        .iter()
        .map(|e| {
            match &e.sha256 {
                Some(_) => hashed_bytes += e.size,
                None if req.hash => hash_skipped += 1,
                None => {}
            }
            json!({ "path": e.rel, "mtimeMs": e.mtime_ms, "size": e.size, "sha256": e.sha256 })
        })
        .collect();

    json!({
        "ok": true,
        "protocol": PROTOCOL_VERSION,
        "source": source,
        "files": files,
        "stats": {
            "fileCount": entries.len(),
            "hashedBytes": hashed_bytes,
            "hashSkipped": hash_skipped,
            "enumerateMs": round1(enumerated_ms),
            "totalMs": round1(budget.started.elapsed().as_secs_f64() * 1000.0),
            "threads": threads,
        }
    })
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn timeout_error(phase: &str, budget: &Budget) -> Value {
    let mut v = error(
        "timeout",
        format!(
            "discovery deadline {}ms exceeded in {phase}",
            budget.deadline.as_millis()
        ),
    );
    v["error"]["phase"] = json!(phase);
    v
}

/// `git ls-files -z` (+ untracked, not ignored). `None` = git unusable or the
/// listing is empty, so the caller falls back to the contained walk — the same
/// contract as the JS `collectGitTrackedFiles`.
fn git_candidates(root: &Path, policy: &Policy, budget: &Budget) -> Option<Vec<String>> {
    let tracked = run_git(root, &["ls-files", "-z"], budget)?;
    let untracked = run_git(
        root,
        &["ls-files", "-z", "--others", "--exclude-standard"],
        budget,
    )
    .unwrap_or_default();
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in tracked
        .split(|b| *b == 0)
        .chain(untracked.split(|b| *b == 0))
    {
        if raw.is_empty() {
            continue;
        }
        let Ok(rel) = std::str::from_utf8(raw) else {
            continue;
        };
        if !seen.insert(rel.to_string()) {
            continue;
        }
        if !policy.wants_file(rel) {
            continue;
        }
        if rel.split('/').any(|seg| policy.excluded.contains(seg)) {
            continue;
        }
        out.push(rel.to_string());
    }
    if seen.is_empty() {
        return None;
    }
    Some(out)
}

fn run_git(root: &Path, args: &[&str], budget: &Budget) -> Option<Vec<u8>> {
    let remaining = budget.remaining()?;
    let mut child = Command::new("git")
        .args(args)
        .current_dir(root)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = stdout.read_to_end(&mut buf);
        buf
    });
    let deadline = Instant::now() + remaining;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let buf = reader.join().ok()?;
                return if status.success() { Some(buf) } else { None };
            }
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return None;
                }
                std::thread::sleep(Duration::from_millis(2));
            }
            Err(_) => return None,
        }
    }
}

pub(crate) fn is_contained(root_real: &Path, real: &Path) -> bool {
    real != root_real && real.starts_with(root_real)
}

fn should_skip_dir(policy: &Policy, name: &str) -> bool {
    policy.excluded.contains(name) || name.starts_with('.')
}

/// Contained walk used when git is unavailable. Symlinked directories are
/// followed only when their real path stays inside the root; each real
/// directory is visited once (cycle-safe).
fn walk_candidates(
    root: &Path,
    root_real: &Path,
    policy: &Policy,
    budget: &Budget,
) -> Result<Vec<String>, &'static str> {
    let mut out = Vec::new();
    let mut visited: HashSet<PathBuf> = HashSet::new();
    let mut stack: Vec<(PathBuf, String)> = vec![(root.to_path_buf(), String::new())];
    while let Some((dir, rel_dir)) = stack.pop() {
        if budget.expired() {
            return Err("walk");
        }
        let Ok(real) = fs::canonicalize(&dir) else {
            continue;
        };
        if real != root_real && !is_contained(root_real, &real) {
            continue;
        }
        if !visited.insert(real) {
            continue;
        }
        let Ok(read) = fs::read_dir(&dir) else {
            continue;
        };
        for item in read.flatten() {
            let Ok(name) = item.file_name().into_string() else {
                continue;
            };
            let rel = if rel_dir.is_empty() {
                name.clone()
            } else {
                format!("{rel_dir}/{name}")
            };
            let Ok(ft) = item.file_type() else { continue };
            if ft.is_dir() {
                if !should_skip_dir(policy, &name) {
                    stack.push((item.path(), rel));
                }
            } else if ft.is_symlink() {
                match fs::metadata(item.path()) {
                    Ok(m) if m.is_dir() => {
                        if !should_skip_dir(policy, &name) {
                            stack.push((item.path(), rel));
                        }
                    }
                    Ok(m) if m.is_file() && policy.wants_file(&rel) => out.push(rel),
                    _ => {}
                }
            } else if ft.is_file() && policy.wants_file(&rel) {
                out.push(rel);
            }
        }
    }
    Ok(out)
}

fn stat_and_hash(
    root: &Path,
    root_real: &Path,
    listed: Vec<String>,
    hash: bool,
    max_hash_bytes: u64,
    threads: usize,
    budget: &Budget,
) -> Option<Vec<Entry>> {
    let next = AtomicUsize::new(0);
    let timed_out = AtomicBool::new(false);
    let results: Mutex<Vec<Option<Entry>>> = Mutex::new(vec![None; listed.len()]);
    std::thread::scope(|scope| {
        for _ in 0..threads.min(listed.len().max(1)) {
            scope.spawn(|| {
                let mut local: Vec<(usize, Entry)> = Vec::new();
                loop {
                    if timed_out.load(Ordering::Relaxed) {
                        break;
                    }
                    let i = next.fetch_add(1, Ordering::Relaxed);
                    if i >= listed.len() {
                        break;
                    }
                    if budget.expired() {
                        timed_out.store(true, Ordering::Relaxed);
                        break;
                    }
                    if let Some(e) = stat_one(root, root_real, &listed[i], hash, max_hash_bytes) {
                        local.push((i, e));
                    }
                }
                let mut guard = results.lock().unwrap();
                for (i, e) in local {
                    guard[i] = Some(e);
                }
            });
        }
    });
    if timed_out.load(Ordering::Relaxed) {
        return None;
    }
    Some(
        results
            .into_inner()
            .unwrap()
            .into_iter()
            .flatten()
            .collect(),
    )
}

fn stat_one(
    root: &Path,
    root_real: &Path,
    rel: &str,
    hash: bool,
    max_hash_bytes: u64,
) -> Option<Entry> {
    let abs = root.join(rel);
    let meta = fs::metadata(&abs).ok()?; // follows symlinks, like fs.stat
    if !meta.is_file() {
        return None;
    }
    let real = fs::canonicalize(&abs).ok()?;
    if !is_contained(root_real, &real) {
        return None;
    }
    let mtime_ms = mtime_ms(&meta);
    let size = meta.len();
    let sha256 = if hash && size <= max_hash_bytes {
        hash_file(&abs)
    } else {
        None
    };
    Some(Entry {
        rel: rel.to_string(),
        mtime_ms,
        size,
        sha256,
    })
}

/// Modification time in whole milliseconds, by the arithmetic of Node (`Math.floor(stat.mtimeMs)`). A time a few
/// nanoseconds before a full millisecond rounds up there, and the index must hold the same number either way.
pub(crate) fn mtime_ms(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| (d.as_secs() as f64 * 1000.0 + f64::from(d.subsec_nanos()) / 1e6).floor() as i64)
        .unwrap_or(-1)
}

pub(crate) fn hash_file(path: &Path) -> Option<String> {
    let mut file = fs::File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Some(hex(&hasher.finalize()))
}

fn hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push(HEX[(b >> 4) as usize] as char);
        s.push(HEX[(b & 15) as usize] as char);
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn tmpdir(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "ukit-core-{tag}-{}-{}",
            std::process::id(),
            Instant::now().elapsed().as_nanos()
        ));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    fn write(p: &Path, s: &str) {
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::File::create(p)
            .unwrap()
            .write_all(s.as_bytes())
            .unwrap();
    }

    fn req(root: &Path) -> DiscoverRequest {
        DiscoverRequest {
            root: root.to_string_lossy().into(),
            extensions: vec![".js".into(), ".md".into()],
            excluded_dirs: vec!["node_modules".into()],
            deadline_ms: 10_000,
            hash: true,
            max_hash_bytes: 1024,
            threads: Some(2),
            no_git: true,
        }
    }

    fn paths(v: &Value) -> Vec<String> {
        let mut p: Vec<String> = v["files"]
            .as_array()
            .unwrap()
            .iter()
            .map(|f| f["path"].as_str().unwrap().to_string())
            .collect();
        p.sort();
        p
    }

    #[test]
    fn walk_filters_extensions_excluded_and_dot_dirs() {
        let d = tmpdir("walk");
        write(&d.join("a.js"), "a");
        write(&d.join("sub/b.md"), "b");
        write(&d.join("sub/c.txt"), "c");
        write(&d.join("node_modules/x.js"), "x");
        write(&d.join(".hidden/y.js"), "y");
        let v = discover(&req(&d));
        assert_eq!(v["source"], "walk");
        assert_eq!(paths(&v), vec!["a.js", "sub/b.md"]);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn hash_is_content_sha256_and_respects_size_cap() {
        let d = tmpdir("hash");
        write(&d.join("a.js"), "abc");
        write(&d.join("big.js"), &"x".repeat(2048));
        let v = discover(&req(&d));
        let files = v["files"].as_array().unwrap();
        let a = files.iter().find(|f| f["path"] == "a.js").unwrap();
        assert_eq!(
            a["sha256"],
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let big = files.iter().find(|f| f["path"] == "big.js").unwrap();
        assert!(big["sha256"].is_null());
        assert_eq!(v["stats"]["hashSkipped"], 1);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn same_size_same_mtime_edit_changes_hash() {
        let d = tmpdir("edit");
        let f = d.join("a.js");
        write(&f, "aaaa");
        let before = discover(&req(&d))["files"][0]["sha256"].clone();
        let mtime = fs::metadata(&f).unwrap().modified().unwrap();
        write(&f, "bbbb");
        fs::File::options()
            .write(true)
            .open(&f)
            .unwrap()
            .set_modified(mtime)
            .unwrap();
        let after = discover(&req(&d));
        assert_eq!(after["files"][0]["size"], 4);
        assert_ne!(after["files"][0]["sha256"], before);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn mtime_rounds_as_node_does() {
        let d = tmpdir("mtime");
        let f = d.join("a.js");
        write(&f, "a");
        let at = |nanos| {
            let time = UNIX_EPOCH + Duration::new(1_798_048_771, nanos);
            let file = fs::File::options().write(true).open(&f).unwrap();
            file.set_modified(time).unwrap();
            discover(&req(&d))["files"][0]["mtimeMs"].as_i64().unwrap()
        };
        assert_eq!(at(180_999_000), 1_798_048_771_180);
        assert_eq!(at(181_000_000), 1_798_048_771_181);
        // Node reads 1798048771180.999917 as 1798048771181. A file system with coarse times stores 180.
        let read = at(180_999_917);
        let kept = fs::metadata(&f).unwrap().modified().unwrap();
        let exact = kept.duration_since(UNIX_EPOCH).unwrap().subsec_nanos() == 180_999_917;
        assert_eq!(read, 1_798_048_771_180 + i64::from(exact));
        fs::remove_dir_all(&d).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn escaping_symlink_is_excluded() {
        let d = tmpdir("link");
        let outside = tmpdir("outside");
        write(&outside.join("secret.js"), "s");
        write(&d.join("in.js"), "i");
        std::os::unix::fs::symlink(outside.join("secret.js"), d.join("leak.js")).unwrap();
        std::os::unix::fs::symlink(&outside, d.join("leakdir")).unwrap();
        let v = discover(&req(&d));
        assert_eq!(paths(&v), vec!["in.js"]);
        fs::remove_dir_all(&d).unwrap();
        fs::remove_dir_all(&outside).unwrap();
    }

    #[test]
    fn git_listing_includes_untracked_and_skips_ignored() {
        let d = tmpdir("git");
        let ok = Command::new("git")
            .args(["init", "-q"])
            .current_dir(&d)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !ok {
            return; // git unavailable on this runner: the walk tests cover discovery
        }
        write(&d.join(".gitignore"), "ignored.js\n");
        write(&d.join("ignored.js"), "i");
        write(&d.join("new.js"), "n");
        write(&d.join("dist/out.js"), "o");
        let mut r = req(&d);
        r.no_git = false;
        r.excluded_dirs.push("dist".into());
        let v = discover(&r);
        assert_eq!(v["source"], "git");
        assert_eq!(paths(&v), vec!["new.js"]);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn expired_deadline_is_typed_timeout_not_partial_success() {
        let d = tmpdir("deadline");
        write(&d.join("a.js"), "a");
        let budget = Budget {
            started: Instant::now() - Duration::from_millis(5),
            deadline: Duration::from_millis(1),
        };
        assert!(budget.expired());
        assert!(walk_candidates(
            &d,
            &fs::canonicalize(&d).unwrap(),
            &Policy {
                extensions: HashSet::new(),
                excluded: HashSet::new()
            },
            &budget
        )
        .is_err());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn bad_requests_are_typed_errors() {
        let v = crate::handle_request(b"not json");
        assert_eq!(v["error"]["code"], "bad-request");
        let v = crate::handle_request(br#"{"op":"discover","protocol":99}"#);
        assert_eq!(v["error"]["code"], "protocol-mismatch");
        let v = crate::handle_request(br#"{"op":"nope"}"#);
        assert_eq!(v["error"]["code"], "unknown-op");
        let v = crate::handle_request(br#"{"op":"handshake"}"#);
        assert_eq!(v["protocol"], PROTOCOL_VERSION);
    }
}
