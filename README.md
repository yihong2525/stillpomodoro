# Still

A minimalist Pomodoro PWA in plain HTML, CSS and JavaScript, with no build step and no dependencies.

## Files
- `index.html`: the whole app (timer engine, Focus, Statistics, Settings)
- `manifest.webmanifest`, `icons/`: home-screen install
- `sw.js`: service worker that caches the app for offline use (bump `VERSION` after editing files)
- `engine.test.js`: timer logic tests. Run with `node engine.test.js index.html`

## Hosting (for install, offline and notifications)
Any static HTTPS host works. With GitHub Pages: create a repository, upload these files to the root, then Settings > Pages > Deploy from branch (main, root). Open the resulting `https://yihong2525.github.io/stillpomodoro/` on your phone and use Add to Home Screen (Safari share menu on iPhone, browser menu on Android).

## Data
Everything is stored in this browser's localStorage under `still.v1.*`. Statistics are computed from the completed focus session history, grouped by local date. With "Keep counting after focus ends" turned on, a focus session's overtime is saved with it and counts toward statistics and the year heatmap.

**Backup:** Settings > Data saves history and settings to a JSON file and restores from one. Restoring merges by session id: it adds missing sessions, never removes any, and replaces settings except the notification choice, which belongs to each device.

**Stay awake:** the optional "Keep the screen awake" switch uses the Screen Wake Lock API while a focus session runs and Still is on screen. In iPhone and iPad home-screen apps it needs iOS 18.4 or later.
