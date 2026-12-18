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
}
