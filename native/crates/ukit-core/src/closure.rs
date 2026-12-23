//! `closure`: every file a group of files depends on, directly or through other
//! files. A pass is stored under the content of exactly these files, so a file
//! missing here would let an old pass stand for new code. The caller reads the
//! imports of each file; only this program follows them. The other way round
//! (`back`) it is every file that depends on one of the group.

use serde::Deserialize;
use serde_json::{json, Value};

use crate::protocol::{error, PROTOCOL_VERSION};

#[derive(Deserialize)]
pub struct ClosureRequest {
    /// Per file (its place in the list is its number) the files it uses directly.
    pub uses: Vec<Vec<usize>>,
    /// Groups of files to start from.
    pub starts: Vec<Vec<usize>>,
    #[serde(default)]
    pub back: bool,
}

/// For each group its own files, then everything they use (`back`: everything
/// that uses them), each once. `from`: the start that led to each of these.
pub fn closure(req: &ClosureRequest) -> Value {
    let n = req.uses.len();
    if let Some(bad) = req.uses.iter().chain(&req.starts).flatten().find(|i| **i >= n) {
        return error("graph", format!("file {bad} is not one of the {n} files"));
    }
    let mut users = vec![Vec::new(); if req.back { n } else { 0 }];
    for (user, used) in req.uses.iter().enumerate().filter(|_| req.back) {
        for &f in used {
            users[f].push(user);
        }
    }
    let next = if req.back { &users } else { &req.uses };
    let mut seen_in = vec![0; n]; // the last group (from 1) that holds the file
    let (mut files, mut from) = (Vec::with_capacity(req.starts.len()), Vec::new());
    for (group, starts) in (1..).zip(&req.starts) {
        let (mut list, mut led): (Vec<usize>, Vec<usize>) = (Vec::new(), Vec::new());
        for &f in starts {
            if seen_in[f] != group {
                seen_in[f] = group;
                list.push(f);
                led.push(f);
            }
        }
        let mut i = 0;
        while i < list.len() {
            for &f in &next[list[i]] {
                if seen_in[f] != group {
                    seen_in[f] = group;
                    list.push(f);
                    led.push(led[i]);
                }
            }
            i += 1;
        }
        files.push(list);
        if req.back {
            from.push(led);
        }
    }
    json!({ "ok": true, "protocol": PROTOCOL_VERSION, "files": files, "from": from })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(uses: Value, starts: Value) -> Value {
        closure(&serde_json::from_value(json!({ "uses": uses, "starts": starts })).unwrap())
    }

    #[test]
    fn follows_every_use_once_and_through_cycles() {
        let r = ask(json!([[1, 2], [3], [3], [1], []]), json!([[0], [3], [4], [4, 2], []]));
        assert_eq!(r["files"], json!([[0, 1, 2, 3], [3, 1], [4], [4, 2, 3, 1], []]));
    }

    #[test]
    fn finds_what_depends_on_a_file_and_through_which_start() {
        let r = closure(&serde_json::from_value(json!({ "uses": [[1], [2], [], [2, 4], []], "starts": [[2], [1, 4]], "back": true })).unwrap());
        assert_eq!((&r["files"], &r["from"]), (&json!([[2, 1, 3, 0], [1, 4, 0, 3]]), &json!([[2, 2, 2, 2], [1, 4, 1, 4]])));
    }

    #[test]
    fn refuses_a_number_that_is_no_file() {
        assert_eq!(ask(json!([[1]]), json!([[0]]))["error"]["code"], "graph");
        assert_eq!(ask(json!([[]]), json!([[1]]))["error"]["code"], "graph");
    }
}
