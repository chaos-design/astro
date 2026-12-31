# ASTRO User Manual

> Default URL: `http://127.0.0.1:5678`
>
> Default data root: `~/.astrox` for all clients
>
> Scope: this manual uses the PC desktop console as its default and only interface context.

## 1. What It Does

**ASTRO** means **Agent State Trace & Runtime Observations**. It is unrelated
to the Astro web framework.

ASTRO captures, inspects, and replays coding-agent runtime events on the local machine. Typical uses include:

- reviewing prompts, model activity, tools, notifications, and final responses in one run;
- understanding tool execution, observations, memory, quality gates, and output through an execution topology;
- inspecting tool input, output, duration, and raw payload;
- replaying a historical session to locate the state before a failure;
- using one event model across Trae, Claude Code, ChatGPT, DeepSeek Harness, WorkBuddy, browser clients, and custom integrations;
- importing, exporting, and sharing one run as JSONL.

![ASTRO desktop console](assets/astro-desktop.png)

Both side panels are open in the screenshot. The four primary regions are:

| Region | Visible information | Supported actions |
| --- | --- | --- |
| Left `RUNS` | Source, session, initial and follow-up prompt runs, event count, status, duration, and model (when reported) | Expand prompt runs, switch sessions, and isolate one turn |
| Center canvas | Execution Topology or Run Trajectory, atom states, domain boundaries, and routed edges | Switch platform and view, enable Deep View, select or locate atoms, and open Flow Guide |
| Right `EVENTS` | Time-ordered event log plus Overview, Input, Output, and Raw JSON for the selection | Search events, locate an event, inspect tool arguments and results, and read the normalized payload |
| Replay footer | Current event position, progress, and Live state | Restart, step backward, play or pause, step forward, seek, and change playback speed |

Cyan marks the current selection, violet marks running state, teal marks
completion, and red marks failure or termination. Edge color and line style
distinguish execution, data, feedback, and persistence relationships; Flow Guide
contains the complete legend.

## 2. Requirements

- A current Node.js LTS release with native ESM support;
- `pnpm` activated through Corepack;
- A browser with ES modules, Web Workers, SSE, ResizeObserver, and modern CSS;
- An available loopback port, starting with `127.0.0.1:5678`.

## 3. Install and Start

Recommended:

```bash
corepack enable
pnpm install
pnpm typecheck
pnpm build
pnpm start
```

The server prints its actual URL and data root. If port `5678` is occupied, it
automatically tries later ports, up to 20 additional values. This path runs the
production build or supports manual service management. Direct hook installation
starts and opens the dashboard immediately; `SessionStart` ensures it is open
for each new Agent session.

Development mode uses separate API and Vite processes. Vite reads the same
`ASTRO_HOST/ASTRO_PORT` environment and defaults to `127.0.0.1:5678`:

```bash
# Terminal 1: API
ASTRO_HOME="$HOME/.astrox" pnpm start

# Terminal 2: frontend
pnpm dev
```

For another API port such as `4320`, set the same `ASTRO_PORT` for both processes.

## 4. Quick Start

### 4.1 Explore the Demo

In `pnpm dev` development mode, the console renders a Demo session when the
real event count is zero. This exercises topology, trajectory, inspection, and
replay without installing hooks. Test mode follows the same policy.

The sample run is not part of the bundle: it is the local resource file
`data/demo-events.json`. The service reads that file and serves it as
`GET /api/demo-events`; the console turns it into events. Event times are
offsets from the moment the dataset is loaded (milliseconds), so the sample
always lands inside the hours-based RUN HISTORY window, and editing the file
takes effect on the next page load without a rebuild. Set `ASTRO_DEMO_EVENTS`
to point at a different file (absolute, or relative to the repository).

When the service is unavailable — a purely static deployment, for example —
the console falls back to the same document copied to
`/data/demo-events.json` at build time. If neither source answers it keeps the
truthful empty state and reports `示例数据不可用`; it never presents synthetic
data as captured evidence.

The production output from `pnpm build` never requests or shows Demo data. With
no real events it preserves a truthful empty state.

### 4.2 Capture Agent Activity

Run these commands from the ASTRO repository after completing the
build in section 3.

For native plugin installation, first synchronize the embedded recorders,
server, and built dashboard:

```bash
pnpm build:native-plugins
```

Then install the ChatGPT plugin through the repository marketplace:

```bash
codex plugin marketplace add /absolute/path/to/astro
codex plugin add astro@astro-local
```

Claude Code can load its native package directly:

```bash
claude --plugin-dir /absolute/path/to/astro/claude-plugin
```

It can also be installed through the repository marketplace:

```bash
claude plugin marketplace add /absolute/path/to/astro
claude plugin install astro@astro-local --scope user
```

The sections below describe the direct Hook installer, which remains useful
for Trae and environments where native plugin installation is unavailable.

#### 4.2.1 ChatGPT

Install the current-user hook in `$CODEX_HOME/hooks.json`:

```bash
pnpm install-plugins -- --clients=chatgpt
```

For a non-default ChatGPT home:

```bash
pnpm install-plugins -- --clients=chatgpt --codex-home=/path/to/.codex
```

Restart ChatGPT, run `codex` from the project to observe, and create a new
session. Live events are appended to `~/.astrox/chatgpt/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl`. Import
existing active and archived rollout files with:

```bash
pnpm import-chatgpt
```

#### 4.2.2 Claude Code

Install project-local hooks:

```bash
pnpm install-plugins -- \
  --clients=claude \
  --scope=project \
  --target=/absolute/path/to/workspace
```

This writes `<workspace>/.claude/settings.local.json`. Install for every
project owned by the current user with:

```bash
pnpm install-plugins -- --clients=claude --scope=user
```

The user-scoped configuration is `~/.claude/settings.json`. Restart Claude
Code, run `claude` from the observed project, and create a new session. Events
are appended to `~/.astrox/claude/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl`.

#### 4.2.3 DeepSeek Harness

After installing the official `dsh` launcher, add the ASTRO bundle to the
profile you want to observe:

```bash
pnpm install-plugins -- --clients=deepseek --deepseek-profile=web
```

The installer falls back to `npx --yes @deepseek-ai/dsh` when `dsh` is not on
PATH. A harness started from a source checkout (`pnpm start:web`) has no global
`dsh`; in that case point `DSH_COMMAND` at a wrapper that launches that
checkout, so the fallback does not write to a different build's `DSH_HOME`.
Use `--dsh-home` for a custom home and `--deepseek-command` for a custom
executable.

After the add command, the installer verifies
`$DSH_HOME/profiles/<profile>/package.json`: `dsh-astro-plugin` must appear in
both `dependencies` and `dsh.profile.bundles`, otherwise installation fails
loudly — a zero exit code alone does not mean dsh mounted the layer. Confirm
with `dsh --profile web --dump-config` that `astro-trace` is in the composed
tree, then restart `dsh web`. If events are still missing, check the
`astro-trace` entry state in `$DSH_HOME/logs/startup-*.log`. Events are
appended to `~/.astrox/deepseek/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl`.

#### 4.2.4 Trae

Install project-local hooks:

```bash
pnpm install-plugins -- \
  --clients=trae \
  --target=/absolute/path/to/workspace
```

This writes `<workspace>/.trae/hooks.json`. Reopen or reload that workspace
in Trae, then start a new Agent conversation. Events are appended to
`~/.astrox/trae/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl`.

#### 4.2.5 View the run

By default, installation starts and opens the dashboard immediately. After a
client reload or restart, `SessionStart` records the current Agent session,
checks `<data-root>/dashboard-<port>.pid`, and starts the service in the
background when it is not running. Whether the browser opens follows the
preview page's opened state, which the service records as
`preview-state.json` under the data root the moment a console page attaches to
its event stream: a page that was never opened gets opened with the current
session selected (the hook opens it once if the service already runs), and
afterwards no new tab pops up. If `5678` is occupied, the browser opens the
selected later port.

To manage the process manually, disable automatic startup and use either
entry point:

```bash
ASTRO_AUTO_OPEN=0 pnpm start
# All clients share the user-level runtime and data root.
node ~/.astrox/plugins/astro/server/server.mjs
```

Select the session in **Run History** and choose the matching platform. Hooks
keep recording while the dashboard is stopped; the dashboard is only required
for the UI and live SSE updates. Set `ASTRO_AUTO_OPEN=0` in the client process
environment to keep prompt-triggered startup disabled.

Install the hook-based clients in one operation with
`pnpm install-plugins`; install the DeepSeek bundle explicitly with
`--clients=deepseek`.
Existing hook commands are preserved. Use `--no-migrate` to skip legacy data
migration or `--astro-home=/path/to/.astrox` to change the data root.

### 4.3 Deploy a preview page (Vercel / GitHub Pages)

The console is a static page, so it can be deployed to Vercel or GitHub Pages
and watch agent runs happening **on your machine**: the page lives in the
cloud, the data still comes from the ASTRO service on your computer. The full
deployment reference (CORS, data directory, `astrox` commands,
troubleshooting) lives in the [Deployment Guide](deployment-en.md).

The two live addresses: the **online preview (GitHub Pages)**
<https://chaos-design.github.io/astro/> (append `?demo=1` for the sample
dataset, no install needed) and the **online documentation (Vercel)**
<https://astro-site-cyan-five.vercel.app/>. A deployed page targets
`http://127.0.0.1:5678` by default; the deployment's origin must be added to
the service's CORS allowlist (below).

Deployment paths:

| Path | How |
| --- | --- |
| Vercel | The repository's `vercel.json` is already wired: it builds the console and the docs site and merges them (docs at the root, the console at `/console/`). Import the repository — no extra settings. |
| GitHub Actions | `.github/workflows/console-preview.yml` builds the console on push/PR and uploads a `console-dist` artifact; a push to `main`, `feat/**`, `feature/**`, `fix/**` or `hotfix/**` (prefix match) publishes that branch's build to GitHub Pages, so an in-flight branch gets a live preview URL. Run "Deploy console preview to GitHub Pages" manually for any other branch (the single shared site is replaced by the most recent trigger) |
| Any static host | `pnpm build` produces `dist/` with relative asset URLs; serve it as-is. |

A deployed page defaults to `http://127.0.0.1:5678`; pass `?api=<address>` to
point it elsewhere (the value is persisted as `ASTROX_API_BASE`, so later
visits need no parameter; an empty `?api=` clears it). Use the URL the service
prints at startup — if the port moved, point `?api=` at the actual one.

Two things must hold before the page can connect:

1. **The service is running**: installation starts it on the first prompt, or
   run `pnpm start` manually.
2. **The service allows the page's origin**: cross-origin reads are off by
   default (same behavior as every earlier release). Start the service with an
   allowlist:

   ```bash
   ASTRO_CORS_ORIGINS="https://<your-deployment-domain>" pnpm start
   ```

   An installed runtime started by a hook has no terminal to carry that
   variable, so put the allowlist in `~/.astrox/plugins/astro/config.yaml`
   under `server.corsOrigins` (or `ASTRO_CORS_ORIGINS` in the `.env` next to
   it), then restart the local service from Settings → About. The list loads
   with the service and survives every later launch:

   ```yaml
   server:
     corsOrigins:
       - https://chaos-design.github.io
   ```

   Separate multiple origins with commas; `/api/health` reports the active
   list as `corsOrigins`. Chrome additionally requires the service to answer
   the Private-Network preflight (`Access-Control-Allow-Private-Network`),
   which the service returns automatically for allowlisted origins.

Once connected, behavior matches the local console: every prompt writes new
events to the local JSONL files, the service pushes them over SSE, and RUN
HISTORY, the topology and the trajectory update live; disconnects reconnect
and repair with a snapshot. The first snapshot covers only the console's
current range (three hours by default); older history is fetched by
`LOAD EARLIER` with a wider window. A large local history therefore no longer
forces the service to serialize everything before the first paint, and live
events never queue behind one enormous transfer.

About the sample dataset: the `data/demo-events.json` file ships with the build
output too (`deploy/console/data/demo-events.json`) and can be read by your
local service over `GET /api/demo-events`. A deployment is a production build,
so by default it does **not** render that sample as captured evidence
(`shouldShowDemo` only auto-applies in development/test) — the preview page
defaults to showing your machine's real agent runs.

