import type { ReactNode } from "react";
import { Arrow, Check, Download, Github, Logo } from "./icons";
import { GithubStars, MobileMenu, ThemeToggle } from "./site-client";
import { AppDemo } from "./loom-demo";
import { ProductTour } from "./walkthrough";
import { OsDownload } from "./os-download";
import { MARKS } from "./platform-marks";
import { TerminalsShowcase } from "./terminals";
import { AgentChip } from "./agent-mark";
import { Pixel } from "./pixel";
import {
  BatteryClip,
  CleanClip,
  HostClip,
  JobsClip,
  JoinClip,
  McpClip,
  MoveClip,
  PatchClip,
  PlaceClip,
  ShareClip,
  StreamClip,
  TermClip,
} from "./demos";
import { DOWNLOADS, RELEASES, REPO, VERSION } from "@/lib/site";

/* ---------------- shared bits ---------------- */

function SecHead({ label, children, lede }: { label: string; children: ReactNode; lede?: ReactNode }) {
  return (
    <div className="pad reveal py-16 sm:py-20">
      <div className="label">{label}</div>
      <h2 className="h-sec mt-5 max-w-3xl">{children}</h2>
      {lede && <p className="lede mt-5 max-w-xl">{lede}</p>}
    </div>
  );
}

function Cell({ clip, title, children }: { clip?: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="reveal">
      {clip}
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

/* ---------------- header ---------------- */

export function Header() {
  const nav = [
    ["#how", "How it works"],
    ["#product", "Product"],
    ["#terminals", "Terminals"],
    ["#phone", "Phones"],
    ["#developers", "Developers"],
    ["#faq", "FAQ"],
  ];
  return (
    <header className="site-header">
      <nav className="site-nav flex items-center gap-6 px-5 sm:px-6">
        <a href="#" className="site-logo flex items-center gap-2 text-hi" aria-label="Mitochondria, back to top">
          <Logo className="size-[22px]" />
          <span className="text-[16px] font-semibold tracking-tight">mitochondria</span>
        </a>
        <ul className="hidden items-center gap-0.5 text-[13.5px] md:flex">
          {nav.map(([h, l]) => (
            <li key={h}>
              <a href={h} className="nav-link">
                {l}
              </a>
            </li>
          ))}
        </ul>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <a href={REPO} className="btn sm on-sky hidden sm:inline-flex" target="_blank" rel="noreferrer">
            <Github className="size-4" /> GitHub
            <GithubStars repo={REPO} />
          </a>
          <a href="#download" className="btn sm primary">
            Download
          </a>
          <MobileMenu links={nav} extra={[[REPO, "GitHub"]]} />
        </div>
      </nav>
      <div className="beta-banner" role="region" aria-label="Announcement">
        <span className="beta-tag">Beta</span>
        <strong>Mitochondria Beta is out.</strong>
        <span className="beta-more">Run your coding agents across every device you own. Free and open source.</span>
        <a href="#download">
          Check it <Arrow className="size-3.5" />
        </a>
      </div>
    </header>
  );
}

/* ---------------- hero ---------------- */

export function Hero() {
  const platforms = [
    { k: "windows" as const, label: "windows" },
    { k: "mac" as const, label: "macos" },
    { k: "linux" as const, label: "linux" },
    { k: "android" as const, label: "android" },
  ];
  return (
    <>
      <section className="hero-sky relative isolate z-10 px-5 pt-30 pb-20 text-center [container-type:inline-size] sm:px-8 sm:pt-32 sm:pb-24">
        <div className="avail mx-auto max-sm:gap-x-3">
          <span className="text-mut">available on</span>
          {platforms.map(({ k, label }, i) => {
            const M = MARKS[k];
            return (
              <span key={k} className="flex items-center gap-1.5" title={label}>
                {i > 0 && <span className="mx-1 text-faint max-sm:hidden">·</span>}
                <M size={15} /> <span className="max-sm:sr-only">{label}</span>
              </span>
            );
          })}
        </div>
        <h1 className="h-meet mx-auto mt-10 flex flex-wrap items-center justify-center gap-x-[0.22em] sm:flex-nowrap sm:whitespace-nowrap">
          <span className="g first">meet</span>
          <span className="relative inline-flex">
            <Pixel name="mito" height="0.78em" label="the Mitochondria mascot" />
            <svg viewBox="0 0 20 20" className="absolute -top-[0.28em] -right-[0.22em] h-[0.42em] w-[0.42em]" aria-hidden>
              <g stroke="#f0642a" strokeWidth="2.4" strokeLinecap="square">
                <line className="spark" x1="4" y1="9" x2="4" y2="3" />
                <line className="spark" x1="10" y1="11" x2="15" y2="6" />
                <line className="spark" x1="11" y1="17" x2="18" y2="17" />
              </g>
            </svg>
          </span>
          <span className="g">
            mitochondria<span className="dot">.</span>
          </span>
        </h1>
        {/* two lines, a little wider than the headline above */}
        <p className="hero-sub mx-auto mt-8 max-w-[min(100%,80cqi,1000px)] text-[clamp(17px,1.95cqi,23px)]">
          Your laptop has work to do. Let your other machines handle the <span className="whitespace-nowrap"><AgentChip agent="claude" />,</span>{" "}
          <span className="whitespace-nowrap"><AgentChip agent="codex" />,</span> <AgentChip agent="gemini" /> or{" "}
          <span className="whitespace-nowrap"><AgentChip agent="opencode" /> agents.</span>
        </p>

        <div className="mt-10">
          <OsDownload />
        </div>
        <p className="mt-6 text-[14px] text-mut">
          Free and{" "}
          <a href={REPO} target="_blank" rel="noreferrer" className="underline decoration-current/30 underline-offset-4 hover:text-hi">
            open source
          </a>
          . Runs on the devices you already own, and your code never leaves them.
        </p>
      </section>
    </>
  );
}

/** The desktop app's Home page, being used, on its own stage. */
export function LoomStage() {
  return (
    <div className="stage silver rule px-4 pt-14 pb-14 sm:px-14 sm:pt-20 sm:pb-20">
      <div className="reveal">
        <AppDemo clip="home" className="mx-auto max-w-[1180px]" />
      </div>
    </div>
  );
}

/* ---------------- how it works ---------------- */

const STEPS_AGENTS = [
  ["01", "pairs", "Every device joins with a 6-digit code and reports its memory, CPU, battery and installed agents."],
  ["02", "plans", "Claude Code on your laptop asks Mitochondria what's free, then hands out the work."],
  ["03", "places", "Each agent lands on the device with the most room after placing it, never one that's squeezed."],
  ["04", "streams", "Transcripts and output stream back live. Open any agent's terminal and type into it."],
  ["05", "returns", "Each agent worked on its own copy. You get one patch per agent and apply it where you are."],
];

function Timeline({ steps, title }: { steps: string[][]; title: string }) {
  return (
    <div className="win reveal mx-auto max-w-[620px]">
      <div className="win-bar">
        <Logo className="size-3.5 opacity-75" />
        {title}
      </div>
      <div className="px-5 py-2">
        {steps.map(([n, tag, sub], i) => (
          <div key={n} className={`grid grid-cols-[54px_1fr] gap-4 py-3.5 ${i ? "border-t border-line" : ""}`}>
            <span className="font-mono text-[12px] leading-[1.6] text-faint">{n}</span>
            <div>
              <span className={`tag ${i > 2 ? "bg-chip! text-mut!" : ""}`}>{tag}</span>
              <p className="mt-1 text-[12.5px] text-mut">{sub}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function How() {
  return (
    <section id="how" className="rule scroll-mt-16">
      <SecHead
        label="how it works"
        lede="Your orchestrator stays on your laptop. Its sub-agents run wherever there's room, and their work comes back to you."
      >
        From one laptop to every device.
        <br />
        <span className="dim">Five steps, one network.</span>
      </SecHead>

      <div className="stage rule px-5 py-14 sm:px-12 sm:py-20">
        <Timeline steps={STEPS_AGENTS} title="How Mitochondria runs your agents" />
      </div>

      <div className="cells c3 rule">
        <Cell clip={<PlaceClip />} title="Most room wins">
          Mitochondria places each job where the most headroom is left after placing it, so no machine gets squeezed.
        </Cell>
        <Cell clip={<StreamClip />} title="Live, from anywhere">
          Output streams back the moment it&apos;s written, to the desktop app, the web dashboard or your phone.
        </Cell>
        <Cell clip={<MoveClip />} title="Devices drop, work doesn't">
          A device gone for 30 seconds has its jobs re-queued elsewhere. If it comes back, its stale copy is stopped.
        </Cell>
      </div>
    </section>
  );
}

/* ---------------- product ---------------- */

export function Product() {
  return (
    <section id="product" className="rule scroll-mt-16">
      <SecHead label="the product" lede="Loom shows every agent and the sub-agents it spawned, on every device, with each one's transcript as it works.">
        See every agent.
        <br />
        <span className="dim">Wherever it runs.</span>
      </SecHead>

      <div className="stage blue rule px-5 py-14 sm:px-12 sm:py-20">
        <ProductTour />
      </div>

      <div className="cells c3 rule">
        <Cell clip={<TermClip />} title="A terminal for any agent">
          Codex, Claude, or any interactive tool runs in a real terminal. Watch it and type into it from any device, or use mito attach.
        </Cell>
        <Cell clip={<PatchClip />} title="Changes come back as a patch">
          Every job works on a fresh copy. Mitochondria records exactly what changed, and mito apply merges it where you are.
        </Cell>
        <Cell clip={<JobsClip />} title="Waits with a reason">
          A job that can&apos;t run yet says why, in plain words, and starts the moment memory frees up.
        </Cell>
      </div>
    </section>
  );
}

/* ---------------- terminals ---------------- */

export function Terminals() {
  return (
    <section id="terminals" className="rule scroll-mt-16">
      <SecHead
        label="terminals"
        lede="Pick Claude Code, Codex, Gemini, OpenCode or a shell, pick a device, and type into it from the desktop app or your phone. Agents already working anywhere sit beside them, live."
      >
        Every agent&apos;s terminal.
        <br />
        <span className="dim">On every device, in one window.</span>
      </SecHead>
      <div className="stage rule px-4 py-14 sm:px-10 sm:py-20">
        <TerminalsShowcase />
      </div>
    </section>
  );
}

/* ---------------- phone ---------------- */

function Toggle() {
  return (
    <span className="relative inline-flex h-[22px] w-[38px] rounded-full bg-[#34c77b]">
      <span className="absolute top-[2px] left-[18px] size-[18px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/.2)]" />
    </span>
  );
}

/* The phone app in light mode: the way people actually see it, white and quiet. */
function PhoneMock() {
  const card = "rounded-[18px] bg-white p-3.5 shadow-[0_1px_2px_rgb(20_20_30/.06),0_0_0_1px_rgb(20_20_30/.05)]";
  const sub = "text-[11.5px] text-[#7b7d86]";
  return (
    <div className="reveal mx-auto w-[290px] rounded-[54px] bg-[linear-gradient(150deg,#e9e9ec,#c9c9ce_30%,#dcdce0_70%,#f4f4f6)] p-2.5 shadow-[0_0_0_1px_rgb(20_20_30/.08),0_50px_100px_-40px_rgb(40_40_60/.45)]">
      <div className="h-[560px] overflow-hidden rounded-[46px] bg-[#f6f6f3] px-3.5 pt-3.5 text-[#121211]">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center px-3 text-[13px] font-semibold">
          <span>9:41</span>
          <span className="h-7 w-[92px] rounded-full bg-black" />
          <span className="text-right font-mono text-[11px]">72%</span>
        </div>
        <div className="px-1.5 pt-6 pb-4">
          <small className="text-[12px] text-[#7b7d86]">Mitochondria</small>
          <div className="text-[22px] font-semibold">This phone</div>
        </div>
        <div className="space-y-2">
          <div className={card}>
            <div className="flex items-center justify-between text-[13.5px] font-medium">
              Share this phone <Toggle />
            </div>
            <p className={`mt-1 ${sub}`}>Running 1 job · stops below 30%</p>
          </div>
          <div className={card}>
            <div className="flex justify-between text-[13.5px] font-medium">
              Mitochondria may use <span className="font-mono">2.0 GB</span>
            </div>
            <div className="relative mt-3 h-1.5 rounded-full bg-[#ececea]">
              <span className="absolute inset-y-0 left-0 w-[26%] rounded-full bg-[#121211]" />
              <span className="absolute top-1/2 left-[26%] size-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_1px_4px_rgb(0_0_0/.25)]" />
            </div>
            <p className="mt-2 font-mono text-[10px] text-[#7b7d86]">0.6 GB in use · 7.6 GB total</p>
          </div>
          <div className={card}>
            <div className="flex items-center justify-between text-[13.5px] font-medium">
              Terminals
              <span className="flex -space-x-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/agents/claudecode-color.svg" alt="" width={18} height={18} className="rounded-full bg-white ring-2 ring-white" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/agents/codex-color.svg" alt="" width={18} height={18} className="rounded-full bg-white ring-2 ring-white" />
              </span>
            </div>
            <p className={`mt-1 ${sub}`}>Claude Code on desktop · Codex on macbook</p>
          </div>
          <div className={card}>
            <div className="flex items-center justify-between text-[13.5px] font-medium">
              Linux box <span className="rounded-md bg-[#f0f0ee] px-1.5 py-0.5 font-mono text-[10px]">Ubuntu 24.04</span>
            </div>
            <p className={`mt-1 ${sub}`}>apt, npm, python and git, on the phone</p>
          </div>
          <div className={`${card} flex items-center justify-between`}>
            <span className="text-[13.5px] font-medium">Storage</span>
            <span className="rounded-full bg-[#121211] px-3 py-1 text-[11px] font-medium text-white">Clear 412 MB</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PhoneSection() {
  return (
    <section id="phone" className="rule scroll-mt-16">
      <SecHead
        label="android"
        lede="Install the app, type the code, turn on Share this phone. It runs jobs in the background, and its Linux box gives them a real Ubuntu."
      >
        Your phone is a worker.
        <br />
        <span className="dim">Not just a remote.</span>
      </SecHead>

      <div className="stage rule px-5 py-14 sm:px-12 sm:py-20">
        <PhoneMock />
      </div>

      <div className="cells c3 rule">
        <Cell clip={<BatteryClip />} title="Battery comes first">
          It stops taking work below the level you choose, or only runs while charging. Android always keeps some memory for itself.
        </Cell>
        <Cell clip={<ShareClip />} title="You set what it gives">
          Choose how much of its RAM Mitochondria may use, from the phone or any other device. Running jobs are never cut off.
        </Cell>
        <Cell clip={<CleanClip />} title="Clear the cache anywhere">
          Finished workspaces, Linux box package caches and temp files, cleared in one tap, from the phone or your laptop.
        </Cell>
      </div>
    </section>
  );
}

/* ---------------- small things ---------------- */

export function SmallThings() {
  return (
    <section className="rule">
      <SecHead label="the details">The small things, done right.</SecHead>
      <div className="cells c3 rule">
        <Cell title="Results are never dropped">A worker that loses its connection keeps going and replays its output when it&apos;s back.</Cell>
        <Cell title="Killed as a unit">Cancel, timeout or memory limit stops the whole process tree, on Windows, Linux and Android.</Cell>
        <Cell title="Restarts lose nothing">Jobs and history live in SQLite. Running jobs re-attach when the coordinator comes back.</Cell>
      </div>
      <div className="cells c3 rule">
        <Cell title="Any agent, detected">Claude, Codex, OpenCode, Gemini and Aider are found on each device. Register any other CLI.</Cell>
        <Cell title="Scheduled work">Cron, intervals or one-off. Only while charging, or above a battery level. Never replays a backlog.</Cell>
        <Cell title="Alerts where you are">History, job stats, Prometheus metrics, and alerts to ntfy, Discord, Slack or any webhook.</Cell>
      </div>
    </section>
  );
}

/* ---------------- developers ---------------- */

const CMDS: [string, string][] = [
  ["mito mcp install", "your agents call mito themselves"],
  ['mito agent claude "triage new issues" --repo …', "fresh clone, patch back"],
  ["mito run --mem 4096 --timeout 1800 -- make -j8", "reserve 4 GB, stop after 30 minutes"],
  ['mito run --linux-box "npm test"', "only on a phone with a box"],
  ["mito attach <id>", "type into a running agent"],
  ["mito share pixel-8 --mem 2G", "what Mitochondria may use there"],
  ["mito clean pixel-8", "clear its cache"],
  ["mito runs", "every session, and whether it's still there"],
  ["mito standby desktop", "who takes over if this laptop goes"],
];

export function Developers() {
  return (
    <section id="developers" className="rule scroll-mt-16">
      <SecHead label="for developers" lede="Everything the apps do, you can do from your shell, from inside an agent over MCP, or over HTTP.">
        A CLI, an MCP server and an API.
        <br />
        <span className="dim">Script all of it.</span>
      </SecHead>
      <div className="stage silver rule px-5 py-14 sm:px-12 sm:py-20">
        <div className="win reveal mx-auto max-w-[760px]">
          <div className="win-bar">
            <Logo className="size-3.5 opacity-75" /> mito
          </div>
          <pre className="overflow-x-auto px-5 py-4 font-mono text-[12.5px] leading-[1.75] max-sm:px-4 max-sm:text-[12px] max-sm:break-words max-sm:whitespace-pre-wrap">
            {CMDS.map(([c, n]) => (
              <span key={c} className="block [&:not(:first-child)]:mt-2">
                <span className="block text-faint"># {n}</span>
                <span className="text-faint">$ </span>
                <span className="text-hi">{c}</span>
              </span>
            ))}
          </pre>
        </div>
      </div>
      <div className="cells c3 rule">
        <Cell title="MCP for any agent">
          mito_devices, mito_spawn_agent, mito_run, mito_diff, mito_peers, mito_send, mito_inbox, mito_adopt and more. One line adds them to
          Claude Code, Codex, Gemini CLI and OpenCode: mito mcp install
        </Cell>
        <Cell title="An honest API">REST for jobs, devices and schedules, a live event stream, and metrics at /api/metrics.</Cell>
        <Cell title="Built in Rust">One small worker per device. Tokio, axum and SQLite on the coordinator. No runtime to install.</Cell>
      </div>
    </section>
  );
}

/* ---------------- honest ---------------- */

export function Honest() {
  return (
    <section className="rule">
      <SecHead label="honest by design">
        What Mitochondria is not.
        <br />
        <span className="dim">So you know what you&apos;re getting.</span>
      </SecHead>
      <div className="cells c3 rule">
        <Cell title="Not pooled RAM">
          Nothing turns 16 GB here and 8 GB there into one 24 GB machine. Every job is one process on one device. Mitochondria spreads
          many of them.
        </Cell>
        <Cell title="Not a cloud">
          Your coordinator runs on one of your machines. Agents use each device&apos;s own login. Your code stays on your
          devices.
        </Cell>
        <Cell title="Not free compute">
          Devices still use power and battery. Mitochondria uses the capacity you already have, within the limits you set.
        </Cell>
      </div>
    </section>
  );
}

/* ---------------- download ---------------- */

export function DownloadSection() {
  const items = [
    { k: "windows" as const, Icon: MARKS.windows },
    { k: "mac" as const, Icon: MARKS.mac },
    { k: "linux" as const, Icon: MARKS.linux },
    { k: "android" as const, Icon: MARKS.android },
  ];
  return (
    <section id="download" className="rule scroll-mt-16">
      <SecHead
        label={`download · v${VERSION}`}
        lede={
          <>
            Free and open source under Apache-2.0. One computer starts the network, the others join with a code. Installers
            aren&apos;t code-signed yet, so Windows and macOS warn the first time.
          </>
        }
      >
        Install it on everything.
        <br />
        <span className="dim">Start with two.</span>
      </SecHead>
      <div className="cells c4 rule">
        {items.map(({ k, Icon }) => {
          const d = DOWNLOADS[k];
          return (
            <div key={k} className="reveal flex flex-col">
              <Icon size={26} className="text-hi" />
              <h3 className="mt-6">{d.label}</h3>
              <p>{d.note}</p>
              <a href={d.href} className="btn mt-6 w-full">
                <Download className="size-4" /> {k === "android" ? "Get the app" : "Desktop app"}
              </a>
              {d.cli && (
                <a href={d.cli.href} className="mt-3 truncate text-center font-mono text-[11px] text-faint transition-colors hover:text-hi">
                  {d.cli.file}
                </a>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ---------------- get started ---------------- */

export function GetStarted() {
  return (
    <section id="get-started" className="rule scroll-mt-16">
      <SecHead label="get started">
        Put your devices to work.
        <br />
        <span className="dim">Three minutes, start to finish.</span>
      </SecHead>
      <div className="cells c3 rule">
        <Cell clip={<HostClip />} title="1 · Start a network">
          Open the desktop app on one computer and choose Start a network here.
        </Cell>
        <Cell clip={<JoinClip />} title="2 · Add your devices">
          On every other laptop, desktop or phone, choose Join a network and type the code. Same Wi-Fi finds itself.
        </Cell>
        <Cell clip={<McpClip />} title="3 · Hand it to your agent">
          One command gives Claude Code, Codex, Gemini CLI and OpenCode every device to work with. Or just use mito run.
        </Cell>
      </div>
    </section>
  );
}

/* ---------------- faq ---------------- */

const FAQ: [string, string][] = [
  ["Does Mitochondria combine the RAM of my devices?", "No. Every job runs as one process on one device. Mitochondria spreads many jobs across your devices so none of them gets squeezed, which is what slows a single laptop down when several agents run at once."],
  ["Which agents work?", "Claude Code, Codex, OpenCode, Gemini and Aider are detected automatically on each device. Any other CLI can be registered. Mitochondria only sends an agent to a device that has it installed. mito mcp install lets Claude Code, Codex, Gemini CLI and OpenCode use it themselves."],
  ["Do my API keys or code go through Mitochondria's servers?", "No. There is no Mitochondria account and no server of ours in the middle. Jobs, code and logs go straight between your own devices, the coordinator runs on one of your machines, and each agent uses the login of the device it runs on."],
  ["What happens if a device goes offline?", "Its jobs keep running and buffer their output. If it's gone longer than 30 seconds, the jobs restart on another device. When it returns, it's told to stop the stale copy."],
  ["What if my laptop sleeps or closes?", "Choose a standby, a device running the desktop app (mito standby desktop). It keeps a copy of the coordinator a few seconds old and takes over 20 seconds after the laptop goes, so jobs, messages and schedules carry on. When the laptop is back, it takes everything back and the standby steps down. Anything from the last few seconds before it went may have to run again."],
  ["Can my agents talk to each other?", "Yes. The agents one session starts are cells of its run, on whatever device each landed. They can list each other, message one another or their parent, and wait for an answer. You can read along and reply with mito inbox and mito send."],
  ["What if the session that started them stops?", "Its agents keep working and their messages wait. Open any agent with mito, ask it to check mito_runs, and it can adopt the run: it gets every job's state, result and changes so far, and the messages waiting for it."],
  ["Can I use devices on different networks?", "Yes. On the same Wi-Fi they find each other. Elsewhere, put them on Tailscale and point them at the coordinator's address; WireGuard encrypts everything."],
  ["Does it work on iPhone?", "As a controller: the web dashboard works in a phone browser. Running jobs needs Android (the app or Termux), Windows, macOS or Linux."],
  ["Will it drain my phone?", "It stops taking work below the battery level you pick, or runs only while charging, and some of the phone's memory is always kept for Android and your apps."],
  ["What does it cost?", "Nothing for now. Mitochondria runs entirely on hardware you already own, so there's no cloud bill."],
];

export function Faq() {
  return (
    <section id="faq" className="rule scroll-mt-16">
      <div className="pad grid gap-10 py-16 sm:py-20 lg:grid-cols-[1fr_1.6fr]">
        <div className="reveal">
          <div className="label">questions</div>
          <h2 className="h-sec mt-5">Answers.</h2>
        </div>
        <div className="reveal border-b border-line">
          {FAQ.map(([q, a]) => (
            <details key={q} className="faq">
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------- cta + footer ---------------- */

export function FinalCta() {
  return (
    <section className="stage silver rule px-5 py-24 text-center sm:py-32">
      <div className="reveal">
        <Logo className="mx-auto size-11 text-white [[data-theme=light]_&]:text-black" />
        <h2 className="h-sec mx-auto mt-8 max-w-3xl">
          Your machines are already enough.
          <br />
          <span className="dim">Weave them together & run agents.</span>
        </h2>
        <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a href="#download" className="btn lg primary">
            <Download className="size-4" /> Download Mitochondria
          </a>
          <a href={REPO} className="btn lg" target="_blank" rel="noreferrer">
            <Github className="size-4" /> Read the code <Arrow className="size-4" />
          </a>
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="rule">
      <div className="pad reveal flex flex-col gap-6 py-10 sm:flex-row sm:items-center">
        <a href="#" className="flex items-center gap-2 text-hi">
          <Logo className="size-5" />
          <span className="text-[14px] font-semibold">mitochondria</span>
        </a>
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-mut sm:ml-auto">
          {[
            ["GitHub", REPO],
            ["Releases", RELEASES],
            ["Linux box", `${REPO}/blob/main/docs/linux-box.md`],
            ["Scheduling", `${REPO}/blob/main/docs/scheduling.md`],
          ].map(([t, h]) => (
            <li key={t}>
              <a href={h} className="transition-colors hover:text-hi">
                {t}
              </a>
            </li>
          ))}
        </ul>
      </div>
      <div className="pad flex justify-between border-t border-line py-5 font-mono text-[11px] text-faint">
        <span>
          mitochondria v{VERSION} ·{" "}
          <a href={`${REPO}/blob/main/LICENSE`} className="transition-colors hover:text-hi">
            free and open source, Apache-2.0
          </a>
        </span>
        <span className="flex items-center gap-1.5">
          <Check className="size-3" /> runs on your own devices
        </span>
      </div>
    </footer>
  );
}
