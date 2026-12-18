# Mitochondria accounts and sign-in: how it should work

Status: thinking only, no code. Written for review before anything is built. Updated: an account is required (paywall).

## 1. Why we need an account at all

Today Mitochondria has no identity. A network is created on one computer, and every other device joins it with a 6-digit pairing code. That works, but it has limits:

- Adding your own phone to your own network means typing a code every time.
- If the host laptop is off or its IP changes, the phone cannot find the network.
- There is no way to see "my networks" from the web, or from a new device you just installed Mitochondria on.
- There is nowhere to hang sharing with a teammate, limits, or billing later.

An account fixes exactly these. It does **not** change what Mitochondria is: your jobs, code and terminals still run on your own devices.

### The one rule that must not break

**The account server only knows who you are and where your devices can be found. Jobs, logs, terminal output, code and files never pass through it.**

This is also the clear answer to "does it run things in the cloud?". With accounts, it still does not. The server is a front desk (identity and a phone book). The work stays on your machines.

Second rule (decided): **an account is required**, because Mitochondria will have a paywall. The app asks you to sign in on first launch, and the plan (free, trial or paid) comes from your account. Section 11 covers what that means for the offline case and for the open-source question.

## 2. What the pieces are

```
   Browser (mito.dev web, Next.js)         Mitochondria account server
   - landing / pricing                      - users, sessions, OAuth providers
   - /login, /signup                        - device registry ("phone book")
   - /device (enter a code)       <----->   - network memberships
   - /account (my devices/networks)         - signs short-lived tokens
        ^                                          ^
        | system browser                           | HTTPS, tokens only
        |                                          |
   Desktop app (Electron) + mitod  ----- your devices talk to each other directly -----  Phone app
   CLI (`mito login`)                    (coordinator and workers; unchanged)
```

Why the web is Next.js, and why that matters here: sign-in with Google or GitHub is an OAuth redirect. It needs a real web origin with HTTPS, a callback URL, cookies and server routes. One Next.js project can hold the marketing pages, the sign-in pages, the account dashboard and the auth API routes, so there is one thing to deploy. The `weft-landing/` project we already have becomes that project: the landing page stays at `/`, and `/login`, `/account`, `/device` and `/api/auth/*` are added.

## 3. How Cursor and Claude Code do it (the pattern we copy)

Neither app shows its own password box or embeds a web page. Both send you to the **system browser**, and the browser hands a result back to the app. There are three ways to hand it back:

1. **Loopback redirect (Claude Code CLI, many dev tools).** The app starts a tiny server on `127.0.0.1` on a random port, opens the browser to the sign-in page with that port in the request, and after you log in the web page redirects to `http://127.0.0.1:PORT/callback?code=...`. The app catches the code and closes the server.
2. **Custom protocol / deep link (Cursor, VS Code, Slack).** After you log in, the web page redirects to `cursor://...`. The OS opens the app and gives it the code. Needs the protocol registered at install time.
3. **Device code (GitHub CLI, headless Claude Code, TVs).** The app shows a short code like `WDJB-MJHT` and a URL. You open the URL on any device (your phone is fine), log in, type the code, and the app, which has been polling, gets its token. No redirect needed at all.

All three end the same way: the app gets a **one-time code**, exchanges it directly with the server for tokens, and the tokens are never put in a URL.

Why not an embedded login window: Google blocks OAuth in embedded webviews, and the user has to trust a window that is not their browser. It is also worse, because the browser already has their Google session, so sign-in is one click.

## 4. Sign-in flows for each Mitochondria surface

Every flow uses **OAuth 2.0 authorization code with PKCE**. PKCE means the app makes a random secret (verifier), sends only its hash (challenge) at the start, and proves it later. A stolen code is useless without the verifier, which never leaves the app.

### 4.1 Desktop app (Electron): loopback first, deep link as fallback