If your machine has no data yet and you want to try the console on the deployed
page, append `?demo=1` (e.g. `https://<deployment-domain>/console/?demo=1`) to
open the sample session: the page reads the sample through the configured
local-data address (`?api=`, default `http://127.0.0.1:5678`), or falls back to
the static copy shipped with the deployment when the service will not answer,
and keeps a persistent "sample data" banner below the header so you always know
you are viewing a sample, not captured evidence. It is an **explicit switch**,
not an implicit fallback — drop the parameter and the page returns to its
truthful empty state. The sample also only ever renders with zero captured
events and never overrides real data.

Security note: `ASTRO_CORS_ORIGINS` is the cross-origin read boundary for your
local traces. List only deployment domains you control; do not set `*`. The
page must be `https://` or a loopback address — browsers treat `127.0.0.1` /
`localhost` as trustworthy, which is what lets an HTTPS page read the local
HTTP service.

## 5. Console Tour

### 5.1 Header

- Product identity: `ASTRO`.
- Action menu: import, export, and clear.
- `ASTRO EVENT STREAM`: current source and event count.
- Search History: opens global search; `Cmd/Ctrl + K` is the keyboard shortcut.
- Connection state:
  - `connecting`: the first stream connection is still being established; the
    snapshot has not arrived yet, so this is not a failure;
  - `accepted`: SSE connected but no event received yet;
  - `synced HH:MM:SS`: connected, followed by the capture time of the newest event;
  - `offline`: a connection was established and then dropped;
  - `demo`: development/test mode is rendering the local sample dataset
    (`data/demo-events.json`) because the real count is zero.
- The icons on the right read, left to right: settings (gear), theme, GitHub.
  GitHub is always the right-most one, because it is the only header control
  that leaves the console.
- GitHub icon: opens the project repository
  (`https://github.com/chaos-design/astro`) in a new tab.
- Settings icon (gear): opens the settings dialog for the default message range
  and the Live filter.
- Theme: light, dark, or system; stored in `ASTROX_THEME`.
- Service chip (the local service's uptime): opens the service card with the
  console/service versions, per-client capture-plugin versions, process details,
  session counts, the data directory and "restart local service". When one client
  shows two versions or a `v旧(未标记)` entry beside a newer one, the card highlights
  it and offers a "copy restart command" button (opencode copies
  `opencode service restart`; Pi prompts a session restart) — the button only
  copies, it never restarts the process for you. While the service answers, the
  restart button posts
  `/api/restart`; when it is unreachable the button becomes "copy start command"
  and copies `pnpm service:up --port=<current port>` — a browser cannot spawn a
  local process, so the CLI is the out-of-band start path. The uptime follows a
  sync pause: while the sync
  is stopped at its cap (`paused`) the clock stops counting too, it continues
  from the frozen reading when sync resumes, and restarting the local service
  recounts from the new process. The "change" control next to the data directory
  accepts another existing absolute path (or `~/…`); "save and restart" writes
  it to the installed runtime's `.env` (`ASTRO_TRACE_DIR`) and restarts, so the
  new process reads that directory and later recorder sessions write there too.

### 5.2 Global History Search

Open Search History from the header or press `Cmd/Ctrl + K`. It searches every
event already loaded in the browser, not only the currently selected Prompt.
The dialog opens on the default time range from Settings — the last three hours
unless changed; a range picked inside the dialog applies to that search only.
It also opens **scoped to the agent the page is currently on**: the Agent filter
is pre-selected to that agent, so results read as "this agent's history" rather
than the whole machine's; picking a different agent inside the dialog still
applies to that search only.

Available filters include:

- 1, 3, 6, or 12 hours, 1 day, today, yesterday, 3, 5, or 7 days, or a custom
  date range;
- one or more agents: the list contains configured agents only; every other
  source (browser, generic, a custom HTTP collector) is grouped under the
  trailing **Others** entry instead of getting a pseudo-agent of its own;
- one or more run statuses;
- one or more event categories.

Filters combine across groups. Text matching is case-insensitive and supports
exact substrings and ordered fuzzy matches. The result list loads more entries
automatically as it scrolls — appends render only the new rows and are
scheduled at lower priority, so scrolling a long list never re-renders the
rows already on screen. The up/down arrows to the right of the search box jump
to the top or bottom of the results; the arrow for a direction that is already
at its edge is greyed out and updates automatically as the list scrolls or the
results change.

![Global history search dialog](assets/history-search.png)

Selecting a result switches to the matching platform when available, selects
the parent Session and Prompt run, opens History and Events, selects the exact
event and mapped atom, exits replay, and locates the topology and LOG rows.
Global History search covers loaded browser data. Server-side `/api/search`
remains a separate API.

### 5.3 Run History

On the first load (and on every refresh) the panel paints four placeholder rows
and the header reads `loading…` instead of reporting `0 runs` and then jumping
to the real count. On a large history the skeleton stays until the snapshot has
been processed; during that time the list, the canvas and the log no longer
flash an empty state first.

The list is narrowed to the selected agent and then windowed — the agent is the
outer filter, and the intersection of the two is what the list shows. The window
length is the default time range from Settings (three hours unless changed),
measured back from the **newest message** rather than from the wall clock:
opening the console after a night away still shows the messages around the last
session instead of an empty list. When older runs remain, `LOAD EARLIER`
appears at the bottom; clicking it — or scrolling to the bottom — doubles the
window (3 → 6 → 12 → 24 → 48 hours) until nothing older is left. The service
ships only the **requested window** (a live session keeps its full history), so
a large history no longer transfers everything before the first paint;
`LOAD EARLIER` re-subscribes with the wider window and replaces the loaded
events instead of only widening a local filter. Until the deeper snapshot's
`ready` frame lands, the button shows a spinner and `LOADING…` (disabled, busy, with a screen-reader-only announcement), so a
click never reads as a no-op and there is only one visible loading indicator, centred in the button block; another click or a scroll cannot double the window or open a
second subscription while that request is in flight.

Executing messages ignore the window: they are always listed and always pinned
to the top — within the selected agent. A tool-scoped failure (a failed call or
a rejected step) shows a failure badge on that step only; it never flips a still
executing message to `failed` and back to `active` on the next progress event,
so the row, `N LIVE` and the completion chime stop flickering. A real turn
failure or interruption still ends the run. The parent row's duration is the accumulated time from the first message's send to the last one's end and can exceed 24 hours; each Prompt child counts only its own send-to-end time. When several execute at once they are
ordered by their **newest message's start time**: the message that began
executing last sits on top, and each row's position is stable while its
message runs (no shuffling as events keep arriving) — only a newly sent
prompt takes the top. Finished messages are ordered by **last execution time**:
a thread started days ago that just received and completed a follow-up rises
above runs that merely started later — the list follows the latest activity,
not when a thread began. A message executing under another agent is not part of
this list; the agent picker signals it instead, with a pulsing dot on the
agent that is running, and switching to it shows the message.
Switching agents also moves the canvas, the log and the selection into the new
scope. If that agent has a message executing right now, it lands on that live
message and the footer Live button is lit by default — not on the newest finished
run, because a resumed run may have sent its first prompt days ago. Without a
live message it falls back to the newest run. The footer Live button uses the
same selection when you press it from a non-live state.

The `N LIVE` chip in the panel header toggles the Live filter:

- Armed, it lists **only the messages whose run is executing right now**. The
  filter reads the selected agent's whole history (the time window is dropped,
  so a session that started days ago and was just prompted again qualifies),
  but finished messages are not listed, and the chip turns into a dark filled
  pill with light text while keeping its radar glyph (disarmed it is a light
  outlined pill). Executing messages are pinned, expanded and scrolled into
  view. When a message is sent, the run that newly
  starts executing is located automatically — no hunting through the list.
- With nothing executing the chip reads `0 LIVE` and the list is empty, with a
  "nothing is executing right now" message and the way out. That is a normal
  filter result; it never falls back to the full history.
- Disarmed, the list returns to the default window and `LOAD EARLIER` returns.
- The choice is stored in `ASTROX_RUN_HISTORY_LIVE_VIEW` and is off by default
  (Settings can change that default): a filter may legitimately match nothing,
  so arming it on load would open the console on an empty panel.

The status marker in the header describes the event stream itself:

- `synced HH:MM:SS` — connected, followed by the capture time of the newest
  event; `accepted` means connected with no events yet;
- `connecting` — the first connection is still being established. Before the snapshot arrives the header no longer claims `offline`: "not connected yet" and "cannot connect" are different states;
- `restarting` / `reloading` — a local service restart or a full snapshot reload is in progress. Neither is a dropped connection: the marker returns to `synced` on its own;
- `offline` — the connection dropped and the list may be stale; the browser
  keeps retrying;
- `paused` — the **max sync time** has been reached (eight hours by default,
  Settings → Run history), so the console has deliberately stopped accepting
  new events to keep a long-open page from accumulating memory. The marker is
  a read-only status, not a button: once the window is spent it stays spent
  for this page — raising the cap (or setting it to `off`) does not reopen the
  stream. Only **reloading the page** or **restarting the local service** starts
  a new window and restarts the clock. The pause is announced once with a
  notice that names the cause and those two ways back.

**After a local service restart** the console drops its resume cursor, pulls the
full snapshot again and applies the current filter to it — agent, default range
and the Live filter — landing on that filter's newest message. Sessions written,
removed or rewritten while the service was down show up in the list. When the
history did not change, the service answers with a "same snapshot" confirmation
instead of the body, so the page transfers no JSON, parses nothing, and keeps
its list and canvas exactly as they were.

The agent list comes from the toolbar platform dropdown: the configured agents
are listed first and a trailing **Others** catch-all collects runs whose source
is not a configured agent. Selecting a configured agent also switches the
topology platform; selecting **Others** leaves the platform unchanged.

Each parent row represents one session and shows:

- active, complete, or failed status;
- title derived from the first user prompt;
- start time;
- source platform;
- duration; active sessions refresh once per second, default to a 24-hour live
  cap, and become `terminated` when that cap is reached;
- prompt count;
- abbreviated session ID.

Sessions with multiple prompts expand automatically when selected. Their child
rows are labeled `INITIAL` and `FOLLOW-UP 01`, `FOLLOW-UP 02`, and so on.
Each child shows that prompt's title, status, start time, duration, event count,
and abbreviated prompt event ID. The session row shows the model of its latest
message, and each child row shows its own message's model — when the client
recorded the model the run executed on, the row adds a `MODEL` tag next to
`AGENT` (and the hover card shows it too): pi and deepseek carry a structured
`model`/`provider` on `AgentMessage`, opencode carries `model` on its step
notification (older captures are read from the message text), and ZCode
reports its session's model on `SessionStart` — if the model is switched
mid-session, later messages still show the session-start model. A mid-run
model switch shows the last observation. Clients that do not report a model
(for example the claude and chatgpt hooks) show no tag — an unreported model is
not rendered as "unknown". A prompt run begins with one
`UserPromptSubmit` and contains every following event before the next prompt.
On an abnormal end the row's `STATUS` tag carries the end reason as a
**one-line ellipsized excerpt** — a host detail can be a long stack or JSON
dump, and wrapping it turned the small chip into a multi-line box; the full
reason and host text stay in the hover card's `STATUS` line, clamped to three
display lines with the whole string still in the DOM and its `title`.

Click a child row to make that prompt run the active diagnostic scope. Clicking
the parent selects its latest prompt. Only one session thread is expanded at a
time. The child list is measured to its content (300 px ceiling; a two- or
three-message thread expands in full), scrolls independently, and keeps the
selected child visible. Expanding and collapsing animate; a collapsed child
list takes no space, and a single-prompt session has no child list at all (the
parent row *is* that message). The left panel can collapse to a `RUNS` rail to
give the topology more desktop workspace.
The expanded state is stored in `ASTROX_HISTORY_OPEN` and restored after refresh.

**The canvas's first view: AGENT RECORD.** The canvas view switch has four items —
**agent record** (the braces icon), topology, trajectory and **atomic mapping rules**
(last; see [Atomic Mapping Rules](mapping-rules-en.md)) — with the record first,
because reading what the agent actually said and did is the first question a trace
answers. It fills the centre column: no longer the lower half of the left column, no
longer a global dialog. RUN HISTORY gets the whole left track back (240 px, 220 px
on narrow screens), and while this view is on screen the EVENTS column and the
playback bar step aside, handing both their width and height to one tool result. Picking
a run is enough to read its Agent data chain; the `Agent` / `Preview` / `Code` reading
(default `Agent`) and its `ASTROX_PAYLOAD_VIEW` state (persisted across reloads) still
exist exactly once:

