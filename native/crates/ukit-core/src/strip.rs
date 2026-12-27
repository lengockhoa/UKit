//! `strip`: read an explicit list of files under a root and return each with
//! its comments removed, string/template/regex literals preserved. This is the
//! exact port of the JS `stripCommentsStringAware` state machine used by the
//! import extractor (src/index/buildIndex.js) — the JS function stays as the
//! fallback and the reference the parity tests compare against. Files are read
//! with the same containment/size rules as `grep` (lossy UTF-8 like Node).

use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::grep::read_contained;
use crate::protocol::{error, PROTOCOL_VERSION};

pub const MAX_FILES: usize = 50_000;
pub const MAX_BYTES_CEILING: u64 = 16 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StripRequest {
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

/// ECMAScript WhiteSpace + LineTerminator (what JS `trimEnd`/`\s` use).
fn is_js_space(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n' | '\u{0B}' | '\u{0C}' | '\r' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200A}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202F}'
                | '\u{205F}'
                | '\u{3000}'
                | '\u{FEFF}'
    )
}

fn is_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

const KEYWORDS: &[&str] = &[
    "return", "throw", "case", "delete", "typeof", "void", "new", "in", "of", "yield", "await",
];

/// JS `isRegexLiteralStart(prefix)`: empty, ends with an operator/opener, or
/// ends with a keyword that has no word character before it.
fn is_regex_literal_start(prefix: &str) -> bool {
    let trimmed = prefix.trim_end_matches(is_js_space);
    let Some(last) = trimmed.chars().next_back() else {
        return true;
    };
    if "=(:,!&|?{};[\n".contains(last) {
        return true;
    }
    KEYWORDS.iter().any(|k| {
        trimmed
            .strip_suffix(k)
            .is_some_and(|before| before.chars().next_back().map_or(true, |c| !is_word(c)))
    })
}

#[derive(PartialEq, Clone, Copy)]
enum State {
    Normal,
    LineComment,
    BlockComment,
    Single,
    Double,
    Template,
    Regex,
}

pub fn strip_comments(content: &str) -> String {
    let chars: Vec<char> = content.chars().collect();
    let mut result = String::with_capacity(content.len());
    let mut state = State::Normal;
    let mut escaped = false;
    let mut template_depth: usize = 0;
    let mut regex_class = false;
    let mut i = 0;
    while i < chars.len() {
        let ch = chars[i];
        let next = chars.get(i + 1).copied();
        match state {
            State::LineComment => {
                if ch == '\n' {
                    result.push(ch);
                    state = State::Normal;
                }
                i += 1;
                continue;
            }
            State::BlockComment => {
                if ch == '*' && next == Some('/') {
                    i += 1;
                    state = State::Normal;
                }
                i += 1;
                continue;
            }
            _ => {}
        }
        result.push(ch);
        if matches!(
            state,
            State::Single | State::Double | State::Template | State::Regex
        ) {
            if escaped {
                escaped = ch == '\r' && next == Some('\n');
            } else if ch == '\\' {
                escaped = true;
            } else {
                // Only a template goes on over a line end; anything else was an apostrophe in JSX text.
                if ch == '\n' && state != State::Template {
                    state = State::Normal;
                }
                if state == State::Single && ch == '\'' {
                    state = State::Normal;
                }
                if state == State::Double && ch == '"' {
                    state = State::Normal;
                }
                if state == State::Template {
                    if ch == '`' && template_depth == 0 {
                        state = State::Normal;
                    } else if ch == '{' && i > 0 && chars[i - 1] == '$' {
                        template_depth += 1;
                    } else if ch == '}' && template_depth > 0 {
                        template_depth -= 1;
                    }
                }
                if state == State::Regex {
                    if ch == '[' {
                        regex_class = true;
                    } else if ch == ']' {
                        regex_class = false;
                    } else if ch == '/' && !regex_class {
                        state = State::Normal;
                    }
                }
            }
            i += 1;
            continue;
        }
        if ch == '/' && next == Some('/') {
            // an address in JSX text
            if chars[..i].ends_with(&['h', 't', 't', 'p', ':'])
                || chars[..i].ends_with(&['h', 't', 't', 'p', 's', ':'])
            {
                result.push('/');
                i += 2;
                continue;
            }
            result.pop();
            state = State::LineComment;
            i += 2;
            continue;
        }
        if ch == '/' && next == Some('*') {
            result.pop();
            state = State::BlockComment;
            i += 2;
            continue;
        }
        match ch {
            '\'' => state = State::Single,
            '"' => state = State::Double,
            '`' => state = State::Template,
            '/' => {
                let before = &result[..result.len() - 1];
                if is_regex_literal_start(before) {
                    state = State::Regex;
                    regex_class = false;
                }
            }
            _ => {}
        }
        i += 1;
    }
    result
}

fn strip_one(root: &Path, root_real: &Path, rel: &str, max_bytes: u64) -> Value {
    match read_contained(root, root_real, rel, max_bytes) {
        Ok(text) => json!({ "path": rel, "stripped": strip_comments(&text) }),
        Err(reason) => json!({ "path": rel, "reason": reason }),
    }
}

pub fn strip(req: &StripRequest) -> Value {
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
                let r = strip_one(root, &root_real, &req.files[i], max_bytes);
                out.lock().unwrap()[i] = r;
            });
        }
    });
    json!({ "ok": true, "protocol": PROTOCOL_VERSION, "files": out.into_inner().unwrap() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_comments_but_keeps_literals() {
        assert_eq!(strip_comments("a // x\nb /* y */ c"), "a \nb  c");
        // a lone star or slash does not end a block comment
        assert_eq!(strip_comments("a /* x * y / z */ b"), "a  b");
        assert_eq!(
            strip_comments("'// no' \"/* no */\" `// no ${x /* c */}`"),
            "'// no' \"/* no */\" `// no ${x /* c */}`"
        );
        assert_eq!(
            strip_comments("x = /\\/\\/[/]/g; // c\n"),
            "x = /\\/\\/[/]/g; \n"
        );
        assert_eq!(strip_comments("a / b // c"), "a / b ");
    }

    #[test]
    fn jsx_text_is_no_open_string() {
        assert_eq!(strip_comments("<p>Don't</p>\nb // c"), "<p>Don't</p>\nb ");
        assert_eq!(
            strip_comments("<a>http://x.y</a> /* c */\n<b>https://z</b>"),
            "<a>http://x.y</a> \n<b>https://z</b>"
        );
        assert_eq!(strip_comments("'a\\\r\n// b' // c"), "'a\\\r\n// b' ");
    }

    #[test]
    fn regex_start_rules() {
        assert!(is_regex_literal_start(""));
        assert!(is_regex_literal_start("  return "));
        assert!(!is_regex_literal_start("xreturn "));
        assert!(!is_regex_literal_start("a "));
        assert!(is_regex_literal_start("a,\u{FEFF}"));
    }
}
