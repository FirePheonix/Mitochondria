//! Prometheus text exposition format, written by hand.

use std::collections::BTreeMap;
use std::fmt::Write;

use mito_proto::{ClusterSummary, DeviceView};

/// Escape a label value: backslash, double quote and newline.
pub fn escape_label(v: &str) -> String {
    let mut o = String::with_capacity(v.len());
    for c in v.chars() {
        match c {
            '\\' => o.push_str("\\\\"),
            '"' => o.push_str("\\\""),
            '\n' => o.push_str("\\n"),
            '\r' => o.push_str("\\r"),
            c => o.push(c),
        }
    }
    o
}

fn escape_help(v: &str) -> String {
    v.replace('\\', "\\\\").replace('\n', "\\n")
}

fn num(v: f64) -> String {
    if v.is_finite() { format!("{v}") } else { "0".into() }
}

struct Out(String);

impl Out {
    fn head(&mut self, name: &str, kind: &str, help: &str) {
        let _ = writeln!(self.0, "# HELP {name} {}", escape_help(help));
        let _ = writeln!(self.0, "# TYPE {name} {kind}");
    }

    fn sample(&mut self, name: &str, labels: &[(&str, &str)], v: f64) {
        self.0.push_str(name);
        if !labels.is_empty() {
            self.0.push('{');
            for (i, (k, val)) in labels.iter().enumerate() {
                if i > 0 {
                    self.0.push(',');
                }
                let _ = write!(self.0, "{k}=\"{}\"", escape_label(val));
            }
            self.0.push('}');
        }
        let _ = writeln!(self.0, " {}", num(v));
    }
}

pub struct Inputs<'a> {
    pub devices: &'a [DeviceView],
    pub summary: &'a ClusterSummary,
    /// Jobs currently held, by state name.
    pub jobs_by_state: &'a BTreeMap<String, u64>,
    /// Jobs that reached a terminal state since the coordinator started.
    pub finished_total: &'a BTreeMap<String, u64>,
    pub uptime_secs: f64,
    pub version: &'a str,
}

pub fn render(i: &Inputs) -> String {
    let mut o = Out(String::new());

    type Pick = fn(&DeviceView) -> Option<f64>;
    let gauges: [(&str, &str, Pick); 9] = [
        ("mito_device_online", "1 if the device's worker is connected", |d| Some(d.online as u8 as f64)),
        ("mito_device_cpu_usage_percent", "Whole-device CPU usage, 0-100", |d| Some(d.resources.cpu_usage as f64)),
        ("mito_device_memory_available_megabytes", "Memory available on the device", |d| {
            Some(d.resources.mem_available_mb as f64)
        }),
        ("mito_device_memory_total_megabytes", "Total memory on the device", |d| Some(d.resources.mem_total_mb as f64)),
        ("mito_device_schedulable_megabytes", "Memory the scheduler could still place here", |d| {
            Some(d.schedulable_mb as f64)
        }),
        ("mito_device_battery_percent", "Battery charge, 0-100 (devices with a battery)", |d| {
            d.resources.battery.as_ref().map(|b| b.percent as f64)
        }),
        ("mito_device_charging", "1 if the device is charging (devices with a battery)", |d| {
            d.resources.battery.as_ref().map(|b| b.charging as u8 as f64)
        }),
        ("mito_device_running_jobs", "Jobs placed on the device", |d| Some(d.running_jobs.len() as f64)),
        ("mito_device_draining", "1 if the device is draining", |d| Some(d.draining as u8 as f64)),
    ];
    for (name, help, pick) in gauges {
        o.head(name, "gauge", help);
        for d in i.devices {
            if let Some(v) = pick(d) {
                o.sample(name, &[("device", &d.info.name), ("platform", d.info.platform.as_str())], v);
            }
        }
    }

    o.head("mito_jobs", "gauge", "Jobs currently held by the coordinator, by state");
    for (state, n) in i.jobs_by_state {
        o.sample("mito_jobs", &[("state", state)], *n as f64);
    }
    o.head("mito_jobs_finished_total", "counter", "Jobs that reached a final state since the coordinator started");
    for (state, n) in i.finished_total {
        o.sample("mito_jobs_finished_total", &[("state", state)], *n as f64);
    }
    o.head("mito_queue_length", "gauge", "Jobs waiting for a device");
    o.sample("mito_queue_length", &[], i.summary.jobs_queued as f64);
    o.head("mito_workers_connected", "gauge", "Connected workers");
    o.sample("mito_workers_connected", &[], i.summary.devices_online as f64);
    o.head("mito_devices_total", "gauge", "Known devices, online or not");
    o.sample("mito_devices_total", &[], i.summary.devices_total as f64);
    o.head("mito_coordinator_uptime_seconds", "gauge", "Seconds since the coordinator started");
    o.sample("mito_coordinator_uptime_seconds", &[], i.uptime_secs);
    o.head("mito_build_info", "gauge", "Build information; always 1");
    o.sample("mito_build_info", &[("version", i.version)], 1.0);
    o.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_label_values() {
        assert_eq!(escape_label(r#"a"b\c"#), r#"a\"b\\c"#);
        assert_eq!(escape_label("line1\nline2"), "line1\\nline2");
        assert_eq!(escape_label("plain"), "plain");
        assert_eq!(escape_label("émoji ✓"), "émoji ✓");
    }

    #[test]
    fn help_escapes_newlines_but_not_quotes() {
        assert_eq!(escape_help("a\\b\nc\"d"), "a\\\\b\\nc\"d");
    }

    #[test]
    fn samples_have_labels_and_finite_numbers() {
        let mut o = Out(String::new());
        o.sample("m", &[("device", "my \"box\"\n"), ("platform", "linux")], 1.5);
        o.sample("n", &[], f64::NAN);
        assert_eq!(o.0, "m{device=\"my \\\"box\\\"\\n\",platform=\"linux\"} 1.5\nn 0\n");
    }

    #[test]
    fn render_without_devices_has_core_series() {
        let s = ClusterSummary { jobs_queued: 3, devices_online: 2, devices_total: 4, ..Default::default() };
        let by = BTreeMap::from([("queued".to_string(), 3u64)]);
        let fin = BTreeMap::from([("failed".to_string(), 1u64)]);
        let text = render(&Inputs {
            devices: &[],
            summary: &s,
            jobs_by_state: &by,
            finished_total: &fin,
            uptime_secs: 12.0,
            version: "1.2.3",
        });
        assert!(text.contains("mito_queue_length 3\n"));
        assert!(text.contains("mito_workers_connected 2\n"));
        assert!(text.contains("mito_jobs{state=\"queued\"} 3\n"));
        assert!(text.contains("mito_jobs_finished_total{state=\"failed\"} 1\n"));
        assert!(text.contains("mito_build_info{version=\"1.2.3\"} 1\n"));
        assert!(text.contains("# TYPE mito_device_online gauge\n"));
    }
}
