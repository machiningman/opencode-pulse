# Using OpenCode Pulse

After [installation](../README.md#get-started), start `OpenCode Pulse.exe` on Windows x64. Launching it again shows the existing window. Start a task in any terminal connected to the shared service to see the first row.

Pulse follows the local OpenCode V2 shared service. Sessions on private `--standalone` servers or other machines are outside its scope. Pulse does not start OpenCode, send prompts, approve tools, or modify session data.

## Window controls

- Right-click anywhere in the widget for **Minimal view**, **Compact view**, **Detailed view**, **Always on top**, **Hide to tray**, and **Quit Pulse**.
- Choose **Opacity** and select 30% to 100% in 10-point steps. Lower values make the entire widget more transparent. The default is 100%, and your choice applies across views and restarts.
- Drag any row or empty space to reposition the widget. Drag a side edge to resize the width in compact or detailed view. Drag the top or bottom edge to set the maximum height. Pulse shrinks to fit shorter lists and scrolls for longer ones.
- Minimal view shows only counters. In compact or detailed view, hover a row for its model, task and latest observed activity.
- Pulse runs without a taskbar button. Left-click the system tray icon to show or hide the widget. Right-click it for the same menu as the widget, including **Show Pulse** when hidden. Alt+F4 hides the widget; **Quit Pulse** exits the app.
- Expand or collapse a whole session with its chevron. Dismiss an ended session with its × button.

The counters summarize root sessions. Branches show who called each worker. Task descriptions describe the assignment; the smaller activity line appears when Pulse has observable work to show. A reconnecting window may show stale information until the service responds.

Window preferences are saved under `%APPDATA%\OpenCode Pulse`. Session titles, tasks and filenames may appear on screen during screen sharing.

| Right-click menu | 80% opacity over a sample editor |
| --- | --- |
| ![View and window settings](images/menu.png) | ![Detailed view with text behind the widget](images/opacity.png) |

## Reading the tree

The first row shows the project and session title. Indented rows show agents, their models and any reported reasoning variants. A worker can receive a new task without losing its place in the tree. The timer is elapsed time for the current work; an ended row shows how long ago it ended.

| Status | What it means |
| --- | --- |
| Working | OpenCode reports an active execution or job. A specific tool or filename appears when available. |
| Delegating | A descendant is active or its outcome is still unconfirmed. An idle parent can stay visible while its workers run. |
| Needs input | Return to OpenCode to answer a question or review a permission request. A nested request also appears in the collapsed view and counters. |
| Retrying / Compacting | OpenCode is retrying a request or compacting context. |
| Finished | The execution succeeded and its descendants have settled. Check individual rows for worker failures. |
| Failed / Interrupted | The execution ended in an error or was stopped. Inspect the session in OpenCode. |
| Unknown / Offline | Pulse lacks a confirmed outcome or has lost contact with the service. |

Successful workers usually disappear after 15 seconds and successful root sessions after two minutes. Failures and interruptions can keep a tree visible until you dismiss the ended root. Dismissing a row only changes the display. Pulse keeps recent activity in memory and does not provide a history of earlier runs.

## Troubleshooting

**I closed the window and can't find it.** Look in the Windows tray overflow near the clock, then left-click the pulse icon. You can also launch the executable again.

**Pulse keeps looking for OpenCode.** Run `opencode --version` and `opencode service status` under the same Windows account. Start a normal V2 TUI session and check that the shared service is healthy. Pulse reconnects automatically.

**A task is missing or shows Unknown.** Check whether it uses a private or remote service. Experimental job events can vary between OpenCode versions. A missed retry or missing job outcome may be impossible to reconstruct. Check the original terminal before assuming work completed.

**Minimal view still counts a session as working after reconnecting.** If Pulse missed a worker’s final result, the parent can remain **Delegating** even after work stopped. Switch to **Detailed view**, look for a worker marked **Unknown**, and verify the outcome in OpenCode.

**I want to reset the window.** Choose **Quit Pulse**, rename `%APPDATA%\OpenCode Pulse\window.json` to `window.json.bak`, and relaunch.

**I want to update or remove Pulse.** Quit from the tray before replacing or deleting the extracted folder. Your settings remain in `%APPDATA%\OpenCode Pulse` unless you remove that folder separately.
