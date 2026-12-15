CI puts the Android build of `weft-worker` here as `libweftworker.so`
(see `.github/workflows/android-app.yml`). Android only extracts native
libraries to a directory apps may execute from, so the worker binary ships
under a library name. Without it the app still works as a controller; the
"Share this phone" switch says the worker is missing.
