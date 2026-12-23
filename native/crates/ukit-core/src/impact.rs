//! `impact`: candidate-bound impact plan. Given the project's import edges and
//! source->tests map, a content-identity manifest (sha256 per file, persisted
//! atomically in a state dir, keys prefixed by projectId) and the files on
//! disk, classify changes (new/deleted/modified/renamed), walk the reverse
//! dependency graph iteratively (cycle-safe) and report the affected tests.
//!
//! This op never decides to skip anything: missing edges never prove
//! non-impact, so every doubt (cold state, config/lockfile change, unindexed
//! code change) sets `uncertain` and `fullRequired`. Dynamic / unresolved edges
//! are scoped instead: their owner files are treated as affected (selected,
//! never proven unaffected) without escalating the whole suite. A test file that
//! imports `child_process` / `worker_threads` is scoped the same way on any change:
//! the code its child runs is invisible to the import graph.
//! The JS accounting layer consumes the plan. `impact.mjs` is the JS twin of
//! this algorithm; both must produce identical plans (parity tests).

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Instant;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::discover::{hash_file, is_contained};
use crate::hash::safe_relative;
use crate::kept::{Kept, KeptRef};
use crate::protocol::error;

const MAX_NODES: usize = 400_000;

pub struct Ctx<'a> {
    pub cancel: &'a AtomicBool,
    pub emit: &'a (dyn Fn(Value) + Sync),
}

#[derive(Deserialize, Clone)]
pub struct Edge {
    pub from: String,
    pub to: String,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub dynamic: bool,
}

#[derive(Deserialize)]
pub struct TestsEntry {
    #[serde(rename = "sourceFile")]
    pub source_file: String,
    #[serde(default)]
    pub tests: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImpactRequest {
    pub root: String,
    pub project_id: String,
    pub state_dir: String,
    #[serde(default)]
    pub changed: Vec<String>,
    #[serde(default)]
    pub edges: Option<Vec<Edge>>,
    #[serde(default)]
    pub edges_path: Option<String>,
    #[serde(default)]
    pub tests_map: Option<Vec<TestsEntry>>,
    #[serde(default)]
    pub tests_map_path: Option<String>,
    /// The kept graph, sent instead of `edges` and `testsMap`. `files` then names every node.
    #[serde(default)]
    pub kept: Option<KeptRef>,
    /// With `kept`: tests whose path does not show that they are one.
    #[serde(default)]
    pub odd_tests: Vec<String>,
    #[serde(default)]
    pub files: Vec<String>,
    #[serde(default = "yes")]
    pub persist: bool,
    #[serde(default)]
    pub snapshot_id: String,
    #[serde(default)]
    pub parser_version: String,
    #[serde(default)]
    pub policy_version: String,
    #[serde(default)]
    pub gc: bool,
}

fn yes() -> bool {
    true
}

pub(crate) const EXTS: &[&str] = &[
    ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".mts", ".cts", ".json", ".vue", ".svelte",
];
const CODE_EXTS: &[&str] = &[
    "js", "mjs", "cjs", "ts", "tsx", "jsx", "mts", "cts", "vue", "svelte", "py", "rs", "go", "json",
    "yml", "yaml", "toml", "sh",
];
const CONFIG_NAMES: &[&str] = &[
    "package.json",
    "yarn.lock",
    "package-lock.json",
    "pnpm-lock.yaml",
    "npm-shrinkwrap.json",
    "Cargo.toml",
    "Cargo.lock",
    "go.mod",
    "go.sum",
    "pyproject.toml",
    "requirements.txt",
    "Pipfile.lock",
    "poetry.lock",
    ".babelrc",
];

fn basename(p: &str) -> &str {
    p.rsplit('/').next().unwrap_or(p)
}

fn is_config(p: &str) -> bool {
    let b = basename(p);
    CONFIG_NAMES.contains(&b)
        || (b.starts_with("tsconfig") && b.ends_with(".json"))
        || (b.starts_with("jsconfig") && b.ends_with(".json"))
        || ["vitest.config.", "vite.config.", "jest.config.", "babel.config."]
            .iter()
            .any(|pre| b.starts_with(pre))
}

fn is_test_path(p: &str) -> bool {
    let b = basename(p);
    let dir_hit = p
        .split('/')
        .rev()
        .skip(1)
        .any(|s| s == "tests" || s == "test" || s == "__tests__");
    let name_hit = b.contains(".test.") || b.contains(".spec.") || b.starts_with("test_") || b.ends_with("_test.py") || b.ends_with("_test.go");
    (dir_hit || name_hit) && has_ext(b, CODE_EXTS)
}

/// Specifiers whose import means the file can run other project code out of process (twin of `SPAWN_SPECS`).
const SPAWN_SPECS: &[&str] = &["child_process", "node:child_process", "worker_threads", "node:worker_threads"];

fn is_spawn_spec(to: &str) -> bool {
    SPAWN_SPECS.contains(&to)
}

fn has_ext(b: &str, list: &[&str]) -> bool {
    match b.rsplit_once('.') {
        Some((_, e)) => list.contains(&e),
        None => false,
    }
}

fn normalize(base: &str) -> Option<String> {
    let mut out: Vec<&str> = Vec::new();
    for seg in base.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                out.pop()?;
            }
            s => out.push(s),
        }
    }
    Some(out.join("/"))
}

fn candidates(from: &str, spec: &str) -> Option<Vec<String>> {
    let joined = if let Some(rest) = spec.strip_prefix('/') {
        rest.to_string()
    } else {
        let dir = from.rsplit_once('/').map(|(d, _)| d).unwrap_or("");
        format!("{dir}/{spec}")
    };
    let base = normalize(&joined)?;
    let mut out = vec![base.clone()];
    for e in EXTS {
        out.push(format!("{base}{e}"));
    }
    for e in EXTS {
        out.push(format!("{base}/index{e}"));
    }
    Some(out)
}

fn read_json(path: &str) -> Result<Value, String> {
    let raw = fs::read(path).map_err(|e| format!("{path}: {e}"))?;
    serde_json::from_slice(&raw).map_err(|e| format!("{path}: {e}"))
}

fn load_edges(req: &ImpactRequest) -> Result<Vec<Edge>, String> {
    if let Some(e) = &req.edges {
        return Ok(e.clone());
    }
    if let Some(p) = &req.edges_path {
        let v = read_json(p)?;
        let items = v.get("items").cloned().unwrap_or(v);
        return serde_json::from_value(items).map_err(|e| format!("{p}: {e}"));
    }
    Ok(Vec::new())
}

fn load_tests_map(req: &ImpactRequest) -> Result<Vec<TestsEntry>, String> {
    if let Some(e) = &req.tests_map {
        return Ok(e.iter().map(|t| TestsEntry { source_file: t.source_file.clone(), tests: t.tests.clone() }).collect());
    }
    if let Some(p) = &req.tests_map_path {
        let v = read_json(p)?;
        let items = v.get("items").cloned().unwrap_or(v);
        return serde_json::from_value(items).map_err(|e| format!("{p}: {e}"));
    }
    Ok(Vec::new())
}

fn manifest_key(project: &str, path: &str) -> String {
    format!("{project}:{path}")
}

pub const CHECKPOINT_SCHEMA: u64 = 2;
pub const PRODUCER: &str = "ukit-core-impact";
/// Disposable cache lives under `<stateDir>/cache`; the test-history store
/// (`<stateDir>/history`) is a sibling that GC never touches.
pub const CACHE_SUBDIR: &str = "cache";

fn cache_dir(dir: &Path) -> std::path::PathBuf {
    dir.join(CACHE_SUBDIR)
}

fn pointer_path(dir: &Path, project: &str) -> std::path::PathBuf {
    cache_dir(dir).join(format!("checkpoint-{project}.json"))
}

fn segment_path(dir: &Path, digest: &str) -> std::path::PathBuf {
    cache_dir(dir).join("segments").join(format!("{digest}.json"))
}

pub(crate) fn sha_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

#[derive(Default, Clone)]
pub struct Versions {
    pub snapshot_id: String,
    pub parser_version: String,
    pub policy_version: String,
}

/// Generations of segments kept alive by GC besides leases (reader pins).
pub const KEEP_GENERATIONS: usize = 3;
const LOCK_STALE_MS: u128 = 10_000;
const LEASE_TTL_MS: u128 = 10 * 60_000;
const GC_GRACE_MS: u128 = 60_000;

fn now_ms() -> u128 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

fn age_ms(p: &Path) -> u128 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| std::time::SystemTime::now().duration_since(t).ok())
        .map(|d| d.as_millis())
        .unwrap_or(u128::MAX)
}

