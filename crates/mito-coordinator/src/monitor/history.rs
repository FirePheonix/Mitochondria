//! Per-device sample history: 10-second samples for the last hour and
//! 1-minute averages for the last 24 hours, all in memory and bounded.

use std::collections::{HashMap, VecDeque};

use serde::Serialize;

pub const FINE_STEP_MS: i64 = 10_000;
pub const FINE_KEEP: usize = 360; // 1 hour
pub const COARSE_STEP_MS: i64 = 60_000;
pub const COARSE_KEEP: usize = 1440; // 24 hours
pub const MAX_DEVICES: usize = 256;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Sample {
    pub ts_ms: i64,
    pub cpu_usage: f32,
    pub mem_available_mb: u64,
    pub mem_total_mb: u64,
    pub schedulable_mb: u64,
    pub battery_percent: Option<f32>,
    pub charging: Option<bool>,
    pub running_jobs: u32,
    pub online: bool,
}

/// Running sums for the minute being built.
#[derive(Default)]
struct Acc {
    minute: i64,
    n: u32,
    cpu: f64,
    avail: f64,
    total: u64,
    sched: f64,
    batt_n: u32,
    batt: f64,
    charging: Option<bool>,
    running: f64,
    online_n: u32,
}

impl Acc {
    fn add(&mut self, s: &Sample) {
        self.n += 1;
        self.cpu += s.cpu_usage as f64;
        self.avail += s.mem_available_mb as f64;
        self.total = s.mem_total_mb;
        self.sched += s.schedulable_mb as f64;
        if let Some(b) = s.battery_percent {
            self.batt_n += 1;
            self.batt += b as f64;
        }
        self.charging = s.charging.or(self.charging);
        self.running += s.running_jobs as f64;
        if s.online {
            self.online_n += 1;
        }
    }

    fn finish(&self) -> Sample {
        let n = self.n.max(1) as f64;
        Sample {
            ts_ms: self.minute * COARSE_STEP_MS,
            cpu_usage: (self.cpu / n) as f32,
            mem_available_mb: (self.avail / n).round() as u64,
            mem_total_mb: self.total,
            schedulable_mb: (self.sched / n).round() as u64,
            battery_percent: (self.batt_n > 0).then_some((self.batt / self.batt_n as f64) as f32),
            charging: self.charging,
            running_jobs: (self.running / n).round() as u32,
            // Online if it was online for most of the minute.
            online: self.online_n * 2 >= self.n,
        }
    }
}

#[derive(Default)]
struct Series {
    name: String,
    last_seen_ms: i64,
    fine: VecDeque<Sample>,
    coarse: VecDeque<Sample>,
    acc: Acc,
}

#[derive(Default)]
pub struct History {
    devices: HashMap<String, Series>,
}

fn push_capped(q: &mut VecDeque<Sample>, s: Sample, cap: usize) {
    q.push_back(s);
    while q.len() > cap {
        q.pop_front();
    }
}

impl History {
    pub fn record(&mut self, id: &str, name: &str, s: Sample) {
        if !self.devices.contains_key(id) && self.devices.len() >= MAX_DEVICES {
            // Evict the device we have heard from least recently.
            if let Some(oldest) = self.devices.iter().min_by_key(|(_, v)| v.last_seen_ms).map(|(k, _)| k.clone()) {
                self.devices.remove(&oldest);
            }
        }
        let series = self.devices.entry(id.to_string()).or_default();
        series.name = name.to_string();
        series.last_seen_ms = series.last_seen_ms.max(s.ts_ms);

        // 10 s resolution: a later sample in the same bucket replaces the earlier.
        let bucket = s.ts_ms.div_euclid(FINE_STEP_MS);
        match series.fine.back_mut() {
            Some(last) if last.ts_ms.div_euclid(FINE_STEP_MS) == bucket => *last = s.clone(),
            _ => push_capped(&mut series.fine, s.clone(), FINE_KEEP),
        }

        // 1 minute averages: flush the accumulator when the minute changes.
        let minute = s.ts_ms.div_euclid(COARSE_STEP_MS);
        if series.acc.n > 0 && series.acc.minute != minute {
            let done = series.acc.finish();
            push_capped(&mut series.coarse, done, COARSE_KEEP);
            series.acc = Acc::default();
        }
        series.acc.minute = minute;
        series.acc.add(&s);
    }

