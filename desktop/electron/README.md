# Weft desktop (Electron shell)

A thin shell over the `weftd` daemon. It loads the UI from `app://weft/` (mapped to `../ui/dist`), exposes one
function to it, `window.weft.invoke(cmd, args)`, and forwards each command to the daemon's control API
(`<data-dir>/control.json` gives the port and bearer token). Closing the window or choosing "Quit window" in the tray
never stops the daemon.

Commands: `state, host_here, join, leave, set_sharing, api, autostart_get, autostart_set, open_url`.
`open_url` is handled here and only opens pages of Weft's repository.

## Develop

```
npm install
npm run typecheck
npm run dev                      # build main+preload, start Electron (needs ../ui/dist and weftd built)
```

Without the daemon or the UI, use the mock and the placeholder page:

```
WEFT_DATA_DIR=/tmp/weft-dev node scripts/mock-weftd.mjs &
WEFT_DATA_DIR=/tmp/weft-dev WEFT_UI_DIR=dev npm run dev
npm run smoke                    # same env; prints SMOKE_OK <json> after a bridge round trip, then exits
```

Environment: `WEFT_DATA_DIR` (data folder), `WEFT_UI_DIR` (UI folder), `WEFT_DAEMON_BIN` (daemon binary; a `.mjs`
file is run with node). Flags: `--hidden` (start in the tray), `--smoke`.

## Package

`npm run pack` (unpacked) or `npm run dist`. Needs `../ui/dist` and `../../target/release/{weftd,weft}` built first.