1. User clicks "Sign in". The app creates `verifier`, `challenge` and a random `state`, starts a loopback listener on `127.0.0.1:<random port>`, and opens the system browser to `mito.dev/auth/desktop?challenge=...&state=...&port=...&device_name=...`.
2. The web page shows the normal sign-in: **Continue with Google**, **Continue with GitHub**, or email link. If the user already has a session in that browser, this step is skipped and they just see "Authorize Mitochondria on *HP-Laptop*? [Allow]".
3. After approval the server redirects the browser to `http://127.0.0.1:<port>/callback?code=<one-time>&state=<same>`. The page the user lands on says "You are signed in, you can close this tab" and a button that focuses the app.
4. The app checks `state` matches, then POSTs `code + verifier` to the server and receives tokens (section 6).
5. The app stores them in the OS keychain (Electron `safeStorage`, which uses Windows DPAPI, macOS Keychain, libsecret on Linux), never in a plain file like `control.json`.

Fallback: if the loopback port cannot be opened (rare, locked-down machines), use `mito://auth/callback` as a registered protocol, or fall back to the device code flow.

### 4.2 CLI (`mito login`)

- On a normal computer: same loopback flow as 4.1.
- Over SSH or with no browser: automatically the **device code flow**. It prints the URL and code, and polls until approved.
- `mito login --token` is not offered. Passing long-lived tokens around by hand is how they leak.

### 4.3 Phone app

- Open the sign-in page in the system web-auth sheet (`ASWebAuthenticationSession` on iOS, Chrome Custom Tabs on Android), with PKCE, returning through a deep link `mito://auth/callback`. Same idea as desktop, different handoff.
- Nicer option for people who already have the desktop app signed in: the desktop shows a **QR code** ("Add your phone"). Scanning it opens the web approval page on the phone with the account already known, so the phone gets signed in without typing anything. This replaces the 6-digit code for your own devices.

### 4.4 The web dashboard

Plain browser sessions: an HTTP-only, secure, same-site cookie holding a session id. No tokens in localStorage. Sign-in is the same Google/GitHub/email page.

### 4.5 Sign-up is the same page as sign-in

There is no separate registration step. First time someone arrives with a verified email from Google or GitHub, the account is created. This keeps the desktop flow identical for new and returning users.

## 5. Sign-in methods

Order of preference, and what to build first:

1. **Google** (biggest reach).
2. **GitHub** (this audience lives there, and agents and git go together).
3. **Email magic link** (covers everyone else, no password to store).
4. **Passkeys** later (best security, no password), added once the basics are stable.

No passwords at launch. A password database is the biggest thing we would have to defend, and we do not need one.

Account linking: if the same verified email shows up through Google and GitHub, it is one account. Never link on an unverified email.

## 6. Tokens and sessions

| Thing | Lifetime | Where it lives | Why |
|---|---|---|---|
| Access token (signed JWT) | about 15 minutes | memory | Sent to the account server. Short, so theft hurts little. |
| Refresh token (random, opaque) | about 60 days, **rotating** | OS keychain | Every use returns a new one. If an old one is replayed, the whole chain is revoked (theft detection). |
| Web session cookie | about 30 days, sliding | HTTP-only cookie | Browser only. |
| Device credential | until revoked | OS keychain (desktop), keychain/keystore (phone) | Identifies one device, not the person. See section 7. |

The server signs tokens with a key it publishes as a standard key set (JWKS). Anything that needs to check a token, like a coordinator, can verify it offline without calling the server on every request.

## 7. Devices are first-class, and separate from the person

This matters most for Mitochondria, because devices do work while nobody is looking at them (`mitod` runs in the background).

- When you sign in, the app also **registers the device**: name, platform, a public key the device generated itself. The private key stays on the device.
- The server remembers that device under your account. The dashboard lists them: "HP-Laptop, Windows, last seen 2 min ago, [Sign out this device]".
- `mitod` authenticates with its **device credential**, not your login. That means:
  - It keeps working when your 15-minute access token expires, with no browser prompt in the middle of a long job.
  - Signing out in the desktop app does not have to stop the background service (a choice we can offer: "also stop sharing this computer").
  - If a laptop is stolen, you revoke that one device from your phone or the web. Nothing else is touched.
- Device credentials are refreshed the same rotating way as refresh tokens.

## 8. How an account connects to the coordinator and the network

This is the part specific to Mitochondria. Today: a network is a coordinator on one computer, and devices join with a code. With accounts:

