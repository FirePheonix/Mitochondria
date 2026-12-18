//! An agent job as a cell of its run: it gets mito itself (the `mito`
//! command, and the `mito` MCP server wired into the agent), and a brief
//! that tells it where it is and how its work goes home.
//!
//! The job's own token never goes on a command line: it sits in a private
//! file, `cells/<job>/mito.json`, that `mito mcp --cell <file>` reads.

use std::path::{Path, PathBuf};

use mito_proto::{JobKind, JobSpec};
use serde_json::json;

/// What the coordinator gave this job, plus where it runs.
#[derive(Clone, Debug)]
pub struct Cell {
    /// The coordinator's base URL, e.g. `http://192.168.1.20:7070`.
    pub url: String,
    pub token: String,
    pub job_id: String,
    pub run: Option<String>,
    pub parent: Option<String>,
    pub device: String,
    /// The `mito` command, when this device has it.
    pub mito: Option<PathBuf>,
}

/// The `mito` command next to this program (the desktop app and the CLI
/// download ship them together), else on PATH.
pub fn find_mito() -> Option<PathBuf> {
    let name = if cfg!(windows) { "mito.exe" } else { "mito" };
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|d| d.join(name)))
        .filter(|p| p.is_file())
        .or_else(|| crate::platform::which("mito"))
}

impl Cell {
    pub fn dir(data_dir: &Path, job_id: &str) -> PathBuf {
        data_dir.join("cells").join(job_id)
    }

    /// Variables for the job, so the plain `mito` command works in it.
    pub fn env(&self) -> Vec<(String, String)> {
        let mut v = vec![
            ("MITO_URL".to_string(), self.url.clone()),
            ("MITO_TOKEN".to_string(), self.token.clone()),
            ("MITO_DEVICE".to_string(), self.device.clone()),
        ];
        if let Some(run) = &self.run {
            v.push(("MITO_GROUP".to_string(), run.clone()));
        }
        if let Some(dir) = self.mito.as_ref().and_then(|m| m.parent()) {
            let path = std::env::var_os("PATH").unwrap_or_default();
            let mut parts = vec![dir.to_path_buf()];
            parts.extend(std::env::split_paths(&path));
            if let Ok(joined) = std::env::join_paths(parts) {
                v.push(("PATH".to_string(), joined.to_string_lossy().into_owned()));
            }
        }
        v
    }

    /// Write the private files the agent's MCP config points at. Returns the
    /// variables that wire it up for agents configured through the
    /// environment (OpenCode, Gemini CLI).
    pub fn prepare(&self, dir: &Path, agent: &str) -> std::io::Result<Vec<(String, String)>> {
        std::fs::create_dir_all(dir)?;
        let profile = json!({ "url": self.url, "token": self.token, "group": self.run, "job_id": self.job_id });
        write_private(&dir.join("mito.json"), &profile.to_string())?;
        let Some(mito) = &self.mito else { return Ok(Vec::new()) };
        let server_args = self.server_args(dir);
        let mito = mito.to_string_lossy().into_owned();
        let mut env = Vec::new();
        match agent.to_ascii_lowercase().as_str() {
            "claude" => {
                let cfg = json!({ "mcpServers": { "mito": { "type": "stdio", "command": mito, "args": server_args } } });
                write_private(&dir.join("claude-mcp.json"), &cfg.to_string())?;
            }
            "opencode" => {
                let mut cmd = vec![mito];
                cmd.extend(server_args);
                let cfg = json!({ "mcp": { "mito": { "type": "local", "command": cmd, "enabled": true } } });
                env.push(("OPENCODE_CONFIG_CONTENT".to_string(), cfg.to_string()));
            }
            "gemini" => {
                // System defaults: the lowest-precedence settings, merged with the user's own servers.
                let cfg = json!({ "mcpServers": { "mito": { "command": mito, "args": server_args, "trust": true } } });
                let file = dir.join("gemini-defaults.json");
                write_private(&file, &cfg.to_string())?;
                env.push(("GEMINI_CLI_SYSTEM_DEFAULTS_PATH".to_string(), file.to_string_lossy().into_owned()));
            }
            _ => {}
        }
        Ok(env)
    }

    fn server_args(&self, dir: &Path) -> Vec<String> {
        vec!["mcp".to_string(), "--cell".to_string(), dir.join("mito.json").to_string_lossy().into_owned()]
    }

}

fn write_private(path: &Path, text: &str) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut f = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(path)?;
        f.write_all(text.as_bytes())
    }
    #[cfg(not(unix))]
    {
        std::fs::write(path, text)
    }
}
