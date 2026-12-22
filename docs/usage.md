# Using OpenCode Pulse

After [installation](../README.md#get-started), start `OpenCode Pulse.exe` on Windows x64. Launching it again shows the existing window. Start a task in any terminal connected to the shared service to see the first row.

Pulse follows the local OpenCode V2 shared service. Sessions on private `--standalone` servers or other machines are outside its scope. Pulse does not start OpenCode, send prompts or approve tools. The only write is marking a result as read when you click **×**.

## Window controls

- Right-click anywhere in the widget for **Minimal view**, **Compact view**, **Detailed view**, **Always on top**, **Hide to tray**, and **Quit Pulse**.
- Choose **Opacity** and select 30% to 100% in 10-point steps. Lower values make the entire widget more transparent. The default is 100%, and your choice applies across views and restarts.
- Drag any row or empty space to reposition the widget. Drag a side edge to resize the width in compact or detailed view. Drag the top or bottom edge to set the maximum height. Pulse shrinks to fit shorter lists and scrolls for longer ones.
- Minimal view shows only counters. In compact or detailed view, hover a row for its model, task and latest observed activity.
- Pulse runs without a taskbar button. Left-click the system tray icon to show or hide the widget. Right-click it for the same menu as the widget, including **Show Pulse** when hidden. Alt+F4 hides the widget; **Quit Pulse** exits the app.
- Expand or collapse a whole session with its chevron. Click **×** to mark an ended session as read and dismiss it.

The counters summarize root sessions. Branches show who called each worker. Task descriptions describe the assignment; the smaller activity line appears when Pulse has observable work to show. A reconnecting window may show stale information until the service responds.

Window preferences are saved under `%APPDATA%\OpenCode Pulse`. Session titles, tasks and filenames may appear on screen during screen sharing.

| Right-click menu | 80% opacity over a sample editor |
| --- | --- |
| ![View and window settings](images/menu.png) | ![Detailed view with text behind the widget](images/opacity.png) |

## Reading the tree

Each heading shows the session title, falling back to the workspace when the title is empty. Detailed view adds the workspace and, when different, the session directory name. This folder name can identify a worktree; it may differ from the branch name. Hover the heading for the full title and directory path.

Indented rows show agents, their models and any reported reasoning variants. A worker can receive a new task without losing its place in the tree. The timer is elapsed time for the current work; an ended row shows how long ago it ended.

| Status | What it means |
| --- | --- |
| Working | OpenCode reports an active execution or job. A specific tool or filename appears when available. |
| Background | The agent is waiting for a background command or its result. Hover the owning row to see running command timers. Pulse uses generic labels to keep command arguments private. Minimal view counts the session once even when several scripts run. |
| Delegating | A descendant is active or its outcome is still unconfirmed. An idle parent can stay visible while its workers run. |
| Needs input | Return to OpenCode to answer a question or review a permission request. A nested request also appears in the collapsed view and counters. |
| Retrying / Compacting | OpenCode is retrying a request or compacting context. |
| Finished | The execution succeeded and its descendants have settled. Check individual rows for worker failures. |
| Failed / Interrupted | The execution ended in an error or was stopped. Inspect the session in OpenCode. |
| Unknown / Offline | Pulse lacks a confirmed outcome or has lost contact with the service. |

Successful workers usually disappear after 15 seconds. A successful top-level session stays green until OpenCode marks its latest result as viewed. If the TUI is already focused on that session, it may clear immediately. Reading an earlier result cannot clear newer activity or hide a running background command.

Pulse restores unread successful sessions on startup and reconnect, excluding archived sessions. Click **×** (Mark as read and dismiss) to clear that result’s unread dot in OpenCode and remove its row from Pulse. If Pulse cannot confirm the update, the row stays visible. Click × again to retry. Failed and interrupted sessions still require manual dismissal.

## Troubleshooting

**An agent ended its turn but the session is still active.** A background script launched by the primary agent keeps its session open even when there are no subagents. A script launched by a subagent also keeps its parent sessions open. Explicitly persistent services do not hold the tree open. Processes detached outside OpenCode's job tracking may be invisible to Pulse.

**I closed the window and can't find it.** Look in the Windows tray overflow near the clock, then left-click the pulse icon. You can also launch the executable again.

**Pulse keeps looking for OpenCode.** Run `opencode --version` and `opencode service status` under the same Windows account. Start a normal V2 TUI session and check that the shared service is healthy. Pulse reconnects automatically.

**A task is missing or shows Unknown.** Check whether it uses a private or remote service. Experimental job events can vary between OpenCode versions. A missed retry or missing job outcome may be impossible to reconstruct. Check the original terminal before assuming work completed.

**Minimal view still counts a session as working after reconnecting.** If Pulse missed a worker’s final result, the parent can remain **Delegating** even after work stopped. Switch to **Detailed view**, look for a worker marked **Unknown**, and verify the outcome in OpenCode.

**I want to reset the window.** Choose **Quit Pulse**, rename `%APPDATA%\OpenCode Pulse\window.json` to `window.json.bak`, and relaunch.

**I want to update or remove Pulse.** Quit from the tray before replacing or deleting the extracted folder. Your settings remain in `%APPDATA%\OpenCode Pulse` unless you remove that folder separately.
