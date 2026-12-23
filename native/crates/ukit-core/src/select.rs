//! `select`: what happens to each test of one plan - it runs (`required`), a
//! stored pass of exactly these inputs stands for it (`cached`), or nothing it
//! depends on moved (`unaffected`). This is the only place that decides it:
//! the caller collects facts (edges, seeds, input keys) and applies the
//! answer; without this program every test runs.
//!
//! Every doubt means `required`. `unaffected` needs a certain `impact` answer
//! that named the test; `cached` needs a record this install signed, with a
//! complete passing receipt of this project and the exact key. The store is
//! only read here.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};

use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::kept::{Kept, KeptRef};
use crate::protocol::{error, PROTOCOL_VERSION};
use crate::schedule::text_order;

const STORE: &str = ".ukit/storage/uve/evidence";
const SIGNATURE: &str = "hmac1:";

/// A file from which a change can reach tests.
#[derive(Deserialize)]
pub struct Seed {
    pub node: usize,
    /// The file itself changed (its hash is part of every key that uses it).
    #[serde(default)]
    pub changed: bool,
    /// The link that made it a seed is an import, so keys cover it.
    #[serde(default)]
    pub covered: bool,
}

#[derive(Deserialize)]
pub struct Test {
    pub node: usize,
    /// The index knows its imports.
    #[serde(default)]
    pub indexed: bool,
    /// The test file itself was edited and nobody imports it.
    #[serde(default)]
    pub edited: bool,
    /// A change with wide effect has to pass this test in any case.
    #[serde(default)]
    pub guard: bool,
    #[serde(default)]
    pub key: Option<String>,
    /// The key covers everything the test reads; otherwise it is not reused.
    #[serde(default)]
    pub reusable: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Store {
    pub root: String,
    /// Other worktrees of the same repository; asked in this order when `root` has no valid record.
    #[serde(default)]
    pub others: Vec<String>,
    pub key_file: String,
    pub schema: u64,
    pub project_id: Option<String>,
    /// Milliseconds since 1970.
    pub now: f64,
    pub max_age_ms: f64,
}

#[derive(Deserialize)]
pub struct SelectRequest {
    pub names: Vec<String>,
    /// importer, imported
    #[serde(default)]
    pub edges: Vec<(usize, usize)>,
    /// The kept graph, sent instead of `edges`: only what the change reaches is read from it.
    #[serde(default)]
    pub kept: Option<KeptRef>,
    /// directory prefix of a workspace package, files that use it by name
    #[serde(default)]
    pub links: Vec<(String, Vec<usize>)>,
    /// file, what a change in it reaches without an import, relation (index into `relations`)
    #[serde(default)]
    pub hidden: Vec<(usize, usize, usize)>,
    #[serde(default)]
    pub relations: Vec<String>,
    pub seeds: Vec<Seed>,
    /// Files the test runner loads for every test.
    #[serde(default)]
    pub support: Vec<usize>,
    pub tests: Vec<Test>,
    /// The `impact` answer: usable at all, and the tests it proved unaffected.
    #[serde(default)]
    pub certain: bool,
    #[serde(default)]
    pub proven: Vec<usize>,
    #[serde(default)]
    pub store: Option<Store>,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn hmac_sha256(key: &[u8], message: &[u8]) -> String {
    let mut block = [0u8; 64];
    if key.len() > 64 {
        block[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        block[..key.len()].copy_from_slice(key);
    }
    let pad = |x: u8| block.iter().map(|b| b ^ x).collect::<Vec<u8>>();
    let inner = Sha256::new().chain_update(pad(0x36)).chain_update(message).finalize();
    hex(&Sha256::new().chain_update(pad(0x5c)).chain_update(inner).finalize())
}

/// The signed form of a record: keys sorted, `integrity` left out at the top,
/// scalars exactly as they stand in the file (so no number is reformatted).
/// `text` has to be valid JSON already.
struct Canon<'a> {
    b: &'a [u8],
    at: usize,
}
impl<'a> Canon<'a> {
    fn space(&mut self) {
        while matches!(self.b.get(self.at), Some(b' ' | b'\n' | b'\r' | b'\t')) {
            self.at += 1;
        }
    }
    fn peek(&mut self) -> u8 {
        self.space();
        self.b.get(self.at).copied().unwrap_or(0)
    }
    fn scalar(&mut self) -> &'a str {
        let start = self.at;
        if self.b.get(self.at) == Some(&b'"') {
            self.at += 1;
            while let Some(&c) = self.b.get(self.at) {
                self.at += if c == b'\\' { 2 } else { 1 };
                if c == b'"' {
                    break;
                }
            }
        } else {
            while self.b.get(self.at).is_some_and(|c| !matches!(c, b',' | b'}' | b']' | b' ' | b'\n' | b'\r' | b'\t')) {
                self.at += 1;
            }
        }
        std::str::from_utf8(self.b.get(start..self.at).unwrap_or(b"")).unwrap_or("")
    }
    fn value(&mut self, out: &mut String, top: bool) {
        match self.peek() {
            b'{' => {
                self.at += 1;
                let mut rows: Vec<(String, String)> = Vec::new();
                while self.peek() == b'"' {
                    let raw = self.scalar();
                    let name: String = serde_json::from_str(raw).unwrap_or_default();
                    self.space();
                    self.at += 1; // ':'
                    let mut v = format!("{raw}:");
                    self.value(&mut v, false);
                    if !(top && name == "integrity") {
                        rows.push((name, v));
                    }
                    if self.peek() == b',' {
                        self.at += 1;
                    }
                }
                self.at += 1;
                rows.sort_by(|a, b| text_order(&a.0, &b.0));
                out.push('{');
                out.push_str(&rows.into_iter().map(|r| r.1).collect::<Vec<_>>().join(","));
                out.push('}');
            }
            b'[' => {
                self.at += 1;
                out.push('[');
                let mut first = true;
                while !matches!(self.peek(), b']' | 0) {
                    if !first {
                        out.push(',');
                    }
                    first = false;
                    self.value(out, false);
                    if self.peek() == b',' {
                        self.at += 1;
                    }
                }
                self.at += 1;
                out.push(']');
            }
            _ => out.push_str(self.scalar()),
        }
    }
}
pub fn signed_form(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    Canon { b: text.as_bytes(), at: 0 }.value(&mut out, true);
    out
}

/// `2026-12-23T10:34:00.123Z` in milliseconds since 1970.
fn instant(s: &str) -> Option<f64> {
    let b = s.as_bytes();
    if b.len() != 24 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' || b[13] != b':' || b[16] != b':' || b[19] != b'.' || b[23] != b'Z' {
        return None;
    }
    let n = |r: std::ops::Range<usize>| s.get(r)?.parse::<u32>().ok().map(i64::from);
    let (y, m, d) = (n(0..4)?, n(5..7)?, n(8..10)?);
    let (y, m) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
    let days = 365 * y + y / 4 - y / 100 + y / 400 + (m * 306 + 5) / 10 + d - 1 - 719_468;
    Some((((days * 24 + n(11..13)?) * 60 + n(14..16)?) * 60 + n(17..19)?) as f64 * 1000.0 + n(20..23)? as f64)
}