    /// Samples for the window, oldest first. `fine` selects 10 s resolution.
    /// The 1-minute series includes the minute in progress.
    pub fn samples(&self, id: &str, fine: bool) -> Option<(String, Vec<Sample>)> {
        let s = self.devices.get(id)?;
        let v = if fine {
            s.fine.iter().cloned().collect()
        } else {
            let mut v: Vec<Sample> = s.coarse.iter().cloned().collect();
            if s.acc.n > 0 {
                v.push(s.acc.finish());
            }
            v
        };
        Some((s.name.clone(), v))
    }

    pub fn tracked(&self) -> usize {
        self.devices.len()
    }

    pub fn find(&self, id_or_name: &str) -> Option<String> {
        if self.devices.contains_key(id_or_name) {
            return Some(id_or_name.to_string());
        }
        self.devices.iter().find(|(_, v)| v.name == id_or_name).map(|(k, _)| k.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(ts_ms: i64, cpu: f32, online: bool) -> Sample {
        Sample {
            ts_ms,
            cpu_usage: cpu,
            mem_available_mb: 1000,
            mem_total_mb: 2000,
            schedulable_mb: 900,
            battery_percent: None,
            charging: None,
            running_jobs: 1,
            online,
        }
    }

    #[test]
    fn fine_buckets_replace_and_cap() {
        let mut h = History::default();
        h.record("a", "alpha", s(1_000, 10.0, true));
        h.record("a", "alpha", s(4_000, 20.0, true)); // same 10 s bucket
        let (_, v) = h.samples("a", true).unwrap();
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].cpu_usage, 20.0);
        for i in 0..1000 {
            h.record("a", "alpha", s(10_000 * (i + 1), 1.0, true));
        }
        assert_eq!(h.samples("a", true).unwrap().1.len(), FINE_KEEP);
    }

    #[test]
    fn minute_average_and_rollover() {
        let mut h = History::default();
        h.record("a", "alpha", s(0, 10.0, true));
        h.record("a", "alpha", s(10_000, 30.0, true));
        h.record("a", "alpha", s(20_000, 20.0, false));
        let (_, v) = h.samples("a", false).unwrap();
        assert_eq!(v.len(), 1); // in-progress minute
        assert!((v[0].cpu_usage - 20.0).abs() < 0.01);
        assert!(v[0].online);
        h.record("a", "alpha", s(60_000, 50.0, true));
        let (_, v) = h.samples("a", false).unwrap();
        assert_eq!(v.len(), 2);
        assert_eq!(v[1].cpu_usage, 50.0);
    }

    #[test]
    fn coarse_is_capped() {
        let mut h = History::default();
        for i in 0..(COARSE_KEEP as i64 + 50) {
            h.record("a", "alpha", s(i * 60_000, 1.0, true));
        }
        assert_eq!(h.samples("a", false).unwrap().1.len(), COARSE_KEEP + 1);
    }

    #[test]
    fn evicts_least_recently_seen_device() {
        let mut h = History::default();
        for i in 0..MAX_DEVICES {
            h.record(&format!("d{i}"), "x", s(1_000 + i as i64, 1.0, true));
        }
        h.record("d0", "x", s(999_000, 1.0, true)); // d0 is fresh again
        h.record("new", "new", s(1_000_000, 1.0, true));
        assert_eq!(h.tracked(), MAX_DEVICES);
        assert!(h.samples("d0", true).is_some());
        assert!(h.samples("d1", true).is_none());
        assert!(h.samples("new", true).is_some());
    }
}
