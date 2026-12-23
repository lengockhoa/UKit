//! The kept import graph: who imports a file, answered from the few parts of
//! the index that hold it instead of from the whole edge list.
//!
//! The caller keeps it (`uve-graph-store.mjs`) in 256 shard files, named after
//! the sha256 of their content, and sends that table with the request, so two
//! sessions with different trees never see each other's version. A shard that
//! is missing, torn or not what its name says is an error, never an empty
//! answer: the caller then sends the whole list.
//!
//! An import is stored under the path it asks for, before any extension is
//! tried. A file that comes or goes therefore touches no row of its importers;
//! which file a stored path means is decided here, by the files known now.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::impact::{sha_hex, EXTS};
use crate::schedule::text_order;

pub const SHARDS: usize = 256;

#[derive(Deserialize)]
pub struct KeptRef {
    pub dir: String,
    pub shards: Vec<String>,
    /// Files with an import only known at run time.
    #[serde(default)]
    pub dynamic: Vec<String>,
    /// Tests that start another process.
    #[serde(default)]
    pub spawn: Vec<String>,
    /// Paths the file system answers in another way than the rule (a link, another letter case, a file outside the index).
    #[serde(default)]
    pub overrides: Vec<(String, Option<String>)>,
}

/// `f:<file>` holds what a file asks for, the other keys who asks for a path.
#[derive(Deserialize, Default)]
struct Row {
    /// Files that ask for this path.
    #[serde(default)]
    o: Vec<String>,
    /// Is a file of the index.
    #[serde(default)]
    k: u8,
    /// Has imports.
    #[serde(default)]
    i: u8,
    /// Paths it asks for.
    #[serde(default)]
    b: Vec<String>,
    #[serde(default)]
    j: Vec<String>,
    /// Is a source file of the tests map, with these tests.
    #[serde(default)]
    m: u8,
    #[serde(default)]
    t: Vec<String>,
}

pub struct Kept<'a> {
    at: &'a KeptRef,
    open: HashMap<usize, HashMap<String, Row>>,
    fixed: HashMap<&'a str, Option<&'a str>>,
    by_hit: HashMap<&'a str, Vec<&'a str>>,
}

fn stem(path: &str) -> &str {
    EXTS.iter().find_map(|e| path.strip_suffix(e)).unwrap_or(path)
}
/// A path, the files it can mean and the paths that can mean it lie in one shard, or two.
fn shard_of(path: &str) -> usize {
    let s = stem(path);
    usize::from(Sha256::digest(s.strip_suffix("/index").unwrap_or(s).as_bytes())[0])
}
/// Every path an import can ask for to get this file.
fn asked_as(file: &str) -> Vec<&str> {
    let mut out = vec![file];
    let s = stem(file);
    if s != file {
        out.push(s);
        out.extend(s.strip_suffix("/index"));
    }
    out
}
fn meanings(path: &str) -> impl Iterator<Item = String> + '_ {
    std::iter::once(path.to_string()).chain(EXTS.iter().map(move |e| format!("{path}{e}"))).chain(EXTS.iter().map(move |e| format!("{path}/index{e}")))
}

impl<'a> Kept<'a> {
    pub fn new(at: &'a KeptRef) -> Result<Kept<'a>, String> {
        if at.shards.len() != SHARDS {
            return Err(format!("the kept graph has {} shards, not {SHARDS}", at.shards.len()));
        }
        let mut by_hit: HashMap<&str, Vec<&str>> = HashMap::new();
        for (path, hit) in &at.overrides {
            if let Some(h) = hit {
                by_hit.entry(h).or_default().push(path);
            }
        }
        Ok(Kept { at, open: HashMap::new(), fixed: at.overrides.iter().map(|(p, h)| (p.as_str(), h.as_deref())).collect(), by_hit })
    }
    /// Shards read so far.
    pub fn read(&self) -> usize {
        self.open.len()
    }
    fn row(&mut self, kind: &str, path: &str) -> Result<Option<&Row>, String> {
        let n = shard_of(path);
        if !self.open.contains_key(&n) {
            let name = &self.at.shards[n];
            let rows = if name.is_empty() {
                HashMap::new() // nothing lies in this part
            } else {
                if name.len() != 64 || !name.bytes().all(|c| c.is_ascii_hexdigit()) {
                    return Err(format!("shard {n} of the kept graph has no valid name"));
                }
                let bytes = fs::read(Path::new(&self.at.dir).join(format!("{name}.json"))).map_err(|e| format!("shard {n} of the kept graph: {e}"))?;
                if sha_hex(&bytes) != *name {
                    return Err(format!("shard {n} of the kept graph is damaged"));
                }
                serde_json::from_slice(&bytes).map_err(|e| format!("shard {n} of the kept graph: {e}"))?
            };
            self.open.insert(n, rows);
        }
        Ok(self.open[&n].get(&format!("{kind}:{path}")))
    }
    fn owners(&mut self, kind: &str, path: &str, out: &mut Vec<String>) -> Result<(), String> {
        if let Some(r) = self.row(kind, path)? {
            out.extend(r.o.iter().cloned());
        }
        Ok(())
    }

    /// Importers of `file` as `impact` counts them: the first of `known` that a path can mean.
    pub fn importers_among(&mut self, file: &str, known: &HashSet<String>) -> Result<Vec<String>, String> {
        let mut out = Vec::new();
        for path in asked_as(file) {
            if meanings(path).find(|c| known.contains(c)).as_deref() == Some(file) {
                self.owners("b", path, &mut out)?;
                self.owners("i", path, &mut out)?;
            }
        }
        self.owners("n", file, &mut out)?;
        Ok(out)
    }
    /// The file has imports, or tests are named after it.
    pub fn is_node(&mut self, file: &str) -> Result<bool, String> {
        Ok(self.row("f", file)?.is_some_and(|r| r.i == 1 || r.m == 1))
    }
    pub fn tests_of(&mut self, file: &str) -> Result<Vec<String>, String> {
        Ok(self.row("f", file)?.map(|r| r.t.clone()).unwrap_or_default())
    }

    /// The file a stored path means for the planner.
    fn meaning(&mut self, path: &str) -> Result<Option<String>, String> {
        if let Some(hit) = self.fixed.get(path) {
            return Ok(hit.map(str::to_string));
        }
        for c in meanings(path) {
            if self.row("f", &c)?.is_some_and(|r| r.k == 1) {
                return Ok(Some(c));
            }
        }
        Ok(None)
    }
    pub fn importers(&mut self, file: &str) -> Result<Vec<String>, String> {
        let mut out = Vec::new();
        let mut paths = asked_as(file);
        for p in self.by_hit.get(file).cloned().unwrap_or_default() {
            if !paths.contains(&p) {
                paths.push(p);
            }
        }
        for path in paths {
            if self.meaning(path)?.as_deref() == Some(file) {
                self.owners("b", path, &mut out)?;
                self.owners("j", path, &mut out)?;
            }
        }
        out.sort_by(|a, b| text_order(a, b));
        out.dedup();
        Ok(out)
    }
    pub fn imports(&mut self, file: &str) -> Result<Vec<String>, String> {
        let paths: Vec<String> = self.row("f", file)?.map(|r| r.b.iter().chain(&r.j).cloned().collect()).unwrap_or_default();
        let mut out = Vec::new();
        for p in paths {
            out.extend(self.meaning(&p)?);
        }
        Ok(out)
    }
}
