//! `mentions`: how often each of the given words occurs as a whole token in
//! each of the given files. Same answer as counting with the JS `tokenCounts`
//! (template_project/.claude/ukit/index/edit-graph.mjs): the text is lower
//! cased, a token is `[a-z0-9_$][a-z0-9_$-]*`. The JS version is the fallback
//! and the reference of the parity tests. A file that cannot be read under the
//! containment and size rules of `grep` carries a reason and no counts.

use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::grep::read_contained;
use crate::protocol::{error, PROTOCOL_VERSION};

pub const MAX_FILES: usize = 50_000;
pub const MAX_WORDS: usize = 200_000;
pub const MAX_BYTES_CEILING: u64 = 16 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MentionsRequest {
    pub root: String,
    pub files: Vec<String>,
    pub words: Vec<String>,
    #[serde(default = "default_max_bytes")]
    pub max_bytes: u64,
    #[serde(default)]
    pub threads: Option<usize>,
}

fn default_max_bytes() -> u64 {
    512 * 1024
}

/// Count known words per token, in order of the word list: `[[word, count]]`.
fn count_words(text: &str, words: &HashMap<&[u8], usize>) -> Vec<(usize, u32)> {
    let mut counts: HashMap<usize, u32> = HashMap::new();
    let mut token: Vec<u8> = Vec::new();
    let mut end = |token: &mut Vec<u8>| {
        if let Some(word) = words.get(token.as_slice()) {
            *counts.entry(*word).or_insert(0) += 1;
        }
        token.clear();
    };
    for c in text.chars() {
        // Two characters outside ASCII have an ASCII letter in their JS lower
        // case; the dot that U+0130 leaves behind ends the token.
        let (byte, ends) = match c {
            'a'..='z' | '0'..='9' | '_' | '$' => (c as u8, false),
            'A'..='Z' => (c.to_ascii_lowercase() as u8, false),
            '-' if !token.is_empty() => (b'-', false),
            '\u{212A}' => (b'k', false),
            '\u{0130}' => (b'i', true),
            _ => {
                end(&mut token);
                continue;
            }
        };
        token.push(byte);
        if ends {
            end(&mut token);
        }
    }
    end(&mut token);
    let mut out: Vec<(usize, u32)> = counts.into_iter().collect();
    out.sort_unstable();
    out
}

pub fn mentions(req: &MentionsRequest) -> Value {
    if req.files.len() > MAX_FILES || req.words.len() > MAX_WORDS {
        return error("bad-request", format!("too many files or words: {} files, {} words", req.files.len(), req.words.len()));
    }
    let root = Path::new(&req.root);
    let Ok(root_real) = fs::canonicalize(root) else {
        return error("root-unavailable", format!("cannot resolve root: {}", req.root));
    };
    let words: HashMap<&[u8], usize> = req.words.iter().enumerate().map(|(i, w)| (w.as_bytes(), i)).collect();
    let max_bytes = req.max_bytes.min(MAX_BYTES_CEILING);
    let threads = req
        .threads
        .unwrap_or_else(|| std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(8))
        .clamp(1, 16)
        .min(req.files.len().max(1));
    let next = AtomicUsize::new(0);
    let out: Mutex<Vec<Value>> = Mutex::new(vec![Value::Null; req.files.len()]);
    std::thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some(rel) = req.files.get(i) else { break };
                let r = match read_contained(root, &root_real, rel, max_bytes) {
                    Ok(text) => json!({ "path": rel, "counts": count_words(&text, &words) }),
                    Err(reason) => json!({ "path": rel, "reason": reason }),
                };
                out.lock().unwrap()[i] = r;
            });
        }
    });
    json!({ "ok": true, "protocol": PROTOCOL_VERSION, "files": out.into_inner().unwrap() })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn counts(text: &str, words: &[&str]) -> Vec<(usize, u32)> {
        count_words(text, &words.iter().enumerate().map(|(i, w)| (w.as_bytes(), i)).collect())
    }

    #[test]
    fn whole_tokens_in_any_case() {
        assert_eq!(counts("Pay-Flow payflow PAY-FLOW pay-flow-x --pay-flow", &["pay-flow", "payflow"]), vec![(0, 3), (1, 1)]);
        assert_eq!(counts("a.pay/pay\\pay;xpay pay$ pay-", &["pay"]), vec![(0, 3)]);
        assert_eq!(counts("", &["pay"]), vec![]);
    }

    #[test]
    fn letters_that_lower_case_to_ascii() {
        assert_eq!(counts("to\u{212A}en to\u{0130}en", &["token", "toi", "en"]), vec![(0, 1), (1, 1), (2, 1)]);
        assert_eq!(counts("token\u{e9} \u{e9}token", &["token"]), vec![(0, 2)]);
    }
}
