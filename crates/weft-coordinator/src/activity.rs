//! Turn an agent's stream-json output into a short live summary (`Activity`).
//!
//! Lines that are not agent events (plain text, stderr noise, another agent's
//! format) change nothing.

use serde_json::Value;
use weft_proto::Activity;

const NOW_MAX: usize = 120;

/// Apply one stdout line to `a`. Returns true when something visible changed.
pub fn apply(a: &mut Activity, line: &str, now_ms: i64) -> bool {
    let line = line.trim();
    if !line.starts_with("{\"type\":\"") {
        return false;
    }
    let Ok(v) = serde_json::from_str::<Value>(line) else { return false };
    let before = a.clone();
    match v["type"].as_str() {
        Some("system") if v["subtype"] == "init" => {
            a.now = "Starting".into();
            a.tool = None;
        }
        Some("assistant") => {
            a.turns += 1;
            a.tokens += v["message"]["usage"]["output_tokens"].as_u64().unwrap_or(0);
            // The last block says what it is doing now.
            if let Some(block) = v["message"]["content"].as_array().and_then(|b| b.iter().rfind(|b| b["type"] == "tool_use" || b["type"] == "text")) {
                if block["type"] == "tool_use" {
                    let tool = block["name"].as_str().unwrap_or("tool");
                    a.now = describe(tool, &block["input"]);
                    a.tool = Some(tool.to_string());
                } else if let Some(t) = block["text"].as_str().map(first_line).filter(|t| !t.is_empty()) {
                    a.now = clip(&t, NOW_MAX);
                    a.tool = None;
                }
            }
        }
        Some("result") => {
            a.done = true;
            a.tool = None;
            a.now = if v["is_error"] == true { "Failed".into() } else { "Done".into() };
            if let Some(n) = v["num_turns"].as_u64() {
                a.turns = n as u32;
            }
            if let Some(c) = v["total_cost_usd"].as_f64() {
                a.cost_usd = Some(c);
            }
            let u = &v["usage"];
            let total: u64 = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"].iter().map(|k| u[*k].as_u64().unwrap_or(0)).sum();
            if total > 0 {
                a.tokens = total;
            }
        }
        _ => return false,
    }
    let changed = *a != Activity { at_ms: a.at_ms, ..before };
    if changed {
        a.at_ms = now_ms;
    }
    changed
}

/// What a tool call means, in plain words.
pub fn describe(tool: &str, input: &Value) -> String {
    let s = |k: &str| input[k].as_str().unwrap_or("");
    let base = |p: &str| p.rsplit(['/', '\\']).next().unwrap_or(p).to_string();
    let out = match tool {
        "Edit" | "MultiEdit" | "Write" | "NotebookEdit" if !s("file_path").is_empty() => {
            format!("{} {}", if tool == "Write" { "Writing" } else { "Editing" }, base(s("file_path")))
        }
        "Read" if !s("file_path").is_empty() => format!("Reading {}", base(s("file_path"))),
        "Bash" if !s("command").is_empty() => format!("$ {}", first_line(s("command"))),
        "Grep" | "Glob" if !s("pattern").is_empty() => format!("Searching for {}", s("pattern")),
        _ => format!("Using {tool}"),
    };
    clip(&out, NOW_MAX)
}

fn first_line(s: &str) -> String {
    s.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("").to_string()
}

fn clip(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let mut t: String = s.chars().take(max - 1).collect();
    t.push('…');
    t
}

/// A recorded claude stream, for tests.
#[cfg(test)]
pub const FIXTURE: &str = include_str!("../../../shared/fixtures/claude-stream.jsonl");

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn fixture_ends_done_with_cost() {
        let mut a = Activity::default();
        for line in FIXTURE.lines() {
            apply(&mut a, line, 7);
        }
        assert!(a.done);
        assert!(a.turns >= 1);
        assert!(a.cost_usd.is_some());
        assert!(a.tokens > 0);
        assert_eq!(a.at_ms, 7);
    }

    #[test]
    fn edits_and_commands_read_plainly() {
        assert_eq!(describe("Edit", &json!({"file_path":"/w/README.md"})), "Editing README.md");
        assert_eq!(describe("Bash", &json!({"command":"npm test"})), "$ npm test");
        assert_eq!(describe("Read", &json!({"file_path":"C:\\w\\lib.rs"})), "Reading lib.rs");
        assert_eq!(describe("Grep", &json!({"pattern":"foo"})), "Searching for foo");
        assert_eq!(describe("Task", &json!({})), "Using Task");
    }

    #[test]
    fn garbage_changes_nothing() {
        let mut a = Activity::default();
        assert!(!apply(&mut a, "not json", 1));
        assert!(!apply(&mut a, "{\"type\":\"nope\"}", 1));
        assert!(!apply(&mut a, "{\"type\":\"assistant\", broken", 1));
        assert_eq!(a, Activity::default());
    }
}
