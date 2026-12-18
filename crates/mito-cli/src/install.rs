//! `mito mcp install`: add the `mito` MCP server to the coding agents on
//! this computer, in each one's own settings, so they can use mito.
//!
//! Running it again changes nothing that is already right, and every other
//! setting in those files stays as it was.

use std::path::{Path, PathBuf};

use anyhow::{Context, Result, bail};
use serde_json::{Value, json};

pub const AGENTS: [&str; 4] = ["claude", "codex", "gemini", "opencode"];

/// Install into `which` (`all`, or one of [`AGENTS`]). With `dry_run`, only
/// say what would change. Returns one line per agent.
pub fn install(which: &str, dry_run: bool) -> Result<Vec<String>> {
    let which = which.to_ascii_lowercase();
    if which != "all" && !AGENTS.contains(&which.as_str()) {
        bail!("unknown agent {which}: claude, codex, gemini, opencode or all");
    }
    let mito = std::env::current_exe().context("cannot find this program")?;
    let home = home().context("cannot find the home folder")?;
    let mut out = Vec::new();
    for agent in AGENTS.iter().filter(|a| which == "all" || which == **a) {
        let line = match *agent {
            "claude" => claude(&mito, dry_run),
            "codex" => {
                let dir = std::env::var_os("CODEX_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".codex"));
                file_agent("codex", &dir.join("config.toml"), dry_run, which == "codex", |text| Ok(upsert_codex(text, &mito)))
            }
            "gemini" => file_agent("gemini", &home.join(".gemini").join("settings.json"), dry_run, which == "gemini", |text| {
                upsert_json(text, &["mcpServers", "mito"], json!({ "command": mito.to_string_lossy(), "args": ["mcp"] }))
            }),
            "opencode" => file_agent("opencode", &opencode_config(&home), dry_run, which == "opencode", |text| {
                upsert_json(text, &["mcp", "mito"], json!({ "type": "local", "command": [mito.to_string_lossy(), "mcp"], "enabled": true }))
            }),
            _ => unreachable!(),
        };
        out.push(match line {
            Ok(l) => l,
            Err(e) => format!("{agent}: {e:#}"),
        });
    }
    Ok(out)
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from)
}

fn opencode_config(home: &Path) -> PathBuf {
    let dir = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".config")).join("opencode");
    let jsonc = dir.join("opencode.jsonc");
    if jsonc.exists() { jsonc } else { dir.join("opencode.json") }
}

/// Whether a program is on PATH.
pub fn on_path(name: &str) -> bool {
    let exts: Vec<String> = if cfg!(windows) {
        std::env::var("PATHEXT").unwrap_or_else(|_| ".EXE;.CMD;.BAT".into()).split(';').map(|e| e.to_ascii_lowercase()).collect()
    } else {
        vec![String::new()]
    };
    std::env::var_os("PATH").is_some_and(|p| {
        std::env::split_paths(&p).any(|dir| exts.iter().any(|e| dir.join(format!("{name}{e}")).is_file()))
    })
}

