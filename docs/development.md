# Building and testing Pulse

Use Windows x64, Node.js 24 with npm, and an interactive desktop for Electron checks. A live OpenCode service is only required for real session data. Run these commands from the source directory containing `package.json`.

```powershell
npm ci
npm test
npm run smoke
npm start
```

`npm ci` installs the locked dependencies. The first run may download Electron. `npm start` type-checks, bundles and launches the app. Quit any existing Pulse instance first because the app uses a single-instance lock.

## What to test

- `npm test` runs Node tests for lifecycle tracking, reconnects against a local fixture server, and window calculations.
- `npm run smoke` bundles `tests/demo.ts` in place of the live monitor and launches Electron through Playwright with a disposable profile. It exercises the widget, intercepts menu popups to test their actions, and checks persistence across a restart. It writes sample screenshots under `dist/`.
- `npm run build` type-checks the source and bundles the production app into `dist/app`.
- `npm run package` builds the Windows x64 folder at `release/OpenCode Pulse-win32-x64/`. Quit a running copy in that folder first. Packaging replaces the previous output.
- `node tests/live.mjs` launches the packaged app with a separate profile. Run it while the local OpenCode service has at least one active session. It prints counts and status labels. This check is intentionally separate from CI.

For a manual check, start two sessions, delegate a nested task, and let one session finish. Confirm the other tree stays active. Check the real tray menu, hide and restore the window, then quit through the tray.

## Prepare a Windows release

Keep `package.json`, the lockfile, `CHANGELOG.md` and `docs/releases/vX.Y.Z.md` in sync. In a fresh working copy, run `npm ci`, `npm test`, `npm run smoke`, and `npm run package`. Then run the shared packaging script with PowerShell 7:

```powershell
pwsh -NoProfile -File ./scripts/package-release.ps1 -Tag v0.1.1
```

Use the tag for the version you're building. The script checks it against `package.json`, compresses the packaged folder and writes the ZIP and `SHA256SUMS.txt` under `release/`. Extract the ZIP into a fresh directory before testing the executable.

Pushing a stable version tag starts [Draft Windows release](../.github/workflows/release.yml). The Windows job validates the version and notes, runs the tests, and builds the assets with read-only repository access. A second job creates a GitHub **draft** with the ZIP, its checksum and the release notes. Check the draft and its actual assets before publishing. A new build can produce a different checksum.

## Where to make changes

| File | Responsibility |
| --- | --- |
| `src/monitor.ts` | Discover the shared service, subscribe to events, reconcile snapshots and handle explicit read acknowledgements. |
| `src/tracker.ts` | Combine events with snapshots, correlate jobs by ID and start time, and build the session tree. |
| `src/main.ts` | Manage the Electron window, shared context menu, tray and preferences. |
| `src/preload.ts` | Pass display data and window measurements across the isolated renderer boundary. |
| `src/ui.tsx`, `src/style.css`, `src/view.ts` | Render the three views, counts, status labels and interactions. |
| `build.mjs`, `package.mjs` | Bundle the main process, preload and renderer, then package Electron for Windows. |

The [OpenCode client](https://opencode.ai/docs/build/client/) delivers live events without replay. Pulse rereads active sessions, related ancestors, jobs, pending requests and the latest message of each active session. A session can finish a turn while its job remains open. A missing job or dropped stream alone cannot establish success.

On startup and reconnect, Pulse pages through unarchived root sessions and compares `time.viewed` with `time.idle`. A `session.viewed` event clears only the completion it covers. The **×** action checks the root’s idle timestamp, calls `session.view` for that timestamp and verifies the server’s response. Never substitute the latest child’s completion time for the root’s idle timestamp.

If a tracked shell disappears without a terminal event, Pulse checks up to 20 recent messages from its owner for a matching shell result. It uses the delivery timestamp and identifiers to reconcile the outcome. Live terminal events trigger a fresh check after a short grace period for automatic resumption.

The [experimental jobs API](https://opencode.ai/docs/build/api/) may change. When updating the client, check startup during active work, reused workers, pending permissions, cancellations and reconnection. Keep credentials in the main process and use synthetic data for tests, screenshots and issue reports.
