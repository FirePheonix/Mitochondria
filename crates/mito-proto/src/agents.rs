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
    /// Arguments that make the agent emit structured events, placed after
    /// `pre_args` unless the caller chose an `--output-format` already.
    pub live_args: &'static [&'static str],
    /// Long flag introducing the prompt, passed joined as `--flag=<prompt>` so
    /// a prompt starting with `-` can never be read as another option (or as
    /// a missing value). `None` passes it as a positional argument.
    pub prompt_flag: Option<&'static str>,
    /// For positional prompts: put `--` before the prompt so it is never
    /// parsed as an option (`--dangerously-skip-permissions`, `-h`, or a
    /// subcommand name such as `codex exec resume`).
    pub end_of_options: bool,
    /// Typical resident memory, used as the default reservation.
    pub default_mem_mb: u64,
}

pub const KNOWN: &[AgentDef] = &[
    AgentDef { kind: "claude", binaries: &["claude"], pre_args: &["-p"], live_args: &["--output-format", "stream-json", "--verbose"], prompt_flag: None, end_of_options: true, default_mem_mb: 768 },
    AgentDef { kind: "codex", binaries: &["codex"], pre_args: &["exec"], live_args: &[], prompt_flag: None, end_of_options: true, default_mem_mb: 512 },
    AgentDef { kind: "opencode", binaries: &["opencode"], pre_args: &["run"], live_args: &[], prompt_flag: None, end_of_options: true, default_mem_mb: 512 },
    AgentDef { kind: "gemini", binaries: &["gemini"], pre_args: &[], live_args: &[], prompt_flag: Some("--prompt"), end_of_options: false, default_mem_mb: 512 },
    AgentDef { kind: "aider", binaries: &["aider"], pre_args: &["--yes-always"], live_args: &[], prompt_flag: Some("--message"), end_of_options: false, default_mem_mb: 512 },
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
        if !extra.iter().any(|a| a == "--output-format" || a.starts_with("--output-format=")) {
            out.extend(def.live_args.iter().map(|s| s.to_string()));
        }
    }
    // Extra args are intentionally flags, so they always come first.
    out.extend(extra.iter().cloned());
    match def {
        Some(AgentDef { prompt_flag: Some(flag), .. }) => out.push(format!("{flag}={prompt}")),
        Some(AgentDef { end_of_options: true, .. }) => {
            out.push("--".to_string());
            out.push(prompt.to_string());
        }
        // Unknown program: we cannot know it honours `--`, so the prompt is
        // its plain last argument (documented above).
        _ => out.push(prompt.to_string()),
    }
    out
}

/// Arguments that resume the agent's own earlier session `session`, placed
/// before the prompt: for claude `--resume <id>` (after the other flags),
/// for codex the `exec resume <id>` subcommand. `None` for agents without a
/// resume we know of; the caller then prepends the earlier summary instead.
///
/// Returned as the full pre-prompt vector for [`build_resume_args`]; use that
/// to build a whole command line.
pub fn resume_args(kind: &str, session: &str) -> Option<Vec<String>> {
    match kind.to_ascii_lowercase().as_str() {
        "claude" => Some(vec!["--resume".into(), session.into()]),
        "codex" => Some(vec!["exec".into(), "resume".into(), session.into()]),
        _ => None,
    }
}

/// Like [`build_args`], resuming `session` when the agent can.
pub fn build_resume_args(kind: &str, prompt: &str, extra: &[String], session: &str) -> Vec<String> {
    let Some(resume) = resume_args(kind, session) else { return build_args(kind, prompt, extra) };
    let mut out = Vec::new();
    let def = find(kind);
    if kind.eq_ignore_ascii_case("codex") {
        // `codex exec resume <id>` replaces the plain `exec`.
        out.extend(resume);
    } else if let Some(def) = def {
        out.extend(def.pre_args.iter().map(|s| s.to_string()));
        if !extra.iter().any(|a| a == "--output-format" || a.starts_with("--output-format=")) {
            out.extend(def.live_args.iter().map(|s| s.to_string()));
        }
        out.extend(resume);
    }
    out.extend(extra.iter().cloned());
    out.push("--".to_string());
    out.push(prompt.to_string());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_chosen_output_format_wins() {
        let args = build_args("claude", "hello", &["--output-format".into(), "json".into()]);
        assert_eq!(args, ["-p", "--output-format", "json", "--", "hello"]);
    }

    #[test]
    fn claude_streams_events_by_default() {
        assert_eq!(build_args("claude", "hi", &[]), ["-p", "--output-format", "stream-json", "--verbose", "--", "hi"]);
    }

    #[test]
    fn flagged_prompt_and_unknown_agent() {
        assert_eq!(build_args("aider", "x", &[]), ["--yes-always", "--message=x"]);
        assert_eq!(build_args("my-agent", "x", &["-v".into()]), ["-v", "x"]);
        assert_eq!(default_mem_mb("my-agent"), 512);
    }

    #[test]
    fn option_looking_prompts_stay_a_single_value() {
        for prompt in ["--dangerously-skip-permissions", "-h"] {
            for def in KNOWN {
                let args = build_args(def.kind, prompt, &["--x".into()]);
                let extra_at = args.iter().position(|a| a == "--x").unwrap();
                let tail = &args[extra_at + 1..];
                match def.prompt_flag {
                    Some(flag) => assert_eq!(tail, [format!("{flag}={prompt}")], "{}", def.kind),
                    None => assert_eq!(tail, ["--", prompt], "{}", def.kind),
                }
            }
        }
    }

    #[test]
    fn resume_flags_per_agent() {
        assert_eq!(resume_args("claude", "abc").unwrap(), ["--resume", "abc"]);
        assert_eq!(resume_args("Codex", "abc").unwrap(), ["exec", "resume", "abc"]);
        assert!(resume_args("aider", "abc").is_none());
        assert!(resume_args("my-agent", "abc").is_none());
    }

    #[test]
    fn resumed_command_lines() {
        assert_eq!(
            build_resume_args("claude", "go on", &[], "s1"),
            ["-p", "--output-format", "stream-json", "--verbose", "--resume", "s1", "--", "go on"]
        );
        assert_eq!(build_resume_args("codex", "go on", &["--x".into()], "s1"), ["exec", "resume", "s1", "--x", "--", "go on"]);
        assert_eq!(build_resume_args("aider", "go on", &[], "s1"), build_args("aider", "go on", &[]));
    }
}