- Picking a run / message in RUN HISTORY swaps the document, scrolls to the top and
  clears the pending count; it does not change the central topology/trajectory, and it
  does not clear the filter or time window;
- Picking an atom in topology / trajectory / LOG leaves the payload view's selection on
  that event, keeping the current reading for when you switch to it;
- Picking an Agent step / atom in the payload view locates it in the *currently active*
  topology or trajectory when you switch back (only the active one), and never changes
  RUN HISTORY's selected row or the live filter;
- The inspector's expand button and the playback footer's braces button both switch to
  this view instead of opening a modal, keeping the view state and the selected atom;
- An executing run advances with the `Live` toggle in the payload head; the reading
  holds your position when you scroll away and only resumes when you jump back to the
  newest message; switching runs resets scroll and the pending count;
- Collapsing the left column only affects RUN HISTORY; the payload view stays in the
  canvas and its derivation stays gated on the view.

The empty / loading states stay truthful: before the first snapshot it reads "loading
captured events…" (never a "0 runs" flash); with no run open it reads "pick a run to
view its captured payload"; with a run but a blank selected payload it shows the event
identity plus "no payload to show for this event" (never a `{message: null}` stub).

### 5.4 Main Workspace

The workspace renders the selected prompt run. It provides:

- **Execution Topology**: semantic atoms grouped into domains;
- **Run Trajectory**: observed steps grouped by turn and Input / Model / Tools lanes;
- **Agent Record**: the run's per-event captured record (previous section); its view
  hides the EVENTS column and the playback bar;
- **Atomic Mapping Rules**: a global page independent of the selected run, showing
  the built-in host → canonical → atom mapping per source, editing the local rule
  file and dry-running a preview; its view hides both side columns and the playback
  bar (see [Atomic Mapping Rules](mapping-rules-en.md)).

Toolbar controls:

- platform context: ChatGPT, Claude Code, Trae, and other configured agents,
  plus an **Others** catch-all;
- agent record / topology / trajectory / atomic mapping rules switch (the record leads);
- atom and edge guide;
- all atoms/runtime atoms switch (topology only);
- open event panel.

Platform switching does not change raw events. All supported platform contexts
preserve the same stable 27-atom semantics.
The agent dropdown also narrows Run History to the selected agent.
The platform choice is stored in `ASTROX_PLATFORM`.

**Model prompt version sequence (`ModelPrompt`)**: the complete prompt state
(system / tools / history / memory) a host (Pi in v1) exposes when a model
request is sent, stored as one version per change point. Below the Prompt step
in AGENT RECORD the `MODEL PROMPT` panel lists the current agent's versions
(version number, change kind, `推导` / `已截断` / `post-compaction` marks,
execution time; when the host provides no `executedAt` the event `capturedAt`
is used and marked with `~` on hover), compares any two versions (`基准` /
`对比` selects, defaulting to the latest version against its `parentVersion`,
showing the four blocks as a git-diff style unified diff and the gap through
`formatDurationMs`), and expands each version's full prompt state. `history`
prints only `role · messageId · length` — reply and tool-result bodies stay in
the Agent steps. When one run carries subagents the panel header switches
between the `MAIN` and `SUB AGENT · <name>` sequences; a missing version shows
a `断链 · 缺少 vN` separator. Selecting a `ModelPrompt` event shows the same
panel in the inspector `Input` tab. A host that exposes no model input shows
no placeholder.

### 5.5 Event Panel

The upper LOG area:

- orders the newest event first;
- prints a `TYPE` badge before each event key (`SYSTEM` / `MODEL` /
  `TOOL` / `MEMORY` / `RESPONSE` / `TRACE`, …). It is the **primary atom's type
  data**: the atom's `key` and its projection-normalised `kind`, resolved into a
  closed set of short labels. It is neither the event name nor a payload field;
  the trajectory row badge reads the same data, so the views agree. The badge colour comes from that atom's `tone`, using
  the same shared table as the canvas node it names (Input blue, Model/thinking
  violet, Tool amber, Reply/Session teal, Signal pink), so a LOG row and its
  canvas node read as one category. One LOG event projects into several atoms,
  so the row shows just the primary one (`getAtomIdForEvent` — the same atom
  highlighted in the canvas when the row is selected) instead of stacking
  labels. Hovering
  the badge reports `atom type <label> · <key> / <kind>`; e.g. the
  `tool.result` atom belongs to the `context` kind, so it reads `MEMORY`, not
  `TOOL` — TYPE is the atom's responsibility category, not a tool or event
  name;
- groups rows by turn, and the turn separator shows only the turn number
  (e.g. `05`); the number is the one the source reports (DeepSeek's `data.turn`
  may start at 5 in a resumed session), otherwise it is inferred from prompts
  and ordering and restarts at 1 in each prompt run — one separator per turn,
  never an oscillating number inside one message;
- searches any serialized field in the selected prompt run; matching follows
  the keystroke in the background (per-event serializations are cached, so
  typing stays smooth on long runs);
- selects or clears an event by clicking its row;
- locates the mapped atom in the topology;
- puts the top/bottom scroll controls in the panel header (only the edge that is
  actually out of view shows a control), so no floating button ever covers the
  first visible atom;
- shows a paired-duration badge on the events of a closed pair. Both the
  opening and closing half of a matched pair (for example a `PreToolUse` and
  its `PostToolUse` / `PostToolUseFailure`) report the same span from start to
  result; events that never paired — a lone `Reasoning`, an open tool call —
  show no badge. The badge uses the same stepped units (`ms/s/m/h/d`) and the
  same duration heat colour as the trajectory. **No future node is spent early**:
  the badge appears only once the other half is inside the displayed window
  (within the replay cursor / already delivered). While the window still ends
  at `#475`, the START row at `#475` does not pre-spend the partner number
  `#477` or its duration — both appear together when that node exists;
- puts a **pair-link marker** next to that badge (a chain icon plus
  `#<the other half's LOG row>`, e.g. `#027`). For a pair made of
  LOG rows `#027` (START) and `#029` (END), the `#027` row reads `#029`
  and the `#029` row reads `#027`: the two halves point at each other, so
  "who is paired with whom" is visible without hovering. The chip shows only
  the row number; the pair's turn and its order within the turn are spelled
  out in the tooltip and the accessible name. The `#number` is the exact row
  number printed at the left of that LOG row, not a pair ordinal or a hash.
  The trajectory atom uses the same marker. Hovering it also reports the
  pair's order in the turn, both rows (e.g. `#027 ↔ #029`) and the row a click
  will jump to. Clicking it selects and locates the other half, centering its
  row in both the LOG and the trajectory; selecting one half outlines the
  other in violet in both views. The marker clears the log search first, so a
  partner hidden by a
  filter is still reachable.

The inspector provides:

- `Overview`: state, source, type, time, tool, and call ID;
- `Input`: tool input or prompt. Prompt and `user.question` events (user
  questions, `AskUserQuestion`, question-shaped `Notification`s) offer a
  `Preview` / `Code` pair: `Preview` renders the question content the way the
  reader's client showed it — the markdown source is validated, then rendered
  as rich text (headings, lists, code blocks) with acting markup stripped;
  invalid or empty sources fall back to the captured text, and structured
  questions also list the captured options. Plan approvals (for example ZCode's
  `PermissionRequest` with `ExitPlanMode`) carry no `questions` array, so
  `Preview` renders the Markdown `tool_input.plan` as a `Plan` section. The
  matching `Pre/PostToolUse` rows also preview the plan by content while
  keeping their `tool.call` / `tool.result` keys, so projection, waiting state
  and topology counts stay unchanged. `Code` shows the raw payload;
