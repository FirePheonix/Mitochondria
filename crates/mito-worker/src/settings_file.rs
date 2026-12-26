//! Settings an app that runs the worker as a child process (the phone app) can
//! change while it runs: it rewrites a small JSON file, and the worker applies
//! what changed. Restarting the worker instead would stop its jobs.

use std::path::PathBuf;
use std::time::Duration;

use serde::Deserialize;
use tokio::sync::mpsc;

use crate::telemetry::Policy;
use crate::{Control, Settings};

/// What the app wrote. A missing field means "leave it as it is".
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default)]
pub struct FileSettings {
    /// Most memory jobs may use together; 0 is no limit.
    pub share_mem_mb: Option<u64>,
    pub min_battery: Option<f32>,
    pub only_charging: Option<bool>,
    pub remote_share: Option<bool>,
}

/// What to apply now that the file says `new` and used to say `old`. Only what
/// changed: a limit set from another device since must survive a battery change.
pub fn changes(old: &FileSettings, new: &FileSettings) -> Option<Settings> {
    let mut s = Settings::default();
    if new.share_mem_mb != old.share_mem_mb {
        s.share_mem_mb = new.share_mem_mb;
    }
    if new.remote_share != old.remote_share {
        s.remote_share = new.remote_share;
    }
    if (new.min_battery, new.only_charging) != (old.min_battery, old.only_charging)
        && let (Some(min_battery), Some(only_when_charging)) = (new.min_battery, new.only_charging)
    {
        s.policy = Some(Policy { min_battery, only_when_charging });
    }
    (s.share_mem_mb.is_some() || s.remote_share.is_some() || s.policy.is_some()).then_some(s)
}

/// Watch `path` and send its changes to the worker until the worker is gone.
/// The first look applies everything, so a change made while the worker was
/// starting isn't lost.
pub async fn watch(path: PathBuf, ctl: mpsc::UnboundedSender<Control>) {
    let mut last = FileSettings::default();
    let mut bad = false;
    while !ctl.is_closed() {
        // No file: nothing chosen yet.
        if let Ok(text) = tokio::fs::read_to_string(&path).await {
            match serde_json::from_str::<FileSettings>(&text) {
                Ok(now) => {
                    bad = false;
                    if let Some(s) = changes(&last, &now) {
                        let _ = ctl.send(Control::Reconfigure(s));
                    }
                    last = now;
                }
                Err(e) if !bad => {
                    bad = true;
                    tracing::warn!(error = %e, "could not read the settings file");
                }
                Err(_) => {}
            }
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(json: &str) -> FileSettings {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn only_what_changed_is_applied() {
        let old = file(r#"{"share_mem_mb":512,"min_battery":30.0,"only_charging":false,"remote_share":true}"#);
        assert!(changes(&old, &old).is_none());
        let battery = file(r#"{"share_mem_mb":512,"min_battery":50.0,"only_charging":false,"remote_share":true}"#);
        let s = changes(&old, &battery).unwrap();
        assert_eq!((s.share_mem_mb, s.remote_share), (None, None));
        assert_eq!(s.policy.unwrap().min_battery, 50.0);
        let auto = file(r#"{"share_mem_mb":0,"min_battery":30.0,"only_charging":false,"remote_share":true}"#);
        let s = changes(&old, &auto).unwrap();
        assert_eq!(s.share_mem_mb, Some(0));
        assert!(s.policy.is_none());
    }

    #[test]
    fn a_limit_never_chosen_is_left_alone() {
        let s = changes(&FileSettings::default(), &file(r#"{"min_battery":30.0,"only_charging":true,"remote_share":false}"#)).unwrap();
        assert_eq!((s.share_mem_mb, s.remote_share), (None, Some(false)));
        assert!(s.policy.unwrap().only_when_charging);
    }
}