/// Generation of the pointer on disk regardless of its validity for this
/// reader (0 when absent/unreadable). Base of the compare-and-swap.
fn read_generation(dir: &Path, project: &str) -> u64 {
    fs::read(pointer_path(dir, project))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| v.get("graphRevision").and_then(|x| x.as_u64()))
        .unwrap_or(0)
}

/// Owner lock (O_EXCL create). Record `{pid, host, token, at}` (same as the JS twin, both directions).
/// A lock is reclaimed at once only when its owner is provably gone (req 667): same host and `kill(pid,0)` gives
/// ESRCH, or the pid is alive but its start token differs (pid reuse). Unknown / alive / other host / legacy
/// record (no host) / unprobeable platform => the age timeout stays as the fallback.
struct OwnerLock(std::path::PathBuf, Vec<u8>);

#[cfg(unix)]
extern "C" {
    fn kill(pid: i32, sig: i32) -> i32;
    fn gethostname(name: *mut u8, len: usize) -> i32;
}

#[cfg(unix)]
fn host_name() -> String {
    let mut buf = [0u8; 256];
    // SAFETY: buffer is valid for 256 bytes; gethostname NUL-terminates or truncates.
    if unsafe { gethostname(buf.as_mut_ptr(), buf.len() - 1) } != 0 {
        return String::new();
    }
    let n = buf.iter().position(|&b| b == 0).unwrap_or(buf.len() - 1);
    String::from_utf8_lossy(&buf[..n]).into_owned()
}
#[cfg(not(unix))]
fn host_name() -> String {
    std::env::var("COMPUTERNAME").unwrap_or_default()
}

/// Some(true)=alive (or exists but not ours), Some(false)=ESRCH, None=cannot tell.
#[cfg(unix)]
fn pid_alive(pid: u32) -> Option<bool> {
    if pid == 0 || pid > i32::MAX as u32 {
        return None;
    }
    // SAFETY: signal 0 only probes existence.
    if unsafe { kill(pid as i32, 0) } == 0 {
        return Some(true);
    }
    match std::io::Error::last_os_error().raw_os_error() {
        Some(3) => Some(false), // ESRCH on linux and macOS
        Some(_) => Some(true),  // EPERM: exists
        None => None,
    }
}
#[cfg(not(unix))]
fn pid_alive(_pid: u32) -> Option<bool> {
    None
}

/// Process start token (pid-reuse guard); formats match the JS twin. None when unknowable.
const PS_TIMEOUT_MS: u64 = 2000;

fn start_token(pid: u32) -> Option<String> {
    if cfg!(target_os = "linux") {
        let st = fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
        let rest = &st[st.rfind(')')? + 2..];
        let start = rest.split(' ').nth(19)?;
        let boot = fs::read_to_string("/proc/sys/kernel/random/boot_id").map(|b| b.trim().to_string()).unwrap_or_default();
        return Some(format!("{boot}:{start}"));
    }
    if cfg!(unix) {
        // 2 s deadline, same as the JS twin (`timeout: 2000`); a hung ps means "no token" = not reclaimable.
        let mut child = std::process::Command::new("ps").args(["-o", "lstart=", "-p", &pid.to_string()]).env("LC_ALL", "C").env("LANG", "C").env("TZ", "UTC").stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).spawn().ok()?; // fixed locale/TZ, identical to the JS twin
        let deadline = Instant::now() + std::time::Duration::from_millis(PS_TIMEOUT_MS);
        let status = loop {
            match child.try_wait() {
                Ok(Some(st)) => break st,
                Ok(None) if Instant::now() < deadline => std::thread::sleep(std::time::Duration::from_millis(5)),
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return None;
                }
            }
        };
        let mut out = String::new();
        use std::io::Read;
        child.stdout.take()?.read_to_string(&mut out).ok()?;
        let t = out.trim().to_string();
        return if status.success() && !t.is_empty() { Some(t) } else { None };
    }
    None
}

#[cfg(test)]
fn lock_owner_provably_dead(path: &Path) -> bool {
    match fs::read(path) {
        Ok(b) => owner_provably_dead_from_raw(&b),
        Err(_) => false,
    }
}

fn owner_provably_dead_from_raw(raw: &[u8]) -> bool {
    let Some(rec) = serde_json::from_slice::<Value>(raw).ok() else { return false };
    let Some(pid) = rec.get("pid").and_then(|v| v.as_u64()).filter(|p| *p > 0 && *p <= u32::MAX as u64) else { return false };
    if rec.get("host").and_then(|v| v.as_str()) != Some(host_name().as_str()) {
        return false;
    }
    match pid_alive(pid as u32) {
        Some(false) => true,
        Some(true) => match (rec.get("token").and_then(|v| v.as_str()), start_token(pid as u32)) {
            (Some(rec_tok), Some(cur)) if !rec_tok.is_empty() => rec_tok != cur,
            _ => false,
        },
        None => false,
    }
}

static TOMB_SEQ: AtomicUsize = AtomicUsize::new(0);

/// Atomic stale-lock reclaim (twin of `reclaimLock` in lib/impact.mjs). Judge a snapshot, rename the lock to a unique
/// tombstone (pid + creation ms + seq, see `tomb_path`; only one reclaimer wins the rename), re-read it and delete only when it still holds the
/// judged snapshot. Otherwise it is another owner's lock: hard-link it back when the lock path is free; the tombstone is
/// always removed (crash leftovers are swept on acquire once older than the staleness window). The reclaim failed and
/// the caller retries acquire. `before_rename` is a test seam.
fn reclaim_lock(path: &Path, before_rename: impl FnOnce()) -> bool {
    let Ok(snap) = fs::read(path) else { return false };
    if !(age_ms(path) > LOCK_STALE_MS || owner_provably_dead_from_raw(&snap)) {
        return false;
    }
    before_rename();
    let tomb = tomb_path(path);
    if fs::rename(path, &tomb).is_err() {
        return false;
    }
    if fs::read(&tomb).ok().as_deref() == Some(snap.as_slice()) {
        let _ = fs::remove_file(&tomb);
        return true;
    }
    hand_back(path, &tomb);
    false
}

/// Tombstone name `<lock>.reclaim.<pid>.<createdMs>.<seq>` (twin of `tombPath`). The creation time is in the name because
/// rename keeps the lock's mtime: a just-renamed stale lock would otherwise look old and be swept mid-reclaim.
fn tomb_path(path: &Path) -> std::path::PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(format!(".reclaim.{}.{}.{:x}", std::process::id(), now_ms(), TOMB_SEQ.fetch_add(1, Ordering::Relaxed)));
    std::path::PathBuf::from(name)
}

/// Age of a tombstone from the creation time in its name; mtime for names without one or with a creation time beyond
/// the staleness window in the future (twin of `tombAgeMs`).
fn tomb_age_ms(p: &Path, rest: &str) -> u128 {
    let parts: Vec<&str> = rest.split('.').collect();
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    if parts.len() >= 3 && digits(parts[0]) && digits(parts[1]) {
        if let Ok(created) = parts[1].parse::<u128>() {
            let now = now_ms();
            if created <= now + LOCK_STALE_MS {
                return now.saturating_sub(created);
            }
        }
    }
    age_ms(p)
}

/// Return a tombstoned lock to `path` when it is free; the tombstone is always removed (twin of `handBack`).
fn hand_back(path: &Path, tomb: &Path) {
    let _ = fs::hard_link(tomb, path); // lock path taken by a newer owner: the displaced record is dropped
    let _ = fs::remove_file(tomb);
}

/// Remove `<lock>.reclaim.*` tombstones older than `stale_ms` (twin of `sweepTombstones`).
fn sweep_tombstones(path: &Path, stale_ms: u128) -> usize {
    let (Some(dir), Some(base)) = (path.parent(), path.file_name()) else { return 0 };
    let prefix = format!("{}.reclaim.", base.to_string_lossy());
    let Ok(rd) = fs::read_dir(dir) else { return 0 };
    let mut n = 0;
    for e in rd.flatten() {
        let fname = e.file_name().to_string_lossy().into_owned();
        let Some(rest) = fname.strip_prefix(&prefix) else { continue };
        let p = e.path();
        if tomb_age_ms(&p, rest) > stale_ms && fs::remove_file(&p).is_ok() {
            n += 1;
        }
    }
    n
}