**Ownership.** A network belongs to an account (`owner`). Other accounts can be members (section 10). Creating a network while signed in registers it with the server: id, name, owner, and how to reach the coordinator.

**Joining your own devices, no code.** A device signed in to the same account asks the server: "which networks am I allowed in?". The server returns a **membership token**: a short-lived signed statement "device D of user U may join network N as role R". The device presents it to the coordinator, the coordinator verifies the signature against the server's published keys, and lets it in. The coordinator never needs a password database.

**Finding the coordinator.** The host registers its reachable addresses with the server (LAN address, and later a relay or tunnel address). A phone on mobile data asks the server where the coordinator is. This fixes "the IP changed" and "I am not at home". Only addresses and online/offline are shared, nothing else.

**Pairing codes stay**, for guests: giving a friend's device access without them needing to be on your account.

**When the server is down or you are offline.** Devices that are already joined keep talking to each other directly; a short outage must not stop running jobs. Membership tokens last a few hours so a brief outage is invisible. This is the same reason the "works without an account" path is kept.

## 9. What the server stores

Keep it small on purpose. Less stored means less to lose.

- `users` (id, email, name, avatar, created)
- `identities` (user, provider, provider account id): Google, GitHub, email
- `sessions` (web) and `refresh_tokens` (hash only, never the raw token, with parent link for rotation)
- `devices` (id, user, name, platform, public key, last seen, revoked)
- `networks` (id, owner, name, coordinator addresses, last seen)
- `memberships` (network, user, role)
- `device_codes` (short-lived, for the device code flow)
- `audit_log` (sign-ins, new device, revoke, token reuse detected)

Not stored: jobs, logs, prompts, terminal output, file contents, agent credentials.

## 10. Later: sharing and teams

Once memberships exist, "invite a teammate to my network" is a row in `memberships` with a role (`owner`, `member` who can run jobs, `viewer` who can only watch). Not part of the first build, but the design should not make it hard, which is why the roles are in the token from day one.

## 11. The paywall: accounts are required

Decided: sign-in is required. That changes a few things in the design above.

### 11.1 What the account carries: an entitlement

Besides identity, the account holds a **plan** and the limits it allows (for example: number of devices, number of concurrent jobs, number of networks, team seats, relay access). The server turns this into a signed **entitlement** that is included in the access token and in the device credential. The app, `mitod` and the coordinator read limits from that signed statement. They never trust a number the user can edit locally.

### 11.2 Where the gate sits (what is enforced, and where)

Enforce at the points the server controls, not only in the app window, because anything checked only in the UI is trivial to skip:

- **Device registration:** the server refuses to register a device beyond the plan's device count.
- **Membership tokens:** the server only issues a "may join network N" pass while the plan is active. This is the strongest gate, because joining depends on a signed pass.
- **Coordinator:** checks the pass signature and the limits in it (concurrent jobs, devices) when placing work.
- **Relay and discovery (later):** run by us, so they are gated for real.
- **App UI:** shows the plan, usage and upgrade prompts. It is a convenience, not the lock.

### 11.3 Offline and grace periods (must be decided, it is where paywalls annoy people)

- Entitlements are valid for a window (suggest **7 days**) and refresh silently whenever the device is online. A laptop on a plane keeps working.
- Past the window with no contact, the app moves to a read-only "reconnect to continue" state. Running jobs are allowed to finish, new ones are not started.
- Payment failure: do not cut off instantly. Suggest a **7 day grace period** with a banner, then downgrade to the free limits, not to zero.
- Two devices on the same LAN that are already joined keep talking even if the server is down for a few hours (section 8).

### 11.4 Billing

- **Stripe Checkout** for paying and **Stripe Customer Portal** for changing card, plan or cancelling. No card data ever touches our server.
- The Next.js app receives Stripe **webhooks** (subscription created, updated, payment failed, cancelled) and updates the plan on the account. The webhook is the single source of truth for plan state.
- The desktop app never talks to Stripe. "Upgrade" opens the browser to the web account page.
- Plans suggested to start: **Free** (small: for example 2 devices, 1 concurrent job, so people can try it), **Pro** (per user: more devices and jobs), **Team** (seats, roles, shared networks). Trial of 14 days without a card is the usual way to avoid asking for payment before value is seen. Exact numbers are a business choice for you.
- Regional pricing and tax (GST, VAT): use Stripe Tax, or a merchant-of-record such as Paddle or Lemon Squeezy if you do not want to handle tax registration yourself. This is worth deciding before launch, particularly if you sell from India.

