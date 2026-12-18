//! Per-user autostart for `mitod`: a Scheduled Task at logon on Windows, a
//! LaunchAgent on macOS, a `systemd --user` unit on Linux. Nothing here needs
//! administrator rights.
//!
//! The service runs `mitod run` with the default data folder; `MITO_DATA_DIR`
//! is a development override and is not carried into the service.

use anyhow::{Context, Result, bail};

pub const NAME: &str = "Mitochondria Daemon";

fn exe() -> Result<String> {
    let p = std::env::current_exe().context("could not find mitod's own path")?;
    p.into_os_string().into_string().map_err(|_| anyhow::anyhow!("mitod's path is not valid text"))
}

fn run(cmd: &mut std::process::Command) -> Result<std::process::Output> {
    let out = cmd.output().with_context(|| format!("could not run {:?}", cmd.get_program()))?;
    Ok(out)
}

fn check(out: std::process::Output, what: &str) -> Result<()> {
    if out.status.success() {
        return Ok(());
    }
    let err = String::from_utf8_lossy(&out.stderr);
    let msg = err.trim();
    bail!("{what} failed{}", if msg.is_empty() { String::new() } else { format!(": {msg}") })
}

// ----- Windows --------------------------------------------------------------

#[cfg(windows)]
mod imp {
    use super::*;
    use std::os::windows::process::CommandExt;

    fn powershell(script: &str, exe: &str) -> Result<std::process::Output> {
        run(std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
            .env("MITO_EXE", exe)
            .env("MITO_TASK", NAME)
            .creation_flags(0x0800_0000))
    }

    pub fn is_enabled() -> bool {
        powershell("if (Get-ScheduledTask -TaskName $env:MITO_TASK -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }", "")
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    pub fn install() -> Result<()> {
        // Same settings as packaging/windows/install-worker.ps1: at logon, as you, hidden, restart on failure.
        let script = r#"$ErrorActionPreference = 'Stop'
$action = New-ScheduledTaskAction -Execute $env:MITO_EXE -Argument 'run'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -Hidden
Register-ScheduledTask -TaskName $env:MITO_TASK -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null"#;
        check(powershell(script, &exe()?)?, "registering the logon task")
    }

    pub fn uninstall() -> Result<()> {
        let script = "Unregister-ScheduledTask -TaskName $env:MITO_TASK -Confirm:$false -ErrorAction SilentlyContinue";
        check(powershell(script, "")?, "removing the logon task")
    }
}

// ----- macOS ----------------------------------------------------------------

#[cfg(target_os = "macos")]
mod imp {
    use super::*;
    use std::path::PathBuf;

    const LABEL: &str = "dev.mito.daemon";

    fn plist_path() -> Result<PathBuf> {
        let home = std::env::var_os("HOME").context("HOME is not set")?;
        Ok(PathBuf::from(home).join("Library").join("LaunchAgents").join(format!("{LABEL}.plist")))
    }

    fn xml(s: &str) -> String {
        s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
    }

    pub fn plist(exe: &str, home: &str) -> String {
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>{LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>{}</string><string>run</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:{}/.local/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>{}/Library/Logs/Mitochondria/mitod.log</string>
  <key>StandardErrorPath</key><string>{}/Library/Logs/Mitochondria/mitod.log</string>
</dict>
</plist>
"#,
            xml(exe),
            xml(home),
            xml(home),
            xml(home)
        )
    }

    pub fn is_enabled() -> bool {
        plist_path().is_ok_and(|p| p.exists())
    }

    pub fn install() -> Result<()> {
        let home = std::env::var("HOME").context("HOME is not set")?;
        let path = plist_path()?;
        std::fs::create_dir_all(path.parent().context("no LaunchAgents folder")?)?;
        std::fs::create_dir_all(format!("{home}/Library/Logs/Mitochondria"))?;
        std::fs::write(&path, plist(&exe()?, &home))?;
        let _ = run(std::process::Command::new("launchctl").arg("unload").arg(&path));
        check(run(std::process::Command::new("launchctl").args(["load", "-w"]).arg(&path))?, "launchctl load")
    }

    pub fn uninstall() -> Result<()> {
        let path = plist_path()?;
        if path.exists() {
            let _ = run(std::process::Command::new("launchctl").args(["unload", "-w"]).arg(&path));
            std::fs::remove_file(&path)?;
        }
        Ok(())
    }
}

// ----- Linux and other Unix -------------------------------------------------

#[cfg(all(unix, not(target_os = "macos")))]
mod imp {
    use super::*;
    use std::path::PathBuf;

    const UNIT: &str = "mitod.service";

    fn unit_path() -> Result<PathBuf> {
        let base = match std::env::var_os("XDG_CONFIG_HOME").filter(|d| !d.is_empty()) {
            Some(d) => PathBuf::from(d),
            None => PathBuf::from(std::env::var_os("HOME").context("HOME is not set")?).join(".config"),
        };
        Ok(base.join("systemd").join("user").join(UNIT))
    }

    /// systemd splits `ExecStart` on whitespace and expands `%`, so quote and escape.
    fn quote(s: &str) -> String {
        format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\"").replace('%', "%%"))
    }

    pub fn unit(exe: &str) -> String {
        format!(
            "[Unit]\nDescription=Mitochondria background service (lends this computer to your Mitochondria network)\nAfter=network-online.target\nWants=network-online.target\n\n\
             [Service]\nType=simple\nExecStart={} run\nEnvironment=RUST_LOG=info\nRestart=always\nRestartSec=3\nKillMode=control-group\nNice=5\n\n\
             [Install]\nWantedBy=default.target\n",
            quote(exe)
        )
    }

    pub fn is_enabled() -> bool {
        run(std::process::Command::new("systemctl").args(["--user", "is-enabled", UNIT])).is_ok_and(|o| o.status.success())
    }

    pub fn install() -> Result<()> {
        let path = unit_path()?;
        std::fs::create_dir_all(path.parent().context("no systemd user folder")?)?;
        std::fs::write(&path, unit(&exe()?))?;
        check(run(std::process::Command::new("systemctl").args(["--user", "daemon-reload"]))?, "systemctl daemon-reload")?;
        check(run(std::process::Command::new("systemctl").args(["--user", "enable", UNIT]))?, "systemctl enable")
    }

    pub fn uninstall() -> Result<()> {
        let path = unit_path()?;
        let _ = run(std::process::Command::new("systemctl").args(["--user", "disable", UNIT]));
        if path.exists() {
            std::fs::remove_file(&path)?;
            let _ = run(std::process::Command::new("systemctl").args(["--user", "daemon-reload"]));
        }
        Ok(())
    }
}

/// Is mitod set to start when you log in?
pub fn is_enabled() -> bool {
    imp::is_enabled()
}

/// Start mitod at login (and register it for restart on failure where the OS supports it).
pub fn install() -> Result<()> {
    imp::install()
}

/// Stop starting mitod at login. Does not stop a running daemon.
pub fn uninstall() -> Result<()> {
    imp::uninstall()
}