/// The store lies inside the project and no step on the way is a link.
fn store_dir(root: &str) -> Option<PathBuf> {
    let mut at = PathBuf::from(root);
    if !at.is_absolute() {
        return None;
    }
    let mut there = true;
    for part in Path::new(STORE).components() {
        let Component::Normal(p) = part else { return None };
        at.push(p);
        if there {
            match fs::symlink_metadata(&at) {
                Ok(m) if !m.file_type().is_dir() => return None,
                Ok(_) => {}
                Err(_) => there = false,
            }
        }
    }
    Some(at)
}

struct Evidence<'a> {
    store: Option<&'a Store>,
    /// The store of `root`, then those of the other worktrees.
    dirs: Vec<Option<PathBuf>>,
    secret: Option<String>,
    seen: HashMap<String, Result<Value, &'static str>>,
}
impl Evidence<'_> {
    fn new(store: Option<&Store>) -> Evidence<'_> {
        let secret = store.and_then(|s| fs::read_to_string(&s.key_file).ok()).map(|t| t.trim().to_string());
        Evidence {
            store,
            dirs: store.map(|s| std::iter::once(&s.root).chain(&s.others).map(|r| store_dir(r)).collect()).unwrap_or_default(),
            secret: secret.filter(|t| t.len() == 64 && t.bytes().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f'))),
            seen: HashMap::new(),
        }
    }
    /// The pass recorded under `key`, or why it proves nothing.
    fn of(&mut self, key: &str) -> Result<Value, &'static str> {
        if let Some(r) = self.seen.get(key) {
            return r.clone();
        }
        let own = self.read(0, key);
        let r = own.or_else(|why| (1..self.dirs.len()).find_map(|i| self.read(i, key).ok()).ok_or(why));
        self.seen.insert(key.to_string(), r.clone());
        r
    }
    fn read(&self, at: usize, key: &str) -> Result<Value, &'static str> {
        let store = self.store.ok_or("absent")?;
        if key.is_empty() || key.len() > 128 || !key.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-') {
            return Err("unsafe-key");
        }
        let file = self.dirs[at].as_ref().ok_or("unsafe-store")?.join(format!("{key}.json"));
        let text = match fs::read(&file) {
            Ok(b) => String::from_utf8(b).map_err(|_| "unparseable")?,
            Err(_) => return Err("absent"),
        };
        let rec: Value = serde_json::from_str(&text).map_err(|_| "unparseable")?;
        if !rec.is_object() {
            return Err("unparseable");
        }
        if rec["schema"].as_u64() != Some(store.schema) {
            return Err("schema-mismatch");
        }
        let signature = rec["integrity"].as_str().unwrap_or("");
        let expected = self.secret.as_ref().map(|s| format!("{SIGNATURE}{}", hmac_sha256(s.as_bytes(), signed_form(&text).as_bytes())));
        let same = |a: &str, b: &str| a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |x, (a, b)| x | (a ^ b)) == 0;
        if !expected.is_some_and(|e| same(&e, signature)) {
            let legacy = signature.len() == 64 && signature.bytes().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f'));
            return Err(if legacy { "legacy-integrity" } else { "integrity-mismatch" });
        }
        if rec["key"].as_str() != Some(key) {
            return Err("key-mismatch");
        }
        if rec["result"].as_str() != Some("pass") {
            return Err("not-pass");
        }
        let r = &rec["receipt"];
        let run = r["runId"].as_str().is_some_and(|s| !s.is_empty());
        if !run || r["exitCode"].as_i64() != Some(0) || r["resultCount"].as_u64().unwrap_or(0) < 1 || r["partial"] == json!(true) {
            return Err("receipt-missing-or-partial");
        }
        if store.project_id.is_none() || r["projectId"].as_str() != store.project_id.as_deref() {
            return Err("other-project");
        }
        match rec["createdAt"].as_str().and_then(instant) {
            Some(t) if store.now - t <= store.max_age_ms => {}
            _ => return Err("expired"),
        }
        Ok(json!({ "runId": r["runId"], "resultCount": r["resultCount"], "createdAt": rec["createdAt"], "schema": rec["schema"], "store": at }))
    }
}

