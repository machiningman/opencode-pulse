<h1 align="center"><img src="src/icon.png" width="32" alt=""> OpenCode Pulse</h1>

<p align="center">
  <a href="https://github.com/machiningman/opencode-pulse/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/machiningman/opencode-pulse?color=49bd99"></a>
  <a href="https://github.com/machiningman/opencode-pulse/releases"><img alt="Total downloads" src="https://img.shields.io/github/downloads/machiningman/opencode-pulse/total"></a>
  <a href="https://github.com/machiningman/opencode-pulse/actions/workflows/ci.yml"><img alt="Windows checks" src="https://github.com/machiningman/opencode-pulse/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/machiningman/opencode-pulse"></a>
</p>

<p align="center"><strong><a href="https://github.com/machiningman/opencode-pulse/releases/latest">Download for Windows x64</a></strong> · <a href="docs/usage.md">Usage</a> · <a href="docs/development.md">Build from source</a> · <a href="https://github.com/machiningman/opencode-pulse/issues/new/choose">Report an issue</a></p>

![Pulse floating over a sample editor with a nested benchmark job and a second session editing a controller](docs/images/hero.png)

See which [OpenCode](https://opencode.ai/) sessions are working, which have finished, and which need your input without switching terminals.

## Get started

1. Start [OpenCode V2](https://opencode.ai/docs/cli/) normally on Windows x64. Pulse uses the shared local service and was tested with OpenCode 2.6.6.
2. Download the **`win-x64.zip`** asset from the [latest release](https://github.com/machiningman/opencode-pulse/releases/latest). Extract the whole archive and run **`OpenCode Pulse.exe`** from the extracted folder.
3. Right-click the widget and choose **Detailed view**. Drag a row to move the widget. Left-click the system tray icon to hide or restore it.

The portable build is unsigned, so Windows SmartScreen may display a warning. Check the source before running it. You don’t need Node.js, a plugin, or an extra API key to use the ZIP.

## Pick a view

| Detailed | Compact |
| --- | --- |
| ![Detailed view showing assignments, worktrees and activity](docs/images/detailed.png) | ![Compact view showing model variants and elapsed time](docs/images/compact.png) |
| See each assignment and the latest observable action. | Keep the tree, model names and timers. Hover for details. |

**Minimal** shows one count per session status. Here, two sessions are working, one needs input, and one has finished.

![Minimal view: two active, one waiting and one finished](docs/images/minimal.png)

Right-click the widget or tray icon to switch views, adjust opacity (30–100%), or toggle **Always on top**. Pulse has no taskbar button. See the [controls and troubleshooting guide](docs/usage.md) for resizing, status meanings and connection limits.

## What Pulse can see

Pulse uses the official client to find and authenticate to the service registered by OpenCode. It trusts that registration, so use it with a trusted local setup. Pulse makes no model calls, sends no prompts and cannot answer questions or approve permissions. Private `--standalone` servers and sessions on other machines are outside its scope.

## About

[What changed in v0.1.1](docs/releases/v0.1.1.md) · [Changelog](CHANGELOG.md)

An independent community project by [machiningman](https://github.com/machiningman), released under the [MIT License](LICENSE). This project is fully vibe-coded.
