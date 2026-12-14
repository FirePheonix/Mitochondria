//! Placement: which device should run a job.
//!
//! Memory is never pooled. Each job reserves `resources.mem_mb` on exactly one
//! device, and the scheduler spreads jobs so every device keeps the most
//! headroom ("worst fit"): a new agent lands on whichever machine has the most
//! RAM left after placing it, so no single laptop or phone gets squeezed while
//! others idle.
//!
//! A device's room is the smaller of two views:
//! * **committed** — usable RAM (total minus the device's own reserve) minus
//!   every reservation already placed there. Conservative: assumes each job
//!   uses all it asked for.
//! * **live** — what the OS reports as available right now, minus the reserve,
//!   minus reservations of jobs placed in the last few seconds whose memory may
//!   not show up yet. This catches memory used by things Weft does not run
//!   (a browser on the laptop, apps on the phone).

use weft_proto::{DeviceId, DeviceInfo, JobSpec, Resources};

/// Jobs placed this recently may not show in a device's telemetry yet.
pub const RAMP_MS: i64 = 15_000;

pub struct ActiveJob {
    pub mem_mb: u64,
    pub cpu: f32,
    pub placed_ms: i64,
}

pub struct Candidate<'a> {
    pub info: &'a DeviceInfo,
    pub resources: &'a Resources,
    pub online: bool,
    pub draining: bool,
    pub active: Vec<ActiveJob>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Capacity {
    pub schedulable_mb: u64,
    pub committed_mb: u64,
    pub committed_cpu: f32,
    pub running: u32,
    pub usable_mb: u64,
}

pub fn capacity(c: &Candidate, now_ms: i64) -> Capacity {
    let reserve = c.info.reserve_mb;
    let usable_mb = c.resources.mem_total_mb.saturating_sub(reserve);
    let committed_mb: u64 = c.active.iter().map(|j| j.mem_mb).sum();
    let committed_cpu: f32 = c.active.iter().map(|j| j.cpu).sum();
    let ramping: u64 = c.active.iter().filter(|j| now_ms - j.placed_ms < RAMP_MS).map(|j| j.mem_mb).sum();
    let by_commit = usable_mb.saturating_sub(committed_mb);
    let by_live = c.resources.mem_available_mb.saturating_sub(reserve).saturating_sub(ramping);
    Capacity {
        schedulable_mb: by_commit.min(by_live),
        committed_mb,
        committed_cpu,
        running: c.active.len() as u32,
        usable_mb,
    }
}

/// Can this device run the job at all (ignoring current load)?
pub fn eligible(spec: &JobSpec, info: &DeviceInfo) -> Result<(), String> {
    if let Some(want) = &spec.placement.device {
        if !want.eq_ignore_ascii_case(&info.device_id) && !want.eq_ignore_ascii_case(&info.name) {
            return Err("not the requested device".into());
        }
    }
    if let Some(p) = spec.placement.platform {
        if p != info.platform {
            return Err(format!("needs platform {}", p.as_str()));
        }
    }
    for tag in &spec.placement.tags {
        if !info.tags.iter().any(|t| t.eq_ignore_ascii_case(tag)) {
            return Err(format!("needs tag {tag}"));
        }
    }
    if !info.backends.contains(&spec.backend) {
        return Err(format!("no {:?} backend", spec.backend).to_lowercase());
    }
    if let Some(agent) = spec.required_agent() {
        if !info.agents.iter().any(|a| a.kind.eq_ignore_ascii_case(agent)) {
            return Err(format!("{agent} is not installed"));
        }
    }
    Ok(())
}

