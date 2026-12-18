//! Timing rules: parse cron / every / at and compute the next fire time.
//!
//! Everything here is pure (no clock, no I/O); callers pass `after`.
//!
//! Cron is implemented here rather than pulled from a crate because Mitochondria's
//! daylight-saving rules are specific: a local time that does not exist
//! (spring forward) fires at the first valid minute after the gap, and one
//! that happens twice (fall back) fires once, at its first occurrence. Crates
//! differ on both, so we search in *local* wall-clock time and map each
//! candidate to UTC ourselves.

use std::str::FromStr;

use anyhow::{Result, anyhow, bail};
use chrono::{DateTime, Datelike, LocalResult, NaiveDate, NaiveDateTime, TimeZone, Timelike, Utc};
use chrono_tz::Tz;
use mito_proto::schedule::ScheduleKind;

/// A parsed five-field cron expression.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CronExpr {
    minutes: u64,
    hours: u32,
    dom: u32,
    months: u16,
    dow: u8,
    dom_star: bool,
    dow_star: bool,
}

const MONTHS: [&str; 12] = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS: [&str; 7] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

fn name_or_num(s: &str, names: &[&str], base: u32) -> Result<u32> {
    let l = s.to_ascii_lowercase();
    if let Some(i) = names.iter().position(|n| *n == l) {
        return Ok(i as u32 + base);
    }
    s.parse::<u32>().map_err(|_| anyhow!("bad cron value '{s}'"))
}

/// Parse one field into a bitmask over `min..=max`.
fn field(src: &str, min: u32, max: u32, names: &[&str], name_base: u32) -> Result<(u64, bool)> {
    let mut mask = 0u64;
    let mut star = false;
    for part in src.split(',') {
        let (range, step) = match part.split_once('/') {
            Some((r, s)) => (r, s.parse::<u32>().map_err(|_| anyhow!("bad step in '{part}'"))?),
            None => (part, 1),
        };
        if step == 0 {
            bail!("step must be at least 1 in '{part}'");
        }
        let (lo, hi) = if range == "*" || range == "?" {
            if part == "*" || part == "?" {
                star = true;
            }
            (min, max)
        } else if let Some((a, b)) = range.split_once('-') {
            (name_or_num(a, names, name_base)?, name_or_num(b, names, name_base)?)
        } else {
            let v = name_or_num(range, names, name_base)?;
            if part.contains('/') { (v, max) } else { (v, v) }
        };
        if lo < min || hi > max || lo > hi {
            bail!("'{part}' is outside {min}-{max}");
        }
        let mut v = lo;
        while v <= hi {
            mask |= 1u64 << v;
            v += step;
        }
    }
    Ok((mask, star))
}

impl FromStr for CronExpr {
    type Err = anyhow::Error;

    fn from_str(s: &str) -> Result<Self> {
        let f: Vec<&str> = s.split_whitespace().collect();
        if f.len() != 5 {
            bail!("a cron expression has five fields (minute hour day-of-month month day-of-week), got {}", f.len());
        }
        let (minutes, _) = field(f[0], 0, 59, &[], 0)?;
        let (hours, _) = field(f[1], 0, 23, &[], 0)?;
        let (dom, dom_star) = field(f[2], 1, 31, &[], 0)?;
        let (months, _) = field(f[3], 1, 12, &MONTHS, 1)?;
        // Day of week: 0-7, with both 0 and 7 meaning Sunday.
        let (mut dow, dow_star) = field(f[4], 0, 7, &DAYS, 0)?;
        if dow & (1 << 7) != 0 {
            dow |= 1;
        }
        Ok(CronExpr {
            minutes,
            hours: hours as u32,
            dom: dom as u32,
            months: months as u16,
            dow: (dow & 0x7f) as u8,
            dom_star,
            dow_star,
        })
    }
}

impl CronExpr {
    fn day_matches(&self, d: NaiveDate) -> bool {
        if self.months & (1 << d.month()) == 0 {
            return false;
        }
        let dom_ok = self.dom & (1 << d.day()) != 0;
        let dow_ok = self.dow & (1 << d.weekday().num_days_from_sunday()) != 0;
        // Classic cron: if both are restricted, either may match.
        match (self.dom_star, self.dow_star) {
            (false, false) => dom_ok || dow_ok,
            (false, true) => dom_ok,
            (true, false) => dow_ok,
            (true, true) => true,
        }
    }