fn claude(mito: &Path, dry_run: bool) -> Result<String> {
    if !on_path("claude") {
        return Ok("claude: not installed, skipped".into());
    }
    let mito = mito.to_string_lossy().into_owned();
    if dry_run {
        return Ok(format!("claude: would run `claude mcp add --scope user mito -- {mito} mcp`"));
    }
    let claude = |args: &[&str]| {
        let mut c = if cfg!(windows) {
            let mut c = std::process::Command::new("cmd");
            c.arg("/C").arg("claude");
            c
        } else {
            std::process::Command::new("claude")
        };
        c.args(args).output()
    };
    // Replace any earlier entry, which may point at an older copy of mito.
    let _ = claude(&["mcp", "remove", "--scope", "user", "mito"]);
    let out = claude(&["mcp", "add", "--scope", "user", "mito", "--", &mito, "mcp"]).context("could not run claude")?;
    if !out.status.success() {
        bail!("claude mcp add failed: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok("claude: added (user scope)".into())
}

/// Update an agent's settings file with `edit`, if the agent is installed
/// (or was asked for by name).
fn file_agent(agent: &str, path: &Path, dry_run: bool, asked: bool, edit: impl Fn(&str) -> Result<String>) -> Result<String> {
    if !asked && !on_path(agent) && !path.exists() {
        return Ok(format!("{agent}: not installed, skipped"));
    }
    let before = std::fs::read_to_string(path).unwrap_or_default();
    let after = edit(&before).with_context(|| format!("could not update {}", path.display()))?;
    if after == before {
        return Ok(format!("{agent}: already set up ({})", path.display()));
    }
    if dry_run {
        return Ok(format!("{agent}: would update {}", path.display()));
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(path, after)?;
    Ok(format!("{agent}: added to {}", path.display()))
}

/// Codex's `config.toml` with a `[mcp_servers.mito]` table pointing at
/// `mito`. An earlier table is replaced in place; the rest of the file,
/// comments included, is kept.
pub fn upsert_codex(text: &str, mito: &Path) -> String {
    let table = format!("[mcp_servers.mito]\ncommand = '{}'\nargs = [\"mcp\"]\n", mito.to_string_lossy());
    let lines: Vec<&str> = text.lines().collect();
    let header = |l: &str| l.trim_start().starts_with('[');
    if let Some(start) = lines.iter().position(|l| l.trim() == "[mcp_servers.mito]") {
        let end = lines[start + 1..].iter().position(|l| header(l)).map_or(lines.len(), |i| start + 1 + i);
        let mut out: Vec<String> = lines[..start].iter().map(|s| s.to_string()).collect();
        out.push(table.trim_end().to_string());
        if end < lines.len() {
            out.push(String::new());
            out.extend(lines[end..].iter().map(|s| s.to_string()));
        }
        return out.join("\n") + "\n";
    }
    let mut out = text.trim_end().to_string();
    if !out.is_empty() {
        out.push_str("\n\n");
    }
    out.push_str(&table);
    out
}

/// A JSON settings file with `value` at `path`, everything else unchanged.
pub fn upsert_json(text: &str, path: &[&str], value: Value) -> Result<String> {
    let mut root: Value = if text.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(text).context("it isn't plain JSON (comments?); add the mito server to it by hand")?
    };
    let mut cur = &mut root;
    for (i, key) in path.iter().enumerate() {
        let obj = cur.as_object_mut().context("unexpected shape")?;
        if i + 1 == path.len() {
            if obj.get(*key) == Some(&value) {
                return Ok(text.to_string());
            }
            obj.insert(key.to_string(), value);
            break;
        }
        cur = obj.entry(key.to_string()).or_insert_with(|| json!({}));
    }
    Ok(serde_json::to_string_pretty(&root)? + "\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_gets_a_table_and_keeps_everything_else() {
        let mito = Path::new("/usr/local/bin/mito");
        let fresh = upsert_codex("", mito);
        assert_eq!(fresh, "[mcp_servers.mito]\ncommand = '/usr/local/bin/mito'\nargs = [\"mcp\"]\n");

        let mine = "# my settings\nmodel = \"o4\"\n\n[mcp_servers.other]\ncommand = \"x\"\n";
        let once = upsert_codex(mine, mito);
        assert!(once.starts_with(mine.trim_end()));
        assert!(once.ends_with("[mcp_servers.mito]\ncommand = '/usr/local/bin/mito'\nargs = [\"mcp\"]\n"));
        assert_eq!(upsert_codex(&once, mito), once, "running it again changes nothing");

        // An older entry in the middle is replaced in place.
        let old = "[mcp_servers.mito]\ncommand = '/old/mito'\nargs = [\"mcp\"]\n\n[profiles.fast]\nmodel = \"x\"\n";
        let new = upsert_codex(old, mito);
        assert!(new.contains("/usr/local/bin/mito") && !new.contains("/old/mito"));
        assert!(new.contains("[profiles.fast]\nmodel = \"x\""));
    }

    #[test]
    fn json_settings_get_the_server_and_keep_the_rest() {
        let v = json!({ "command": "/bin/mito", "args": ["mcp"] });
        let out = upsert_json("{\"theme\":\"dark\",\"mcpServers\":{\"github\":{\"command\":\"gh\"}}}", &["mcpServers", "mito"], v.clone()).unwrap();
        let parsed: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(parsed["theme"], "dark");
        assert_eq!(parsed["mcpServers"]["github"]["command"], "gh");
        assert_eq!(parsed["mcpServers"]["mito"], v);
        assert_eq!(upsert_json(&out, &["mcpServers", "mito"], v.clone()).unwrap(), out, "already set up");
        assert!(upsert_json("", &["mcp", "mito"], v.clone()).unwrap().contains("\"mito\""));
        assert!(upsert_json("{ // comment\n}", &["mcp", "mito"], v).is_err());
    }

    #[test]
    fn unknown_agents_are_refused() {
        assert!(install("cursor", true).is_err());
    }
}