### 11.5 The honest limit, and what to do about it

If the Mitochondria source is public, someone can build a copy with the checks removed. That cannot be fully prevented for local software, and trying (heavy obfuscation, hardware locking) mostly punishes paying users. The robust approach is to **gate what only we run**: the account, discovery, the relay, sync, team features, support and updates. Those are what a self-built copy cannot get. Decide early whether the core is open source, source-available, or closed, because it changes how much of the paywall rests on server-side value versus code. Someone with a licence text and a lawyer should look at this, not me.

### 11.6 Impact on the pairing code

The pairing code remains for **guests**, but a guest device also needs an account, and the host's plan decides whether the guest counts as a seat. That follows from the paywall: no account, no join.

## 12. Decisions I still need from you

1. **Build or buy the auth layer?** Options:
   - *Self-host with Better Auth or Auth.js on Postgres*: free, we own the data, fits Next.js, but we own the security work. Recommended, because the user data is tiny and the flows are standard.
   - *Managed (Clerk, WorkOS, Auth0)*: faster to start and safer by default, but costs money as users grow and the desktop/CLI flows (device code, loopback) are the awkward part on most of them.
2. **Where to host?** Vercel for Next.js plus a managed Postgres (Neon or Supabase) is the lowest effort.
3. **Domain.** We need a real one before any OAuth app can be registered with Google and GitHub.
4. **Does signing out of the desktop app stop `mitod`?** Recommendation: no, ask once with a checkbox.
5. **Relay for reaching home from outside.** Accounts give discovery, but a phone on mobile data still needs a path to a laptop behind a home router. That is a separate piece (tunnel or relay) and a separate document.

## 13. Security checklist

- OAuth with PKCE everywhere, and a random `state` checked on every callback.
- Redirect targets are an exact allow-list: `127.0.0.1` loopback with any port, `mito://auth/callback`, and the web origins. No wildcards, no open redirects.
- Loopback listener binds `127.0.0.1` only (never `0.0.0.0`), accepts one request, then shuts down.
- One-time codes expire in about 60 seconds and work once.
- Device code: short expiry (about 10 minutes), rate-limited, and the approval page shows device name and platform so a user can spot a code someone else sent them (the usual phishing trick for this flow).
- Refresh tokens rotate, are stored hashed, and reuse revokes the whole chain.
- Tokens only in the OS keychain, never in `control.json`, config files, logs, or URLs.
- Email verification before an email can be used to link accounts.
- Rate limits on sign-in, magic links and token endpoints.
- Entitlements and limits are signed by the server and checked by the coordinator; nothing the user can edit locally decides a limit.
- Stripe webhooks are verified by signature and are idempotent (the same event twice does nothing).
- Per-device revoke from the dashboard takes effect within one access-token lifetime at most.
- Account deletion removes the user, devices and networks; the audit log keeps only what is needed.
- The Mitochondria app and `mitod` hold no Google or GitHub secrets. Only the server does.

## 14. Suggested build order

1. **Server skeleton** in the Next.js project: database, users, Google and GitHub sign-in, the web session, `/account` showing your name and devices.
2. **Desktop sign-in** (loopback + PKCE), the keychain, and a "signed in as ..." area in Settings. Also device registration.
3. **Device code flow** and `mito login` for the CLI.
4. **Billing and entitlements**: Stripe Checkout, webhook, plan on the account, signed entitlement, app shows plan and usage.
5. **Networks tied to accounts**: register, membership tokens, the coordinator verifying them, and adding your own devices without a code.
6. **Phone sign-in** and the QR "add your phone" flow.
7. **Discovery** of the coordinator from outside the LAN (needs the relay work).
8. **Sharing and roles**, then passkeys.

Steps 1 and 2 alone already give the visible result you described: sign up in the app, it opens the browser, you log in with Google, it brings you back, and you see your account on the web.