    /// First matching wall-clock minute strictly after `after`.
    fn next_local(&self, after: NaiveDateTime) -> Option<NaiveDateTime> {
        let mut day = after.date();
        // Feb 29 needs up to 8 years (1900-style century gaps); 9 is plenty.
        for _ in 0..(366 * 9) {
            if self.day_matches(day) {
                let same_day = day == after.date();
                for h in 0..24u32 {
                    if self.hours & (1 << h) == 0 {
                        continue;
                    }
                    for m in 0..60u32 {
                        if self.minutes & (1 << m) == 0 {
                            continue;
                        }
                        let cand = day.and_hms_opt(h, m, 0)?;
                        if !same_day || cand > after {
                            return Some(cand);
                        }
                    }
                }
            }
            day = day.succ_opt()?;
        }
        None
    }

    /// Next fire strictly after `after` (UTC ms), in `tz`.
    pub fn next_after(&self, after_ms: i64, tz: Tz) -> Option<i64> {
        let mut after = DateTime::<Utc>::from_timestamp_millis(after_ms)?;
        loop {
            let local = after.with_timezone(&tz).naive_local();
            // Search from the start of this minute so seconds do not matter.
            let local = local.with_second(0)?.with_nanosecond(0)?;
            let cand = self.next_local(local)?;
            let utc = local_to_utc(cand, tz)?;
            if utc > after {
                return Some(utc.timestamp_millis());
            }
            // Only reachable around a fall-back overlap; step past it.
            after = utc + chrono::Duration::minutes(1);
        }
    }
}

/// Map a wall-clock time to UTC under the DST rules in the module docs.
pub fn local_to_utc(naive: NaiveDateTime, tz: Tz) -> Option<DateTime<Utc>> {
    match tz.from_local_datetime(&naive) {
        LocalResult::Single(t) => Some(t.with_timezone(&Utc)),
        LocalResult::Ambiguous(first, _) => Some(first.with_timezone(&Utc)),
        LocalResult::None => {
            // In a gap: the first valid minute after it.
            let mut n = naive;
            for _ in 0..(24 * 60) {
                n += chrono::Duration::minutes(1);
                if let LocalResult::Single(t) | LocalResult::Ambiguous(t, _) = tz.from_local_datetime(&n) {
                    return Some(t.with_timezone(&Utc));
                }
            }
            None
        }
    }
}

pub fn parse_tz(name: &str) -> Result<Tz> {
    name.parse::<Tz>().map_err(|_| anyhow!("unknown timezone '{name}' (use an IANA name like Asia/Kolkata)"))
}

/// The coordinator host's local zone, or UTC when it cannot be detected.
pub fn default_timezone() -> String {
    iana_time_zone::get_timezone().ok().filter(|z| z.parse::<Tz>().is_ok()).unwrap_or_else(|| "UTC".into())
}

/// "30s", "5m", "6h", "1d", "1h30m" or a bare number of seconds, in ms.
pub fn parse_interval_ms(s: &str) -> Result<i64> {
    let s = s.trim();
    if s.is_empty() {
        bail!("empty interval");
    }
    if let Ok(n) = s.parse::<u64>() {
        return Ok(n as i64 * 1000);
    }
    let mut total = 0i64;
    let mut num = String::new();
    for ch in s.chars() {
        if ch.is_ascii_digit() {
            num.push(ch);
        } else {
            let n: i64 = num.parse().map_err(|_| anyhow!("bad interval '{s}' (try 30m, 6h, 1d)"))?;
            num.clear();
            total += n * match ch {
                's' => 1,
                'm' => 60,
                'h' => 3600,
                'd' => 86400,
                'w' => 604800,
                _ => bail!("bad interval unit '{ch}' in '{s}' (use s, m, h, d)"),
            };
        }
    }
    if !num.is_empty() || total == 0 {
        bail!("bad interval '{s}' (try 30m, 6h, 1d)");
    }
    Ok(total * 1000)
}

/// An `at` timestamp: RFC 3339, or a local time (`2026-12-17T09:00[:00]`,
/// optionally with a space) in `tz`.
pub fn parse_at_ms(s: &str, tz: Tz) -> Result<i64> {
    let s = s.trim();
    if let Ok(t) = DateTime::parse_from_rfc3339(s) {
        return Ok(t.timestamp_millis());
    }
    for fmt in ["%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"] {
        if let Ok(n) = NaiveDateTime::parse_from_str(s, fmt) {
            return local_to_utc(n, tz).map(|t| t.timestamp_millis()).ok_or_else(|| anyhow!("'{s}' does not exist in {tz}"));
        }
    }
    bail!("cannot read time '{s}' (use 2026-12-17T09:00 or RFC 3339)")
}

/// Check a timing rule and return it normalised.
pub fn validate(kind: ScheduleKind, expr: &str, tz: &str) -> Result<()> {
    let tz = parse_tz(tz)?;
    match kind {
        ScheduleKind::Cron => {
            expr.parse::<CronExpr>()?;
        }
        ScheduleKind::Every => {
            if parse_interval_ms(expr)? < 1000 {
                bail!("the interval must be at least 1s");
            }
        }
        ScheduleKind::At => {
            parse_at_ms(expr, tz)?;
        }
    }
    Ok(())
}

