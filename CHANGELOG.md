# Changelog

## [0.1.1](docs/releases/v0.1.1.md)

- Mark the displayed completion as read in OpenCode when clicking × in Pulse.
- Highlight successful sessions in green and keep them visible until OpenCode marks their latest result as viewed. Restore unread completions after a restart.
- Use session titles as headings in both views. Show workspace and directory context in detailed view and on hover.
- Keep a session active while the primary agent or any nested agent has a tracked, non-persistent background shell job. Show a clock when an idle agent waits for a command or its result.

## 0.1.0

First Windows x64 portable release.

- Follow active sessions on the shared OpenCode V2 service and inspect nested workers in dispatch order.
- See tasks, current activity, models, reasoning variants and elapsed time.
- Distinguish finished sessions, pending input, retries, failures and interruptions.
- Switch between minimal, compact and detailed views from the widget or tray.
- Adjust opacity, pin the window, set a maximum height and restore preferences at launch.
