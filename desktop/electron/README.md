# Mitochondria desktop (Electron shell)

A thin shell over the `mitod` daemon. It loads the UI from `app://mito/` (mapped to `../ui/dist`), exposes one
function to it, `window.mito.invoke(cmd, args)`, and forwards each command to the daemon's control API
(`<data-dir>/control.json` gives the port and bearer token). Closing the window or choosing "Quit window" in the tray
never stops the daemon.

Commands: `state, host_here, join, leave, set_sharing, api, autostart_get, autostart_set, open_url`.
`open_url` is handled here and only opens pages of Mitochondria's repository.

## Develop

```
npm install
npm run typecheck
npm run dev                      # build main+preload, start Electron (needs ../ui/dist and mitod built)
```

Without the daemon or the UI, use the mock and the placeholder page:

```
MITO_DATA_DIR=/tmp/mito-dev node scripts/mock-mitod.mjs &
MITO_DATA_DIR=/tmp/mito-dev MITO_UI_DIR=dev npm run dev
npm run smoke                    # same env; prints SMOKE_OK <json> after a bridge round trip, then exits
```

Environment: `MITO_DATA_DIR` (data folder), `MITO_UI_DIR` (UI folder), `MITO_DAEMON_BIN` (daemon binary; a `.mjs`
file is run with node). Flags: `--hidden` (start in the tray), `--smoke`.

## Package

`npm run pack` (unpacked) or `npm run dist`. Needs `../ui/dist` and `../../target/release/{mitod,mito}` built first.