/// Owner release without unlink-by-path (twin of `releaseLock`). A lock that does not hold our record is left untouched;
/// otherwise rename to a tombstone, delete only when it still holds our record, else hand it back. The read-to-rename
/// window is narrowed, not closed; the generation CAS still prevents corrupt writes.
fn release_lock(path: &Path, body: &[u8]) -> bool {
    if fs::read(path).ok().as_deref() != Some(body) {
        return false;
    }
    let tomb = tomb_path(path);
    if fs::rename(path, &tomb).is_err() {
        return false;
    }
    match fs::read(&tomb) {
        Ok(now) if now == body => {
            let _ = fs::remove_file(&tomb);
            true
        }
        Ok(_) => {
            hand_back(path, &tomb);
            false
        }
        Err(_) => {
            let _ = fs::remove_file(&tomb);
            false
        }
    }
}

impl OwnerLock {
    fn acquire(dir: &Path, project: &str) -> Option<OwnerLock> {
        let path = cache_dir(dir).join(format!("checkpoint-{project}.lock"));
        let record = json!({
            "pid": std::process::id(),
            "host": host_name(),
            "token": start_token(std::process::id()),
            "at": now_ms() as u64,
        })
        .to_string();
        sweep_tombstones(&path, LOCK_STALE_MS);
        for _ in 0..40 {
            match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
                Ok(mut f) => {
                    use std::io::Write;
                    let _ = f.write_all(record.as_bytes());
                    return Some(OwnerLock(path, record.into_bytes()));
                }
                Err(_) => {
                    if !reclaim_lock(&path, || {}) {
                        std::thread::sleep(std::time::Duration::from_millis(25));
                    }
                }
            }
        }
        None
    }
}

impl Drop for OwnerLock {
    fn drop(&mut self) {
        release_lock(&self.0, &self.1);
    }
}

/// Reader pin: GC keeps the segment the current pointer references until the
/// lease is released (or its TTL expires). Returns the lease file path.
pub fn pin_checkpoint(dir: &Path, project: &str) -> Option<std::path::PathBuf> {
    let v: Value = serde_json::from_slice(&fs::read(pointer_path(dir, project)).ok()?).ok()?;
    let digest = v.get("segmentSha256")?.as_str()?.to_string();
    let ld = cache_dir(dir).join("leases");
    fs::create_dir_all(&ld).ok()?;
    let p = ld.join(format!("{project}.{}.{}.json", std::process::id(), now_ms()));
    fs::write(&p, serde_json::to_vec(&json!({"segmentSha256": digest, "at": now_ms()})).ok()?).ok()?;
    Some(p)
}

pub struct Loaded {
    pub entries: BTreeMap<String, String>,
    pub graph_revision: u64,
}

/// Stable versioned JSON checkpoint. Any problem (missing, truncated, digest
/// mismatch, foreign schema, parser/policy version change) is a cold start
/// with a reason, never an error. Entries are keyed `<projectId>:<relpath>`;
/// identity is project-relative path + content hash, never an absolute path.
fn load_checkpoint(dir: &Path, project: &str, v: &Versions) -> (Option<Loaded>, Option<&'static str>) {
    let Ok(raw) = fs::read(pointer_path(dir, project)) else {
        return (None, None);
    };
    let Ok(p) = serde_json::from_slice::<Value>(&raw) else {
        return (None, Some("checkpoint-corrupt"));
    };
    if p.get("schema").and_then(|s| s.as_u64()) != Some(CHECKPOINT_SCHEMA) {
        return (None, Some("schema-incompatible"));
    }
    let str_of = |k: &str| p.get(k).and_then(|x| x.as_str()).unwrap_or("");
    if str_of("parserVersion") != v.parser_version || str_of("policyVersion") != v.policy_version {
        return (None, Some("version-changed"));
    }
    let digest = str_of("segmentSha256").to_string();
    let Ok(seg) = fs::read(segment_path(dir, &digest)) else {
        return (None, Some("segment-missing"));
    };
    if sha_hex(&seg) != digest {
        return (None, Some("segment-digest-mismatch"));
    }
    let Ok(sv) = serde_json::from_slice::<Value>(&seg) else {
        return (None, Some("segment-corrupt"));
    };
    let prefix = format!("{project}:");
    let mut entries = BTreeMap::new();
    if let Some(m) = sv.get("entries").and_then(|e| e.as_object()) {
        for (k, val) in m {
            if let (Some(rel), Some(h)) = (k.strip_prefix(&prefix), val.as_str()) {
                entries.insert(rel.to_string(), h.to_string());
            }
        }
    }
    let rev = p.get("graphRevision").and_then(|x| x.as_u64()).unwrap_or(0);
    (Some(Loaded { entries, graph_revision: rev }), None)
}

fn write_synced(path: &Path, body: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut f = fs::File::create(path)?;
    f.write_all(body)?;
    f.sync_all()
}

fn sync_dir(dir: &Path) {
    if let Ok(d) = fs::File::open(dir) {
        let _ = d.sync_all();
    }
}

pub enum Commit {
    Committed(u64),
    Superseded,
    Locked,
}

/// win32 MoveFileEx fails transiently (sharing violation / access denied) while a concurrent process holds the
/// target open: retry briefly (twin of `renameRetry` in lib/impact.mjs).
fn rename_retry(from: &Path, to: &Path) -> std::io::Result<()> {
    rename_retry_with(from, to, |a, b| fs::rename(a, b))
}

fn rename_retry_with(from: &Path, to: &Path, mut rename: impl FnMut(&Path, &Path) -> std::io::Result<()>) -> std::io::Result<()> {
    let mut i = 1u64;
    loop {
        match rename(from, to) {
            Ok(()) => return Ok(()),
            Err(e) if i < 5 && (e.kind() == std::io::ErrorKind::PermissionDenied || (cfg!(windows) && e.raw_os_error() == Some(32))) => {
                std::thread::sleep(std::time::Duration::from_millis(10 * i));
                i += 1;
            }
            Err(e) => return Err(e),
        }
    }
}

/// Move a content-addressed segment into place. A failed rename is still a success when the target already holds
/// bytes hashing to `digest` (a concurrent writer placed identical content); anything else rethrows. `rename` is a test seam.
fn place_segment(tmp: &Path, sp: &Path, digest: &str, rename: impl FnMut(&Path, &Path) -> std::io::Result<()>) -> std::io::Result<()> {
    if let Err(e) = rename_retry_with(tmp, sp, rename) {
        let _ = fs::remove_file(tmp);
        if fs::read(sp).map_or(true, |b| sha_hex(&b) != digest) {
            return Err(e);
        }
    }
    Ok(())
}

/// Content-addressed segment first, then the per-project pointer under the
/// owner lock with compare-and-swap on the generation: a writer whose base
/// generation is no longer current discards its work (`Superseded`) and never
/// overwrites a newer checkpoint. Pointer replace = tmp + fsync + rename, so a
/// crash leaves the previous pointer (last good checkpoint) intact.
fn save_checkpoint(dir: &Path, project: &str, v: &Versions, base_gen: u64, entries: &BTreeMap<String, String>) -> std::io::Result<Commit> {
    let seg_dir = cache_dir(dir).join("segments");
    fs::create_dir_all(&seg_dir)?;
    let keyed: BTreeMap<String, &String> = entries.iter().map(|(p, h)| (manifest_key(project, p), h)).collect();
    let seg = serde_json::to_vec(&json!({
        "schema": CHECKPOINT_SCHEMA, "producer": PRODUCER, "producerVersion": env!("CARGO_PKG_VERSION"),
        "entries": keyed,
    }))?;
    let digest = sha_hex(&seg);
    let uniq = format!("{}.{:?}", std::process::id(), std::thread::current().id()).replace(['(', ')'], "");
    let sp = segment_path(dir, &digest);
    if fs::read(&sp).map_or(true, |b| sha_hex(&b) != digest) {
        let tmp = seg_dir.join(format!("{digest}.{uniq}.tmp"));
        write_synced(&tmp, &seg)?;
        place_segment(&tmp, &sp, &digest, |a, b| fs::rename(a, b))?;
        sync_dir(&seg_dir);
    }
    let Some(_lock) = OwnerLock::acquire(dir, project) else {
        return Ok(Commit::Locked);
    };
    if read_generation(dir, project) != base_gen {
        return Ok(Commit::Superseded);
    }
    let mut history: Vec<String> = fs::read(pointer_path(dir, project))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| v.get("segmentHistory").and_then(|h| h.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()))
        .unwrap_or_default();
    history.retain(|d| d != &digest);
    history.insert(0, digest.clone());
    history.truncate(KEEP_GENERATIONS);
    let rev = base_gen + 1;
    let pointer = serde_json::to_vec(&json!({
        "schema": CHECKPOINT_SCHEMA, "producer": PRODUCER, "producerVersion": env!("CARGO_PKG_VERSION"),
        "projectId": project, "graphRevision": rev, "snapshotId": v.snapshot_id,
        "parserVersion": v.parser_version, "policyVersion": v.policy_version,
        "segment": format!("segments/{digest}.json"), "segmentSha256": digest, "segmentHistory": history,
    }))?;
    let pp = pointer_path(dir, project);
    let tmp = cache_dir(dir).join(format!("checkpoint-{project}.{uniq}.tmp"));
    write_synced(&tmp, &pointer)?;
    rename_retry(&tmp, &pp).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })?;
    sync_dir(&cache_dir(dir));
    Ok(Commit::Committed(rev))
}

