//! Read an agent's stream-json output: the final answer for scripts and MCP
//! callers, and a readable one-line-per-step form for terminals.

use serde_json::Value;

/// The agent's final answer, from its closing `result` event.
#[derive(Debug, PartialEq)]
pub struct AgentResult {
    pub text: String,
    pub is_error: bool,
    pub turns: u32,
    pub cost_usd: Option<f64>,
    /// What it tried and was not allowed to do, one line each.
    pub denied: Vec<String>,
}

fn event(line: &str) -> Option<Value> {
    let line = line.trim();
    // `type` is not always the first key: newer Claude versions put it later.
    if !line.starts_with('{') || !line.contains("\"type\":\"") {
        return None;
    }
    serde_json::from_str::<Value>(line).ok().filter(|v| v["type"].is_string())
}

/// The last `result` event in `log`, if the agent printed any.
pub fn final_result(log: &str) -> Option<AgentResult> {
    let v = log.lines().rev().filter_map(event).find(|v| v["type"] == "result")?;
    Some(AgentResult {
        text: v["result"].as_str().unwrap_or("").to_string(),
        is_error: v["is_error"] == true || v["subtype"].as_str().is_some_and(|s| s != "success"),
        turns: v["num_turns"].as_u64().unwrap_or(0) as u32,
        cost_usd: v["total_cost_usd"].as_f64(),
        denied: denied(&v["permission_denials"]),
    })
}

fn denied(v: &Value) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for d in v.as_array().into_iter().flatten() {
        let tool = d["tool_name"].as_str().unwrap_or("a tool");
        // Whole, not shortened as elsewhere: someone decides on this.
        let input = &d["tool_input"];
        let what = ["command", "file_path", "url", "path"].iter().find_map(|k| input[*k].as_str()).map(str::to_string).unwrap_or_else(|| input.to_string());
        let line = clip(&format!("{tool}: {what}"), 2000);
        if !out.contains(&line) {
            out.push(line);
        }
    }
    out
}

/// One output line as readable text. Events the user does not need (the init
/// banner) give `None`; lines that are not events are shown as they are.
pub fn pretty_line(line: &str) -> Option<String> {
    let Some(v) = event(line) else {
        return Some(line.trim_end().to_string());
    };
    match v["type"].as_str() {
        Some("assistant") => {
            let parts: Vec<String> = v["message"]["content"]
                .as_array()?
                .iter()
                .filter_map(|b| match b["type"].as_str() {
                    Some("text") => Some(format!("● {}", b["text"].as_str()?.trim())),
                    Some("tool_use") => Some(format!("● {}({})", b["name"].as_str().unwrap_or("tool"), brief_input(&b["input"]))),
                    _ => None,
                })
                .collect();
            (!parts.is_empty()).then(|| parts.join("\n"))
        }
        Some("user") => {
            let parts: Vec<String> = v["message"]["content"]
                .as_array()?
                .iter()
                .filter(|b| b["type"] == "tool_result")
                .map(|b| {
                    let text = match &b["content"] {
                        Value::String(s) => s.clone(),
                        Value::Array(a) => a.iter().filter_map(|p| p["text"].as_str()).collect::<Vec<_>>().join("\n"),
                        _ => String::new(),
                    };
                    let first = text.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("(no output)");
                    let more = text.lines().filter(|l| !l.trim().is_empty()).count().saturating_sub(1);
                    let err = if b["is_error"] == true { "error: " } else { "" };
                    let more = if more > 0 { format!(" (+{more} more lines)") } else { String::new() };
                    format!("  ⎿ {err}{}{more}", clip(first, 100))
                })
                .collect();
            (!parts.is_empty()).then(|| parts.join("\n"))
        }
        Some("result") => {
            let r = final_result(line)?;
            let mut s = format!("{} {} turn{}", if r.is_error { "✗ Failed after" } else { "✓ Done in" }, r.turns, if r.turns == 1 { "" } else { "s" });
            if let Some(c) = r.cost_usd {
                s.push_str(&format!(" · ${c:.2}"));
            }
            Some(s)
        }
        _ => None,
    }
}

/// The whole log, pretty-printed.
pub fn pretty_log(log: &str) -> String {
    log.lines().filter_map(pretty_line).collect::<Vec<_>>().join("\n")
}

fn brief_input(input: &Value) -> String {
    let pick = ["file_path", "command", "pattern", "path", "url", "description"].iter().find_map(|k| input[*k].as_str());
    let s = pick.unwrap_or("");
    let s = if input["file_path"].is_string() { s.rsplit(['/', '\\']).next().unwrap_or(s) } else { s };
    clip(s.lines().next().unwrap_or(""), 80)
}

fn clip(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let mut t: String = s.chars().take(max - 1).collect();
    t.push('…');
    t
}

#[cfg(test)]
pub const FIXTURE: &str = include_str!("../../../shared/fixtures/claude-stream.jsonl");

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn final_result_reads_the_fixture() {
        let r = final_result(FIXTURE).unwrap();
        assert_eq!(r.text, "Created HELLO.md and updated README.");
        assert!(!r.is_error);
        assert_eq!(r.turns, 6);
        assert_eq!(r.cost_usd, Some(0.0412));
    }

    #[test]
    fn the_result_is_found_whatever_the_key_order_and_says_what_was_refused() {
        // As Claude Code 2.1.358 prints it.
        let log = r#"{"duration_api_ms":4923,"stop_reason":"end_turn","total_cost_usd":0.63,"num_turns":14,"is_error":false,"result":"No write access.","permission_denials":[{"tool_name":"Edit","tool_input":{"file_path":"a.css"}},{"tool_name":"Edit","tool_input":{"file_path":"a.css"}},{"tool_name":"Bash","tool_input":{"command":"npm test"}}],"type":"result","subtype":"success"}"#;
        let r = final_result(log).unwrap();
        assert_eq!((r.text.as_str(), r.turns, r.cost_usd), ("No write access.", 14, Some(0.63)));
        assert_eq!(r.denied, ["Edit: a.css", "Bash: npm test"]);
        assert_eq!(final_result(r#"{"name":"x","type":"module"}"#), None);
    }

    #[test]
    fn plain_text_logs_have_no_result() {
        assert_eq!(final_result("hello\n"), None);
        assert_eq!(final_result(""), None);
    }

    #[test]
    fn pretty_lines_hide_the_banner_and_show_steps() {
        let lines: Vec<Option<String>> = FIXTURE.lines().map(pretty_line).collect();
        assert_eq!(lines[0], None);
        assert!(lines.iter().flatten().any(|l| l.starts_with("● Write(HELLO.md)")), "{lines:?}");
        assert!(lines.iter().flatten().any(|l| l.starts_with("  ⎿ ")));
        assert!(lines.iter().flatten().any(|l| l.contains("error: ")));
        assert!(lines.last().unwrap().as_ref().unwrap().starts_with("✓ Done in 6 turns"));
        assert_eq!(pretty_line("npm warn nothing\n").as_deref(), Some("npm warn nothing"));
    }
}