/// Reads the part of the kept graph this question needs: everything the seeds reach, and all that the asked tests among it use.
fn expand(req: &mut SelectRequest, at: &KeptRef) -> Result<usize, String> {
    let mut kept = Kept::new(at)?;
    let mut ids: HashMap<String, usize> = req.names.iter().cloned().enumerate().map(|(i, f)| (f, i)).collect();
    let mut id = |names: &mut Vec<String>, f: String| {
        *ids.entry(f).or_insert_with_key(|f| {
            names.push(f.clone());
            names.len() - 1
        })
    };
    let mut queue: Vec<usize> = req.seeds.iter().map(|s| s.node).collect();
    let mut reached: HashSet<usize> = queue.iter().copied().collect();
    let mut i = 0;
    while i < queue.len() {
        let from = queue[i];
        i += 1;
        let mut next = Vec::new();
        for f in kept.importers(&req.names[from])? {
            let p = id(&mut req.names, f);
            req.edges.push((p, from));
            next.push(p);
        }
        next.extend(req.links.iter().filter(|l| req.names[from].starts_with(l.0.as_str())).flat_map(|l| l.1.iter().copied()));
        next.extend(req.hidden.iter().filter(|h| h.0 == from).map(|h| h.1));
        queue.extend(next.into_iter().filter(|p| reached.insert(*p)));
    }
    let mut stack: Vec<usize> = req.tests.iter().map(|t| t.node).filter(|t| reached.contains(t)).collect();
    let mut seen: HashSet<usize> = stack.iter().copied().collect();
    while let Some(from) = stack.pop() {
        for f in kept.imports(&req.names[from])? {
            let to = id(&mut req.names, f);
            req.edges.push((from, to));
            if seen.insert(to) {
                stack.push(to);
            }
        }
    }
    Ok(kept.read())
}

