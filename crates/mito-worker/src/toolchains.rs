//! Which common toolchains a device has, so an agent can choose where to send
//! work ("this needs Node"). Privacy first: only names from a fixed list and a
//! bare version number ever leave the device. No paths, no user names, no
//! environment, no package lists. `--no-toolchains` sends nothing.

use mito_proto::Toolchain;

/// The toolchains looked for: name, binaries to try in order, version flag.
const KNOWN: &[(&str, &[&str], &str)] = &[
    ("node", &["node"], "--version"),
    ("bun", &["bun"], "--version"),
    ("deno", &["deno"], "--version"),
    ("python", &["python3", "python"], "--version"),
    ("rust", &["rustc"], "--version"),
    ("go", &["go"], "version"),
    ("java", &["java"], "-version"),
    ("dotnet", &["dotnet"], "--version"),
    ("ruby", &["ruby"], "--version"),
    ("php", &["php"], "--version"),
    ("gcc", &["gcc"], "--version"),
    ("clang", &["clang"], "--version"),
    ("cmake", &["cmake"], "--version"),
    ("docker", &["docker"], "--version"),
    ("git", &["git"], "--version"),
];

/// The version number in a tool's `--version` output: digits and dots only.
pub fn parse_version(output: &str) -> Option<String> {
    let b = output.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i].is_ascii_digit() {
            let start = i;
            while i < b.len() && (b[i].is_ascii_digit() || b[i] == b'.') {
                i += 1;
            }
            let parts: Vec<&str> = output[start..i].split('.').filter(|p| !p.is_empty()).take(3).collect();
            if parts.len() >= 2 {
                return Some(parts.join("."));
            }
        } else {
            i += 1;
        }
    }
    None
}

/// Toolchains from `(name, version output)` pairs, keeping only known names
/// that printed a version.
pub fn from_outputs(outputs: &[(&str, Option<&str>)]) -> Vec<Toolchain> {
    outputs
        .iter()
        .filter(|(name, _)| KNOWN.iter().any(|(k, _, _)| k == name))
        .filter_map(|(name, out)| Some(Toolchain { name: (*name).into(), version: parse_version((*out)?)? }))
        .collect()
}

/// The first output that holds a version number.
pub fn first_with_version(outputs: impl IntoIterator<Item = Option<String>>) -> Option<String> {
    outputs.into_iter().flatten().find(|o| parse_version(o).is_some())
}

/// Look for every known toolchain. Never fails; a tool that is missing,
/// hangs or prints no version is left out.
pub fn detect() -> Vec<Toolchain> {
    let found: Vec<(&str, Option<String>)> = std::thread::scope(|s| {
        let handles: Vec<_> = KNOWN
            .iter()
            .map(|(name, bins, flag)| (*name, s.spawn(move || first_with_version(bins.iter().map(|b| version_of(b, flag))))))
            .collect();
        handles.into_iter().map(|(n, h)| (n, h.join().ok().flatten())).collect()
    });
    let pairs: Vec<(&str, Option<&str>)> = found.iter().map(|(n, o)| (*n, o.as_deref())).collect();
    from_outputs(&pairs)
}

/// Run `<bin> <flag>` for at most 3 seconds and return what it printed.
fn version_of(bin: &str, flag: &str) -> Option<String> {
    use std::io::Read;
    use std::process::{Command, Stdio};
    let path = crate::platform::which(bin)?;
    let mut cmd = Command::new(path);
    cmd.arg(flag).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.spawn().ok()?;
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if std::time::Instant::now() < deadline => std::thread::sleep(std::time::Duration::from_millis(30)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
    let mut out = String::new();
    child.stdout.take()?.read_to_string(&mut out).ok()?;
    // java and some others print their version on stderr.
    child.stderr.take()?.read_to_string(&mut out).ok()?;
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_common_version_strings() {
        let cases = [
            ("v22.12.0\n", "22.12.0"),
            ("Python 3.12.4\n", "3.12.4"),
            ("go version go1.23.2 windows/amd64\n", "1.23.2"),
            ("openjdk version \"21.0.2\" 2024-01-16\nOpenJDK Runtime Environment", "21.0.2"),
            ("rustc 1.83.0 (90b35a623 2024-11-26)\n", "1.83.0"),
            ("git version 2.47.1.windows.1\n", "2.47.1"),
            ("Docker version 27.3.1, build ce12230\n", "27.3.1"),
            ("8.0.404\n", "8.0.404"),
        ];
        for (out, want) in cases {
            assert_eq!(parse_version(out).as_deref(), Some(want), "{out:?}");
        }
        assert_eq!(parse_version("command not found"), None);
        assert_eq!(parse_version(""), None);
    }

    #[test]
    fn never_returns_paths_or_names() {
        let v = parse_version("/Users/alice/.nvm/versions/node/v20.1.0/bin/node: v20.1.0").unwrap();
        assert_eq!(v, "20.1.0");
        assert!(v.chars().all(|c| c.is_ascii_digit() || c == '.'));
    }

    #[test]
    fn skips_a_binary_that_prints_no_version() {
        // Windows' python3.exe is a Store stub that prints this and exits.
        let stub = "Python was not found; run without arguments to install from the Microsoft Store";
        assert_eq!(first_with_version([Some(stub.to_string()), Some("Python 3.12.4".to_string())]).as_deref(), Some("Python 3.12.4"));
        assert_eq!(first_with_version([None, Some(stub.to_string())]), None);
    }

    #[test]
    fn only_known_names() {
        let t: Vec<Toolchain> = from_outputs(&[("node", Some("v22.12.0")), ("python", None), ("secret-tool", Some("1.0"))]);
        assert_eq!(t, vec![Toolchain { name: "node".into(), version: "22.12.0".into() }]);
    }

    #[test]
    fn looks_for_what_jobs_may_ask_for() {
        let names: Vec<&str> = KNOWN.iter().map(|k| k.0).collect();
        assert_eq!(names, mito_proto::TOOLCHAINS);
    }
}