/// Remove cache segments that are unreferenced: keeps the current and last
/// KEEP_GENERATIONS-1 segments of every pointer, every segment pinned by an
/// unexpired reader lease, and anything younger than `grace_ms` (a writer may
/// be between segment and pointer). Only ever walks `<stateDir>/cache`.
pub fn gc_cache(dir: &Path) -> usize {
    gc_cache_with(dir, GC_GRACE_MS)
}

pub fn gc_cache_with(dir: &Path, grace_ms: u128) -> usize {
    let cd = cache_dir(dir);
    let mut live: HashSet<String> = HashSet::new();
    if let Ok(rd) = fs::read_dir(&cd) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if n.starts_with("checkpoint-") && n.ends_with(".json") {
                if let Ok(v) = serde_json::from_slice::<Value>(&fs::read(e.path()).unwrap_or_default()) {
                    if let Some(d) = v.get("segmentSha256").and_then(|x| x.as_str()) {
                        live.insert(format!("{d}.json"));
                    }
                    if let Some(h) = v.get("segmentHistory").and_then(|x| x.as_array()) {
                        live.extend(h.iter().filter_map(|x| x.as_str()).map(|d| format!("{d}.json")));
                    }
                }
            }
        }
    }
    if let Ok(rd) = fs::read_dir(cd.join("leases")) {
        for e in rd.flatten() {
            if age_ms(&e.path()) > LEASE_TTL_MS {
                let _ = fs::remove_file(e.path());
                continue;
            }
            if let Ok(v) = serde_json::from_slice::<Value>(&fs::read(e.path()).unwrap_or_default()) {
                if let Some(d) = v.get("segmentSha256").and_then(|x| x.as_str()) {
                    live.insert(format!("{d}.json"));
                }
            }
        }
    }
    let mut removed = 0;
    if let Ok(rd) = fs::read_dir(cd.join("segments")) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if !live.contains(&n) && age_ms(&e.path()) >= grace_ms && fs::remove_file(e.path()).is_ok() {
                removed += 1;
            }
        }
    }
    removed
}

enum Disk {
    Hash(String),
    Absent,
    Escape,
}

fn hash_all(root_real: &Path, paths: &[String], ctx: &Ctx) -> Option<Vec<Disk>> {
    let next = AtomicUsize::new(0);
    let slots: Vec<std::sync::Mutex<Option<Disk>>> = paths.iter().map(|_| std::sync::Mutex::new(None)).collect();
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2).min(8);
    std::thread::scope(|s| {
        for _ in 0..threads {
            s.spawn(|| loop {
                if ctx.cancel.load(Ordering::Relaxed) {
                    return;
                }
                let i = next.fetch_add(1, Ordering::Relaxed);
                if i >= paths.len() {
                    return;
                }
                let rel = &paths[i];
                let d = if !safe_relative(rel) {
                    Disk::Escape
                } else {
                    match fs::canonicalize(root_real.join(rel)) {
                        Err(_) => Disk::Absent,
                        Ok(real) if !is_contained(root_real, &real) => Disk::Escape,
                        Ok(real) if !real.is_file() => Disk::Absent,
                        Ok(real) => match hash_file(&real) {
                            Some(h) => Disk::Hash(h),
                            None => Disk::Escape,
                        },
                    }
                };
                *slots[i].lock().unwrap() = Some(d);
            });
        }
    });
    if ctx.cancel.load(Ordering::Relaxed) {
        return None;
    }
    Some(slots.into_iter().map(|m| m.into_inner().unwrap().unwrap_or(Disk::Absent)).collect())
}