/// Answers one question. With the kept graph, `names` of the answer lists the files its numbers mean and `reached` those the
/// change reaches; a test that is neither asked about nor reached keeps the proof the caller has for it.
pub fn select(mut req: SelectRequest) -> Value {
    let n = req.names.len();
    let valid = |i: usize| i < n;
    if let Some(at) = req.kept.take() {
        if !req.seeds.iter().map(|s| s.node).chain(req.tests.iter().map(|t| t.node)).chain(req.links.iter().flat_map(|l| l.1.iter().copied())).chain(req.hidden.iter().flat_map(|h| [h.0, h.1])).all(valid) {
            return error("graph", "a file is not one of the names");
        }
        if !req.edges.is_empty() {
            return error("bad-request", "either edges or the kept graph");
        }
        let read = match expand(&mut req, &at) {
            Ok(n) => n,
            Err(m) => return error("graph", m),
        };
        let mut answer = decide(&req);
        if answer["ok"] == json!(true) {
            answer["names"] = json!(req.names);
            answer["shardsRead"] = json!(read);
        }
        return answer;
    }
    decide(&req)
}

fn decide(req: &SelectRequest) -> Value {
    let n = req.names.len();
    let nodes = req.edges.iter().flat_map(|e| [e.0, e.1])
        .chain(req.links.iter().flat_map(|l| l.1.iter().copied()))
        .chain(req.hidden.iter().flat_map(|h| [h.0, h.1]))
        .chain(req.seeds.iter().map(|s| s.node))
        .chain(req.support.iter().copied())
        .chain(req.tests.iter().map(|t| t.node))
        .chain(req.proven.iter().copied());
    if let Some(bad) = nodes.into_iter().find(|i| *i >= n) {
        return error("graph", format!("file {bad} is not one of the {n} names"));
    }
    if req.hidden.iter().any(|h| h.2 >= req.relations.len()) {
        return error("graph", "a relation has no name");
    }
    let mut once = HashSet::new();
    if let Some(t) = req.tests.iter().find(|t| !once.insert(t.node)) {
        return error("graph", format!("test listed twice: {}", req.names[t.node]));
    }

    let (mut fwd, mut rev) = (vec![Vec::new(); n], vec![Vec::new(); n]);
    let mut known = HashSet::new();
    for &(from, to) in &req.edges {
        if known.insert((from, to)) {
            fwd[from].push(to);
            rev[to].push(from);
        }
    }
    // The way shown for a test does not depend on the order in which the edges came.
    for list in fwd.iter_mut().chain(rev.iter_mut()) {
        list.sort_by(|a, b| text_order(&req.names[*a], &req.names[*b]));
    }
    let mut hidden: HashMap<usize, Vec<(usize, usize)>> = HashMap::new();
    for &(from, to, relation) in &req.hidden {
        hidden.entry(from).or_default().push((to, relation));
    }

    // What the change reaches, breadth first, each file with the one that led to it.
    let mut parent: Vec<Option<Option<usize>>> = vec![None; n];
    let mut via: Vec<(usize, &str)> = Vec::new();
    let mut unkeyed: HashMap<usize, (usize, usize)> = HashMap::new(); // reached by a relation no key covers
    let mut queue: Vec<usize> = Vec::new();
    for s in &req.seeds {
        if parent[s.node].is_none() {
            parent[s.node] = Some(None);
            queue.push(s.node);
        }
    }
    let mut i = 0;
    while i < queue.len() {
        let from = queue[i];
        i += 1;
        for &p in &rev[from] {
            if parent[p].is_none() {
                parent[p] = Some(Some(from));
                queue.push(p);
            }
        }
        for (dir, users) in &req.links {
            if req.names[from].starts_with(dir.as_str()) {
                for &p in users {
                    if parent[p].is_none() {
                        parent[p] = Some(Some(from));
                        via.push((p, "workspace package"));
                        queue.push(p);
                    }
                }
            }
        }
        for &(p, relation) in hidden.get(&from).map_or(&[][..], |v| v) {
            unkeyed.insert(p, (relation, from));
            if parent[p].is_none() {
                parent[p] = Some(Some(from));
                via.push((p, &req.relations[relation]));
                queue.push(p);
            }
        }
    }
    // The runner loads this file for every test: no test is outside the change.
    let runner = req.support.iter().find(|f| parent[**f].is_some());

    let loose: HashSet<usize> = req.seeds.iter().filter(|s| !s.changed && !s.covered).map(|s| s.node).collect();
    let proven: HashSet<usize> = req.proven.iter().copied().collect();
    let mut evidence = Evidence::new(req.store.as_ref());
    let mut stored = |t: &Test| match (&t.key, t.reusable) {
        (Some(k), true) => evidence.of(k),
        _ => Err("absent"),
    };
    let mut answers = Vec::with_capacity(req.tests.len());
    for t in &req.tests {
        let row = if runner.is_some() {
            json!({ "class": "required", "why": "runner-reached" })
        } else if !t.indexed {
            json!({ "class": "required", "why": "not-indexed" })
        } else if t.edited {
            json!({ "class": "required", "why": "test-changed" })
        } else if parent[t.node].is_some() {
            let mut chain = vec![t.node];
            while let Some(Some(p)) = parent[*chain.last().unwrap_or(&t.node)] {
                chain.push(p);
            }
            // Is the test tied to the change by something its key does not hash?
            let (mut seen, mut stack) = (HashSet::from([t.node]), vec![t.node]);
            let mut closure = vec![t.node];
            while let Some(f) = stack.pop() {
                for &d in &fwd[f] {
                    if seen.insert(d) {
                        closure.push(d);
                        stack.push(d);
                    }
                }
            }
            if let Some(f) = closure.iter().find(|f| loose.contains(f)) {
                json!({ "class": "required", "why": "link-not-in-key", "chain": chain, "at": f })
            } else if let Some(f) = closure.iter().find(|f| unkeyed.contains_key(f)) {
                let (relation, from) = unkeyed[f];
                json!({ "class": "required", "why": "relation-not-in-key", "chain": chain, "at": f, "relation": req.relations[relation], "from": from })
            } else {
                match stored(t) {
                    Ok(run) => json!({ "class": "cached", "why": "reached", "chain": chain, "run": run }),
                    Err(why) => json!({ "class": "required", "why": "reached", "chain": chain, "evidence": why }),
                }
            }
        } else if t.guard {
            json!({ "class": "required", "why": "guards-wide-change" })
        } else if !req.certain {
            json!({ "class": "required", "why": "impact-uncertain" })
        } else if proven.contains(&t.node) {
            json!({ "class": "unaffected", "why": "proven" })
        } else {
            match stored(t) {
                Ok(run) => json!({ "class": "cached", "why": "not-reached", "run": run }),
                Err(why) => json!({ "class": "required", "why": "not-proven", "evidence": why }),
            }
        };
        answers.push(row);
    }
    json!({ "ok": true, "protocol": PROTOCOL_VERSION, "runner": runner, "via": via, "reached": queue, "tests": answers })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(extra: Value) -> Value {
        let mut r = json!({ "names": ["a.test", "b.test", "c.test", "lib", "deep"], "edges": [[0, 3], [3, 4]], "seeds": [{ "node": 4, "changed": true }],
            "tests": [{ "node": 0, "indexed": true }, { "node": 1, "indexed": true }, { "node": 2, "indexed": true }], "certain": true, "proven": [1] });
        for (k, v) in extra.as_object().unwrap() {
            r[k] = v.clone();
        }
        select(serde_json::from_value(r).unwrap())
    }
    fn classes(v: &Value) -> Vec<String> {
        v["tests"].as_array().unwrap().iter().map(|t| format!("{}:{}", t["class"].as_str().unwrap(), t["why"].as_str().unwrap())).collect()
    }

    #[test]
    fn follows_imports_and_trusts_only_what_is_proven() {
        let r = ask(json!({}));
        assert_eq!(classes(&r), ["required:reached", "unaffected:proven", "required:not-proven"]);
        assert_eq!(r["tests"][0]["chain"], json!([0, 3, 4]));
        assert_eq!(classes(&ask(json!({ "certain": false }))), ["required:reached", "required:impact-uncertain", "required:impact-uncertain"]);
    }

    #[test]
    fn a_proof_never_beats_a_link_to_the_change() {
        assert_eq!(classes(&ask(json!({ "proven": [0, 1, 2], "hidden": [[4, 1, 0]], "relations": ["generator"] }))), ["required:reached", "required:relation-not-in-key", "unaffected:proven"]);
        assert_eq!(classes(&ask(json!({ "proven": [0, 1, 2], "support": [3] }))), ["required:runner-reached"; 3]);
    }

    #[test]
    fn refuses_a_graph_that_does_not_fit() {
        for bad in [json!({ "edges": [[0, 9]] }), json!({ "proven": [9] }), json!({ "hidden": [[0, 1, 0]] }), json!({ "tests": [{ "node": 0 }, { "node": 0 }] })] {
            assert_eq!(ask(bad)["error"]["code"], "graph");
        }
    }

    #[test]
    fn the_signed_form_sorts_keys_and_keeps_scalars() {
        assert_eq!(signed_form("{\"b\":[1.50,{\"z\":null,\"a\":\"x\\\"}\"}],\"integrity\":\"q\",\"a\":{\"integrity\":1} }\n"), "{\"a\":{\"integrity\":1},\"b\":[1.50,{\"a\":\"x\\\"}\",\"z\":null}]}");
        assert_eq!(signed_form("{\"x\":[],\"y\":{}}"), "{\"x\":[],\"y\":{}}");
    }

    #[test]
    fn a_pass_of_another_worktree_counts_when_the_own_store_has_none() {
        let base = std::env::temp_dir().join(format!("ukit-select-{}", std::process::id()));
        let secret = "ab".repeat(32);
        let put = |tree: &str, project: &str, at: &str| {
            let dir = base.join(tree).join(STORE);
            fs::create_dir_all(&dir).unwrap();
            let body = json!({ "createdAt": at, "key": "k1", "receipt": { "exitCode": 0, "projectId": project, "resultCount": 2, "runId": tree }, "result": "pass", "schema": 7 });
            let sign = format!("{SIGNATURE}{}", hmac_sha256(secret.as_bytes(), signed_form(&body.to_string()).as_bytes()));
            let mut signed = body;
            signed["integrity"] = json!(sign);
            fs::write(dir.join("k1.json"), signed.to_string()).unwrap();
        };
        fs::create_dir_all(base.join("own")).unwrap();
        fs::write(base.join("key"), &secret).unwrap();
        put("foreign", "q", "1970-01-01T00:00:01.000Z");
        put("sibling", "p", "1970-01-01T00:00:01.000Z");
        let root = |t: &str| base.join(t).to_string_lossy().into_owned();
        let of = |others: Vec<String>| {
            let store: Store = serde_json::from_value(json!({ "root": root("own"), "others": others, "keyFile": root("key"), "schema": 7, "projectId": "p", "now": 2000.0, "maxAgeMs": 5000.0 })).unwrap();
            Evidence::new(Some(&store)).of("k1").map(|v| (v["runId"].clone(), v["store"].clone()))
        };
        assert_eq!(of(vec![]), Err("absent"));
        assert_eq!(of(vec![root("foreign")]), Err("absent")); // of another project
        assert_eq!(of(vec![root("foreign"), root("sibling")]), Ok((json!("sibling"), json!(2))));
        put("own", "p", "1970-01-01T00:00:01.000Z");
        assert_eq!(of(vec![root("sibling")]), Ok((json!("own"), json!(0))));
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn hmac_and_dates_match_known_values() {
        assert_eq!(hmac_sha256(b"Jefe", b"what do ya want for nothing?"), "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
        assert_eq!(instant("1970-01-01T00:00:00.000Z"), Some(0.0));
        assert_eq!(instant("2024-02-29T12:00:00.500Z"), Some(1_709_208_000_500.0));
        assert_eq!(instant("yesterday"), None);
    }
}
