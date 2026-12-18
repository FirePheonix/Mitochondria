# weft-landing

The Mitochondria website and account server, in one Next.js app:

- `/`: the landing page
- `/login`, `/account`: Google sign-in for the web
- `/auth/desktop`: where the desktop app sends you to approve its sign-in
- `/api/auth/*`: the sign-in routes, as serverless functions with no database

How it works and why: [`docs/accounts-and-sign-in.md`](../docs/accounts-and-sign-in.md).

## Run it

```bash
npm install
cp .env.example .env.local   # then fill it in
npm run dev                  # http://localhost:3000
```

## Turn on Google sign-in

1. In Google Cloud console, open APIs & Services, then Credentials, and create an OAuth client ID of type **Web application**.
2. Add the redirect URIs `http://localhost:3000/api/auth/google/callback` and `https://YOUR-DOMAIN/api/auth/google/callback`.
3. Put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and a random `AUTH_SECRET` (the command is in `.env.example`).
4. Deploy (for example on Vercel), set the same three variables there, and point the desktop app at the site with `MITO_ACCOUNT_URL=https://YOUR-DOMAIN`, or change `ACCOUNT_URL` in `desktop/electron/src/account.ts`.

Until the variables are set, `/login` says which ones are missing.

## Desktop sign-in, in short

The app listens on `127.0.0.1` on a random port and opens `/auth/desktop` with a PKCE challenge. You sign in and press Allow. The site sends your browser back to the app with a 2-minute one-time code, and the app trades the code and its PKCE verifier at `/api/auth/desktop/token` for a 30-day app token, which it keeps in the system keychain.

Not yet: a database for devices and revoking a single device's token, refresh tokens, the device-code flow for the CLI, and billing. See the doc.