/// The next nominal fire strictly after `after_ms`.
///
/// `anchor_ms` is when an `every` schedule started counting; fires land on
/// `anchor + k*interval`, so a long outage never produces a backlog.
/// For `at` it is the timestamp itself if still ahead, else `None`.
pub fn next_fire(kind: ScheduleKind, expr: &str, tz: &str, anchor_ms: i64, after_ms: i64) -> Result<Option<i64>> {
    let tz = parse_tz(tz)?;
    Ok(match kind {
        ScheduleKind::Cron => expr.parse::<CronExpr>()?.next_after(after_ms, tz),
        ScheduleKind::Every => {
            let iv = parse_interval_ms(expr)?;
            let from = after_ms.max(anchor_ms);
            let k = (from - anchor_ms) / iv + 1;
            Some(anchor_ms + k * iv)
        }
        ScheduleKind::At => {
            let t = parse_at_ms(expr, tz)?;
            (t > after_ms).then_some(t)
        }
    })
}

/// Smallest gap between the next `n` fires after `after_ms` (for the agent minimum-interval rule).
pub fn min_gap_ms(kind: ScheduleKind, expr: &str, tz: &str, anchor_ms: i64, after_ms: i64, n: usize) -> Result<Option<i64>> {
    let mut prev = match next_fire(kind, expr, tz, anchor_ms, after_ms)? {
        Some(t) => t,
        None => return Ok(None),
    };
    let mut best: Option<i64> = None;
    for _ in 0..n {
        let Some(t) = next_fire(kind, expr, tz, anchor_ms, prev)? else { break };
        best = Some(best.map_or(t - prev, |b| b.min(t - prev)));
        prev = t;
    }
    Ok(best)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utc(s: &str) -> i64 {
        DateTime::parse_from_rfc3339(s).unwrap().timestamp_millis()
    }

    fn fire(expr: &str, tz: &str, after: &str) -> String {
        let t = next_fire(ScheduleKind::Cron, expr, tz, 0, utc(after)).unwrap().unwrap();
        DateTime::<Utc>::from_timestamp_millis(t).unwrap().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
    }

    #[test]
    fn cron_basics() {
        assert_eq!(fire("0 2 * * *", "UTC", "2026-12-16T10:00:00Z"), "2026-12-17T02:00:00Z");
        assert_eq!(fire("*/15 * * * *", "UTC", "2026-12-16T10:07:30Z"), "2026-12-16T10:15:00Z");
        // Strictly after: an exact hit moves to the next.
        assert_eq!(fire("0 2 * * *", "UTC", "2026-12-17T02:00:00Z"), "2026-12-18T02:00:00Z");
        // 2026-12-16 is a Wednesday; weekdays at 9.
        assert_eq!(fire("0 9 * * 1-5", "UTC", "2026-12-18T10:00:00Z"), "2026-12-21T09:00:00Z");
        assert_eq!(fire("30 8 1,15 * *", "UTC", "2026-12-16T00:00:00Z"), "2027-01-01T08:30:00Z");
        assert_eq!(fire("0 0 * jan mon", "UTC", "2026-12-16T00:00:00Z"), "2027-01-01T00:00:00Z".replace("01-01", "01-04"));
        assert_eq!(fire("0 0 29 2 *", "UTC", "2026-12-16T00:00:00Z"), "2028-02-29T00:00:00Z");
        // Sunday as 0 and 7.
        assert_eq!(fire("0 12 * * 7", "UTC", "2026-12-16T00:00:00Z"), "2026-12-20T12:00:00Z");
    }

    #[test]
    fn dom_and_dow_are_ored_when_both_restricted() {
        // The 17th or any Friday.
        assert_eq!(fire("0 0 17 * 5", "UTC", "2026-12-15T00:00:00Z"), "2026-12-17T00:00:00Z");
        assert_eq!(fire("0 0 17 * 5", "UTC", "2026-12-17T00:00:00Z"), "2026-12-18T00:00:00Z");
    }

    #[test]
    fn cron_rejects_garbage() {
        for bad in ["", "* * * *", "61 * * * *", "* 24 * * *", "*/0 * * * *", "a b c d e", "5-1 * * * *"] {
            assert!(bad.parse::<CronExpr>().is_err(), "{bad}");
        }
    }

    #[test]
    fn cron_in_a_non_utc_zone() {
        // Kolkata is UTC+5:30 with no DST.
        assert_eq!(fire("0 2 * * *", "Asia/Kolkata", "2026-12-16T00:00:00Z"), "2026-12-15T20:30:00Z".replace("12-15", "12-16"));
    }

    #[test]
    fn dst_spring_forward_fires_at_the_next_valid_minute() {
        // US Eastern, 2026-03-08: 02:00 -> 03:00. 02:30 does not exist.
        let tz = "America/New_York";
        // 02:30 local on the 8th fires at 03:00 EDT = 07:00Z.
        assert_eq!(fire("30 2 * * *", tz, "2026-03-08T05:00:00Z"), "2026-03-08T07:00:00Z");
        // The day before it is normal: 02:30 EST = 07:30Z.
        assert_eq!(fire("30 2 * * *", tz, "2026-03-07T05:00:00Z"), "2026-03-07T07:30:00Z");
        // After the gap fire, the next is the following day (EDT 06:30Z), not a repeat.
        assert_eq!(fire("30 2 * * *", tz, "2026-03-08T07:00:00Z"), "2026-03-09T06:30:00Z");
        // A "0 3" job does not double up with the shifted 02:30 one.
        assert_eq!(fire("0 3 * * *", tz, "2026-03-08T05:00:00Z"), "2026-03-08T07:00:00Z");
    }

    #[test]
    fn dst_fall_back_fires_once() {
        // US Eastern, 2026-11-01: 02:00 EDT -> 01:00 EST, so 01:30 happens twice.
        let tz = "America/New_York";
        // First 01:30 is EDT = 05:30Z.
        assert_eq!(fire("30 1 * * *", tz, "2026-11-01T00:00:00Z"), "2026-11-01T05:30:00Z");
        // After it fired, the repeated 01:30 EST (06:30Z) must not fire; next is the 2nd.
        assert_eq!(fire("30 1 * * *", tz, "2026-11-01T05:30:00Z"), "2026-11-02T06:30:00Z");
        // Even asked from inside the repeated hour.
        assert_eq!(fire("30 1 * * *", tz, "2026-11-01T06:10:00Z"), "2026-11-02T06:30:00Z");
        // Hourly jobs run once per wall-clock hour too (no double 01:00).
        let mut t = utc("2026-11-01T04:00:00Z");
        let mut seen = vec![];
        for _ in 0..4 {
            t = next_fire(ScheduleKind::Cron, "0 * * * *", tz, 0, t).unwrap().unwrap();
            seen.push(DateTime::<Utc>::from_timestamp_millis(t).unwrap().to_rfc3339_opts(chrono::SecondsFormat::Secs, true));
        }
        assert_eq!(seen, ["2026-11-01T05:00:00Z", "2026-11-01T07:00:00Z", "2026-11-01T08:00:00Z", "2026-11-01T09:00:00Z"]);
    }

    #[test]
    fn every_counts_from_the_anchor_and_never_replays_a_backlog() {
        let anchor = utc("2026-12-16T00:00:00Z");
        let h6 = 6 * 3600 * 1000;
        let n = |after| next_fire(ScheduleKind::Every, "6h", "UTC", anchor, after).unwrap().unwrap();
        assert_eq!(n(anchor), anchor + h6);
        assert_eq!(n(anchor + h6), anchor + 2 * h6);
        // Down for three days: the next slot is the first one after now.
        assert_eq!(n(anchor + 3 * 24 * 3600 * 1000 + 1), anchor + 3 * 24 * 3600 * 1000 + h6);
    }

    #[test]
    fn at_fires_once() {
        let t = utc("2026-12-17T09:00:00Z");
        assert_eq!(next_fire(ScheduleKind::At, "2026-12-17T09:00:00Z", "UTC", 0, t - 1).unwrap(), Some(t));
        assert_eq!(next_fire(ScheduleKind::At, "2026-12-17T09:00:00Z", "UTC", 0, t).unwrap(), None);
        // Local times use the schedule's zone.
        assert_eq!(parse_at_ms("2026-12-17T09:00", parse_tz("Asia/Kolkata").unwrap()).unwrap(), utc("2026-12-17T03:30:00Z"));
    }

    #[test]
    fn intervals_parse() {
        assert_eq!(parse_interval_ms("30s").unwrap(), 30_000);
        assert_eq!(parse_interval_ms("6h").unwrap(), 6 * 3_600_000);
        assert_eq!(parse_interval_ms("1h30m").unwrap(), 90 * 60_000);
        assert_eq!(parse_interval_ms("90").unwrap(), 90_000);
        for bad in ["", "m", "5x", "0s", "1h5"] {
            assert!(parse_interval_ms(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn min_gap_catches_fast_cron() {
        let g = min_gap_ms(ScheduleKind::Cron, "*/2 * * * *", "UTC", 0, 0, 5).unwrap().unwrap();
        assert_eq!(g, 120_000);
        let g = min_gap_ms(ScheduleKind::Cron, "0 * * * *", "UTC", 0, 0, 5).unwrap().unwrap();
        assert_eq!(g, 3_600_000);
    }
}
