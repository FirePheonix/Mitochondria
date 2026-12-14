//! Known CLI coding agents and how to run each one non-interactively.
//!
//! Any other agent name is treated as a program on the device's PATH that
//! takes the prompt as its last argument, so new agents work without a
//! protocol change.

pub struct AgentDef {
    pub kind: &'static str,
    /// Executable names to look for on PATH, in order.
    pub binaries: &'static [&'static str],
    /// Arguments placed before the user's extra arguments.
    pub pre_args: &'static [&'static str],
    /// Flag introducing the prompt; `None` passes it as a positional argument.
    pub prompt_flag: Option<&'static str>,
    /// Typical resident memory, used as the default reservation.
    pub default_mem_mb: u64,
}

pub const KNOWN: &[AgentDef] = &[
    AgentDef { kind: "claude", binaries: &["claude"], pre_args: &["-p"], prompt_flag: None, default_mem_mb: 768 },
    AgentDef { kind: "codex", binaries: &["codex"], pre_args: &["exec"], prompt_flag: None, default_mem_mb: 512 },
    AgentDef { kind: "opencode", binaries: &["opencode"], pre_args: &["run"], prompt_flag: None, default_mem_mb: 512 },
    AgentDef { kind: "gemini", binaries: &["gemini"], pre_args: &[], prompt_flag: Some("-p"), default_mem_mb: 512 },
    AgentDef { kind: "aider", binaries: &["aider"], pre_args: &["--yes-always"], prompt_flag: Some("--message"), default_mem_mb: 512 },
];

pub fn find(kind: &str) -> Option<&'static AgentDef> {
    KNOWN.iter().find(|a| a.kind.eq_ignore_ascii_case(kind))
}

pub fn default_mem_mb(kind: &str) -> u64 {
    find(kind).map(|a| a.default_mem_mb).unwrap_or(512)
}

/// The argument vector (after the program) for running `kind` with `prompt`.
pub fn build_args(kind: &str, prompt: &str, extra: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    let def = find(kind);
    if let Some(def) = def {
        out.extend(def.pre_args.iter().map(|s| s.to_string()));
    }
    out.extend(extra.iter().cloned());
    if let Some(flag) = def.and_then(|d| d.prompt_flag) {
        out.push(flag.to_string());
    }
    out.push(prompt.to_string());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_runs_in_print_mode() {
        let args = build_args("claude", "hello", &["--output-format".into(), "json".into()]);
        assert_eq!(args, ["-p", "--output-format", "json", "hello"]);
    }

    #[test]
    fn flagged_prompt_and_unknown_agent() {
        assert_eq!(build_args("aider", "x", &[]), ["--yes-always", "--message", "x"]);
        assert_eq!(build_args("my-agent", "x", &["-v".into()]), ["-v", "x"]);
        assert_eq!(default_mem_mb("my-agent"), 512);
    }
}
