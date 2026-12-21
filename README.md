#  OpenCode Pulse

See which [OpenCode](https://opencode.ai/) sessions are working, which have finished, and which need your input without switching terminals.

**[Download for Windows x64](https://github.com/machiningman/opencode-pulse/releases/latest)** · [Usage](docs/usage.md) · [Build from source](docs/development.md) · [Changelog](CHANGELOG.md)

<img src="docs/images/detailed.png" width="450" alt="Detailed view: a manager coordinating two workers, a second project running tests, a manuscript waiting for input, and a finished session">

## Get started

1. Start [OpenCode V2](https://opencode.ai/docs/cli/) normally on Windows x64. Pulse uses the shared local service and was tested with OpenCode 2.6.6.
2. Download `OpenCode-Pulse-v0.1.0-win-x64.zip` from [Releases](https://github.com/machiningman/opencode-pulse/releases/tag/v0.1.0) and extract the whole archive.
3. Run `OpenCode Pulse.exe` from the extracted folder. Keep the other files beside it.
4. **Right-click the widget** and choose **Detailed view** to see each worker’s assignment and current activity.

The portable build is unsigned, so Windows SmartScreen may display a warning. Check the download source before running it. You don't need Node.js, a plugin, or an extra API key to use the ZIP.

## Pick a view

**Detailed** shows the task and the latest observable action separately. For example, a programmer assigned “Implement Jacobian solver” might currently be editing `solver.py`. Each branch shows who delegated the work, with siblings ordered by first dispatch.

**Compact** keeps the hierarchy, models and timers visible. Hover a row for more detail.

![Compact view showing nested subagents and model variants](docs/images/compact.png)

**Minimal** counts top-level sessions. Here, two are working, one needs input and one has finished.

![Minimal view showing two active, one waiting and one finished](docs/images/minimal.png)

All screenshots use synthetic sessions.

## Keep it out of the way

- Drag a row to move Pulse. Resize from the sides or drag the bottom edge to set a height limit.
- Right-click the widget or tray icon to change views, adjust opacity (30–100%), or toggle **Always on top**.
- Left-click the tray icon to hide or restore Pulse. It has no taskbar button. Choose **Quit Pulse** to exit.

See the [controls and troubleshooting guide](docs/usage.md) for the menu, status meanings and connection limits.

## What Pulse can see

Pulse uses the official client to find and authenticate to the service registered by OpenCode. It trusts that registration, so use it with a trusted local setup. Pulse makes no model calls, sends no prompts and cannot answer questions or approve permissions. Private `--standalone` servers and sessions on other machines are outside its scope.

Session titles, assignments, models and filenames can appear on screen. Hide Pulse before sharing sensitive work. If the connection drops, Pulse marks the last known state as offline and checks again when the service returns.

## About

An independent community project by [machiningman](https://github.com/machiningman), released under the [MIT License](LICENSE). This project is fully vibe-coded.
