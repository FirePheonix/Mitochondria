//! Whether an installed agent is signed in, judged only from what exists:
//! an environment variable being set, or a file being there. Nothing read
//! here leaves the device; the network learns just the agent's kind when it
//! is signed out. When the worker can't tell, it says nothing, and the job
//! goes ahead.

use std::path::{Path, PathBuf};

/// Variables any of which lets Claude Code run without its own login.
const CLAUDE_ENV: &[&str] = &[
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_VERTEX",
];

/// Claude Code is signed in: an API key or cloud provider in its
/// environment, its credentials file, or an account in its settings.
pub fn claude_signed_in(env: &dyn Fn(&str) -> Option<String>, home: Option<&Path>) -> bool {
    let set = |k: &str| env(k).is_some_and(|v| !v.trim().is_empty());
    if CLAUDE_ENV.iter().any(|k| set(k)) {
        return true;
    }
    let mentions = |p: PathBuf, what: &str| std::fs::read_to_string(p).is_ok_and(|t| t.contains(what));
    let config = env("CLAUDE_CONFIG_DIR").filter(|v| !v.trim().is_empty()).map(PathBuf::from).or_else(|| home.map(|h| h.join(".claude")));
    if let Some(cfg) = &config
        && (cfg.join(".credentials.json").is_file() || mentions(cfg.join("settings.json"), "\"apiKeyHelper\""))
    {
        return true;
    }
    // Where the account Claude Code signed in with is recorded (macOS keeps
    // the token itself in the keychain, so this is how a Mac is told apart).
    let accounts = [config.as_ref().map(|c| c.join(".claude.json")), home.map(|h| h.join(".claude.json"))];
    accounts.into_iter().flatten().any(|p| mentions(p, "\"oauthAccount\""))
}

/// The installed agents that aren't signed in on this device. Only Claude
/// is judged; for the others the worker can't tell, so they're left out.
pub fn signed_out(installed: &[String]) -> Vec<String> {
    let home = home_dir();
    installed
        .iter()
        .filter(|k| k.as_str() == "claude" && !claude_signed_in(&|k| std::env::var(k).ok(), home.as_deref()))
        .cloned()
        .collect()
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    /// A fresh, empty home folder, removed when dropped.
    struct Home(PathBuf);
    impl Home {
        fn path(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for Home {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
    fn home() -> Home {
        let d = std::env::temp_dir().join(format!("mito-signin-{}", mito_proto::new_id()));
        std::fs::create_dir_all(&d).unwrap();
        Home(d)
    }

    fn vars(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let m: HashMap<String, String> = pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        move |k| m.get(k).cloned()
    }

    #[test]
    fn nothing_means_signed_out() {
        let h = home();
        assert!(!claude_signed_in(&vars(&[]), Some(h.path())));
        assert!(!claude_signed_in(&vars(&[]), None));
    }

    #[test]
    fn an_api_key_counts() {
        assert!(claude_signed_in(&vars(&[("ANTHROPIC_API_KEY", "x")]), None));
        assert!(claude_signed_in(&vars(&[("CLAUDE_CODE_USE_BEDROCK", "1")]), None));
        // Set but empty is not a key.
        assert!(!claude_signed_in(&vars(&[("ANTHROPIC_API_KEY", "")]), None));
    }

    #[test]
    fn a_credentials_file_counts() {
        let h = home();
        std::fs::create_dir_all(h.path().join(".claude")).unwrap();
        std::fs::write(h.path().join(".claude/.credentials.json"), "{}").unwrap();
        assert!(claude_signed_in(&vars(&[]), Some(h.path())));
    }

    #[test]
    fn claude_config_dir_is_honoured() {
        let h = home();
        let cfg = h.path().join("elsewhere");
        std::fs::create_dir_all(&cfg).unwrap();
        std::fs::write(cfg.join(".credentials.json"), "{}").unwrap();
        let dir = cfg.to_string_lossy().into_owned();
        assert!(claude_signed_in(&vars(&[("CLAUDE_CONFIG_DIR", &dir)]), Some(h.path())));
        assert!(!claude_signed_in(&vars(&[]), Some(h.path())));
    }

    #[test]
    fn an_oauth_account_counts() {
        let h = home();
        std::fs::write(h.path().join(".claude.json"), r#"{"numStartups":3}"#).unwrap();
        assert!(!claude_signed_in(&vars(&[]), Some(h.path())));
        std::fs::write(h.path().join(".claude.json"), r#"{"oauthAccount":{"accountUuid":"u"}}"#).unwrap();
        assert!(claude_signed_in(&vars(&[]), Some(h.path())));
    }

    #[test]
    fn an_api_key_helper_counts() {
        let h = home();
        std::fs::create_dir_all(h.path().join(".claude")).unwrap();
        std::fs::write(h.path().join(".claude/settings.json"), r#"{"apiKeyHelper":"~/bin/key"}"#).unwrap();
        assert!(claude_signed_in(&vars(&[]), Some(h.path())));
    }

    #[test]
    fn only_claude_is_judged() {
        assert!(signed_out(&["codex".to_string(), "gemini".to_string()]).is_empty());
    }
}