/// Pick a device for `spec`, or explain why it has to wait.
///
/// `avoid` skips one device (one that just rejected this job).
pub fn place(spec: &JobSpec, candidates: &[Candidate], now_ms: i64, avoid: Option<&str>) -> Result<DeviceId, String> {
    if !candidates.iter().any(|c| c.online) {
        return Err("no devices online".into());
    }
    let need_mem = spec.resources.mem_mb;
    let mut best: Option<(&Candidate, Capacity)> = None;
    let mut matched = 0;
    let mut largest_usable = 0u64;
    let mut busy_reason: Option<String> = None;
    // The roomiest device that is otherwise able to take the job.
    let mut short_on_memory: Option<(u64, &str)> = None;

    for c in candidates.iter().filter(|c| c.online) {
        if eligible(spec, c.info).is_err() {
            continue;
        }
        matched += 1;
        if avoid == Some(c.info.device_id.as_str()) {
            continue;
        }
        let cap = capacity(c, now_ms);
        largest_usable = largest_usable.max(cap.usable_mb);
        if c.draining {
            busy_reason.get_or_insert_with(|| format!("{} is draining", c.info.name));
            continue;
        }
        if !c.resources.accepting {
            let why = c.resources.not_accepting_reason.clone().unwrap_or_else(|| "paused".into());
            busy_reason.get_or_insert_with(|| format!("{} is not accepting work ({why})", c.info.name));
            continue;
        }
        if cap.running >= c.info.max_concurrent_jobs {
            busy_reason.get_or_insert_with(|| format!("{} is at its job limit", c.info.name));
            continue;
        }
        let cores = c.resources.cpu_cores.max(1) as f32;
        let need_cpu = spec.resources.cpu.min(cores);
        if cap.committed_cpu + need_cpu > cores + 0.01 {
            busy_reason.get_or_insert_with(|| format!("{} has no free CPU", c.info.name));
            continue;
        }
        if cap.schedulable_mb < need_mem {
            if short_on_memory.is_none_or(|(m, _)| cap.schedulable_mb > m) {
                short_on_memory = Some((cap.schedulable_mb, c.info.name.as_str()));
            }
            continue;
        }
        let better = match &best {
            None => true,
            Some((b, bcap)) => {
                let (a_left, b_left) = (cap.schedulable_mb - need_mem, bcap.schedulable_mb - need_mem);
                // Worst fit: keep the most headroom everywhere. Near-ties go to
                // the less busy CPU, then the device running fewer jobs.
                let close = a_left.abs_diff(b_left) <= 128;
                if !close {
                    a_left > b_left
                } else if (c.resources.cpu_usage - b.resources.cpu_usage).abs() > 10.0 {
                    c.resources.cpu_usage < b.resources.cpu_usage
                } else {
                    cap.running < bcap.running
                }
            }
        };
        if better {
            best = Some((c, cap));
        }
    }

    if let Some((c, _)) = best {
        return Ok(c.info.device_id.clone());
    }
    if matched == 0 {
        let why = candidates
            .iter()
            .filter(|c| c.online)
            .filter_map(|c| eligible(spec, c.info).err().map(|e| format!("{}: {e}", c.info.name)))
            .collect::<Vec<_>>()
            .join("; ");
        return Err(format!("no online device fits the placement ({why})"));
    }
    if largest_usable < need_mem {
        return Err(format!("needs {need_mem} MB but the largest device has {largest_usable} MB usable"));
    }
    if let Some((free, name)) = short_on_memory {
        return Err(format!("waiting for {need_mem} MB of free memory (most room: {free} MB on {name})"));
    }
    if let Some(r) = busy_reason {
        return Err(r);
    }
    Err(format!("waiting for {need_mem} MB of free memory"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use weft_proto::{AgentInfo, BackendKind, Battery, JobKind, Platform};

    fn info(id: &str, platform: Platform) -> DeviceInfo {
        DeviceInfo {
            device_id: id.into(),
            name: id.into(),
            platform,
            os_version: String::new(),
            arch: "x86_64".into(),
            hostname: id.into(),
            backends: vec![BackendKind::Process],
            agents: vec![],
            tags: vec![],
            max_concurrent_jobs: 8,
            reserve_mb: 512,
            worker_version: "0".into(),
        }
    }

    fn res(total: u64, avail: u64) -> Resources {
        Resources { cpu_cores: 8, mem_total_mb: total, mem_available_mb: avail, accepting: true, ..Default::default() }
    }

    fn spec(mem: u64) -> JobSpec {
        let mut s = JobSpec::shell("x");
        s.resources.mem_mb = mem;
        s
    }

    #[test]
    fn spreads_to_device_with_most_headroom() {
        let (a, b) = (info("a", Platform::Linux), info("b", Platform::Android));
        let (ra, rb) = (res(16_000, 12_000), res(8_000, 6_000));
        let cands = vec![
            Candidate { info: &a, resources: &ra, online: true, draining: false, active: vec![] },
            Candidate { info: &b, resources: &rb, online: true, draining: false, active: vec![] },
        ];
        assert_eq!(place(&spec(1000), &cands, 0, None).unwrap(), "a");
        // Fill "a" with committed reservations: the next job goes to "b".
        let cands = vec![
            Candidate {
                info: &a,
                resources: &ra,
                online: true,
                draining: false,
                active: vec![ActiveJob { mem_mb: 10_000, cpu: 1.0, placed_ms: -100_000 }],
            },
            Candidate { info: &b, resources: &rb, online: true, draining: false, active: vec![] },
        ];
        assert_eq!(place(&spec(1000), &cands, 0, None).unwrap(), "b");
    }

    #[test]
    fn live_memory_and_ramp_are_respected() {
        let a = info("a", Platform::Linux);
        // Plenty of total RAM, but the OS says only 1.5 GB is free right now.
        let r = res(16_000, 1_500);
        let c = Candidate { info: &a, resources: &r, online: true, draining: false, active: vec![] };
        assert_eq!(capacity(&c, 0).schedulable_mb, 988);
        assert!(place(&spec(2000), &[c], 0, None).is_err());

        // A job placed just now is not in telemetry yet: count it anyway.
        let r = res(16_000, 15_000);
        let c = Candidate {
            info: &a,
            resources: &r,
            online: true,
            draining: false,
            active: vec![ActiveJob { mem_mb: 4000, cpu: 1.0, placed_ms: 0 }],
        };
        assert_eq!(capacity(&c, 1_000).schedulable_mb, 15_000 - 512 - 4000);
        assert_eq!(capacity(&c, RAMP_MS + 1).schedulable_mb, 16_000 - 512 - 4000);
    }

    #[test]
    fn constraints_and_reasons() {
        let mut a = info("a", Platform::Linux);
        a.agents.push(AgentInfo { kind: "claude".into(), path: "/bin/claude".into() });
        let phone = info("phone", Platform::Android);
        let (ra, mut rp) = (res(8_000, 8_000), res(8_000, 8_000));
        rp.accepting = false;
        rp.not_accepting_reason = Some("battery 12%".into());
        rp.battery = Some(Battery { percent: 12.0, charging: false });
        let cands = vec![
            Candidate { info: &a, resources: &ra, online: true, draining: false, active: vec![] },
            Candidate { info: &phone, resources: &rp, online: true, draining: false, active: vec![] },
        ];

        let mut s = JobSpec::new(JobKind::Agent { agent: "claude".into(), prompt: "hi".into(), args: vec![] });
        assert_eq!(place(&s, &cands, 0, None).unwrap(), "a");
        s.placement.platform = Some(Platform::Android);
        assert!(place(&s, &cands, 0, None).unwrap_err().contains("claude is not installed"));

        let mut s = spec(100);
        s.placement.device = Some("phone".into());
        assert!(place(&s, &cands, 0, None).unwrap_err().contains("battery 12%"));

        let s = spec(50_000);
        assert!(place(&s, &cands, 0, None).unwrap_err().contains("largest device"));
        assert_eq!(place(&spec(10), &[], 0, None).unwrap_err(), "no devices online");
    }

    #[test]
    fn job_limit_cpu_and_avoid() {
        let mut a = info("a", Platform::Linux);
        a.max_concurrent_jobs = 1;
        let b = info("b", Platform::Linux);
        let r = res(8_000, 8_000);
        let mut rb = res(8_000, 8_000);
        rb.cpu_cores = 2;
        let busy = || vec![ActiveJob { mem_mb: 10, cpu: 1.0, placed_ms: -100_000 }];
        let cands = vec![
            Candidate { info: &a, resources: &r, online: true, draining: false, active: busy() },
            Candidate { info: &b, resources: &rb, online: true, draining: false, active: busy() },
        ];
        let mut s = spec(100);
        s.resources.cpu = 2.0;
        // a is at its job limit; b has 2 cores with 1 committed.
        assert!(place(&s, &cands, 0, None).is_err());
        s.resources.cpu = 1.0;
        assert_eq!(place(&s, &cands, 0, None).unwrap(), "b");
        assert!(place(&s, &cands, 0, Some("b")).is_err());
    }
    #[test]
    fn memory_shortage_is_reported_over_a_paused_device() {
        let (a, phone) = (info("a", Platform::Linux), info("phone", Platform::Android));
        let ra = res(16_000, 1_000);
        let mut rp = res(8_000, 8_000);
        rp.accepting = false;
        let cands = vec![
            Candidate { info: &phone, resources: &rp, online: true, draining: false, active: vec![] },
            Candidate { info: &a, resources: &ra, online: true, draining: false, active: vec![] },
        ];
        let err = place(&spec(2000), &cands, 0, None).unwrap_err();
        assert_eq!(err, "waiting for 2000 MB of free memory (most room: 488 MB on a)");
    }
}