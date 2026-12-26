//! Turn an agent's stream-json output into a short live summary (`Activity`).
//!
//! Lines that are not agent events (plain text, stderr noise, another agent's
//! format) change nothing.

use serde_json::Value;
use mito_proto::{Activity, Job, JobSummary, SUMMARY_MAX_CHARS};

const NOW_MAX: usize = 120;

/// Looks like an agent's JSON event. `type` is not always the first key: newer
/// Claude versions put it later.
fn is_event(line: &str) -> bool {
    line.starts_with('{') && line.contains("\"type\":\"")
}

/// Apply one stdout line to `a`. Returns true when something visible changed.
pub fn apply(a: &mut Activity, line: &str, now_ms: i64) -> bool {
    let line = line.trim();
    if !is_event(line) {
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

/// Pick the agent's session id and its closing summary out of one stdout line.
/// Understands claude's stream-json (`system`/`init` and `result`) and codex's
/// JSON events (`thread.started`, `item.completed`, `turn.completed`).
/// Returns true when the job's `agent_session` or `summary` changed.
pub fn capture(job: &mut Job, line: &str) -> bool {
    let line = line.trim();
    if !is_event(line) {
        return false;
    }
    let Ok(v) = serde_json::from_str::<Value>(line) else { return false };
    let before = (job.agent_session.clone(), job.summary.clone());
    match v["type"].as_str() {
        Some("system") if v["subtype"] == "init" => {
            if let Some(id) = v["session_id"].as_str().filter(|s| !s.is_empty()) {
                job.agent_session = Some(id.to_string());
            }
        }
        Some("result") => {
            if let Some(id) = v["session_id"].as_str().filter(|s| !s.is_empty()) {
                job.agent_session = Some(id.to_string());
            }
            if let Some(text) = v["result"].as_str() {
                let sum = job.summary.get_or_insert_with(JobSummary::default);
                sum.text = clip_chars(text.trim(), SUMMARY_MAX_CHARS);
                sum.turns = v["num_turns"].as_u64().map(|n| n as u32).or(sum.turns);
                sum.cost_usd = v["total_cost_usd"].as_f64().or(sum.cost_usd);
            }
        }
        Some("thread.started") => {
            if let Some(id) = v["thread_id"].as_str().filter(|s| !s.is_empty()) {
                job.agent_session = Some(id.to_string());
            }
        }
        Some("item.completed") if v["item"]["type"] == "agent_message" => {
            if let Some(text) = v["item"]["text"].as_str() {
                job.summary.get_or_insert_with(JobSummary::default).text = clip_chars(text.trim(), SUMMARY_MAX_CHARS);
            }
        }
        Some("turn.completed") => {
            if let Some(sum) = job.summary.as_mut() {
                sum.turns = Some(sum.turns.unwrap_or(0) + 1);
            }
        }
        _ => {}
    }
    fill_diff(job);
    before != (job.agent_session.clone(), job.summary.clone())
}

/// Copy the size of the job's changes into its summary, once both exist.
pub fn fill_diff(job: &mut Job) {
    let (Some(sum), Some(ch)) = (job.summary.as_mut(), job.changes.as_ref()) else { return };
    sum.files_changed = Some(ch.files);
    sum.added = Some(u32::try_from(ch.insertions).unwrap_or(u32::MAX));
    sum.removed = Some(u32::try_from(ch.deletions).unwrap_or(u32::MAX));
}

fn clip_chars(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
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

    fn blank_job() -> Job {
        let spec = mito_proto::JobSpec::shell("x");
        Job {
            id: "j".into(),
            spec,
            state: mito_proto::JobState::Running,
            device_id: None,
            attempt: 1,
            created_ms: 0,
            started_ms: None,
            finished_ms: None,
            exit_code: None,
            error: None,
            peak_mem_mb: None,
            pending_reason: None,
            changes: None,
            mem_now_mb: None,
            activity: None,
            agent_session: None,
            summary: None,
            restarts: 0,
        }
    }

    #[test]
    fn fixture_yields_session_and_summary() {
        let mut job = blank_job();
        for line in FIXTURE.lines() {
            capture(&mut job, line);
        }
        assert_eq!(job.agent_session.as_deref(), Some("5f0c2a9e-1b7d-4c3e-9a51-2d8f6b0e7c14"));
        let s = job.summary.unwrap();
        assert_eq!(s.text, "Created HELLO.md and updated README.");
        assert_eq!(s.turns, Some(6));
        assert!(s.cost_usd.is_some());
        assert_eq!(s.files_changed, None);
    }

    #[test]
    fn diff_numbers_come_from_the_changes_record() {
        let mut job = blank_job();
        for line in FIXTURE.lines() {
            capture(&mut job, line);
        }
        job.changes = Some(mito_proto::ChangeSummary { files: 2, insertions: 7, deletions: 3, too_large: false });
        fill_diff(&mut job);
        let s = job.summary.unwrap();
        assert_eq!((s.files_changed, s.added, s.removed), (Some(2), Some(7), Some(3)));
    }

    #[test]
    fn long_results_are_cut_and_codex_events_are_read() {
        let mut job = blank_job();
        let long = "é".repeat(5000);
        assert!(capture(&mut job, &format!("{{\"type\":\"result\",\"result\":\"{long}\"}}")));
        assert_eq!(job.summary.as_ref().unwrap().text.chars().count(), SUMMARY_MAX_CHARS);

        let mut job = blank_job();
        assert!(capture(&mut job, r#"{"type":"thread.started","thread_id":"t-1"}"#));
        assert!(capture(&mut job, r#"{"type":"item.completed","item":{"type":"agent_message","text":"All done"}}"#));
        assert_eq!(job.agent_session.as_deref(), Some("t-1"));
        assert_eq!(job.summary.unwrap().text, "All done");
        assert!(!capture(&mut blank_job(), "plain text"));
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
