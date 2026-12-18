//! `mito-worker stress`: a synthetic workload that holds real memory and
//! burns CPU, for exercising placement and limits without real agents.

use std::time::{Duration, Instant};

/// Allocate `mb` megabytes (touching every page so it is resident), growing
/// over `ramp_secs`, keep `busy` threads spinning, and hold for `secs`,
/// printing "tick N" every `tick_ms` if set (visible progress).
pub fn run(mb: u64, secs: u64, ramp_secs: u64, busy: u32, tick_ms: u64) {
    let stop = Instant::now() + Duration::from_secs(secs);
    let mut spinners = Vec::new();
    for _ in 0..busy {
        spinners.push(std::thread::spawn(move || {
            let mut x = 0u64;
            while Instant::now() < stop {
                for i in 0..100_000u64 {
                    x = x.wrapping_mul(6364136223846793005).wrapping_add(i);
                }
                std::hint::black_box(x);
            }
        }));
    }

    const STEP: u64 = 16;
    let steps = (mb / STEP).max(1);
    let pause = Duration::from_millis(ramp_secs * 1000 / steps);
    let mut blocks: Vec<Vec<u8>> = Vec::new();
    let mut held = 0;
    while held < mb {
        let take = STEP.min(mb - held);
        let mut block = vec![0u8; (take * 1024 * 1024) as usize];
        for page in block.chunks_mut(4096) {
            page[0] = 1;
        }
        blocks.push(block);
        held += take;
        println!("holding {held} MB");
        if !pause.is_zero() {
            std::thread::sleep(pause);
        }
    }
    let mut tick = 0u64;
    while Instant::now() < stop {
        if tick_ms > 0 {
            tick += 1;
            println!("tick {tick}");
            std::thread::sleep(Duration::from_millis(tick_ms));
        } else {
            std::thread::sleep(Duration::from_millis(100));
        }
    }
    std::hint::black_box(&blocks);
    for s in spinners {
        let _ = s.join();
    }
    println!("done");
}

/// `mito-worker tty-probe`: prints whether stdin and stdout are terminals,
/// then echoes each line it is sent as `got:LINE` until `quit` or the end of
/// its input.
pub fn tty_probe() {
    use std::io::{BufRead, IsTerminal, Write};
    println!("tty-probe stdin_tty={} stdout_tty={}", std::io::stdin().is_terminal(), std::io::stdout().is_terminal());
    let _ = std::io::stdout().flush();
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        let line = line.trim_end_matches('\r');
        if line == "quit" {
            break;
        }
        println!("got:{line}");
        let _ = std::io::stdout().flush();
    }
    println!("probe-done");
}