pub fn impact(req: &ImpactRequest, ctx: &Ctx) -> Value {
    let started = Instant::now();
    if req.project_id.is_empty()
        || !req.project_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
    {
        return error("bad-request", "projectId must match [A-Za-z0-9._-]+");
    }
    let Ok(root_real) = fs::canonicalize(&req.root) else {
        return error("root-unavailable", format!("cannot resolve root: {}", req.root));
    };
    let edges = match load_edges(req) {
        Ok(e) => e,
        Err(m) => return error("graph", m),
    };
    let tests_map = match load_tests_map(req) {
        Ok(e) => e,
        Err(m) => return error("graph", m),
    };
    let mut kept = match req.kept.as_ref().map(Kept::new).transpose() {
        Ok(k) => k,
        Err(m) => return error("graph", m),
    };
    let state_dir = Path::new(&req.state_dir);
    let versions = Versions {
        snapshot_id: req.snapshot_id.clone(),
        parser_version: req.parser_version.clone(),
        policy_version: req.policy_version.clone(),
    };
    let (loaded, cold_reason) = load_checkpoint(state_dir, &req.project_id, &versions);
    let base_gen = read_generation(state_dir, &req.project_id);
    let prev: BTreeMap<String, String> = loaded.map(|l| l.entries).unwrap_or_default();
    let cold = prev.is_empty();

    // Node universe.
    let mut nodes: BTreeSet<String> = BTreeSet::new();
    for e in &edges {
        nodes.insert(e.from.clone());
    }
    for t in &tests_map {
        nodes.insert(t.source_file.clone());
        nodes.extend(t.tests.iter().cloned());
    }
    nodes.extend(req.changed.iter().cloned());
    nodes.extend(req.files.iter().cloned());
    if nodes.len() > MAX_NODES {
        return error("payload-too-large", format!("too many nodes: {} > {MAX_NODES}", nodes.len()));
    }
    // Edge targets already given as project paths count as known.
    let mut known: HashSet<String> = nodes.iter().cloned().collect();
    known.extend(prev.keys().cloned());

    // Resolve edges.
    let mut reverse: HashMap<String, Vec<String>> = HashMap::new();
    let mut graph_nodes: HashSet<String> = HashSet::new();
    let mut dynamic_edges: Vec<String> = Vec::new();
    let mut unresolved: Vec<(String, Vec<String>)> = Vec::new();
    let mut spawn_owners: BTreeSet<String> = BTreeSet::new();
    for e in &edges {
        graph_nodes.insert(e.from.clone());
        if is_spawn_spec(&e.to) && is_test_path(&e.from) {
            spawn_owners.insert(e.from.clone());
        }
        let literal = !e.to.is_empty() && !e.to.contains("${") && !e.to.contains('*');
        if e.dynamic || e.kind.as_deref() == Some("dynamic") || !literal {
            dynamic_edges.push(e.from.clone());
            continue;
        }
        if !(e.to.starts_with('.') || e.to.starts_with('/')) {
            if known.contains(&e.to) {
                graph_nodes.insert(e.to.clone());
                reverse.entry(e.to.clone()).or_default().push(e.from.clone());
            }
            continue; // bare specifier (package/builtin): external
        }
        let Some(cands) = candidates(&e.from, &e.to) else {
            unresolved.push((e.from.clone(), Vec::new()));
            continue;
        };
        match cands.iter().find(|c| known.contains(*c)) {
            Some(hit) => {
                graph_nodes.insert(hit.clone());
                reverse.entry(hit.clone()).or_default().push(e.from.clone());
            }
            None => unresolved.push((e.from.clone(), cands)),
        }
    }
    for t in &tests_map {
        graph_nodes.insert(t.source_file.clone());
    }
    if let Some(k) = &req.kept {
        dynamic_edges.extend(k.dynamic.iter().cloned());
        spawn_owners.extend(k.spawn.iter().cloned());
    }

    // Hash current disk state for nodes plus everything previously tracked.
    let mut to_hash: Vec<String> = nodes.iter().cloned().collect();
    for p in prev.keys() {
        if !nodes.contains(p) {
            to_hash.push(p.clone());
        }
    }
    to_hash.sort();
    to_hash.dedup();
    (ctx.emit)(json!({"type":"progress","phase":"hash","total":to_hash.len()}));
    let Some(disk) = hash_all(&root_real, &to_hash, ctx) else {
        return json!({"ok": false, "cancelled": true});
    };
    let mut current: BTreeMap<String, String> = BTreeMap::new();
    let mut reasons: BTreeSet<String> = BTreeSet::new();
    for (p, d) in to_hash.iter().zip(disk) {
        match d {
            Disk::Hash(h) => {
                current.insert(p.clone(), h);
            }
            Disk::Escape => {
                reasons.insert(format!("unreadable-path:{p}"));
            }
            Disk::Absent => {}
        }
    }

    // Classify (content identity only; `changed` hints are cut off when hash is unchanged).
    let mut modified = Vec::new();
    let mut new_files = Vec::new();
    let mut deleted = Vec::new();
    let mut cache_hits = 0usize;
    if !cold {
        for (p, h) in &current {
            match prev.get(p) {
                Some(old) if old == h => cache_hits += 1,
                Some(_) => modified.push(p.clone()),
                None => new_files.push(p.clone()),
            }
        }
        for p in prev.keys() {
            if !current.contains_key(p) {
                deleted.push(p.clone());
            }
        }
    } else {
        reasons.insert("cold-state".to_string());
        if let Some(r) = cold_reason {
            reasons.insert(format!("cold-reason:{r}"));
        }
    }
    let mut renamed: Vec<(String, String)> = Vec::new();
    let mut del_by_hash: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    for d in &deleted {
        del_by_hash.entry(prev[d].as_str()).or_default().push(d.clone());
    }
    let mut keep_new = Vec::new();
    for n in &new_files {
        let h = current[n].as_str();
        match del_by_hash.get_mut(h).filter(|v| !v.is_empty()) {
            Some(v) => renamed.push((v.remove(0), n.clone())),
            None => keep_new.push(n.clone()),
        }
    }
    let renamed_from: HashSet<&String> = renamed.iter().map(|(f, _)| f).collect();
    let deleted: Vec<String> = deleted.into_iter().filter(|d| !renamed_from.contains(d)).collect();
    let new_files = keep_new;
    renamed.sort();

    let mut seeds: BTreeSet<String> = BTreeSet::new();
    seeds.extend(modified.iter().cloned());
    seeds.extend(new_files.iter().cloned());
    seeds.extend(deleted.iter().cloned());
    for (f, t) in &renamed {
        seeds.insert(f.clone());
        seeds.insert(t.clone());
    }
    for s in &seeds {
        if is_config(s) {
            reasons.insert(format!("config-change:{s}"));
        }
    }

    // Scoped uncertainty: a file that owns a dynamic or unresolved edge may load ANY changed file
    // without a visible edge. Instead of forcing the whole suite, every owner is conservatively
    // treated as affected (it, and everything importing it, is selected). Sound: unknown => selected.
    let mut scoped_owners: BTreeSet<String> = BTreeSet::new();
    if !seeds.is_empty() {
        scoped_owners.extend(dynamic_edges.iter().cloned());
        // A test that starts a child process (or worker) can load any project file through it, with no
        // import edge to see: it is affected by every change (twin of `spawnFrom` in impact.mjs).
        scoped_owners.extend(spawn_owners.iter().cloned());
        // An unresolved edge only matters when its candidate targets include a changed file
        // (owners already in the closure are selected anyway).
        for (from, cands) in &unresolved {
            if cands.iter().any(|c| seeds.contains(c)) {
                scoped_owners.insert(from.clone());
            }
        }
    }

    // Iterative reverse closure (visited set => cycle-safe).
    let mut affected: HashSet<String> = seeds.iter().cloned().collect();
    affected.extend(scoped_owners.iter().cloned());
    let mut stack: Vec<String> = affected.iter().cloned().collect();
    let mut steps = 0usize;
    while let Some(n) = stack.pop() {
        steps += 1;
        if steps % 4096 == 0 && ctx.cancel.load(Ordering::Relaxed) {
            return json!({"ok": false, "cancelled": true});
        }
        if let Some(k) = kept.as_mut() {
            match k.importers_among(&n, &known) {
                Ok(parents) if !parents.is_empty() => {
                    reverse.insert(n.clone(), parents);
                }
                Ok(_) => {}
                Err(m) => return error("graph", m),
            }
        }
        if let Some(parents) = reverse.get(&n) {
            for p in parents {
                if affected.insert(p.clone()) {
                    stack.push(p.clone());
                }
            }
        }
    }

    // Uncertainty (dynamic/unresolved edges are scoped above, never whole-suite).
    for s in &seeds {
        // Fixtures, generators, data, docs: a change with no graph evidence
        // is never proof of non-impact.
        if is_test_path(s) || graph_nodes.contains(s) || reverse.contains_key(s) {
            continue;
        }
        let node = kept.as_mut().map_or(Ok(false), |k| k.is_node(s));
        if let Err(m) = node {
            return error("graph", m);
        }
        if node == Ok(false) {
            reasons.insert(format!("unindexed-change:{s}"));
        }
    }

    // Tests.
    let mut test_set: HashSet<&str> = HashSet::new();
    let mut direct: HashMap<&str, &Vec<String>> = HashMap::new();
    for t in &tests_map {
        test_set.extend(t.tests.iter().map(|s| s.as_str()));
        direct.insert(t.source_file.as_str(), &t.tests);
    }
    test_set.extend(req.odd_tests.iter().map(|s| s.as_str()));
    let mut affected_tests: BTreeSet<String> = BTreeSet::new();
    for a in &affected {
        if let Some(k) = kept.as_mut() {
            match k.tests_of(a) {
                Ok(ts) => affected_tests.extend(ts.into_iter().filter(|t| current.contains_key(t))),
                Err(m) => return error("graph", m),
            }
        }
        if current.contains_key(a) && (test_set.contains(a.as_str()) || is_test_path(a)) {
            affected_tests.insert(a.clone());
        }
        if let Some(ts) = direct.get(a.as_str()) {
            for t in ts.iter() {
                if current.contains_key(t) {
                    affected_tests.insert(t.clone());
                }
            }
        }
    }

    let uncertain_now = !reasons.is_empty();
    let proven_unaffected: Vec<String> = if uncertain_now {
        Vec::new()
    } else {
        let mut all: BTreeSet<String> = BTreeSet::new();
        for t in &test_set {
            if current.contains_key(*t) {
                all.insert((*t).to_string());
            }
        }
        all.difference(&affected_tests).cloned().collect()
    };

    // Persist (checkpoint pointer replaced atomically, after all work succeeded).
    let mut persisted = false;
    let mut graph_revision = base_gen;
    let mut commit = "skipped";
    if req.persist {
        match save_checkpoint(state_dir, &req.project_id, &versions, base_gen, &current) {
            Ok(Commit::Committed(rev)) => {
                persisted = true;
                graph_revision = rev;
                commit = "committed";
            }
            Ok(Commit::Superseded) => {
                commit = "superseded"; // newer checkpoint won; ours is discarded
                graph_revision = read_generation(state_dir, &req.project_id);
            }
            Ok(Commit::Locked) => commit = "locked",
            Err(_) => {
                commit = "error";
                reasons.insert("state-write-failed".to_string());
            }
        }
        if req.gc {
            gc_cache(state_dir);
        }
    }

    let uncertain = !reasons.is_empty();
    let sorted = |v: &Vec<String>| {
        let mut v = v.clone();
        v.sort();
        v
    };
    json!({
        "ok": true,
        "projectId": req.project_id,
        "cold": cold,
        "changes": {
            "new": sorted(&new_files),
            "deleted": sorted(&deleted),
            "modified": sorted(&modified),
            "renamed": renamed.iter().map(|(f, t)| json!({"from": f, "to": t})).collect::<Vec<_>>(),
        },
        "uncertain": uncertain,
        "reasons": reasons.iter().collect::<Vec<_>>(),
        "plan": {
            "kind": "candidate-plan",
            "fullRequired": uncertain,
            "affectedTests": affected_tests.iter().collect::<Vec<_>>(),
        },
        "scopedOwners": scoped_owners.iter().collect::<Vec<_>>(),
        "persisted": persisted,
        "commit": commit,
        "authority": "native",
        // With the kept graph the proven tests are not listed: they are the known ones that are neither affected nor absent.
        "provenUnaffected": if kept.is_some() { Value::Null } else { json!(proven_unaffected) },
        "absent": if kept.is_some() { json!(to_hash.iter().filter(|p| !current.contains_key(*p)).collect::<Vec<_>>()) } else { Value::Null },
        "shardsRead": kept.as_ref().map(Kept::read),
        "evidence": { "testResults": null, "source": "graph-state-only" },
        "state": {
            "schema": CHECKPOINT_SCHEMA, "graphRevision": graph_revision, "snapshotId": req.snapshot_id,
            "parserVersion": req.parser_version, "policyVersion": req.policy_version,
        },
        "metrics": {
            "cacheHits": cache_hits,
            "recomputed": seeds.len(),
            "fanOut": affected.len(),
            "ms": started.elapsed().as_millis() as u64,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn tmp(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("ukit-impact-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[cfg(unix)]
    mod lock_owner {
        use super::*;

        fn lock_dir(tag: &str) -> PathBuf {
            let d = tmp(tag);
            fs::create_dir_all(cache_dir(&d)).unwrap();
            d
        }
        fn lock_file(d: &Path) -> PathBuf {
            cache_dir(d).join("checkpoint-p.lock")
        }
        fn dead_pid() -> u32 {
            let mut c = std::process::Command::new("true").spawn().unwrap();
            let pid = c.id();
            c.wait().unwrap();
            pid
        }

        #[test]
        fn dead_pid_same_host_is_reclaimed_immediately() {
            let d = lock_dir("dead");
            fs::write(lock_file(&d), json!({"pid": dead_pid(), "host": host_name(), "token": "x", "at": now_ms() as u64}).to_string()).unwrap();
            let t0 = std::time::Instant::now();
            let l = OwnerLock::acquire(&d, "p");
            assert!(l.is_some());
            assert!(t0.elapsed().as_millis() < 1000);
        }

        #[test]
        fn two_reclaimers_only_one_acquires_and_live_lock_is_preserved() {
            let d = lock_dir("race");
            let lp = lock_file(&d);
            fs::write(&lp, json!({"pid": dead_pid(), "host": host_name(), "token": "x", "at": now_ms() as u64}).to_string()).unwrap();
            let live = json!({"pid": std::process::id(), "host": host_name(), "token": start_token(std::process::id()), "at": now_ms() as u64, "who": "B"}).to_string();
            let mut b_won = false;
            // A judged the owner dead, then B reclaims and acquires before A renames.
            let a = reclaim_lock(&lp, || {
                b_won = reclaim_lock(&lp, || {});
                fs::OpenOptions::new().write(true).create_new(true).open(&lp).and_then(|mut f| { use std::io::Write; f.write_all(live.as_bytes()) }).unwrap();
            });
            assert!(b_won);
            assert!(!a);
            assert_eq!(fs::read_to_string(&lp).unwrap(), live);
            assert!(fs::OpenOptions::new().write(true).create_new(true).open(&lp).is_err());
            let tombs = fs::read_dir(lp.parent().unwrap()).unwrap().filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().contains(".reclaim.")).count();
            assert_eq!(tombs, 0);
        }

        #[test]
        fn live_owner_with_matching_token_is_not_stolen() {
            let d = lock_dir("live");
            let me = std::process::id();
            fs::write(lock_file(&d), json!({"pid": me, "host": host_name(), "token": start_token(me), "at": now_ms() as u64}).to_string()).unwrap();
            assert!(!lock_owner_provably_dead(&lock_file(&d)));
        }

        #[test]
        fn pid_reuse_token_mismatch_is_reclaimed() {
            let d = lock_dir("reuse");
            let me = std::process::id();
            assert!(start_token(me).is_some());
            fs::write(lock_file(&d), json!({"pid": me, "host": host_name(), "token": "a-previous-process", "at": now_ms() as u64}).to_string()).unwrap();
            assert!(lock_owner_provably_dead(&lock_file(&d)));
        }

        #[test]
        fn other_host_legacy_or_tokenless_records_fall_back_to_timeout() {
            let d = lock_dir("fallback");
            let me = std::process::id();
            for rec in [
                json!({"pid": dead_pid(), "host": "some-other-host", "token": "x"}),
                json!({"pid": dead_pid(), "at": 1}), // legacy: no host
                json!({"pid": me, "host": host_name()}), // alive, no token
            ] {
                fs::write(lock_file(&d), rec.to_string()).unwrap();
                assert!(!lock_owner_provably_dead(&lock_file(&d)));
            }
            fs::write(lock_file(&d), "{garbage").unwrap();
            assert!(!lock_owner_provably_dead(&lock_file(&d)));
        }

        #[test]
        fn written_record_has_pid_host_token() {
            let d = lock_dir("record");
            let l = OwnerLock::acquire(&d, "p").unwrap();
            let v: Value = serde_json::from_slice(&fs::read(lock_file(&d)).unwrap()).unwrap();
            assert_eq!(v["pid"].as_u64(), Some(std::process::id() as u64));
            assert_eq!(v["host"].as_str(), Some(host_name().as_str()));
            assert!(v["token"].is_string());
            drop(l);
            assert!(!lock_file(&d).exists());
        }

        fn tomb_count(lp: &Path) -> usize {
            fs::read_dir(lp.parent().unwrap()).unwrap().filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().contains(".reclaim.")).count()
        }
        fn set_old(p: &Path, ms: u64) {
            let t = std::time::SystemTime::now() - std::time::Duration::from_millis(ms);
            fs::File::options().write(true).open(p).unwrap().set_modified(t).unwrap();
        }

        #[test]
        fn reclaim_never_leaks_a_tombstone_when_lock_path_is_taken() {
            let d = lock_dir("leak");
            let lp = lock_file(&d);
            let dead = json!({"pid": dead_pid(), "host": host_name(), "token": "x", "at": now_ms() as u64}).to_string();
            fs::write(&lp, &dead).unwrap();
            let other = json!({"pid": dead_pid(), "host": host_name(), "token": "y", "at": now_ms() as u64, "who": "C"}).to_string();
            let live = json!({"pid": std::process::id(), "host": host_name(), "token": start_token(std::process::id()), "at": now_ms() as u64, "who": "B"}).to_string();
            // Between A's judgement and rename the lock is swapped for C's record; while A re-reads, B takes the free path.
            let a = reclaim_lock(&lp, || {
                fs::write(&lp, &other).unwrap();
            });
            assert!(!a);
            assert_eq!(fs::read_to_string(&lp).unwrap(), other); // handed back
            assert_eq!(tomb_count(&lp), 0);
            // Path taken: hand_back drops the displaced record but still removes its tombstone.
            fs::remove_file(&lp).unwrap();
            fs::write(&lp, &live).unwrap();
            let tomb = tomb_path(&lp);
            fs::write(&tomb, &other).unwrap();
            hand_back(&lp, &tomb);
            assert_eq!(fs::read_to_string(&lp).unwrap(), live);
            assert_eq!(tomb_count(&lp), 0);
        }

        #[test]
        fn old_owner_release_does_not_delete_a_newer_owners_lock() {
            let d = lock_dir("release");
            let lp = lock_file(&d);
            let l = OwnerLock::acquire(&d, "p").unwrap();
            let newer = json!({"pid": std::process::id(), "host": host_name(), "token": start_token(std::process::id()), "at": now_ms() as u64, "who": "newer"}).to_string();
            fs::remove_file(&lp).unwrap(); // reclaimed by someone else
            fs::write(&lp, &newer).unwrap(); // and re-acquired
            drop(l);
            assert_eq!(fs::read_to_string(&lp).unwrap(), newer);
            assert_eq!(tomb_count(&lp), 0);
        }

        #[test]
        fn acquire_sweeps_tombstones_older_than_the_staleness_window_only() {
            let d = lock_dir("sweep");
            let lp = lock_file(&d);
            let old = PathBuf::from(format!("{}.reclaim.1.dead", lp.display()));
            let young = PathBuf::from(format!("{}.reclaim.2.young", lp.display()));
            let unrelated = cache_dir(&d).join("checkpoint-q.lock.reclaim.1.old");
            for p in [&old, &young, &unrelated] {
                fs::write(p, "{}").unwrap();
            }
            set_old(&old, (LOCK_STALE_MS as u64) + 5_000);
            set_old(&unrelated, (LOCK_STALE_MS as u64) + 5_000);
            let l = OwnerLock::acquire(&d, "p").unwrap();
            assert!(!old.exists());
            assert!(young.exists());
            assert!(unrelated.exists());
            drop(l);
        }

        #[test]
        fn sweep_ages_named_tombstones_by_creation_time_not_inherited_mtime() {
            // rename keeps the stale lock's old mtime: a just-created tombstone must not be swept mid-reclaim
            let d = lock_dir("sweepname");
            let lp = lock_file(&d);
            let fresh = tomb_path(&lp);
            fs::write(&fresh, "{}").unwrap();
            set_old(&fresh, (LOCK_STALE_MS as u64) + 5_000);
            let created = now_ms() - LOCK_STALE_MS - 5_000;
            let old = PathBuf::from(format!("{}.reclaim.7.{created}.1", lp.display()));
            fs::write(&old, "{}").unwrap(); // fresh mtime, old creation time in the name
            let future = PathBuf::from(format!("{}.reclaim.7.{}.2", lp.display(), now_ms() + 10 * LOCK_STALE_MS));
            fs::write(&future, "{}").unwrap();
            set_old(&future, (LOCK_STALE_MS as u64) + 5_000); // far-future name falls back to mtime
            assert_eq!(sweep_tombstones(&lp, LOCK_STALE_MS), 2);
            assert!(fresh.exists());
            assert!(!old.exists());
            assert!(!future.exists());
        }

        #[test]
        fn release_of_a_foreign_lock_does_not_touch_it() {
            let d = lock_dir("relforeign");
            let lp = lock_file(&d);
            let newer = json!({"who": "newer"}).to_string();
            fs::write(&lp, &newer).unwrap();
            // a rename + hard-link hand-back keeps inode and content but changes ctime: pin both
            #[cfg(unix)]
            let ino = std::os::unix::fs::MetadataExt::ino(&fs::metadata(&lp).unwrap());
            #[cfg(unix)]
            let ctime = { let m = fs::metadata(&lp).unwrap(); (std::os::unix::fs::MetadataExt::ctime(&m), std::os::unix::fs::MetadataExt::ctime_nsec(&m)) };
            std::thread::sleep(std::time::Duration::from_millis(20));
            assert!(!release_lock(&lp, b"{\"who\":\"old\"}"));
            assert_eq!(fs::read_to_string(&lp).unwrap(), newer);
            #[cfg(unix)]
            assert_eq!(std::os::unix::fs::MetadataExt::ino(&fs::metadata(&lp).unwrap()), ino);
            #[cfg(unix)]
            {
                let m = fs::metadata(&lp).unwrap();
                assert_eq!((std::os::unix::fs::MetadataExt::ctime(&m), std::os::unix::fs::MetadataExt::ctime_nsec(&m)), ctime);
            }
            assert_eq!(tomb_count(&lp), 0);
        }
    }

    fn w(root: &Path, rel: &str, body: &str) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, body).unwrap();
    }

    fn edge(f: &str, t: &str) -> Value {
        json!({"from": f, "to": t, "kind": "import"})
    }

    fn run(root: &Path, state: &Path, project: &str, edges: Vec<Value>, tests: Vec<Value>) -> Value {
        let cancel = AtomicBool::new(false);
        let emit = |_v: Value| {};
        let mut files = Vec::new();
        let mut stack = vec![root.to_path_buf()];
        while let Some(d) = stack.pop() {
            for e in fs::read_dir(&d).unwrap().flatten() {
                let p = e.path();
                if p.is_dir() {
                    if p.file_name().unwrap() != ".state" {
                        stack.push(p);
                    }
                } else {
                    files.push(p.strip_prefix(root).unwrap().to_string_lossy().to_string());
                }
            }
        }
        let req: ImpactRequest = serde_json::from_value(json!({
            "root": root, "projectId": project, "stateDir": state,
            "edges": edges, "testsMap": tests, "files": files,
        }))
        .unwrap();
        impact(&req, &Ctx { cancel: &cancel, emit: &emit })
    }

    fn fixture(tag: &str) -> (PathBuf, PathBuf, Vec<Value>) {
        let root = tmp(tag);
        let state = root.join(".state");
        w(&root, "src/a.js", "a");
        w(&root, "src/b.js", "b");
        w(&root, "src/c.js", "c");
        w(&root, "tests/a.test.js", "ta");
        w(&root, "tests/c.test.js", "tc");
        let edges = vec![
            edge("src/a.js", "./b"),
            edge("src/b.js", "./a"), // cycle a<->b
            edge("tests/a.test.js", "../src/a.js"),
            edge("tests/c.test.js", "../src/c.js"),
            edge("src/a.js", "node:fs"),
        ];
        let _ = fs::create_dir_all(&state);
        (root, state, edges)
    }

    fn tests_of(v: &Value) -> Vec<String> {
        v["plan"]["affectedTests"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect()
    }

    #[test]
    fn cold_then_warm_cycle_and_cutoff() {
        let (root, state, edges) = fixture("cold");
        let r = run(&root, &state, "p", edges.clone(), vec![]);
        assert_eq!(r["cold"], true);
        assert_eq!(r["plan"]["fullRequired"], true);
        let r = run(&root, &state, "p", edges.clone(), vec![]);
        assert_eq!(r["uncertain"], false, "{r}");
        assert!(tests_of(&r).is_empty());
        w(&root, "src/b.js", "b2");
        let r = run(&root, &state, "p", edges.clone(), vec![]);
        assert_eq!(r["changes"]["modified"], json!(["src/b.js"]));
        assert_eq!(tests_of(&r), vec!["tests/a.test.js"]); // via cycle b->a->test
        assert_eq!(r["uncertain"], false);
        // same-content rewrite: early cutoff
        w(&root, "src/b.js", "b2");
        let r = run(&root, &state, "p", edges, vec![]);
        assert!(tests_of(&r).is_empty());
        assert_eq!(r["metrics"]["recomputed"], 0);
    }

    #[test]
    fn rename_delete_and_config() {
        let (root, state, edges) = fixture("ren");
        run(&root, &state, "p", edges.clone(), vec![]);
        fs::rename(root.join("src/c.js"), root.join("src/c2.js")).unwrap();
        let r = run(&root, &state, "p", edges.clone(), vec![]);
        assert_eq!(r["changes"]["renamed"], json!([{"from":"src/c.js","to":"src/c2.js"}]));
        assert_eq!(tests_of(&r), vec!["tests/c.test.js"]);
        fs::remove_file(root.join("src/a.js")).unwrap();
        let r = run(&root, &state, "p", edges.clone(), vec![]);
        assert_eq!(r["changes"]["deleted"], json!(["src/a.js"]));
        assert_eq!(tests_of(&r), vec!["tests/a.test.js"]);
        w(&root, "package.json", "{}");
        let mut e2 = edges;
        e2.push(edge("src/b.js", "../package.json"));
        run(&root, &state, "p", e2.clone(), vec![]);
        w(&root, "package.json", "{\"x\":1}");
        let r = run(&root, &state, "p", e2, vec![]);
        assert_eq!(r["plan"]["fullRequired"], true);
        assert!(r["reasons"].to_string().contains("config-change:package.json"));
    }

    #[test]
    fn dynamic_unresolved_and_isolation_and_corrupt() {
        let (root, state, mut edges) = fixture("dyn");
        run(&root, &state, "p", edges.clone(), vec![]);
        run(&root, &state, "q", edges.clone(), vec![]);
        w(&root, "src/c.js", "c2");
        // project q's baseline is untouched by p's writes; both see the change
        let r = run(&root, &state, "q", edges.clone(), vec![]);
        assert_eq!(r["changes"]["modified"], json!(["src/c.js"]));
        edges.push(json!({"from":"src/b.js","to":"./x/${n}","kind":"dynamic-import","dynamic":true}));
        let r = run(&root, &state, "p", edges.clone(), vec![]);
        // scoped: the dynamic owner is selected, the run is NOT whole-suite uncertain
        assert_eq!(r["uncertain"], false, "{r}");
        assert_eq!(r["scopedOwners"], json!(["src/b.js"]));
        assert!(r["plan"]["affectedTests"].to_string().contains("tests/"));
        // corrupt state => cold rebuild, no error
        fs::write(pointer_path(&state, "p"), "{not json").unwrap();
        let r = run(&root, &state, "p", edges, vec![]);
        assert_eq!(r["ok"], true);
        assert_eq!(r["cold"], true);
        assert_eq!(r["plan"]["fullRequired"], true);
    }

    #[test]
    fn spawning_test_is_affected_by_any_change() {
        let (root, state, mut edges) = fixture("spawn");
        w(&root, "tests/cli.test.js", "spawns");
        w(&root, "tests/wrap.test.js", "imports cli");
        w(&root, "src/helper.js", "spawns too");
        edges.push(edge("tests/cli.test.js", "node:child_process"));
        edges.push(edge("tests/wrap.test.js", "./cli.test.js"));
        edges.push(edge("src/helper.js", "child_process")); // not a test file: not scoped
        run(&root, &state, "p", edges.clone(), vec![]);
        // no change: nothing affected, the spawning test is provable
        let r = run(&root, &state, "p", edges.clone(), vec![]);
        assert_eq!(tests_of(&r), Vec::<String>::new());
        w(&root, "src/c.js", "c2");
        let r = run(&root, &state, "p", edges, vec![]);
        assert_eq!(r["uncertain"], false, "{r}");
        assert_eq!(r["scopedOwners"], json!(["tests/cli.test.js"]));
        assert_eq!(tests_of(&r), vec!["tests/c.test.js", "tests/cli.test.js", "tests/wrap.test.js"]);
        assert!(!r["provenUnaffected"].to_string().contains("cli.test.js"));
    }

    #[test]
    fn bad_project_id_rejected() {
        let (root, state, edges) = fixture("bad");
        let r = run(&root, &state, "a:b", edges, vec![]);
        assert_eq!(r["error"]["code"], "bad-request");
    }

    #[test]
    fn crash_mid_write_digest_mismatch_version_and_gc() {
        let (root, state, edges) = fixture("crash");
        run(&root, &state, "p", edges.clone(), vec![]);
        // truncated tmp left by a crashed writer never matters
        fs::write(cache_dir(&state).join("checkpoint-p.123.tmp"), "{\"sch").unwrap();
        let r = run(&root, &state, "p", edges.clone(), vec![]);
        assert_eq!(r["cold"], false);
        assert_eq!(r["state"]["graphRevision"], 2);
        // tampered segment => digest mismatch => cold
        let seg = fs::read_dir(cache_dir(&state).join("segments")).unwrap().flatten().find(|e| e.path().extension().map_or(false, |x| x == "json")).unwrap().path();
        fs::write(&seg, "{}").unwrap();
        let r = run(&root, &state, "p", edges.clone(), vec![]);
        assert_eq!(r["cold"], true);
        assert!(r["reasons"].to_string().contains("segment-digest-mismatch"));
        // parser version change => cold, reason named
        let cancel = AtomicBool::new(false);
        let emit = |_v: Value| {};
        let mk = |pv: &str| -> ImpactRequest {
            serde_json::from_value(json!({"root": root, "projectId": "p", "stateDir": state, "edges": edges, "parserVersion": pv})).unwrap()
        };
        impact(&mk("1"), &Ctx { cancel: &cancel, emit: &emit });
        let r = impact(&mk("2"), &Ctx { cancel: &cancel, emit: &emit });
        assert!(r["reasons"].to_string().contains("version-changed"));
        // GC removes orphans only inside cache; history untouched
        for i in 0..KEEP_GENERATIONS + 1 {
            w(&root, "src/c.js", &format!("gc{i}"));
            impact(&mk("2"), &Ctx { cancel: &cancel, emit: &emit });
        }
        fs::write(cache_dir(&state).join("segments/orphan.json"), "{}").unwrap();
        fs::create_dir_all(state.join("history")).unwrap();
        fs::write(state.join("history/h.json"), "keep").unwrap();
        assert!(gc_cache_with(&state, 0) >= 1);
        assert_eq!(fs::read(state.join("history/h.json")).unwrap(), b"keep");
        assert_eq!(impact(&mk("2"), &Ctx { cancel: &cancel, emit: &emit })["cold"], false);
    }

    #[test]
    fn path_move_keeps_reuse() {
        let (root, state, edges) = fixture("move");
        run(&root, &state, "p", edges.clone(), vec![]);
        let moved = tmp("move2");
        for f in ["src/a.js", "src/b.js", "src/c.js", "tests/a.test.js", "tests/c.test.js"] {
            w(&moved, f, &fs::read_to_string(root.join(f)).unwrap());
        }
        let r = run(&moved, &state, "p", edges, vec![]);
        assert_eq!(r["cold"], false);
        assert_eq!(r["uncertain"], false, "{r}");
        assert!(r["changes"]["modified"].as_array().unwrap().is_empty());
    }

    #[test]
    fn concurrent_writers_never_tear() {
        let (root, state, edges) = fixture("conc");
        run(&root, &state, "p", edges.clone(), vec![]);
        std::thread::scope(|s| {
            for i in 0..4 {
                let (root, state, edges) = (&root, &state, edges.clone());
                s.spawn(move || {
                    for _ in 0..10 {
                        let r = run(root, state, "p", edges.clone(), vec![]);
                        assert_eq!(r["ok"], true, "writer {i}");
                    }
                });
            }
        });
        let r = run(&root, &state, "p", edges, vec![]);
        assert_eq!(r["cold"], false, "{r}");
    }

    #[test]
    fn place_segment_handles_rename_failures() {
        use std::io::{Error, ErrorKind};
        let d = std::env::temp_dir().join(format!("ukit-place-seg-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        let (tmp, sp) = (d.join("s.tmp"), d.join("s.json"));
        let body = b"segment-bytes";
        let digest = sha_hex(body);
        let denied = || Err(Error::new(ErrorKind::PermissionDenied, "denied"));
        // transient failures are retried, then the rename lands
        fs::write(&tmp, body).unwrap();
        let mut n = 0;
        place_segment(&tmp, &sp, &digest, |a, b| { n += 1; if n < 3 { denied() } else { fs::rename(a, b) } }).unwrap();
        assert_eq!(n, 3);
        assert_eq!(fs::read(&sp).unwrap(), body);
        // persistent failure with identical bytes already in place: accepted, tmp removed
        fs::write(&tmp, body).unwrap();
        place_segment(&tmp, &sp, &digest, |_, _| denied()).unwrap();
        assert!(!tmp.exists());
        // persistent failure with wrong bytes in place: the error surfaces, corruption is never accepted
        fs::write(&sp, b"junk").unwrap();
        fs::write(&tmp, body).unwrap();
        assert!(place_segment(&tmp, &sp, &digest, |_, _| denied()).is_err());
        assert!(!tmp.exists());
        // non-transient errors are not retried
        fs::write(&tmp, body).unwrap();
        let mut m = 0;
        assert!(place_segment(&tmp, &sp, &digest, |_, _| { m += 1; Err(Error::new(ErrorKind::NotFound, "gone")) }).is_err());
        assert_eq!(m, 1);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn cas_loser_never_overwrites_newer_checkpoint() {
        let (root, state, edges) = fixture("cas");
        run(&root, &state, "p", edges.clone(), vec![]); // gen 1
        let v = Versions::default();
        let mut e = BTreeMap::new();
        e.insert("x.js".to_string(), "aa".to_string());
        // stale writer based on generation 0 loses; pointer stays at gen 1
        assert!(matches!(save_checkpoint(&state, "p", &v, 0, &e).unwrap(), Commit::Superseded));
        assert_eq!(read_generation(&state, "p"), 1);
        assert!(matches!(save_checkpoint(&state, "p", &v, 1, &e).unwrap(), Commit::Committed(2)));
        let r = run(&root, &state, "p", edges, vec![]);
        assert_eq!(r["state"]["graphRevision"], 3);
    }

    #[test]
    fn gc_keeps_pinned_and_recent_generations() {
        let (root, state, edges) = fixture("lease");
        run(&root, &state, "p", edges.clone(), vec![]);
        let lease = pin_checkpoint(&state, "p").unwrap();
        let pinned: Value = serde_json::from_slice(&fs::read(&lease).unwrap()).unwrap();
        let d = pinned["segmentSha256"].as_str().unwrap().to_string();
        for i in 0..(KEEP_GENERATIONS + 2) {
            w(&root, "src/c.js", &format!("c{i}"));
            run(&root, &state, "p", edges.clone(), vec![]);
        }
        let seg = segment_path(&state, &d);
        gc_cache_with(&state, 0);
        assert!(seg.exists(), "pinned segment must survive GC");
        let n = fs::read_dir(cache_dir(&state).join("segments")).unwrap().count();
        assert_eq!(n, KEEP_GENERATIONS + 1); // history + pinned
        fs::remove_file(&lease).unwrap();
        gc_cache_with(&state, 0);
        assert!(!seg.exists());
        assert_eq!(run(&root, &state, "p", edges, vec![])["cold"], false);
    }

    #[test]
    fn plan_never_fabricates_evidence_and_proof_needs_certainty() {
        let (root, state, edges) = fixture("proof");
        let tm = vec![json!({"sourceFile":"src/c.js","tests":["tests/c.test.js"]}), json!({"sourceFile":"src/a.js","tests":["tests/a.test.js"]})];
        let r = run(&root, &state, "p", edges.clone(), tm.clone());
        assert_eq!(r["provenUnaffected"], json!([])); // cold => uncertain
        assert!(r["evidence"]["testResults"].is_null());
        w(&root, "src/c.js", "c2");
        let r = run(&root, &state, "p", edges.clone(), tm.clone());
        assert_eq!(r["authority"], "native");
        assert_eq!(r["provenUnaffected"], json!(["tests/a.test.js"]));
        // unindexed fixture change => uncertain => nothing proven
        w(&root, "tests/fixtures/data.txt", "x");
        run(&root, &state, "p", edges.clone(), tm.clone());
        w(&root, "tests/fixtures/data.txt", "y");
        let mut files2: Vec<String> = vec!["tests/fixtures/data.txt".into()];
        files2.push("src/a.js".into());
        let r = run(&root, &state, "p", edges, tm);
        assert_eq!(r["provenUnaffected"], json!([]));
        let _ = files2;
    }
}