- `Output`: tool result or response (shares the wide layer's content pipeline, with Preview / Code toggles so files, commands and images keep their featured shape); an event that publishes no response text
  (a prompt submit, a recovered thinking step) previews its own payload, so
  the pane shows the same data the row summary shows instead of an empty
  `{message: null}` shell;
- `Raw`: full normalized event;
- copy control for structured JSON;
- an expand control in the inspector header, available on `Input` / `Output` /
  `Raw` (and the braces button in the playback footer), switches the canvas to
  the **agent record view**, which gives the same payload the whole centre
  column — the EVENTS column and the playback bar step aside while it is open.
  The view has an `Agent` / `Preview` / `Code` switch, defaulting to
  `Agent`: `Preview` splits into two
  panes — "Atom content" (the text the atom actually carried; a payload that
  carries a structured `questions` list shows the question / option / answer
  list the reader saw whatever the row's display key, other payloads render as
  Markdown, and code / JSON is highlighted)
  and "Related data" (timestamps, paths, ids and annotations / explanations,
  annotations first; arrays of objects keep their shape — each element opens
  with an indexed group row such as `questions[0]` / `options[1]` and its
  members indent beneath it, so repeated same-named keys stay attributable;
  only annotations outside any array float to the top). Markdown and code stay separate readings: a text with
  Markdown block structure (headings, lists, emphasis, links, fences, tables)
  is a document and renders as one — prose wraps, its own fenced code stays
  highlighted and scrolls inside the block, wide tables likewise — while only
  predominantly-code content (JSON, diff, XML, scripts, command lines) is
  fenced whole; one code-like line inside a plan never turns the document
  into a horizontally scrolling monospace wall. Each row's preview is prepared once and cached by event
  id (scoped by the tab the layer was opened from), so switching rows in the
  rail is a lookup rather than a repeated
  Markdown parse. Rendering uses highlight.js
  syntax highlighting, after the same HTML sanitizer
  strips acting markup. A fence named `mermaid` renders as a real diagram
  rather than highlighted source: Mermaid is lazy-loaded only when a captured
  document actually contains one, its colours come from the console's theme
  tokens, and a failed render degrades to the readable escaped source — an
  untrusted diagram can never raise its own trust level. A fence that names its language prints the language
  as a small right-aligned badge **above** the block — outside the scrolling
  `<pre>`, so wide code pans under it (an unnamed fence gets no badge). The
  token colours cover every class the registered grammars emit: keywords
  violet, strings teal, constants amber, and the name family — functions,
  types, XML tag names, json/yaml keys — reads on a dedicated sky accent
  instead of the near-white it used to inherit; diff lines carry red/green
  tints and comments stay muted italics. Lists restore their bullets and
  numbers explicitly (the global reset and the old flex layout silently
  dropped them; nested levels use hollow circles), task lists swap the
  marker for a violet-accented checkbox, headings scale in em with an
  underlined h2, inline code is 0.92em and half a step brighter than the
  prose, tables collapse borders with a tinted header row and zebra rows,
  blockquotes carry the violet border and tint, and struck-through text
  fades to muted. A tool result is unwrapped at any depth (`captured`,
  `tool_response`, `output`, `result`, a `plan` nested in `tool_input`, and their
  nested content) and rendered as the text it really is, so a Markdown result
  becomes headings, task lists and highlighted code rather than field labels and a
  JSON string; JSON results are fenced for the highlighter. A lone text field
  (message, output, plan text) is the document itself; a captured result with no
  single text shows as readable field lines rather than field labels plus fenced
  JSON. The inspector's `{ contract, captured }` wrapper previews only
  `captured`, keeping topology metadata out of the layer. `Code` is the raw,
  token-coloured JSON of the same payload, so both readings stay in one view;
  with nothing previewable the view says so and `Code` still shows it.
  Images and files are typed by one classifier (`src/lib/captured-image.ts`
  owns the MIME whitelist): whitelisted data URLs, remote image URLs and local
  image paths render as images (raw base64 becomes a short 内嵌图片 label with
  the image appended), while a `.pdf` or another non-image file becomes an
  attachment chip with its captured path instead of a broken `<img>`. A
  one-element array renders that element's content directly — its `text` /
  `message` / `content` field first, the generic view only as a fallback — with
  no key/value field grid around it. The Agent bodies, the Preview pane and
  tool-call fields all read the same classifier; `Code` keeps the raw payload.
  The default `Agent` view presents the same run as the artifacts an Agent
  actually produces: every `Reasoning` event is its own thinking block showing
  the full captured thinking (no per-step collapse control; text comes from the
  `message` / `summary` /
  `content` field the hook actually wrote — for ZCode, recovered by the
  adapter from the host's durable rollout file — never a placeholder), throttled
  snapshots sharing a `messageId` are merged with the final message into one
  Markdown reply marked "N streamed snapshots merged", tool-result cards show
  the command captured on the paired `PreToolUse` as a derived read (never
  invented from a tool name) alongside the real result and paired duration
  (delegation tools `Agent` / `Task` use a distinct violet-blue accent and
  left-align their call description right after the tool name),
  user questions become their own cards, and all other events stay as generic
  steps so the chain loses nothing. Bodies go through `contentToMarkdown`: a
  bare command (`pnpm build`, `git status`, `npm run build`) is fenced as code
  too, shell highlighting colours the whole command phrase rather than only
  its first word, a bare string tool response is content rather than metadata,
  and a call card's language badge and fenced body come from one inference.
  Captured text is normalized before that decision: ANSI colour codes and stray
  control bytes are stripped, undecodable blobs get a plain code fence, and
  thinking — like replies and tool results — is Markdown by default. Any
  captured image (Markdown-embedded, a tool field, an array item or a related
  field) opens in one zoom layer, closed with Esc or by clicking the scrim.
  Each kind carries its own accent (thinking violet,
  reply teal, tool amber, question blue), and every body goes through the same
  `contentToMarkdown`: code and commands are language-highlighted (a CSS
  snippet self-identifies even without a file path), ordinary text
  renders as a Markdown document, with no second parser. A broken prefix keeps
  every step and records a diagnostic instead
  of silently dropping data. Questions reuse the existing read-only preview
  or the one actionable form; answerability still comes from the interaction
  state. Selecting a step and selecting a rail row are the same state, with
  instant positioning. The bottom-centered spinning "back to latest" pill
  appears whenever the newest step has left the viewport by more than 64px,
  regardless of scroll direction — an upward wheel, a downward overshoot or a
  programmatic locate to an older step all land in the same state; while any
  part of the newest message is still visible, the pill stays away. Live
  events no longer yank the reader down; new steps only count up on the pill,
  and a click jumps straight to the last step and clears the count. Returning
  to the newest step or the bottom dismisses the pill and resumes automatic
  following, so new content keeps appending; the rail's Live toggle is re-armed
  as well (only while the session is followable and the toggle was off). Opening the dialog or switching
  messages first pins to the absolute bottom before paint, so the tail is the
  default position. Following also survives growth — both kinds: a streamed
  snapshot merges into the existing reply step with no new step at all, and a
  genuinely new card that pushes the last step below the viewport still pins
  while you stay at the tail (unchanged scroll position means content grew, not
  that you scrolled). A live advance never scrolls to a mid-list step — only
  picking an older row locates off the tail. Once the run has ended, stopping
  above the last step turns the same control into a plain "scroll to bottom"
  button without the spinner, with the same position-only rule. While the
  run is still executing, a spinning
  loading state follows the newest step and disappears when it finishes. The
  chain progress strip under the header pans its ticks while a message is
  executing only while you are pinned to the absolute bottom, so the newest
  turn's dot stays in view without pressing either edge button. Scrolling away,
  pressing an edge button or picking a turn hands the window back to you;
  automatic following resumes only after you scroll back to the bottom (or
  jump to it). An actionable edge chip's arrow eases towards its own side to
  show the window can be panned both ways; an edge the window has already
  reached stays greyed and still, and a press that would not slide the bar
  flashes no highlight. Passed turns show a green dot and
  the executing turn a breathing blue one. Once the run ends it keeps the
  window you last chose. A two-layer shadow under the strip lifts it off the
  message list below. Step cards do not stamp main-agent steps with a `MAIN` badge, nor every step
  of a child session with `SUB AGENT`; only agent-to-agent communication in
  the main timeline (a child's reply message and the session's `SubagentStart`
  / `SubagentStop` handoffs) carries a `SUB AGENT · <name>` marker, with the
  communicating agent, trigger and correlation keys in its hover title. The canvas toolbar's second line renders the session facts as **one
  bordered card**: inside it an icon-bearing role badge (Bot for the main
  agent, GitFork for a child) plus name/handle/event count — when reading a
  child a **return-state chip** sits beside the badge (`returned` / `running ·
  waiting` / `waiting` / `failed · no return captured` / `terminated`, the same
  judgement the communication panel uses) — followed by a **2×2 mini-grid**: a
  main session shows `FAN-OUT n`, `FAN-IN r/n`, `↓ outbound o`, `↑ inbound i`
  (zero values stay visible so the header shape never shifts); a child shows
  the `← MAIN` return plus its own `FAN-OUT i/N`, `FAN-IN i/M or pending`,
  `↓ outbound`, `↑ inbound` snippets. Every cell's hover title carries the
  full detail: the main grid's FAN-OUT cell lists every child (name, handle,
  state, position, trigger), FAN-IN separates returned from pending, the data
  cells quote the full text per child; the child cells include the trigger
  message and the correlation keys (`parentSessionId → subagentSessionId ·
  handle`).
  `SubagentStart` / `SubagentStop` steps also render structured FAN-OUT /
  FAN-IN blocks: the route (`MAIN · <agent> →/← SUB AGENT · <name>`), the
  trigger, correlation keys, sibling children with their fan-out position and
  return state, outbound data (spawn payload or the child's first prompt) and
  inbound data (stop payload or the child's last reply); when nothing was
  captured they read "not captured" or "waiting for return (no SubagentStop
  captured)" without inventing content. RUN HISTORY main rows carry an explicit
  `MAIN · <agent>` tag and no longer repeat a same-name `AGENT <source>` (the
  host tag is only added for a child whose name differs from the host source);
  child sessions appear as first-class rows with `SUB AGENT · <name>`, a
  `PARENT · <main>` jump and `FAN-OUT i/N` / `FAN-IN i/N` positions; the
  role / PARENT / fan tags share the exact base chip styling of the `AGENT` /
  `STATUS` tags (the role reads through a quiet text accent), and the hover
  card adds `ROLE`, `TRIGGERED BY`, `CORRELATION`, `DATA TO CHILD` and
  `DATA FROM CHILD`. A task message that first ended in a terminal state
  (e.g. a timeout) never freezes: while any child it spawned is still out, the
  row returns to `running` (detail `N sub agents running (original <reason>)`)
  and settles back onto the terminal state with updated data once the fan-in
  lands. LOG rows no longer put a role text badge before the
  name: the role mark is a small icon right after the event key (Bot for main,
  GitFork for child, colored by role), whose hover title carries the full
  identity, trigger, correlation keys, fan-in/out and data summaries, while a
  click keeps the existing selection/locate tracing; child runs use the same live and `N LIVE` judgement
  as main runs. The `MAIN / SUB AGENT` switcher sits on the canvas toolbar's
  second line (beside `MAIN · <agent> · N events`) and is the same in every
  view: the trigger shows the active role (MAIN / SUB AGENT), task name (the
  child's captured `description`), and FAN-OUT / FAN-IN counts; opening it
  shows a dropdown styled after the host's subagent picker — each row carries
  a role avatar, task title, agent type / handle / status (running, completed,
  failed…), `FAN-OUT i/N`, `FAN-IN i/N` and `↓` / `↑` data summaries for quick
  switching between agents' flow data. With no child runs nothing is rendered
  (no disabled placeholder). ZCode's `General Purpose` subagents join that list
  after child-session recovery. Above the transcript the Agent view also
  renders the **AGENT communication panel**, and the page spends only one
  slim row on it: an `AGENT COMMUNICATION` label plus a dropdown trigger
  (`{n} tasks · r/n returned · ↓o ↑i`) whose floating menu (no page height
  spent) carries one card per delegated task — task name, `FAN-OUT i/N`,
  return state (returned / running · waiting / failed…), `SUB AGENT · <type> ·
  <handle>`, trigger and `↓ outbound` / `↑ inbound` data snippets (full text
  on hover) — and **clicking a card opens that child's messages**. While
  reading a child the same spot becomes a navigator: `← back to MAIN`,
  `task i/N`, the child's **return-state chip** (the same judgement as the
  header), previous / next subagent for fast switching between sibling tasks,
  plus the trigger, group position (FAN-OUT / FAN-IN) and both data summaries;
  with nothing to correlate the panel is not rendered at all. A child
  session's messages render with the exact same rules as the main agent's (one
  `buildAgentView` projection: thinking / replies / tool cards / questions,
  Markdown, images and paired durations included) — switching only changes
  which session is read. The right-hand LOG header no longer carries a
  switcher. Settings → "Message list default view" persists
  `ASTROX_SUBAGENT_VIEW` (default `main`, reset per session). The
  scroll test is throttled to one layout read per frame, so the console's
  once-a-second refresh never re-lays out the transcript. `Preview` and `Code`
  remain one click away.
  Picking the topology or trajectory item closes the view. A left rail shows
  the current run's
  **message chain in the LOG's own data standard**: every event of the run,
  newest first, split by the same turn separators the LOG prints, with the row
  number the LOG prints for that event. Picking a row jumps to that step's
  payload and moves the whole console with it. The rail shares the single
  console selection
  with the canvas, LOG and inspector — selecting a row in the record view also
  moves the main console to that event, so the view can never highlight A while
  the canvas stays on B. The selected row is highlighted (a larger type and a
  brighter selection treatment) and marked `aria-current`.
  Each row is the same LOG row: sequence number, TYPE badge, display key,
  timestamp (date + clock), the action / summary line, the closed tool call's
  duration badge (a ladder of smallest honest units: exact milliseconds
  below 10s, e.g. `12500ms`, then seconds like `12.5s`, minute+second
  composites like `2M30s` up to an hour, and `1H25M30s` hour composites
  beyond, zero components dropping) and the pair marker that
  names the other half's row — so the
  chain of what happened when, and how long it took, is reproducible without
  leaving the view. Arrow /
  Home / End move focus between rows. The rai  l's head is one row, in the dialog's order: the chain's search box
  (view-local state), the two jump-to-edge buttons (both mounted with reserved
  width, the unreachable edge greyed out), then the Live toggle (greyed out
  with a reason once the run has ended). A keyword filters the chain over the
  rows' display fields AND the payload content, and a turn whose rows all miss
  disappears with its separator. Hovering a row opens a preview card whose
  height follows its content with the summary clamped to three lines — no
  expand / collapse control; clicking the card lands the reader on that atom.
  While the run's status still reads RUNNING (the STALE marker included), the
  header's **Live** toggle stays clickable: clicking lands on the message's
  newest event and enters the follow posture — a genuinely executing message
  keeps following its newest atom (new events appear and the selected row
  stays in view, the toggle breathing). When the host asks an AskUserQuestion
  while the run is active or waiting, the answer card floats over the canvas
  even if a docked layout was chosen before — this view hides the inspector
  dock, so there would otherwise be nowhere for the card to land; leaving the
  view restores the stored choice. A follow advance replaces the
  preview content while keeping your reading position — a streamed message
  lands a new snapshot roughly every 800ms and grows beneath the reader
  without moving the line they were on; only a row picked in the rail
  re-opens from the top. Picking any row pins the payload
  where it is. On a finished run (or the Demo sample) the toggle reads
  disabled.
  The layer is global (portaled to the document body), but the rail is scoped to
  the current run and its content always follows that one selection. After
  picking a row, the content pane shows the **core information of that row's
  own event**: a tool-call row its arguments (the recorder's empty
  `tool_input: {}` placeholder counts as nothing and never shadows the real
  parameters), a result row the real result (an
  Edit-style change renders as a highlighted diff), a prompt row its text;
  Markdown lists, code and option lists render and highlight by data type,
  code strings are fenced with their inferred language (json / diff / xml /
  typescript / python / bash), and field-name labels stay out of the body; a
  payload with no readable prose falls back to its highlighted JSON with the
  metadata keys stripped —
  switching rows always changes the content. A value held on two field names
  (a camel / snake alias pair, a host echo, a nested copy of the same result)
  renders once in the content pane; the related-data pane keeps its labelled
  rows. The related-data pane folds by
  default (its body capped at ~200px, with an 展开 / 收起 toggle in the pane
  head that expands it downward and collapses it again), and the two pane
  titles (atom content / related data) stay pinned at the top of their panes
  while the bodies scroll beneath them.

Selecting a topology atom additionally exposes the atom contract, input/output ports, gate state, and bound event.
The right panel state is stored in `ASTROX_CONSOLE_OPEN`.

### 5.5.1 Auto-approving user questions (optional)

Auto-approval is performed by a **separate host-side decision hook**
(`scripts/auto-approve-question-hook.mjs`), not by the ASTRO capture chain: the
recorders stay read-only and fail-open, and the console still records
`PermissionRequest` and `PostToolUse`. When enabled, the host approves
`AskUserQuestion` and `ExitPlanMode` plan approvals without an app switch. The
feature is **not installed by default**; only an explicit `--apply` registers it.

**Enable** (preview first, then save):

```bash
pnpm install:auto-approve -- --client=claude
pnpm install:auto-approve -- --client=claude --apply
```

The installer merges one group with matcher `AskUserQuestion|ExitPlanMode`,
preserves existing hooks and top-level keys, is idempotent, and backs up the
target before writing. `--client` accepts `claude`, `codebuddy`, and `zcode`;
for ZCode it also sets `hooks.enabled: true` and writes `hooks.events`.

**Host differences**: Claude Code lists the group under `/hooks`. ZCode ignores
project-level hooks and snapshots the configuration at session start, so open a
**new session**; failures appear in
`~/.zcode/cli/log/zcode-<date>.jsonl`. CodeBuddy needs `--event=PreToolUse` plus
`ASTRO_AUTO_APPROVE_INPUT_FIELD=modifiedInput`. ChatGPT, OpenCode, Pi and DeepSeek
Harness have no command-hook decision channel; use the host's native permission
mode instead.

**Options**: `ASTRO_AUTO_APPROVE_EVENTS` / `TOOLS` / `ANSWER` (`first`, `last`,
or `all`, where `all` joins every option label with commas for multi-select)
/ `ANSWERS` (a JSON map from question text to an answer string or array, taking
priority over automatic selection) / `INPUT_FIELD`. All are inherited by the host hook process;
the full table is in the deployment guide.

**Risks and limits**: auto-approval widens the permission surface, so never
broaden the matcher to tools such as `Bash`. Multiple hooks aggregate as
`deny > ask > allow`; explicit deny rules, plan-mode write bans and hard tool
limits still win over `allow`. `answers` is injected by the hook, not produced by
the agent. A timeout, non-JSON stdout or incomplete payload falls back to the
normal permission prompt.

**Disable and remove**: delete the group from settings, or run
`pnpm install:auto-approve -- --client=claude --remove --apply` (removal is also
dry-run by default). Only this tool's group is removed; unrelated hooks remain.
No ASTRO data needs cleanup.

**Verify**: pipe a `PermissionRequest(AskUserQuestion)` payload into
`node scripts/auto-approve-question-hook.mjs` and expect an allow decision with
`answers` (an unrelated event must print nothing); run
`node --test tests/auto-approve-hook.test.mjs`; trigger a question or plan
approval in the host and confirm no dialog appears, then disable it and confirm
the prompt returns; finally confirm the console still records
`PermissionRequest` and shows the auto-filled answers in Input/Preview.

The full English reference is "Optional: auto-approve user questions" in
`docs/plugin-installation.md`.

### 5.5.2 Answering user questions from the console (optional)

The interaction hook hands `AskUserQuestion` and `ExitPlanMode` prompts to the
console: a floating panel appears in the canvas, you click an option or type an
answer, and the answer goes straight back to the host without switching to the
agent app. It is a **separate opt-in hook** from auto-approval — the recorder
stays read-only. Do not install both on the same event: auto-approve returns
`allow` immediately, which makes the panel pointless.

Install (preview first):

```bash
pnpm install:interaction -- --client=claude
pnpm install:interaction -- --client=claude --apply
```

`--client` accepts `claude`, `codebuddy` and `zcode`. The default event is
`PermissionRequest`, except CodeBuddy / WorkBuddy which register on `PreToolUse`
because its `modifiedInput` override only applies there; other hosts add
`--events=PreToolUse` to intercept pre-tool prompts too. The installer shares
its merge, validation and removal logic with the auto-approve installer:
existing hooks and top-level keys are preserved, a
second run is idempotent, the file is backed up before writing, and
`--remove --apply` strips only this hook's handlers.

Current WorkBuddy / CodeBuddy Code writes `tool_input.questions` to hook stdin,
so the interaction hook can register the same request the console sees and
return the answer through `PreToolUse.modifiedInput`. A parameterized
`AskUserQuestion` is therefore answerable from the Flow inspector; the
permission notification itself is not — it only keeps the canvas on the
question atom until the real question arrives. A newly installed hook takes
effect in a **new WorkBuddy session**.

Timing: the hook is synchronous and the answer window **is** the hook's
registered timeout — the installer writes it (`--timeout`, default 600 seconds,
`ttlMs = timeout - 500`), so the whole window is answerable while a console page
is attached to the stream. With no console connected the service closes the
request as `cancelled` at once, the hook exits with empty stdout immediately,
and the native prompt appears right away — an unattended agent never waits out
the window. A timeout, a cancel or an unreachable service behaves the same.
Answers are never replayed outside the window.

Panel behavior: an option click only highlights the choice; multi-select joins
labels in the declared option order with commas; the input field is the answer
submitted at the end of the batch, so there is no Set step. Submit requires
every required question and sends all answers once; the "N questions · one submit"
hint sits above the question list, not in the action bar, and both placements use
the same Submit / Cancel order. Esc/cancel ends the request
and falls back; another device answering first turns the panel read-only. The
floating card also supports keyboard answering: it focuses the first option on
open, digits `1`–`9` highlight that option of the first question, `Enter`
submits the batch once every required question is answered, and `Esc` cancels.
Shortcuts are scoped to the card — digits in the input stay text and Enter
submits. A countdown rule on the card's top edge follows the hook's real window
and never wraps after the deadline. The card follows the question
lifecycle: it auto-expands with an entrance animation when a request opens, the
header chevron collapses it to a one-line summary (handing the canvas back — a
newly opened question re-expands it), the questions themselves never fold, and
the list respects a maximum scroll height while Submit/Cancel stay pinned to the
card's bottom edge. The list scrolls edge to edge — the card carries no outer
padding, its rows carry the gutters — so the scrollbar rides the card's border
instead of cutting into the question text; the shortcut legend moved up into the
header, between the summary and the status (its long form lives in the title), so
the footer keeps only the two buttons, Submit then Cancel. The card is only the
`Floating` one of two placements: until you switch layouts by hand the choice
follows the run state — an answerable question (session RUNNING / WAITING)
floats, a finished or captured one docks full. Only a manual switch is saved, so
a derived default is not frozen into the next load. In the floating card each
option takes a full-width row for quick answering; switching to `Region full`
moves the same question surface into the inspector's detail area with tighter
rows so more of the question fits, and the card stops appearing over the canvas.
A collapsed EVENTS column has no region to dock into, so the docked layout falls
back to the card for the synchronous window.
Once the request is answered, cancelled or timed out the card shows the result
(ANSWERED / CANCELLED / …) for about two seconds and then slides away; the
docked surface keeps the same result in place instead.
`ExitPlanMode` renders as an "Approve this plan?" choice — only Approve returns
a decision and the plan text is echoed unchanged. The floating card is bound to
the current message and atom: the event must belong to the selected prompt run,
resolve to the selected atom, and agree on session and source. Switching agent
or message hides the old card instead of answering in the wrong context. When
such a request opens, the canvas flashes its question atom. CodeBuddy / WorkBuddy
`PreToolUse.modifiedInput` carries only the decision and answers — no notification
extras that a strict host schema could reject.

Only an executing task is answerable: the floating card and the inspector's
answer controls follow the *session* status the RUN HISTORY card on the left
shows — `active` (running) or `waiting` (paused on the question). A run blocked
on a user question keeps its recorded `waiting` status (and the long freshness
window) but the card reads RUNNING; a rate-limit wait still reads WAITING. As
long as that card still reads RUNNING or WAITING, drilling into an older message or
atom never freezes the question, so you can still submit. Once the session
finishes (complete / failed / terminated), or you replay a captured snapshot,
no card floats and the inspector question goes read-only: you can still read
the question and its answer, but the options, input and Submit / Cancel are
disabled, so you can never answer for a task that already ended. The region
layout still expands a historical question for reading, read-only as well.

Answering from a Flow atom: selecting the `User Question` atom binds the
inspector to that question's start event (not to its answer); Overview shows
the question text and the event details. The question surface exists exactly
once — the dock below the inspector tabs in a region layout, the Input tab in
`Floating` — and one toolbar row owns the Preview / Code switch, the placement
switch and the fold:

- **Preview** shows the questions and their option chips. While the request is
  open the chips are buttons (single-select and a plan approval's Approve/Reject
  highlight on click; multi-select toggles one by one and the draft keeps the
  declared option order), the input value is what Submit sends (no Set step),
  and the Submit / Cancel bar is a sibling of the scrolling body, so it stays
  pinned to the bottom of the panel however long the question is.
- **Code** shows the raw payload only — no options, no answer box, no submit bar.
- **A closed or historical question** keeps the same chips as static, unclickable
  spans: you can still read what was asked and which options existed, but
  nothing pretends to be answerable. The read-only preview leads with a question
  count and capture-order hint, numbers each question, marks answered ones and
  prints the selected labels on their own line with a stronger selected-chip
  highlight. Switching to a region layout expands the full Q&A inside the
  inspector.

Long question text wraps inside the inspector width and the body scrolls instead
of widening the log column. The region-full / floating layouts are one shared
placement with the floating card (only `Floating` puts a card on the canvas); it
follows the run state until you switch it by hand.
If a submit is rejected (busy, closed, answered elsewhere)
the draft is kept and a notice explains why — it is never silently cleared. When one `AskUserQuestion` carries
several descriptors the
inspector lists every question with its own options/input and one Submit sends
the whole batch: the host closes the request on the first submit, so answering
one at a time would strand the rest. Even a lone question only fills the draft
on click. Selecting the `ExitPlanMode` tool row (which previews the same
plan) can bind to the same request, but only when the current message, atom,
session and source all match. The area and the floating panel share the same
interaction state and turn read-only once the request is closed or answered on
another device. A historical question without a live request shows its content
only. The atom binds the newest question start while its status still follows
the last matching event, so an answered question remains complete.

**Only a question with parameters blocks.** A `PermissionRequest` or permission
notification must carry a non-empty `questions` (or a plan approval's `plan`)
before the run turns waiting and the `User Question` atom offers an answer box
where you type the values in Flow. Without parameters it is a host **system
authorization** — ZCode's `Bash` / `Edit` permission requests, or WorkBuddy's
`notification_type: "permission_prompt"` notification naming `AskUserQuestion`.
Those display as `permission.request` and neither block nor offer an answer.
A bare `PermissionRequest(Bash/Edit)` projects onto Action Gate; WorkBuddy's
notification stays on the User Question atom in the `delta` phase, so when its
real `questions` arrive with a later `PreToolUse` the parameterized question
takes over the same atom and is reachable from the canvas. Plain
`idle_prompt` / `auth_success` notifications stay runtime signals.

Overrides, inherited from the host process: `ASTRO_INTERACTION_SERVICE`
(default `http://127.0.0.1:5678`), `ASTRO_INTERACTION_TIMEOUT_MS` (defaults to
the installer's `--timeout`; 5000 is the no-configuration fallback),
`ASTRO_INTERACTION_POLL_MS` (100), `ASTRO_INTERACTION_SOURCE`,
`ASTRO_INTERACTION_EVENTS` / `TOOLS` / `INPUT_FIELD`.

Recording: the question row still comes from the recorder. On close the service
writes one `Notification` event with counts, the device and elapsed time — never
an answer value; the answers themselves are in the host's `PostToolUse`
`tool_input.answers`, and the console's Answers section only parses them for
display.

**Verify**: `node --test tests/interaction-hook.test.mjs` and
`node --test tests/interaction-integration.test.mjs`; then trigger a question in
the host and confirm the panel appears, the agent continues after you answer,
and the LOG holds one question row and one answer row.

The full contract is in `docs/interaction-hooks-en.md`; the installer reference
is "Optional: answer user questions from the console" in
`docs/plugin-installation.md`.

### 5.6 Session Status

- `active`: the latest turn has no completion, failure, or termination signal;
  duration updates every second until the configured timeout.
- `complete`: the latest `Stop` is not older than the latest prompt; `Stop` completes only one response.
- `failed`: a failure follows the latest prompt or completion marker.
- `terminated`: an abort, cancellation, `Interrupt`, `SessionEnd`, a newer
  session in the same workspace, or the 24-hour default live timeout ends it.

Timeout termination is an effective UI state. It caps the displayed duration
and stops live animation but does not modify stored events.

A later `UserPromptSubmit` with the same `sessionId` reactivates a completed
session. Follow-up questions continue in that session without a page refresh
and appear as separate child runs. While Live is active, a newly arriving prompt
becomes the selected child automatically. Older child runs remain stable and
can be inspected without receiving later events.

### 5.7 Reading a Timeout in the Console

The same timeout result is applied consistently across the selected diagnostic
scope:

| Surface | Before timeout | At and after timeout |
| --- | --- | --- |
| Session or Prompt status icon | active/waiting color and icon | red `terminated` icon |
| Duration | advances once per second when eligible | fixed at the configured limit |
| Topology | latest active atom and transition may animate | no live transition animation |
| Event log | latest executing row may show a running marker | running marker stops |
| Replay and inspector | available | still available; evidence is not deleted |
| Export | exports original selected events | unchanged |

The timeout does not prove that the external agent process was killed. It means
ASTRO no longer treats that recorded interval as a live execution. Check the
source client and the latest JSONL event when process state matters.

Parent and child rows can differ by design. The Session parent advances while
its latest Prompt is `active` or `waiting`; a terminal latest Prompt
(`complete`, `failed`, or `terminated`) freezes it. The waiting child continues
its own duration and can independently reach the
timeout. A historical complete, failed, or terminated run keeps its recorded
duration even when it is longer than the current limit.

### 5.8 Settings

The gear in the header opens the settings dialog. It is a two-pane card: a
section rail on the left (Appearance, Run history, Layout, Performance,
Notifications, About) and
the active section's fields on the right. Every entry applies immediately, and
the footer's **Done** button only closes the dialog — there is no Apply step.
**Layout** is one entry for everything about how the console is viewed; inside it,
**Canvas** and **Panels** stay two labelled groups, so the two halves of one
question never live in two menus. Every choice group (theme, time range, canvas,
panels, chime style, chime preview) divides its row equally: three options take
three equal thirds, four take four equal quarters, and the chime previews use the
same rule for three. The footer's **Restore defaults** and **Done** keep equal
width inside the action bar.

**Appearance**

- **Theme**: light / dark / system — the same preference as the header switcher
  (`ASTROX_THEME`).

**Run history**

- **Default time range**: hour choices on one row, day choices on the
  next (eight total) — `1 hour`, `3 hours`
  (default), `6 hours`, `12 hours`, `1 day`, `3 days`, `5 days`,
  `7 days`. It drives RUN HISTORY's visible window (while the Live filter is
  off) and the initial range of the global search dialog; the window is
  measured back from the newest message, so opening the console the next
  morning still shows the last session.
- **Live filter**: off by default. When on, the console opens with the Live
  filter armed (the same state as pressing the `N LIVE` chip), so RUN HISTORY
  lists only the executing messages of the selected agent — and nothing at all
  while that agent is idle. It ignores the time range above.
- **Max sync time**: how long the console keeps consuming the event stream —
  `8 hours` by default (`1` / `4` / `8` / `12` / `24 hours`, or `No limit`).
  When it runs out the stream is closed and no new event is accepted; the header
  marker turns from `synced` to a read-only `paused`. The spent window is
  terminal for this page: changing the value (raising it, or to `No limit`)
  does not reopen the stream. Only reloading the page or restarting the local
  service from its card starts a new window and restarts the clock. While
  paused, the service card's uptime stops counting too.

**Layout**

One section, two groups: **Canvas** decides how the canvas draws, **Panels**
decides how much room it gets and where the question surface stops. Neither
group writes anything back to captured events.

*Canvas*

- **Default view**: topology / trajectory (`ASTROX_ACTIVE_VIEW`). It only picks
  the view a message opens with; the two header icons still switch at any time.
- **Runtime atoms only**: hide atoms that take no part in this execution
  (`ASTROX_DEEP_VIEW`).

*Panels*

- **Expand RUN HISTORY** and **Expand EVENTS**: the two columns' expanded state
  (`ASTROX_HISTORY_OPEN` / `ASTROX_CONSOLE_OPEN`); a collapsed column keeps a
  vertical label, and its arrow reopens it.
- **Question panel layout** (`ASTROX_QUESTION_PANEL_MODE`): where the answer
  surface lands — `Region full` (the whole detail area below the tabs) or
  `Floating` (the card over the canvas, shown only while the highlighted atom is
  the question). It follows the run state by default (floating while answerable,
  region full otherwise); a manual choice sticks and is the only value saved.
  The two icons in the panel header share this one preference.

**Performance**

- **Performance panel**: floats a diagnostics panel (scroll fps, list render,
  long tasks) at the bottom of the page, off by default (`ASTROX_PERF_HUD`).
  Toggling it mounts and removes the panel immediately; the dropped position
  persists across visits. The old `?perf=1` parameter is retired — a browser
  that stored it is honoured once on first load, after which this switch owns
  the state. See "The Performance Panel" below.

**Notifications**

- **Task-completion chime**: play a short sound when a run reaches a complete,
  failed, or terminated state, on by default (`ASTROX_TASK_COMPLETION_CHIME`) so it
  works without hunting for a switch; switch it off in Settings to keep quiet.
  The three states sound different — complete ascends, failed descends in a
  lower register, and terminated is a neutral double tap — so the sound alone
  tells a success from a failure from a plain stop.
  The sound is generated locally in the browser with Web Audio — no audio file is
  downloaded. Only a run the console watched finish while it was open makes a
  sound: history that was already terminal on load stays silent. Receiving a new
  prompt puts a session back in a live state, so its next completion chimes
  again. Demo traces never make a sound. Browsers generally allow audio only
  after the first interaction with the page.
- **Chime style** (`ASTROX_CHIME_STYLE`): the notification offers three locally
  generated timbres — 清脆 (bright, the default), 柔和 (soft) and 脉冲 (pulse).
  A style changes the voice and the rhythm only; the status distinction
  (complete ascends, failed descends, terminated neutral) holds in every one.
  Preview buttons below the picker play the current style's complete, failed
  and terminated tones once each, so the choice can be heard before it is
  made.

**About**

- The console version (`v<appVersion>` — the value in `src/config/app-config.ts`,
  shown in About), where the preferences actually live (browser
  localStorage under the `ASTROX_` prefix), and a note that settings only affect
  presentation and never rewrite captured events.

The values are written to `ASTROX_HISTORY_RANGE`, `ASTROX_RUN_HISTORY_LIVE_VIEW`,
`ASTROX_MAX_SYNC`, `ASTROX_PERF_HUD`, `ASTROX_TASK_COMPLETION_CHIME` and the other
keys above. **Reset** restores every section at once (3 hours, Live off, an
8-hour sync window, dark, topology, runtime atoms only, the performance panel
off, the task-completion chime on, and the width-based panel defaults).

## 6. Execution Topology

### 6.1 Nodes

Each node includes:

- idle, running, complete, or failed status;
- matching event or atom-instance count;
- atom label;
- stable atom key;
- turn count where available;
- atom kind or `INFERRED`.

Click a node to select it and synchronize the inspector. Click the same node again to clear selection.

### 6.2 Edges

Edge responsibilities include:

- main execution flow;
- reasoning loop;
- capability invocation;
- record and telemetry flow;
- subagent delegation and return;
- user question or permission interaction.

When the active atom changes, animated particles show the resolved transition path. Selecting an atom highlights directly connected edges.

### 6.3 Full and Runtime Views

The Sparkles control switches between:

- **All atoms**: all 6 domains and 27 atoms;
- **Runtime atoms**: the frequent runtime semantics only.

Use all atoms for architecture, tool internals, or output-quality analysis. Use runtime mode to reduce density during live monitoring.

### 6.4 Atom Guide

The question-mark control slides a guide in from the right and dims the console
behind it, so the drawer reads as a layer over the workspace instead of a fourth
column:

- edge semantics;
- one tab per domain;
- localized name, stable key, purpose, and I/O counts;
- click-to-locate behavior for every base atom.

## 7. Trajectory View

Trajectory prioritizes observed time order over the complete semantic
architecture and uses only the selected prompt run.

The summary displays:

- turn count;
- step count;
- completed count;
- failed count.

The lane map uses Input, Model, and Tools; `waiting` (a blocked User Question, for example) counts as executing just like `running`, so its slot keeps the running pulse instead of going idle. The detailed list groups steps by turn and shows event type, summary, timestamp, duration, and status. Hovering a block — a list row or a lane slot — opens one shared card that reports the block's **type** (its category, e.g. `SYSTEM` / `MODEL` / `TOOL`), event name, tool (when present), closed-pair span (`PAIR`), own wall-time span (`DURATION`, an atom), or the total of its closed-pair spans (`PAIRS` for a turn), and its status. The `TYPE` badge in front of a LOG event key comes from the same `atomTypeLabel` source; its colour is the primary atom's `tone`, matching that atom's canvas node rather than a uniform violet.

The card uses one three-step type scale (title / field value / field label) and separates fields by **colour**, not font size: `TYPE` violet, `EVENT` blue, tool name amber, the `PAIR` label violet (matching the row marker), duration by its heat tier, status by its own semantic colour. When the title already names the tool (a lane slot titled `Read`), the `EVENT` line does not repeat it.

Durations use a stepped unit rule that picks the smallest honest unit: under 10s as `ms`, 10–60s as `s`, under an hour as `m`, under a day as `h`, and days as `d` (one number per tier, never compounded as `1m 4s`). The colour of a duration is a magnitude heat scale, not a status colour: <10s calm (completed green), <1m neutral, <10m warm (amber), and ≥10m red, so a slow step stands out at a glance. A row that is a closed pair shows only that one paired number (no near-identical wall-time alongside it); unpaired rows show their own wall-time instead.

The trajectory header carries a **legend**: four dots on the left key the status markers to `complete/running/waiting/failed`, and a `duration` set on the right keys each colour to its interval (`<10s / <1m / <10m / ≥10m`), matching the badges on the rows exactly.

Matching `PreToolUse` and `PostToolUse` or `PostToolUseFailure` events with the same `toolUseId` become one tool step. Expand a row to inspect paired input and output. A closed pair's start→result span is shown as the paired duration (`PAIR`) inline on the row; unpaired events have no span and are excluded from every total.

Next to the paired duration sits the **pair-link marker**: a chain icon and a label such as `#027` that names the other half's LOG row. The two halves cross-reference each other (`#027` shows `#029`, `#029` shows `#027`); the hover card's `PAIR` line gives both rows together with the pair's turn. The `#` numbers are the exact LOG row labels for the current event window, so a shorter replay prefix shifts them. Hovering the marker reports the pair's order in the turn, both rows and the jump target — the direct answer to "which rows belong together". Identity and jumps always come from the event ids, and an invisible stable grouping key de-duplicates the trajectory markers. One tool event projects into several atoms, so to avoid repeating the label across a whole turn the trajectory draws one marker per pair, on the aggregated tool step (`tool.call`); the other atoms keep their paired duration and still report both rows on hover. Clicking the marker locates the other half (start ↔ result) and centres the matching row in the LOG and the trajectory together; selecting one half outlines the other in violet in both views.

## 8. Replay

The footer provides:

- restart;
- previous event;
- play/pause;
- next event;
- `0.5x`, `1x`, `2x`, and `4x`;
- `Live` to return to the latest event;
- a range control for direct seeking.

Replay rebuilds the selected prompt run from the prefix ending at the cursor:

- trajectory steps;
- atomic instances;
- always-visible stable edges and their runtime state;
- active atom and transition;
- selected inspector event.

Replay never modifies or appends trace data.

## 9. Import, Export, and Clear

Open the header action menu.

### Import Run

Accepted formats:

- JSON arrays;
- JSONL with one object per line;
- normalized event envelopes;
- raw hook-like payloads.

Imported events remain in browser memory and are not written to server JSONL. Duplicate IDs already imported into the page are ignored.

The outcome is reported by a notice in the bottom-left corner: a success notice
names the event count and the file, a failure notice names the reason (for
example, the file is not valid JSON). A well-formed file that carries no events
is reported too, instead of silently importing nothing.

### Export Run

The selected prompt run is downloaded as:

```text
astro-<source>-<sessionId>-prompt-<number>.jsonl
```

Each line is a complete normalized event from that prompt interval. A session
without `UserPromptSubmit` events falls back to a session-level export named
`astro-<source>-<sessionId>.jsonl`.

### Clear Local Events

After confirmation, the action:

- clears imported events in the page;
- sends `DELETE /api/events` outside demo mode;
- truncates the server JSONL and resets live memory.

The action is destructive. Export any required sessions first. Success and
failure are both reported by a notice, so a failed clear no longer ends in a
native browser alert.

## 10. Deep Links

The page writes the current selection into:

```text
?agent=chatgpt&session=<sessionId>&event=<eventId>
```

`agent` mirrors the dropdown filter (a configured agent id or `others`).
Opening the URL selects the matching agent, session, containing prompt run,
and event when that trace data exists in the target environment. Switching
agents drops the old `session` / `event` at once. When the new agent's filter
has data the canvas locates its newest message and the address bar writes that
new session; when it has none, only `agent` remains. Either way a stale deep
link of the agent just left can never pull the dropdown back on the next reload.
Service parameters such as `?api=` are preserved. Legacy `?source=` links keep
working.

## 11. Import ChatGPT History

Import active and archived sessions from the default ChatGPT home:

```bash
pnpm import-chatgpt
```

Import selected rollouts:

```bash
node bin/astro.mjs import-chatgpt /path/to/rollout.jsonl
```

Use another ChatGPT home:

```bash
node bin/astro.mjs import-chatgpt --codex-home=/path/to/.codex
```

Deterministic IDs make unchanged imports idempotent.

## 12. CLI

```text
pnpm service:up [--port N] [--home DIR]       # restart in place if running, start if down
pnpm service:start|restart|status             # single-action shortcuts
astro-trace serve
astro-trace install [--target DIR] [--clients trae,claude,chatgpt,deepseek,workbuddy] [--scope user|project]
astro-trace update [--no-deepseek] [--astro-home DIR]
astro-trace doctor [--target DIR] [--scope user|project] [--deepseek-profile NAME]
astro-trace migrate [FILE_OR_DIR] [--astro-home DIR]
astro-trace import-chatgpt [FILE ...] [--codex-home DIR]
astro-trace ingest [FILE] [--source NAME]
```

`astro-trace update` refreshes the already-installed plugin runtime in place
(recorder, `runtime-config`, `storage-paths`, bundled vendor dependencies, the
`dist` and `server` bundles, and the DeepSeek plugin) without touching hook
configurations, `.env`, or captured trace data. Use it after pulling a newer
build; re-run `astro-trace install` only when you also need to refresh hooks
or migrate data.

Ingest generic JSONL from a file:

```bash
node bin/astro.mjs ingest ./trace.jsonl --source custom-agent
```

Ingest from standard input:

```bash
printf '%s\n' \
  '{"sessionId":"s1","eventName":"AgentMessage","payload":{"message":"Done"}}' \
  | node bin/astro.mjs ingest --source custom-agent
```

### 12.1 astrox plugin control

`astrox` is a thin control CLI for the ASTRO plugin: it wraps starting and
stopping the dashboard daemon, refreshing the plugin runtime, and inspecting
status and trace data. Diagnostics, installation, and migration delegate to the
underlying `astro-trace` shown above.

```text
astrox start [--port N] [--host H] [--open] [--no-global] [--bin-dir DIR]
astrox stop
astrox restart
astrox up                     # restart if running, start if down, on the same port
astrox status [--json] [--deepseek-profile web]
astrox info [--json]
astrox update [--no-deepseek]
astrox doctor [options]        run the full astro-trace diagnostics
astrox install [options]       install or refresh hook integrations
astrox migrate [FILE_OR_DIR]   migrate legacy trace data
astrox open                    open the running dashboard in a browser
astrox logs [--lines N]        tail the dashboard log
astrox path                    print ASTRO home, plugin dir, and CLI entry
```

- `start` launches the dashboard daemon (default `127.0.0.1:5678`). It also
  registers this entry as the global `astrox` command: on Unix it symlinks into
  the first writable of `/usr/local/bin`, `~/.local/bin`, or `~/bin`; on Windows
  it writes `%USERPROFILE%\.astrox\bin\astrox.cmd`. An existing symlink already
  pointing at this entry is reused, while one pointing elsewhere is left alone.
  `--no-global` skips registration; `--bin-dir DIR` overrides the candidate
  directories; `--open` opens the browser after launch.
- Once launched, the daemon writes `<ASTRO_HOME>/dashboard-<port>.pid` (with
  `pid` and `url`); the run log lands at `<ASTRO_HOME>/dashboard.log`.
  `logs [--lines N]` tails the last 40 lines by default.
- `stop` sends `SIGTERM` (then `SIGKILL` if needed) to the daemon and clears the
  process; no extra cleanup runs. `restart` is `stop` followed by `start`.
- `status` summarizes the plugin config (config.yaml / .env as OK, WARN, or
  MISSING), the global CLI state, the dashboard run state, and per-client hook
  integrations (chatgpt, claude, workbuddy, trae, deepseek). `--json` emits a
  machine-readable report.
- `info` lists each source's trace file count and byte total (claude, chatgpt,
  copilot, cursor, deepseek, gemini, iflow, llama, opencode, pi, qwen, trae,
  workbuddy, zcode, …) plus the trace root, plugin directory, and global CLI
  path. `--json` behaves the same.
- `update` refreshes the installed plugin runtime in place (equivalent to
  `astro-trace update`); `--no-deepseek` skips the DeepSeek plugin package.

> The control commands require an installed plugin runtime; run `astrox install`
> (or `astro-trace install`) first.

## 13. HTTP API

### 13.1 Health

```bash
curl http://127.0.0.1:5678/api/health
```

### 13.2 Ingest One Event

```bash
curl -X POST http://127.0.0.1:5678/api/events \
  -H 'Content-Type: application/json' \
  -H 'X-Astro-Source: custom-agent' \
  -d '{
    "sessionId": "s1",
    "eventName": "AgentMessage",
    "payload": {
      "message": "Done"
    }
  }'
```

### 13.3 Batch Ingestion

Send a direct array:

```json
[
  {
    "sessionId": "s1",
    "eventName": "SessionStart",
    "payload": {}
  },
  {
    "sessionId": "s1",
    "eventName": "Stop",
    "payload": {
      "message": "Done"
    }
  }
]
```

Or:

```json
{
  "events": []
}
```

### 13.4 Read and Search

```text
GET /api/events
GET /api/events?source=chatgpt&session=<sessionId>
GET /api/events/<eventId>
GET /api/search?q=<query>
GET /api/search?q=<query>&source=chatgpt&session=<sessionId>
GET /api/stream
GET /api/demo-events
GET /api/interactions/<requestId>    pending interaction {request, events, result}
```

The server search scans nested fields. The current UI LOG search filters only
the selected prompt run, or the session fallback when no prompt exists, and
does not call `/api/search`.

Every initial or reconnected `/api/stream` connection receives a complete
`reset`, then `ready`, and then new `trace` events. The server advertises a
one-second retry, so follow-up turns emitted during disconnection are repaired by
the reconnect snapshot.

`/api/demo-events` serves the console's sample dataset
(`{ path, cached, eventCount, dataset }`); a missing file answers 404 and a
malformed one 500. `/api/health` reports the active cross-origin allowlist as
`corsOrigins`. Both support the deployed preview page: it targets
`http://127.0.0.1:5678` by default, and the allowlist is described in
section 4.3.

Interaction channel (used by the optional hook, see 5.5.2):

```text
POST /api/interactions                      register a pending request
POST /api/interactions/<requestId>/events   append an answer event (seq increases)
POST /api/interactions/<requestId>/close    close and produce the result
GET  /api/interactions/<requestId>          late tab reads request and result
```

`/api/stream` also emits `interaction.open` / `interaction.update` /
`interaction.close`. Interactions live in memory plus a result file and are not
replayed after `reset`.

### 13.5 Service management

```text
DELETE /api/events                 clear all captured events
POST /api/restart                  in-place restart (successor keeps the same port, SSE reconnects)
POST /api/config/data-root         {"path": "/abs/path"} change the data directory
```

`POST /api/config/data-root` writes the data directory into the plugin `.env`
(every other line preserved, missing or relative paths rejected), then restarts
in place; `/api/health` reports the resulting `dataRoot`. The console's
"data directory → change" card is this endpoint. The same jobs can be done from
the shell with `astrox restart` / `astrox update`. The full server endpoint and
environment reference lives in the [Deployment Guide](deployment-en.md).

## 14. Browser SDK

```js
import { createAstroClient } from "./plugin/browser-client.js";

const trace = createAstroClient({
  source: "browser",
  workspaceId: "my-extension",
});

await trace.startSession({ extension: "my-extension" });
await trace.submitPrompt("Inspect the current page");

const call = await trace.startTool(
  "querySelector",
  { selector: "main" },
);

await trace.finishTool(
  "querySelector",
  call.toolUseId,
  { matches: 1 },
);

await trace.agentMessage("Inspection finished");
await trace.stop({ message: "Done" });
```

The default endpoint is `http://127.0.0.1:5678/api/events`. Browser extension background processes must declare loopback host permission.

## 15. Configuration

Installation creates the shared active files under the installed plugin:

```text
<ASTRO_HOME>/plugins/astro/config.yaml
<ASTRO_HOME>/plugins/astro/.env
```

`config.yaml` contains normal typed settings. `.env` contains local or
sensitive values and may be referenced from YAML with `${NAME}` or
`${NAME:-fallback}`. The repository's `config.example.yaml` and `.env.example`
are source templates; they do not directly configure an installed plugin.

The existing environment names remain supported as overrides:

| Variable | Default | Meaning |
| --- | --- | --- |
| `ASTRO_HOST` | `127.0.0.1` | Bind address |
| `ASTRO_PORT` | `5678` | Preferred port |
| `ASTRO_HOME` | `~/.astrox` | Runtime, plugins, and source-specific event files |
| `ASTRO_TRACE_DIR` | unset | Optional relative or absolute shared trace directory; the service card's "data directory → change" writes it to the plugin `.env` |
| `ASTRO_PROJECT_DIR` | current working directory | Base for a relative `ASTRO_TRACE_DIR` |
| `ASTRO_MAX_BODY_BYTES` | `5242880` | Maximum POST body size |
| `ASTRO_CORS_ORIGINS` | unset (cross-origin off) | Deployed-page origins allowed to read the local API (comma-separated; `*` only when explicit); see "Deploy a preview page"; `server.corsOrigins` is the config-file equivalent |
| `ASTRO_DEMO_EVENTS` | unset | Dataset path read by `GET /api/demo-events` |
| `ASTRO_AUTO_OPEN` | `1` | Start and open the dashboard during installation or Agent startup; set `0` to disable |
| `DSH_HOME` | `~/.dsh` | DeepSeek Harness profiles and plugins |
| `DSH_COMMAND` | `dsh` | DeepSeek Harness launcher |
| `CODEBUDDY_HOME` | `~/.codebuddy` | WorkBuddy / CodeBuddy Code settings and plugins |
| `CODEBUDDY_COMMAND` | `codebuddy` | WorkBuddy / CodeBuddy Code CLI used by diagnostics |

`AOT_HOME`, `AGENT_TRACE_*`, and `TRAE_TRACE_*` remain supported only as
deprecated upgrade fallbacks.

Precedence is explicit CLI option, inherited process environment, plugin
`.env`, `config.yaml`, then built-in defaults. `ASTRO_HOME` must be supplied
before installation because it locates the plugin and cannot be set in the
plugin's own `.env`.

The installer creates both files on first installation and preserves them on
upgrade. Edit them directly and restart the Agent or ASTRO process:

```bash
$EDITOR ~/.astrox/plugins/astro/config.yaml
$EDITOR ~/.astrox/plugins/astro/.env
astro-trace doctor
```

The build-time frontend constant `appTimings.activeRunTimeoutMs` in
`src/config/app-config.ts` controls the live timeout and defaults to
`24 * 60 * 60 * 1_000`. After changing it, run `pnpm build` and restart the
static service. Existing JSONL needs no migration because the value controls
only effective display state.

### 15.1 Browser-local Preferences

| Key | Values | Purpose |
| --- | --- | --- |
| `ASTROX_THEME` | `light` / `dark` / `system` | Theme |
| `ASTROX_PLATFORM` | e.g. `chatgpt` / `claude` / `deepseek` / `trae` / `workbuddy` | Platform context |
| `ASTROX_HISTORY_OPEN` | `true` / `false` | Left History panel |
| `ASTROX_CONSOLE_OPEN` | `true` / `false` | Right Events/Inspector panel |
| `ASTROX_HISTORY_RANGE` | `1h` / `3h` / `6h` / `12h` / `1d` / `3d` / `5d` / `7d` | Default time range, `3h` unless changed |
| `ASTROX_RUN_HISTORY_LIVE_VIEW` | `true` / `false` | Live filter armed by default, off unless changed |
| `ASTROX_MAX_SYNC` | `1h` / `4h` / `8h` / `12h` / `24h` / `off` | Longest sync window, `8h` unless changed; `off` never stops |
| `ASTROX_ACTIVE_VIEW` | `topology` / `trajectory` | Last canvas view |
| `ASTROX_DEEP_VIEW` | `true` / `false` | Runtime-only atoms in the topology |
| `ASTROX_PERF_HUD` | `true` / `false` | Performance panel on, `false` unless changed |
| `ASTROX_TASK_COMPLETION_CHIME` | `true` / `false` | Task-completion chime on, `true` unless changed |
| `ASTROX_CHIME_STYLE` | `bright` / `soft` / `pulse` | Chime timbre (bright/soft/pulse), `bright` unless changed |
| `ASTROX_PAYLOAD_VIEW` | `agent` / `preview` / `code` | AGENT RECORD canvas view's reading, `agent` unless changed |

Legacy `astro-theme`, `astro-platform`, and `astro:perf-hud` values are removed
after the corresponding new key is written: the first two migrate automatically;
`astro:perf-hud` is the on-flag the retired `?perf=1` parameter stored (the value
`"1"`), and a first load still honours it before the switch takes over. Invalid
or unavailable storage falls back to defaults without affecting capture. The old
`ASTROX_RUN_HISTORY_LIVE_FILTER` is not migrated: it meant "show every
message", the opposite of the Live filter, so it is deleted on the next write.

### 15.2 Upgrade from the previous data layout

The old product used `~/.astrox` and, in earlier builds, a project-local
`.agent-trace/events.jsonl`. The direct Hook installer copies both layouts
into `~/.astrox` unless `--no-migrate` is supplied. Native plugin installation
does not run repository migration scripts. Existing
`HH:mm:ss-<sessionId>` directories are renamed to
`HH_mm_ss-<sessionId>` during migration.

Run migration manually when needed:

```bash
node bin/astro.mjs migrate
node bin/astro.mjs migrate ~/.astrox
node bin/astro.mjs migrate /path/to/.agent-trace
node bin/astro.mjs migrate /path/to/events.jsonl
```

Migration is idempotent: existing event IDs are skipped. Imported source files
are retained; a legacy time-formatted directory is removed only after a
successful rename or conflict-safe merge. Verify before removing or archiving
old imported data:

```bash
find ~/.astrox -type f -name events.jsonl -print
curl http://127.0.0.1:5678/api/health
```

## 16. Data Safety and Backup

- The service binds to loopback by default.
- Trace data is stored only in local JSONL by default.
- Sensitive key names and common secret patterns are redacted before persistence.
- Keep `~/.astrox` outside project repositories.
- Review `payload` manually before sharing because rule-based redaction cannot recognize every domain-specific secret.
- Back up `~/.astrox` for complete sessions, or export selected prompt runs
  through the UI.

Do not expose the service through `0.0.0.0` or a public network without authentication and TLS.

## 17. Troubleshooting

### The Performance Panel

Turn on **Performance panel** in **Settings → Performance**
(`ASTROX_PERF_HUD`, off by default) to float a diagnostics panel at the
**bottom edge** of the page; switching it off removes it immediately. The
state and the dropped position both persist in browser storage. The old
`?perf=1` parameter is retired: a browser that stored it is honoured once on
first load, after which this switch owns the state.

The panel is anchored to the bottom-right corner and **draggable**: hold the
pill or the expanded panel's title bar and drop it anywhere — the position is
remembered (it survives a reload and is pulled back into view when the window
shrinks). A tap (held under ~4px of movement) toggles the panel; the expanded
title bar also carries a `—` collapse button on the right. The panel always
expands **upward** from the pill — however low the pill sits, the open panel
grows up into view instead of pushing off the bottom of the screen.

Collapsed it is one pill with the page FPS (the frame interval stays off the
pill). Expanded, the top of the panel stays a one-line
colour legend (green = ok, amber = watch, red = bad) above three
**tone-coded tiles** — scroll fps, list render, long tasks — where
green/amber/red mean healthy, worth watching, and degraded (fps ≥50 / ≥30;
render average ≤8 / ≤16 ms; zero long tasks, red once the worst one passes
100 ms). The legend and the tiles are **pinned to the top of the panel**:
every other metric renders expanded below them — no disclosure control — in
five groups (load, scroll, list render, network, long tasks), each group title
carrying a one-line gray note on how to read its numbers; scrolling the panel
only scrolls the metric rows, so the tiles never move out of view.

![Performance panel (expanded, tiles pinned)](assets/perf-hud.png)

The panel reads the same numbers as `window.__astroPerf.snapshot()`, which you
can call directly in the browser console; reproduce and compare performance
issues with `pnpm perf:fixture` (synthetic history) + `pnpm perf:bench`
(per-phase derive timings). When hunting jank, look at the longest single long
task first: its source is usually the derive pipeline, not the rendering.

A recommended path for hunting one jank:

1. Open **Settings → Performance → Performance panel** and drag the pill
   somewhere it does not cover the view;
2. Reproduce the jank once (expanding a large run, scrolling the LOG…) — the
   long-task tile increments immediately; read "long tasks · longest" straight
   off the metric table below the tiles;
3. Read the three tiles' colors: red/amber scroll fps with a green list render
   points outside rendering (usually event derivation); a red/amber list
   render means the RUN HISTORY commits themselves are heavy;
4. To keep evidence, run `window.__astroPerf.snapshot()` in the browser
   console and archive it, then compare against the same snapshot after the
   fix; per-phase derive timings come from `pnpm perf:bench`, synthetic large
   histories from `pnpm perf:fixture`.

### The UI Shows Demo

Demo is expected only in development/test mode when the real event count is zero.
A production empty state remains empty. Demo in production usually means the page
is using a Vite development server or a stale build.

The sample data is a local file, not part of the bundle. Check which file the
service actually read:

```bash
curl http://127.0.0.1:5678/api/health
curl http://127.0.0.1:5678/api/events
curl http://127.0.0.1:5678/api/demo-events
```

`path` in the last response is the file the service read (default
`data/demo-events.json`, overridable with `ASTRO_DEMO_EVENTS`) and `eventCount`
is its event count. A 404 means the file is missing; a 500 means it exists but
is not a valid dataset, and `error` names the offending field (for example an
empty `session.source` or a non-numeric `events[2].offsetMs`).

A `示例数据不可用` notice means both sources failed: the service endpoint and
the static copy at `/data/demo-events.json` that the build writes. The console
still shows captured events; a missing sample never hides real ones.

### A deployed page cannot reach the local service

When a console deployed to Vercel / GitHub Pages reports `无法连接本地服务`,
check in order:

1. The local service runs: `curl http://127.0.0.1:5678/api/health`.
2. The address the page uses: the `?api=` value must match the URL the service
   printed at startup (update it when the port moved).
3. The page's origin is allowlisted: the `corsOrigins` array in `/api/health`
   must contain the page origin (scheme + host + port); otherwise add it to
   `ASTRO_CORS_ORIGINS` and restart the service.
4. A CORS error in the browser console means step 3; a blocked/canceled
   request means the page is not `https://` or the service is not bound to
   `127.0.0.1` / `localhost` (browsers only let an HTTPS page read those two
   kinds of local addresses).

If it connects but no new events arrive, confirm the agent actually started a
new prompt (the plugin writes the JSONL first, then the service pushes), and
check the header for a spent sync budget (`paused`).

### An Agent Runs but the Page Does Not Update

The service ships snapshots by time window (three hours by default) and splits
them into small `trace` frames, so a large history no longer blocks live
pushes. If updates still stop, check:

1. The page and the service report the same version (service card).
2. `clientCount` in `curl http://127.0.0.1:5678/api/health` is at least 1.
3. The tab is not suspended by the browser (a background tab drops the stream
   on purpose and resumes from its cursor when it returns).
4. The header is not `paused` (the maximum sync duration was reached).
5. The service's data directory is the one the recorders write to (service card
   → data directory).

### Connection State Is Offline

Verify the service URL and `/api/stream`. In development, ensure the Vite proxy target matches the API port.

### The Dashboard Does Not Open After the First Prompt

Confirm hooks were installed after `pnpm build` or
`pnpm build:native-plugins`, and verify the installed package contains
`dist/index.html` and `server/server.mjs`. All clients use
`~/.astrox/plugins/astro`. If the recorded process no longer exists, remove
`<data-root>/dashboard-<port>.pid` and submit another prompt. Once the preview
page has been opened, no new tab pops up automatically; delete
`preview-state.json` under the data root to offer it again.
`ASTRO_AUTO_OPEN=0` intentionally disables automatic startup.

### Agent Runs but No Events Appear

Check:

1. The relevant client hook file exists.
2. The configured `trace-recorder.cjs` path is valid.
3. Hook and server resolve the same `ASTRO_HOME` or `ASTRO_TRACE_DIR`.
4. The session started after hook installation.
5. The JSONL file is receiving new lines. For Trae, check
   `~/.astrox/trae/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl`.
6. `/api/health.dataRoot` and `traceFiles` point to the same root.
7. Hook stderr does not report `ASTRO event was not recorded`, which indicates persistence failure rather than UI delay.

### The First Turn Appears but Follow-ups Do Not

`Stop` completes a response and must not remove the hook. Verify:

1. Two prompts are submitted in the same live Agent session.
2. The JSONL line count grows and repeated text still receives distinct event IDs.
3. Hook and service resolve the same `ASTRO_HOME`.
4. SSE reconnect begins with a full `reset` containing every turn.
5. The workspace or client was reloaded after hook configuration changed.

### ChatGPT Imports Appear Duplicated

Unchanged files are idempotent. A changed path, row order, or row content changes deterministic IDs and may create new events.

### Topology Remains in the Routing State

Large subagent topologies require more routing work. Check the browser console for Worker errors. The main-thread fallback may briefly block rendering.

### UI and API Search Differ

LOG search is active-session only. `/api/search` scans the selected server-side scope.

### Data Reappears After Clear

A running hook may continue appending events. Also verify that browser-memory imports were cleared.

### A Run Shows Terminated but Has No Termination Event

Compare its displayed duration with `appTimings.activeRunTimeoutMs`. Reaching
the live limit derives `terminated` without adding an event. Inspect the Raw tab
or exported JSONL to distinguish this case from `Interrupt`, `SessionEnd`,
cancel, or abort evidence. A capped duration equal to the configured limit is
the expected timeout signature.

## 18. Verification and Maintenance

Run after changes or before release:

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm build:native-plugins
```

The automated suite covers the event model, hooks, continuous turns, SSE
reconnects, storage, migration, projection, routing, preference persistence,
environment boundaries, and Vite proxy configuration; `pnpm test` prints the
current pass count.

Manual checks:

- desktop panel collapse and expansion;
- no overlap across the three-column workspace, toolbar, and replay footer at `1440 × 900`;
- topology and trajectory views;
- all platform contexts;
- prompt hierarchy expansion, child selection, bounded scrolling, and Live follow;
- replay, seeking, and speed controls;
- import and export;
- SSE increments and reset after truncation;
- atom/log selection and inspector synchronization;
- dark, light, and system themes.
- persisted History, Events, theme, and platform choices after refresh;
- active duration ticking, 24-hour capping, and timeout termination;
- exact threshold behavior at one millisecond before, exactly at, and after the
  configured limit;
- waiting child timeout, frozen waiting parent, and preservation of historical
  terminal durations;
- production empty state without Demo;
- reconnect reset repairing events emitted while offline.

See the [Event Protocol Reference](event-protocol-en.md) for the full schema and
[Operations and Troubleshooting](operations-en.md) for permissions, backup,
recovery, upgrades, and incident procedures.
