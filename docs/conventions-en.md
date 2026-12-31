# ASTRO Project Conventions and Execution Rules

> Audience: repository contributors and coding agents working in this repo.
>
> This is the readable companion to the root `AGENTS.md`: `AGENTS.md` states the
> invariants an agent must not break, this document explains where they come from
> and where they live in the code. When the two disagree, `AGENTS.md` wins and
> this document must be corrected in the same change.

## 1. Scope

- Applies to the whole repository: the console in `src/`, the service in
  `server/`, capture and adapters in `plugin/`, the per-client portable plugin
  directories, `scripts/`, `tests/`, `docs/`, and the docs site in `site/`.
- Rules describe what must be true, not what once was. Historical reasoning
  belongs in code comments and explanatory paragraphs, not in rule bullets.

## 2. Directory responsibilities

| Directory | Responsibility | Not here |
| --- | --- | --- |
| `src/` | React console, domain projections, configuration, UI | capture logic, filesystem access |
| `server/` | HTTP, SSE, static hosting, JSONL repositories | presentation logic |
| `plugin/` | canonical recorder, adapters, storage paths, browser client | per-client hook lists |
| `*-plugin/` | portable plugin packages for one client each | shared cross-client logic |
| `scripts/` | install, migration, validation, packaging | runtime dependencies |
| `tests/` | Node test-runner suites | manual acceptance notes |
| `docs/` | paired Chinese/English user, protocol, architecture, operations and convention docs | generated output |
| `site/` | the docs site (reads `docs/*.md`) | copies of doc content |
| `data/` | local resource files such as the console's sample dataset | captured traces, user preferences |

## 3. Branches, commits, and pull requests

- Branch from `origin/main`. Do not pile unrelated work onto someone else's
  unmerged feature branch.
- Use conventional commit prefixes: `feat(console):`, `fix(console):`, `docs:`,
  `test:`, `chore(plugins):`.
- PR descriptions use `## 变更点 / ## 验证 / ## 备注`. The verification section
  lists the commands that actually ran, never "tested".
- Stacked PRs: when a branch is cut from an unmerged feature branch, set the PR
  base to that branch and state the merge order in the notes. Here
  `feat/hook-auto-approve-question` (PR #23) was cut from `507edc9` on
  `feat/user-question-md-preview` (PR #22), so merge #22 before #23. If #22 is
  squash-merged into `main`, run `git fetch origin` and
  `git rebase --onto origin/main 507edc9 feat/hook-auto-approve-question`, then
  change the PR base to `main` to avoid duplicating upstream commits.
- Do not commit `dist/`, `.astrox` data directories, scratch screenshots, or
  machine-specific paths.
- Unrelated working-tree changes belong to the user: never revert them, never
  smuggle them into an unrelated commit.

## 4. Code conventions

- TypeScript strict; frontend file names are lowercase and hyphenated, functions
  are lower camel case.
- Raw `TraceEvent` data is immutable. Status, duration, topology, and trajectory
  state are derived at read/render time; never rewrite or synthesize events.
- One definition per concept:
  - model prompt snapshots and their change sequence (issue #43): canonical
    payload parsing, labels, summary and the single-state Markdown render live
    only in `src/lib/model-prompt-state.ts` (called from `payloadToMarkdown`,
    never a second renderer); the version sequence, chain breaks and
    `diffModelPrompt` (block alignment for system / tools / history / memory,
    the only diff source) live only in `src/lib/model-prompt.ts`; Pi capture,
    normalization and change-kind inference live only in
    `pi-plugin/model-prompt.ts`; the panel is
    `src/components/model-prompt-panel.tsx`. `history` stores only `role` /
    `messageId` / `contentLength`, never result bodies; a host exposing no
    `modelPrompt` produces no placeholder; `ModelPrompt` lands on the existing
    `model-invoke` atom (no new atom or view);
  - error/exception classification lives only in
    `src/lib/exception-events.ts`;
  - RUN HISTORY liveness lives only in `src/lib/run-history-state.ts`
    (`isLiveRunStatus` + `isFreshLiveRun` + `collectLiveRunKeys`); the
    presentation of a run blocked on a user question also lives there, in
    `isUserQuestionWaitingRun`: the recorded status stays `waiting` (long
    freshness window, IDLE stale wording) while RUN HISTORY shows RUNNING; a
    rate-limit wait keeps its WAITING capsule;
  - the time window lives only in `src/lib/run-history-window.ts`;
  - retention of captured runs lives only in `server/retention.mjs`
    (`findExpiredSessions` / `pruneExpiredSessions`): expiry is the newest
    event's `capturedAt` (never the file mtime), the window is guarded to
    1–3650 days, and only `events.jsonl` session directories under the trace
    root are deleted. The console stores the preference only
    (`ASTROX_RETENTION`, default off / 15 days), previews through
    `GET /api/retention/preview`, prunes through `POST /api/retention/prune`,
    and the prune route must call `TraceRepository.forgetMissing()` so a
    removed session never lingers in memory;
  - the page frame rate lives only in `src/lib/perf-metrics.ts`
    (`startPageFpsSampler`, one 1-second window, paused while the document is
    hidden); the scroll-gesture tracker answers a different question and is
    not a substitute; sample rings belong to a `PerfMetrics` instance, the
    exported functions and `window.__astroPerf` use the `perfMetrics`
    singleton, and tests instantiate isolated collectors;
  - display durations have three formatters, all in
    `src/lib/duration-label.ts`: `formatDurationMs` (one dominant unit per
    tier, for LOG / rail badges), `formatPerfDuration`
    (`ms` → `s` → `01M01s` → `01H01M`, two digits, for the performance
    panel) and `formatExecutionClock` (the AGENT RECORD parent message's
    fixed-shape `DHMS`: H/M/S always two digits, a natural-count `D` from 24h up).
    Never inline a fourth;
  - the preview page's opened state lives only in `plugin/trace-recorder.cjs`
    (`readPreviewState` / `markPreviewOpened`, persisted as
    `preview-state.json` in `ASTRO_HOME`): the service marks it when a console
    page attaches to `/api/stream`, and the hook launch flow consumes it to
    decide whether the browser still gets opened;
  - turning a payload into a Markdown preview document lives only in
    `src/lib/payload-markdown.ts` (`payloadToMarkdown`: the real captured result
    is found at any depth — `captured`, `tool_response`, `output`, `result` and
    their nested `content` arrays — and returned as its text, so a Markdown tool
    result renders as Markdown instead of field labels and JSON; a `plan` nested
    in `tool_input` is read the same way; JSON results are fenced for the
    highlighter; an `answers` map becomes question → Markdown-answer rows, a
    `questions` list a numbered list with option bullets, and a captured result
    with no single text shows as readable field lines rather than a JSON dump —
    the inspector/overlay's `{ contract, captured }` wrapper previews only
    `captured`, leaving the `contract` topology metadata to the Raw tab);
    Markdown parsing, code syntax highlighting and
    HTML sanitizing live only in `src/lib/markdown-preview.ts`
    (`renderMarkdownPreview`, with highlight.js registering only the languages
    captured payloads carry; shell fences use a dedicated escaped tokenizer that colours the whole command phrase (verb, subcommand, plain arguments), treats `:` / `#` inside a word as part of it and includes `shell-session`; no bash grammar is registered, so a command verb has one definition
    that colours commands, flags, assignments and variables). A fence that
    names its language is wrapped in a
    `.md-code` header: the language badge renders **outside** the scrolling
    `<pre>` so wide code pans under it, right-aligned mono small caps. The
    token map in `styles.css` covers every class the registered grammars
    emit — keywords violet, strings teal, constants amber, and the name
    family (functions, types, tag names, json/yaml keys) reads on the
    dedicated `--code-accent` (it used to inherit near-white and disappear
    into plain code text); diff lines carry addition/deletion tints and
    comments stay muted italics. Shell fences use a dedicated escaped tokenizer
    that colours commands, flags, variables and assignments; inline comments
    and heredoc bodies are not commands. The Code view's `JsonViewer` keys use
    the same `--code-accent`, so switching tabs never recolours the payload.
    Captured text is normalized by `normalizeCapturedText`
    (`src/lib/payload-preview.ts`) **before** the format decision: ANSI escapes
    and stray control bytes are removed and `looksLikeBinaryText` sends
    undecodable content to a plain fence, so thinking / replies / tool results /
    the inspector share one fallback while the Code tab keeps the raw payload. Every JSON tree row reserves the collapse-toggle gutter (a hidden spacer on rows without a toggle), so a nested line never sits left of its own container; in the inspector's fixed-height panel the tree's own rows scroll (`.inspector-tabs__content--json`), never clipped.
    `.markdown-preview` restores `list-style`
    and block layout for lists: Tailwind's preflight resets `list-style`
    globally and a flex column blockifies `li` away from `list-item` — either
    alone silently dropped every bullet and ordered number; GFM task lists
    swap their marker for the checkbox and render as themed task **rows**
    (`.md-tasklist` / `.md-taskrow` cards, never a `<li>` wrap): the
    checkbox is a primary-tinted bordered square and the checked row mixes
    primary into the card.     Images in a payload (tool responses,
    related fields) render inline through the one helper
    `markdownWithEmbeddedImages` (`src/lib/embedded-image.ts`): raw blobs
    become a short label and the distinct sources append as Markdown image
    lines in every Agent step body and the Preview content pane. Both shapes
    are recognized: a `data:image/<mime>;base64,` URL, and the recorder's
    bare-body record whose body sits in a `base64` / `data` / `b64_json` / `uri`
    field with the MIME in a sibling `mimeType` / `mime` / `media_type` field
    (ZCode `toolResponse`: `type:"image"` + `base64` or `content[].data`;
    OpenCode `uri` + `mime`; WorkBuddy `image_url.url`), with the image magic
    bytes inferring the MIME when no sibling names it — the bare shape has no
    prefix, so prefix-only matching misses it and fences 170k encoded
    characters as a JSON text wall. One traversal collects both shapes and
    dedupes by source; no `JSON.stringify` + regex scan of the whole payload
    just to find an image. The Code pane keeps the untouched raw payload, and
    no second image renderer may grow in a component. All such images (including direct `<img>` in tool
    fields, array items and related fields) open through the one zoom layer
    (`src/components/image-zoom.tsx`): Markdown images via click delegation on
    `MarkdownView`, direct images via `ZoomableImage`, with a flat scrim so a
    streaming canvas never pays for a backdrop blur. Headings scale in em (h2 with an
    underline), inline code is 0.92em so the chip never inflates the line
    height, tables collapse borders with a tinted header row and zebra rows,
    and blockquotes carry the violet border and tint. The inspector's
    Input/Output/Raw tabs and the payload view share these two single sources.
    AGENT RECORD is the **canvas's first view** (`ActiveView`, the first item of
    `.canvas-view-switch`; `activeViewOptions` drives Settings in the same order)
    — no longer a left-column pane and no longer a global dialog: while it is on screen the workspace drops the
    EVENTS column (`.studio-workspace.is-payload-view`) and the canvas drops the
    playback row (`.canvas-column.is-payload-view`), leaving RUN HISTORY the
    whole left track. Its single projection is the pure `buildPayloadDocument`
    (`src/lib/payload-document.ts`), which yields a `PayloadDocument` (atoms /
    agentView / event index / row-first payload resolution / question binding),
    gated on `activeView === "payload"`. The rail head keeps the dialog's
    order — search box, jump-to-edge buttons, then Live — with the search still
    rail-local and the buttons always mounted. Because this view hides the
    EVENTS column and its inspector dock, a running / waiting AskUserQuestion
    falls back to the floating card through `effectiveQuestionPanelMode`; the
    stored dock choice returns once the inspector is visible again. A rail
    hover card sizes to its
    content with a three-line summary clamp and no
    expand/collapse control. `PayloadSurface`
    (`src/components/payload-surface.tsx`) is the whole reading and the only
    mount; `payloadViewMode` stays a single app-level source (persisted as
    `ASTROX_PAYLOAD_VIEW`, default `agent`). The inspector's expand button and
    the playback footer's braces button now switch that view instead of opening
    a modal. One toggle offers `Agent` (the default: the same event sequence
    projected as thinking blocks, merged replies, tool results and questions),
    `Preview` (rendered Markdown — headings, GFM task lists, highlighted code,
    mermaid diagrams —
    and question/option/answer lists) and `Code` (the untouched structured
    JSON), never a second conversion or sanitizer.
    Clients that only publish hook events (WorkBuddy / CodeBuddy / Claude /
    ZCode) carry no thinking or intermediate reply in their payloads; the one
    recovery path is `plugin/transcript-enrich.cjs`: it reads the host's
    `transcript_path` tail incrementally (256 KiB starting read; the cursor only
    advances past complete lines, and a single entry bigger than the window grows
    *that* read to its newline — no entry dropped, no body truncated), emits canonical
    `Reasoning` / `AgentMessage` payloads whose `messageId` is the transcript
    entry's own id, de-duplicates by `transcriptKey` in
    `<ASTRO_HOME>/transcript-state/<source>-<session>.json` (the session
    directory is timestamped, so a cursor cannot live there). The path comes
    from the hook or from the common spellings (`session_file`, …); a host that
    names none can be pointed at a file with `ASTRO_TRANSCRIPT_PATH` — Trae's
    hook publishes no transcript, so it recovers nothing automatically. It is
    fail-open (`ASTRO_TRANSCRIPT_ENRICH=0` disables it; a missing module or a
    corrupt line costs only that read).
    ZCode is the exception: its `transcript_path` is a short-lived temp file
    that is already gone when a reader looks at the event, so transcript
    recovery alone yields nothing there — its durable thinking lives in the
    host's rollout file `~/.zcode/cli/rollout/model-io-<session>.jsonl`
    (`ASTRO_ZCODE_ROLLOUT_DIR` overrides the directory), and
    `plugin/zcode-adapter.cjs` bypasses the recorder's own enrichment path and
    recovers both levels (transcript tail + the durable rollout via
    `plugin/zcode-rollout.cjs`) before writing the host event, de-duplicating
    by the rollout line's `requestId` + `attempt` so a resumed stream is never
    written twice. Both recoveries are incremental, idempotent and fail open;
    the mirrored `zcode-plugin/plugin/` copies are maintained by
    `scripts/build-native-plugins.mjs`, never by hand.
    The single Agent projection entry is
    the pure function `buildAgentView(events, platformId)`
    (`src/lib/agent-view.ts`): snapshots
    sharing a `messageId` merge with the final message into one counted
    ReplyStep, a broken prefix records a diagnostic while every step survives,
    and id-less legacy captures only fold time-adjacent `startsWith` chains.
    Streamed batches resume a prefix matched by the event-content hashes in
    `src/lib/event-prefix.ts` and project only the new tail; a pair, reply group
    or id-less chain crossing the boundary forces a full rebuild.
    Each Reasoning event stays its own block and shows the real captured text
    by default; `extractText` folds the fields hooks actually write (`message`,
    nested `summary`, `text`, `content`) without a per-client parser. Tool
    commands are read only by `getToolCallCommand` from the paired `PreToolUse`,
    never written back or inferred from a tool name; a structured tool's
    complete execution line is synthesized the same way by
    `getToolCallInvocation` (the tool name plus every short input field, with
    the diff-carrying old/new and content fields left to their own rendering).
    A question binds only to
    the blocking start event through `parseUserQuestionContent`; a finished
    question's recorded answers are projected onto that step from the paired
    result event through the one join in `mergeQuestionAnswers`, so the
    static preview lights the selected chips no matter which event the host
    wrote the answers on, and a question tool's result step carries the same
    answers plus the start event's option sets, shown in the shared
    `AnswerRows` rendering (its teal `ANSWERS` block) instead of a JSON body.
    `src/components/agent-transcript.tsx` consumes that result read-only;
    bodies still go through `MarkdownView`, `QuestionContent/Preview` and the
    shared per-value-folding `RelatedFields`
    (`src/components/related-fields.tsx`), and steps share the rail's
    `onSelectAtom` selection state. Every step body (thinking / reply / tool
    result / generic content) renders **in full** with no per-step toggle; the
    only folding left is a single overlong value in the related-fields inventory,
    and the question list is never foldable. A local image in a tool call field
    uses `classifyCapturedResource` with the real `apiBase` so it renders via
    `/api/file` rather than a path chip; file and prompt-reference content go
    through `contentToMarkdown` with a path-derived language, keeping numbered
    dumps' line gutter — `parseNumberedCode` accepts both `N→` and `N: ` prefixes,
    and `filePathFromNumberedDump` recovers the path from a `Read file …` header
    so a dump without a `file_path` field still gets its extension-derived language.
    Scrolling the Agent pane drives
    the rail too: the reading line's atom row scrolls back into the rail's
    visible band through the content-active follow effect (an explicit
    locate's eased reveal takes one pass of precedence). While the Agent
    pane is showing, the rail follows **the reading line only** — an armed
    Live follow still advances the selection, but it no longer owns the rail;
    `Preview` / `Code` are the views where the selected row decides. The
    selection-driven reveal is therefore skipped in the Agent view and
    `following` is not a guard on the content-active follow, so the two
    effects cannot fight over the same row. The bottom test has one definition,
    `isAgentTranscriptAtBottom` in `src/lib/agent-transcript-scroll.ts` (24px
    tolerance), and `isLatestStepVisible` decides whether the newest step is
    in the viewport (a tall last reply can be on screen well above the
    bottom). The overlay bumps `agentLocateRequest` only for an explicit pick
    so live follow never steals the reader's scroll; arriving steps never
    push a reader who is above the newest step — they only add up the count.
    `latestStepHiddenOutside` measures how far the newest step has left the
    viewport. The centered pill reads that position only: once the step is
    fully out of view by more than `AGENT_SCROLL_HIDDEN_STEP_THRESHOLD` (64px)
    it appears, with no scroll-direction latch — a programmatic locate to an
    older step and an upward wheel land in the same state, while returning
    downward or reaching the absolute bottom disarms it. The one generous
    follow rule is `isFollowingNewestStep` (same module): at the bottom, or
    the newest step anywhere in the viewport. There is **no cached at-bottom
    flag** — the append pin and the selection effects read it live from the
    DOM when a batch lands, so a batch arriving between a wheel gesture and
    its rAF cannot undo the reader's in-flight scroll. The tie-breaker for the
    other direction is `followAfterAppend` (same module): a new card grows
    `scrollHeight` and pushes the last step just below the edge, so post-append
    geometry alone calls a reader still at the tail "detached". The component
    pairs the live verdict with a snapshot taken at the last *observed* scroll
    (a real scroll event or its own pin, never a batch's re-check): an unchanged
    `scrollTop` while previously following means content growth, so the pin
    follows; a changed `scrollTop` means a gesture and the snapshot cannot
    override the live verdict. First open / chain switch pins to `scrollHeight`
    before paint, and returning to the bottom re-arms the same rule. While
    following, the append pin re-runs on every batch, even when the step count
    is unchanged:
    a streamed snapshot **merges** into the existing reply step, and keying
    the pin on the count alone let the text pile up below the fold of a
    reader who never scrolled. A live advance whose newest event resolves
    into an older (merged) step never scrolls the view mid-list and never
    disarms follow — only an explicit pick locates an older step. Once
    armed, a live run's pill carries the pending-step count and an ended
    run's becomes a plain "scroll to bottom" control. Locating the *newest*
    step (live follow, jump, or an explicit pick of the last step)
    pins the container to the absolute bottom (`scrollHeight`) so the tail
    lands flush with the bottom edge and follow resumes from there; only an
    *older* step aligns top-12px to keep it in context. Returning to the
    newest step resumes automatic appending. Each content kind carries its
    own accent and routes its body through the same `contentToMarkdown` for
    code/document highlighting. The bottom loading row appears only while
    the run is still executing (`live`). The progress strip (`ChainProgress`)
    is a scroll-completion bar whose fill and active tick follow the reader's
    position; its tick geometry re-measures on the last step **object** (not
    just the count or the last id), because a merged-snapshot batch grows the
    body while both hold still — with the pin fixed, the strip tracks the
    newest turn while following and moves only on a real scroll otherwise.
    While the message is still executing (`live`) and the reader is pinned to
    the **absolute bottom**, the tick layer pans to keep the newest turn's dot
    inside the visible window — the same `pan` the two edge buttons write, so
    one window has two ways to move it. Scrolling away disarms it through
    `shouldDisarmProgressFollow`, as does a hand pan or a tick pick; only the
    rising edge of a real scroll back to the bottom (or jump-to-latest,
    locating the last step, or a new chain) re-arms it through
    `shouldRearmProgressFollow` — a batch's geometry re-check never changes
    the posture. Once the run ends the reader's last window stays put. An edge
    the window has already reached is a disabled, idle chip *per direction*
    (`canShiftLeft` / `canShiftRight`, never unmounted — the strip keeps its
    grid), and a press that would not slide the bar is skipped before the
    handover and the pan highlight (`shiftTicks`'s `next === panRef.current`
    guard), so a no-op click never flashes a no-slide feedback over a static
    strip. An actionable edge chip's chevron eases towards its own side
    (`agent-progress-edge-hint-left/right`) to advertise the left / right pan,
    the hover cue stays scoped to the actionable chips, an idle chip stays
    still, and reduced motion disables it. A two-layer
    downward `box-shadow` under `.agent-transcript__progress` separates the bed
    from the list below (an `is-hidden` strip casts none). A passed tick uses
    the new `--green` token and the executing tick `--blue-deep`
    (including its breathe animation), with no second status vocabulary. A step produced by a
    delegated child carries a `SUB AGENT` badge from its `subagent` field,
    derived by `getSubagentAttribution` (`src/lib/trace-model.ts`) — the single
    reader of Pi's payload spellings (`subagentSessionId` / `subagentHandle` /
    `subagentAgent`), the envelope spellings and `parentId`; `buildAgentView`
    reuses it for reply grouping, so envelope-written test fixtures and
    payload-written real captures cannot drift. Main-Agent steps carry an explicit `MAIN · <agent>` badge.
    Issue #42 extends the same reader with canonical `parentSessionId` /
    `subagentSessionId` / `handle`; `src/lib/subagent-runs.ts` derives
    `messageSubagent`, the child-run index and `messageAgentFocus` from it only.
    RUN HISTORY / LOG `SUB AGENT` markers, parent jumps, topology subdomains
    and Agent view badges share that one source. Child runs reuse
    `collectLiveRunKeys` / `scopeLiveRunIndex` / `pinLiveRunHistory` with no
    second liveness rule; switching writes only `messageAgentFocus`, and only
    `ASTROX_SUBAGENT_VIEW` (default `main`) is persisted. Message-level main /
    child identity and names, triggering messages, fan-out / fan-in groups,
    correlation keys and both data-passing directions derive only in
    `src/lib/subagent-messages.ts` from the session pool, `getSubagentAttribution`
    and the subagent run index (nothing guessed, no persisted-format change);
    the canvas-toolbar `MAIN / SUB AGENT` switcher (one rich dropdown shared by
    every view, rendered only when a child exists), the toolbar session card,
    the `AgentCommunicationPanel` above the transcript, RUN HISTORY / the LOG
    event-key role icon and the Agent view step role badges and FAN-OUT /
    FAN-IN blocks all read that one module. A prompt run stays closed at its
    terminal event, but a late `SubagentStart` / `SubagentStop` mirror still
    binds to the prompt that launched it — and while a spawned child has not
    returned, the run revives to `active` (detail `N sub agents running
    (original <reason>)`) until the fan-in lands, then settles back onto its
    terminal state; the inbound data pass prefers
    result / output / response / error over the task description.
    The displayed message's execution
    time sits in the Agent transcript header: it reads the root display state
    (the same source the RUN HISTORY row reads — prompt-anchored,
    timeout-capped), advances on the root's secondly `now` tick while the
    message executes, and settles on the recorded total once it ends. The
    header times *this one* message, so it reads the one parent-message
    formatter `formatExecutionClock` in `src/lib/duration-label.ts` (`00H00M43s`,
    `01H01M01s`, `21H01M01s`, `1D01H01M01s` — no separators, H/M/S always two
    digits, a natural-count day tier from 24h up)
    rather than the general `formatDuration` (uptime / stale rows) or the
    stepped history ladder `formatDurationMs` that the LOG row badge and the
    rail badge share; the header also
    prints the run's turn count and folded event count
    (`view.stats.turns` / `view.stats.events`); those counts double as jump
    targets — hover opens a card naming the steps behind a count, click lands
    on the first. The head opens with the agent's brand `PlatformIcon` + label
    (`platformLabel` via `getAtomPlatformConfig`) and its captured client
    version (`sourceVersion`, threaded from the active events), so the run's
    identity lives in the header rather than a native title tooltip. No native
    `title` hover tooltips remain in the Agent view or the overlay rail. The
    global popup's rail instead has one controlled `AtomHoverCardLayer`
    (`payload-surface.tsx`): hovering a log atom anchors a single fixed card
    showing that row's own turn / sequence / event / key / type / status / time /
    duration / pair / summary, the card stays open as the pointer moves onto
    it, and the row still jumps on click. A tool step's header row carries its
    duration and pair marker inline (`agent-step__head-row`), not on a separate
    line, and its call renders in a mac window frame (`CallBlock`: window dots
    + tool name + `TOOL.CALL` badge; a real shell command with a `$` prompt,
    otherwise a labelled list of fields) — never `field=value` text. Every
    call comes from the one extractor `getToolCallInputs`
    (`src/lib/trace-model.ts`), producing `ToolCallInputs`
    (`command` / `toolName` / `fields: {key, value, literal}[]`); the `invocation`
    string is a thin formatter over it. Diff-carrying fields and a command's
    own `command` / `cmd` key are excluded so nothing prints twice. Both wrap
    at word boundaries (`overflow-wrap: break-word`, `white-space: pre-wrap`)
    instead of truncating mid-word or scrolling sideways. A one-element array
    renders its element's content directly — `splitPayloadPreview` reads the
    `text` / `message` / `content` body first and the generic view is only a
    fallback, never a key/value field grid; an array nested in
    `toolResponse.content` is found by `findFirstListPayload` using the same
    compact-list test, not by reading only the payload root. Images and files
    are typed by the single classifier in `src/lib/captured-image.ts` (one MIME
    whitelist): data URLs, remote and local images render as images, non-image
    attachments as a path-labelled chip; Agent bodies, call fields and the
    Markdown sanitizer all use it instead of growing another extension regex.
    The overlay's left rail is the run's **message chain in the
    LOG's own data standard**, fed by `overlayAtoms`, mapped from the same
    `buildLogEntries(activeEvents, …)` result the LOG list prints (app.tsx):
    one row per **event** (carrying the harness atom id it commits to), split
    by the same turn separators `buildTraceTurnIndex` produces. The old
    pipeline-atom rail (one row per platform atom, bound to each atom's newest
    event) could not reproduce the chain and must not come back. Per-row
    previews are cached by event id, **scoped by the inspector tab**
    (`cacheScope`); `payloadForAtom(atomId, eventId)` resolves the picked row's
    *own* event's payload, row-event-first — a tool-call row reads its own
    `tool_input`, a result row its `tool_response`, a prompt row its payload —
    and **which payload a tab previews has one definition**:
    `src/lib/inspector-payload.ts` (`payloadField` + `resolveInputPayload` /
    `resolveOutputPayload`) feeds both the inspector tabs and the overlay
    dialog, so a row cannot preview differently in the two surfaces.
    `payloadField` skips the recorder's **empty `{}` placeholder**
    (the recorder writes `tool_input: {}` when only the camel spelling exists)
    so it never shadows the real `toolInput.command` — that shadowing once
    blanked every tool call's Input preview. The output side reads the row's
    own result, then the paired close's, then a real reply / thinking text
    (`last_assistant_message` / `message` / `text`), and ends on the event's
    own payload — never a fabricated `{message: null}` stub, which once made a
    prompt row preview an empty JSON shell in the dialog while the Agent view
    body rendered the real prompt from the same payload — and the pane previews the
    payload's **core information**, never the raw
    envelope: a split with prose renders as Markdown (lists, highlighted code
    by data type), one without falls to the shared core extractor
    `payloadToMarkdown` (which reads the camel `toolResponse` spelling,
    renders a `structuredPatch` — and an Edit-style `old_string` /
    `new_string` pair in either snake or camel spelling — as a highlighted
    diff, and reads an array of compact records (a `todos` payload) as a GFM
    checklist instead of one fenced JSON blob), and only a payload
    with nothing to say falls back to highlighted JSON
    (`fallbackPayloadMarkdown`, dumping only the `captured` half of a
    `{ contract, captured }` wrapper) — switching rows always
    changes the pane instead of sitting on one shared empty state. The
    content block renders a value **once per distinct value**: two fields
    carrying the same value — a camel / snake alias pair (`toolInput` /
    `tool_input`, which the ZCode adapter persists in both spellings), a host
    echo, a nested copy of the same result (`error` === `tool_response.error`)
    — add no second block, and a live shared reference must not print its
    alias as a `[circular reference]` block. The one same-value key is
    `contentValueSignature` (`src/lib/payload-preview.ts`: cleaned string,
    stable JSON for structured values, no signature for null / empty), applied
    to `splitPayloadPreview`'s content segments and to the generic / readable
    views in `payload-markdown.ts`; the related-data inventory still lists
    every labelled row, and repetition *inside one captured value* is source
    data, never a renderer duplicate — it is not rewritten. The
    generic view is **content-only**: metadata keys stay out
    (`isPayloadMetaKey`; container keys like `tool_input` / `toolResponse`
    recurse instead), field-name headings are not printed, and a string value
    is fenced with its inferred language (`inferCodeLanguage` / `fenceCode` —
    json / diff / xml / typescript / python / bash; weak signals additionally
    require code punctuation or a multi-line body so prose never gets
    colourised — a single-line shell command qualifies through flags, chains,
    variables, a `VAR=value` prefix, or a command verb with plain arguments
    (`pnpm build`, `git status`, `npm run build`) when the line is not a sentence
    about a command; `items[0](ctx)` is no longer a Markdown link, while a
    heading or JSDoc block still makes the text a document; a shebang qualifies
    on its own. every unwrapped
    result text goes through this one fence decision, so a captured tool
    command never falls back to an uncoloured paragraph; a keyword match is
    **per-line** evidence, so a text carrying
    Markdown block structure — headings, lists, emphasis, links, fences,
    tables — is a *document* and renders as one (its own fenced code stays
    highlighted, wide code blocks and tables scroll inside their block), never
    wholesale-fenced into a horizontally scrolling monospace wall because one
    line inside looks like code (`export type …` sketches in an agent's plan);
    record fields of a multi-item array go through the same `contentToMarkdown` / `FoldableMarkdown` decision, so a command or nested object keeps its fence instead of a `String(value)` label dump;
    json / diff / xml / css self-identify and fence unconditionally, and `#` lines
    are comments in shell / Python so they never count as document evidence
    there). The related pane lists **every field** via `collectPayloadFields`
    (content keys, empty values, null/false/0, nested dotted paths — annotations
    first; arrays of objects keep their shape — each element opens with an
    indexed **group row** (`questions[0]`, `questions[0].options[1]`, the
    walk's `groupHeader`) and its members indent beneath it, so repeated bare
    keys (`label`, `label`, `label`) stay attributable to their element; only
    annotations **outside** any array float to the pane top); folding is
    **per value**, not per pane: only a value past
    `RELATED_VALUE_MAX_CHARS` (200) gets its own 展开 / 收起 on that row, and the
    two pane titles stay pinned while their bodies scroll.
    The rail
    head is **one row** — search box, two jump-to-edge buttons (both
    mounted with reserved width, unreachable edge disabled), Live toggle — and
    the rail has
    its **own search box** (rail-local state, the LOG's deferred-needle
    pattern over the rows' display fields AND the row event's payload content
    via `searchEvent` → `matchesEventQuery`, the shared per-event haystacks the
    LOG warms; the input carries a clear button; a turn whose rows all miss
    disappears with its separator). Picking a row goes through
    `handleOverlaySelectEvent`, which writes the same state the LOG's select
    handler writes (the event plus `getAtomIdForEvent`); the dialog holds no
    second selection: it only receives `atoms` / `selectedEventId` /
    `onSelectAtom`, and its content follows the main console selection
    reactively. The rail renders newest first (`[...source].reverse()` inside
    the dialog), so the first-executed event sits at the bottom, and turn
    separators are keyed by position, never by the turn value. Its rows reuse
    the LOG row itself (`.atomic-log__row`) — shared sequence, `atomTypeLabel`
    TYPE badge (carrying the primary atom's own `tone-*`, painted from the same
    `--type-tone` table as the canvas node it names), event-meta tone, timestamp,
    action / summary, the closed-pair
    duration badge (the **same stepped ladder as the LOG list**,
    `formatDurationMs` in `src/lib/duration-label.ts` — `ms` below 10s, `s`
    below 1m, then `m` / `h` / `d`, one dominant unit per tier, so the same
    pair reads with the same unit in both surfaces) and the pair link marker (the shared `PairLinkMarker`
    component extracted to `src/components/pair-link-marker.tsx`, also rendered
    by the LOG and the trajectory) — with rail-only CSS overrides that exist
    for readability: a wider rail, one step larger type, a wrapping key and a
    two-line summary, a selected row one step larger again with a brighter
    treatment, and **no hover styling on rows** (selected / running / partner
    rows keep their own state against the base `:hover` rule); a name must
    never ellipsize again, and the override selectors carry the
    `.atomic-log__row` scope so they out-rank the base row rules that follow
    later in the file. Arrow / Home / End move focus, and
    `payload-surface.tsx` must not grow a second row implementation, taxonomy
    or tone map. The rail header carries a **Live toggle** mirroring the
    console's live following: availability keys off the *recorded* status
    (`getRunHistoryDisplayStatus` — the RUNNING capsule the RUN HISTORY card
    keeps printing, STALE marker included), never the freshness-terminated
    display, so a run that went silent stays clickable until a terminal event
    lands; a finished run (recorded terminal status) has nothing to follow.
    Arming rides the session's newest prompt run with no explicit
    atom selection (like the footer Live jump) and then only *scrolls* the
    selected row into view as new events land — never a selection change;
    picking any row disarms. Returning to the transcript tail is a separate
    gesture: the `onReturnToBottom` rising edge re-arms the toggle (only while
    the session is followable and it was off), so "scroll back to the bottom
    keeps the newest message" applies to the Live button as well as to scroll
    pinning. Armed is the follow posture: a genuinely executing
    message keeps advancing to its newest atom, a STALE one lands on its newest
    event and resumes following the moment it produces an event again. Armed it
    breathes (a `payload-follow-breathe` halo); the label is the console's own
    Live mark. A follow advance (or any selection change the dialog did not
    originate) replaces the preview content **under the reader** while keeping
    both panes' scroll positions (an onScroll memo restored after each commit —
    a streamed message lands as a new event every ~800ms and grows beneath the
    reader without moving the line they were on); only a row **the reader
    picked in the rail** re-anchors both panes to the top, and switching to the
    Code view resets the memo so coming back opens from the start. The
    `{ __html }` wrapper handed to `dangerouslySetInnerHTML` is memoized on
    the html string (`previewHtml`, and `MarkdownView`'s `html`): React
    compares the wrapper by object identity, so an inline literal made every
    one-second app tick re-set identical markup and rebuild the children —
    a horizontal scroll inside a wide code block snapped back to 0 about once
    a second; with the memo React skips identical markup. The preview
    and related panes read one step larger than the
    inspector's, and their titles stay pinned while their bodies scroll. The
    read-only question preview
    (`QuestionPreview` → `StaticQuestionContent`) leads with a question count
    and capture-order hint, numbers each question, marks answered ones and
    prints the selected labels on their own line; static selected chips read
    stronger than live option buttons;
  - a captured answer has one rendering: `src/components/answer-rows.tsx`, shared
    by the floating card's result, the docked question surface, the
    inspector's historical Answers section and the Agent view (a question
    tool's result step shows its recorded answers in the same `AnswerRows`
    rendering, and a finished question's static preview lights the selected
    chips from the answers projected onto it). Selected options are reconstructed
    from the answer text by `matchAnswerOptions` in `src/lib/question-panel-model.ts`
    (only comma tokens exactly matching a declared label count, so free text
    like "Paris, France" never lights a "France" chip), painted as highlighted
    chips, with any remaining text rendered as Markdown. `QuestionResultList`
    keeps the request's question order through `resultAnswerRows`; drafts are
    cleared once the result arrives, so a historical selection must be derived
    from the answer, never from the draft;
  - the run model (which LLM a prompt executed on) is read only in
    `src/lib/trace-model.ts` (`extractRunModel` + the SessionStart fallback in
    `buildSessionPromptRuns`), which normalizes every client's payload spelling
    (pi's `model`/`provider` keys, deepseek's model object, opencode's step
    notification, zcode's session-start model) into one display string; runs
    without their own observation fall back to the session-start model, and
    the UI shows the `MODEL` tag only when a value exists;
  - the paired-event duration lives only in `src/lib/trace-model.ts`
    (`buildPairArtifacts`, one `createFlowEntries` pass producing the span map
    and the link map together; `buildPairDurations` / `buildPairLinks` are its
    two projections and must not walk the flow again): a span is
    reported only for a *closed* pair (a start event with a matching result,
    e.g. `PreToolUse` → `PostToolUse`/`PostToolUseFailure`); unpaired events
    are never counted, and a turn's `totalPairDuration` sums each unique pair
    once even though both halves and every projected atom carry the same span.
    The LOG row, the trajectory data layer (`pairDuration` /
    `totalPairDuration`), the Agent step's own `durationMs`, and the hover
    block card all read from this single source. No row pre-spends a future
    node: `isPairLinkInWindow` (same module) withholds both the span and the
    partner marker until the partner's 1-based LOG row is inside the displayed
    window; `buildLogEntries`'s third argument is that window count
    (`displayedEvents.length`). A step's `status` is
    `getExceptionOutcome` plus the host's own detail text — never a second
    failure list — and the Chinese reason sentences live only in
    `src/lib/run-history-state.ts` (`runTerminalReasonDescriptions`);
  - the pair-link marker's identity also lives only in
    `src/lib/trace-model.ts` (`buildPairLinks`, reusing the same
    `createFlowEntries` pairing): the two halves point at each other's event
    id, and the visible label is `T<turn>·#<the other half's LOG row>` (the
    turn comes from `buildTraceTurnIndex` on the start event; the row numbers
    come from the flow entry's `stepIndex` / `endStepIndex`, i.e. the numbers
    the LOG prints — a `#027` ↔ `#029` pair reads `T7·#029` / `T7·#027`).
    `rows` spells out `#027 ↔ #029` for the tooltip and hover card, while
    `ordinal` is tooltip-only context and is never printed on the marker.
    `pairId` (the start event id) is an *internal* grouping key (one trajectory
    marker per pair, one contribution to a turn's total) and is never
    displayed; row numbers shift with the current event window, so jumps
    always rely on `partnerId`. LOG rows, trajectory atoms, cross-view
    location and the highlight all read this one source — do not grow a
    second pairing inference;
  - the atom `TYPE` definition lives only in `src/lib/atom-types.ts`:
    `atomTypeLabel(key, kind)` resolves a closed set of short uppercase labels
    (atom-key override → normalised kind label → raw kind fallback), and
    `eventAtomType(event, platformId)` reads the `key` and the
    `toAtomicDefinition`-normalised `kind` of the primary atom chosen by
    `getAtomIdForEvent` (the same mapping that locates the atom in the canvas).
    The LOG row badge and the trajectory row badge (the hover card is gone;
    its `TYPE` now lives inline on the row) all call this one function — never
    derive a type from `eventName`, a
    payload field or a second classification table. Lookups are cached per
    `platformId` at module level so a long run does not rebuild the atom
    definitions per row; when one event projects into several atoms, the LOG
    prints only the primary atom's label;
  - turn numbering lives only in `src/lib/trajectory-model.ts`
    (`buildTraceTurnIndex`): a source that numbers its own turns keeps that
    number (DeepSeek's `data.turn` can start at 5), an opaque identity gets the
    next ordinal, identity-less events stay in the executing turn, and a leading
    preamble belongs to the first turn it introduces. LOG grouping, the
    trajectory view, and turn counts all read that one result — do not grow a
    second turn inference. The switch to identity mode is "any event names a
    turn", not "most do": a source that names even one turn is authoritative
    for the batch, so its unnumbered later prompts fold into the previous
    turn rather than opening a new one (a partially-stamped source is a
    contract, not a heuristic — see `docs/event-protocol-en.md` §6);
  - the display text for a user question lives only in
    `src/lib/user-question-content.ts` (`userQuestionSummary`): structured
    prompts, free-form text and plan approvals are extracted there, and LOG
    summaries, the atomic projection and the inspector Overview all read it —
    a question row never falls back to the tool name. What counts as a user
    question lives only in `src/lib/trace-event-kind.ts` (`isUserQuestionEvent`
    / `isUserQuestionStartEvent`): named events and a `Pre/PostToolUse` that
    names the question tool, plus — for a host with no `PermissionRequest`
    hook — a `notification_type=permission_prompt` `Notification` whose text
    names the question tool (WorkBuddy offers only that while blocked; its
    `PreToolUse` lands after the answer). Tool names match **exactly** after
    normalization (`AskUserQuestion`, `request_user_input`, …, OpenCode's bare
    `question`); prose matching searches sentences and therefore keeps the
    unambiguous names only — "question" alone is a noun of every sentence and
    never joins the prose matcher. `idle_prompt`, `auth_success` and
    permission prompts for other tools stay runtime signals. Whether it
    **blocks** is decided only by `isBlockingUserQuestionStartEvent`: a
    permission request / notification needs non-empty `questions` / `plan` to
    enter the waiting state and the Flow answer box; without them it is a
    system authorization displayed as `permission.request`. A bare
    `PermissionRequest(Bash/Edit)` projects onto Action Gate, while WorkBuddy's
    notification naming a question tool stays on the User Question atom in the
    `delta` phase so the later parameterized `PreToolUse` takes it over. The
    `user-question` atom's bound event is chosen only in
    `src/lib/execution-topology.ts` (the newest question *start*), while status
    follows the last matching event;
  - the binding between a question and an interaction request lives only in
    `src/lib/question-interaction.ts`: tool id first, then session plus
    verbatim question text, then — for the textless plan approval — the
    session's newest open ExitPlanMode request, with the answer key always the
    request's exact question text. Given a view scope,
    `questionMatchesCurrentView` additionally requires the event inside the
    selected prompt run, an atom resolved from that event, and a matching
    session/source; the inspector and floating card share that strict rule, so
    switching agent or message hides a stale request. The inspector and the
    floating panel share one interaction state and never infer "the current
    question" separately. The inspector has exactly one question surface
    (`src/components/question-content.tsx`, reused by the dock and the Input
    tab; Overview mounts no second answer box). One toolbar row owns the
    Preview / Code switch and the placement switch only — the question itself is
    never foldable, so the toolbar carries no collapse button: Preview shows the
    questions and their option chips, Code shows the raw payload only — no
    options, no submit bar. While a request is open the chips are buttons and
    the Submit / Cancel bar is a sibling of the scrolling body, so it stays
    pinned to the bottom; once it closes the same chips become static spans, so
    a captured question never looks answerable. The surface wraps long text
    inside the narrow panel and scrolls its body instead of widening the log
    column. Both answer surfaces build maps only in
    `src/lib/question-panel-model.ts`: option clicks highlight and fill drafts,
    typed text overrides an option without a Set step, and one Submit sends
    every question; the footer order is Submit / Cancel on both surfaces.
    `dock-full` / `float` is one shared placement
    (`src/lib/question-panel-model.ts` normalizes the retired `dock-half` /
    `half` / `bottom` / `side` values). Until the reader switches by hand,
    `autoQuestionPanelMode` follows the run state: an answerable question floats
    over the canvas, a finished or captured one docks full; only an explicit
    switch is persisted, so a derived default is not frozen into the next load.
    `dock-full` renders the same question surface under the inspector tabs
    filling the detail area with tighter rows, and only `float` puts the card
    over the canvas with one option per full-width row — so the card needs the
    question atom highlighted, while the docked layout also expands a historical
    question the reader selected. A collapsed EVENTS column has no region to
    dock into, so the docked layout falls back to the card for the synchronous
    window. The
    floating card and the inspector's answer controls are a live affordance:
    `isQuestionActionable` in `src/lib/question-interaction.ts` (delegating to
    `isPromptExecuting`, so both `active`/running and `waiting` count) gates
    them. The gate keys off the *session* status the RUN HISTORY card shows
    (`getRunHistoryDisplayState` over the active session), not the selected
    prompt run, so drilling into an older message or atom does not freeze the
    question while the task is still executing. Once the session reaches a
    terminal state, or the reader replays a captured snapshot, no card floats
    and the inspector question goes read-only — the event stays a preview,
    never an answerable request (the docked layout still expands a historical
    question for reading, but its controls are disabled). The card's questions
    never fold, its scrollbar rides the card edge (no outer padding; the rows
    carry the gutters) and the keyboard shortcut legend sits in the header
    between the summary and the status, so the footer keeps only the Submit /
    Cancel buttons. The
    inspector's batch answer builds its seq chain only in
    `answerInteractionQuestions` (`src/lib/interaction-client.ts`): one `text`
    event per question then one `submit` with the full answer map, with the
    single-question entry point a one-element wrapper. `shouldLocateInteractionRequest`
    in `question-interaction.ts` decides
    whether `interaction.open` flashes the question atom: only the same session
    and source as the run being followed, and only a locate pulse — never a
    selection change that would switch Live off mid-question. The floating
    question card follows the request lifecycle instead: it enters with an
    animation when a request opens, the header chevron folds it to a one-line
    summary (a new request remounts it by its `requestId` key and re-expands),
    the question list scrolls while the footer stays pinned to the card's
    bottom edge, and a closed request keeps the card readable ~2.4s
    (`--settling`) before it slides away — a stream reset that wiped the
    record dismisses it at once. The floating card uses the same strict
    current-message/current-atom binding as the inspector. Its question list
    has a mode-dependent maximum scroll height. Keyboard answering (digits
    highlight the first question's options, Enter submits the batch, Escape
    cancels) is decided only in `resolvePanelKey`, which refuses every
    shortcut on a read-only card; the listener lives on the card, not
    `document`, so digits in text fields remain text and Enter submits the
    batch. The countdown
    is one CSS animation from the request's own timestamps, with
    `interactionTimeLeft` the only ratio source for a numeric display.
  New consumers reuse those helpers; do not grow a second failure or live list.
- Sample (Demo) data lives only in `data/demo-events.json`: the service reads it
  through `server/demo-dataset.mjs` and serves `GET /api/demo-events`, and the
  console parses it only in `src/lib/demo-events.ts`. Do not inline another
  event array in a component, test, or service; tests that need a sample run
  read that file. The render gate lives only in `isDemoGateOpen`
  (`src/config/app-config.ts`): automatic in dev/test, and in a production
  build only when the reader explicitly passes `?demo=1` (parsed by
  `isDemoPreviewEnabled`) and there are zero captured events — a deployment
  never *implicitly* falls back to the sample.
- The deployed console's service address is resolved only in
  `src/lib/api-base.ts` (`?api=` → `ASTROX_API_BASE` → same-origin / local
  default) and requests go through `joinApi`; the cross-origin boundary lives
  only in the service's `ASTRO_CORS_ORIGINS` (off by default, explicit
  allowlist, Private-Network preflight answer), with `server.corsOrigins` in
  `config.yaml` as the durable form for an installed runtime. Do not hardcode
  `/api/...` in components and do not default the service to `*`.
- Files under `public/` are addressed through `assetUrl()` in
  `src/lib/asset-url.ts`, never with an origin-root path such as `/icons/...`:
  GitHub Pages mounts the page at `/astro/`, so a root path escapes the project
  prefix and 404s (this broke the agent dropdown's brand marks). The helper is
  currently exercised only by its test — the last `public/` assets were inlined
  into the bundle — but it stays the single definition to call if a `public/`
  resource is added back.
  `scripts/verify-console-build.mjs` re-checks the build in CI for root-path
  assets and confirms the artifact is the console only, with no docs site mixed
  in.
- Event-stream snapshots are windowed by `hours` and streamed as a `reset`
  frame (metadata) plus batched `trace` frames and a final `ready`. Do not go
  back to one `JSON.stringify(allEvents)`: a single frame of a
  multi-hundred-megabyte history blocks the event loop, so live events, health
  checks and every other SSE client wait behind it. Older history outside the
  window is reached by `truncated` + `LOAD EARLIER`, which re-subscribes with a
  wider window after clearing the cursor and snapshot key.
- The data-directory setting rewrites `ASTRO_TRACE_DIR` in `.env` only through
  `server/runtime-settings.mjs` (other lines preserved, relative/missing paths
  rejected); `POST /api/config/data-root` then restarts the service. Components
  must not build config paths or write files themselves.
- Platform-specific mappings belong in `src/config/atom-platforms.ts` or the
  relevant adapter; domain helpers stay platform-neutral.
- Prefer Lucide icons for interface actions. Brand glyphs (such as GitHub) ship
  as inline SVG components instead of adding a dependency. Agent marks are built
  by the local `createBrandIcon` in `src/components/agent-icons.tsx`, which gives
  every path node a key; do not fall back to lucide's `createLucideIcon`, which
  leaves path nodes unkeyed in v1.42 and warns on every multi-path mark.

## 5. The time window

- The window unit is **hours**, not calendar days: "last 3 hours" is the same
  span at 09:00 and at 23:00, and it does not change length at midnight.
- The length comes from the `Default time range` setting (`1h` / `3h` / `6h` /
  `12h` / `1d` / `3d` / `5d` / `7d`, default `3h`; hour choices on one
  row, day choices on the next), converted at runtime by `getHistoryRangeHours()`. The same value
  seeds the global search dialog, so a new option also needs an entry in the
  `HistoryTimeRange` duration table.
- The window **ends at the newest message**, not at `Date.now()`. Opened after a
  night away, the console still shows the messages around the last session.
- Executing messages ignore the window: `selectVisibleRunHistory` takes
  `liveKeys` as the window-exemption set. That set is already agent-scoped, so a
  neighbour's live session never enters the list through the exemption.
- Loading earlier messages **doubles** the window (3 → 6 → 12 → 24 → 48 hours)
  until `canLoadMoreRunHistory` reports nothing older.
- Switching agent or changing the default range resets the window width to the
  configured default.
- **An agent filter lists agents.** Both the RUN HISTORY dropdown and the global
  search's Agent filter contain only the configured agents from `agentOptions`;
  every other source (browser, generic, a custom HTTP collector) folds into the
  trailing `Others` (`OTHERS_AGENT_ID` / `matchesAgentSourceFilter`). The old
  behaviour turned every source found in the data into a pseudo-agent, so the
  menu grew with the number of collectors and stopped meaning "agent".
- The sparse/dense layout decision carries **hysteresis**
  (`isSparseRunHistoryList` + `RUN_HISTORY_SPARSE_HYSTERESIS_ROWS`): the list
  goes sparse at `appLayout.runHistorySparseListRows` (4) — titles relax to six
  lines — but only returns to the dense clamp two runs later. The window anchor
  moves with the newest message, so sessions age out of it while a follow-up
  pulls an old one back in and the count hovers around the threshold; without
  the buffer every crossing re-clamped every row's height at once, which read
  as the list jumping while a run executed.
  The dense clamp keeps its two-line cut for finished rows (the full title is
  one hover away), but the executing row is the exception
  (`.run-history__row.is-live`): its prompt is the content being written *now*,
  so it earns the six-line ceiling in a dense list too — a live message is
  never trimmed to two lines.
- The expanded Prompt thread is **measured**, not estimated: a
  `ResizeObserver` sizes it to its content up to a 300 px ceiling, with a small
  overshoot tolerance (≤ 1.25×) so a two- or three-message thread expands in
  full. `rows × fixed estimate` clipped the last row whenever a title wrapped —
  exactly the short thread where that row is the whole second message.
- For multi-prompt sessions the thread is **always mounted and animated**: it
  transitions between the measured height and 0 (margins join the transition so
  a collapsed thread leaves no gap; `visibility: hidden` keeps it unpainted,
  unfocusable, and out of the a11y tree). Unmounting on collapse turned every
  expand into a teleport — the executing row grew hundreds of pixels in one
  commit and shoved the rows below, which read as the Live list jumping. A
  single-prompt session renders no thread at all (the parent row *is* that
  message), so the Live filter no longer paints the same message twice.

## 6. The Live filter

- The `N LIVE` chip in the panel header is both a count and a toggle. Its state
  persists in `ASTROX_RUN_HISTORY_LIVE_VIEW` and defaults to **off** (the
  settings dialog edits the same default). The older
  `ASTROX_RUN_HISTORY_LIVE_FILTER` means the opposite, so it is retired rather
  than migrated and removed on the next write.
- Armed and disarmed must be distinguishable at a glance, with the polarity
  "light when off, dark when on": armed is a dark filled pill (`--status-running`
  mixed 26% into the page colour, light-violet text, soft halo); disarmed is a
  light ghost outline. The radar glyph is **kept in both states** and inherits
  the pill colour. The header's second line switches from `N runs` to an "all
  history" badge, because the filter drops the time window. Never implement the
  armed state as "the same tint, one shade darker", and never as a solid bright
  accent fill — that becomes the brightest surface in the panel, the opposite of
  what "selected, heavier" should read as.
- Armed, the list is a **filter**: only the messages whose run is executing
  right now (`selectLiveRunHistory`). The pool it filters is the selected
  agent's *whole* history — the time window is dropped, so a session resumed a
  minute ago (started days ago) still qualifies — while finished messages are
  not listed. Live rows are pinned, expanded and scrolled into view, and
  `LOAD EARLIER` is not offered.
- Zero live rows is an empty list with the "nothing is executing" empty state.
  Never fall back to the full history and never clear the arm: a filter that
  shows everything when it matches nothing is not a filter. That is also why
  the preference defaults to off — an empty panel on load reads as broken.
- Disarmed, the list returns to the default window.
- A *new* key entering the live set means "a message was just sent": `RunHistory`
  diffs against the previous live set and locates the run automatically. The
  previous set lives in a ref, not in state — storing it would schedule a second
  render on every live batch.
- The count, the pin, and the auto-locate must all come from the same
  `liveSessionKeys`. A row that is pinned but not counted (or the reverse) is a
  bug.
- **The agent is the outer filter, and the live set follows it.**
  `liveSessionKeys` is `scopeLiveRunIndex` intersecting the machine-wide live
  index with the selected agent's sessions, so the `N LIVE` count, the pin, the
  window exemption and the Live filter always describe the same list. A message
  executing under another agent must not leak into this one's history: the old
  `historySessions` merged foreign live sessions in, which is how a ChatGPT view
  showed — pinned, no less — the Claude message that was running at the time.
- Whether a neighbour is running is signalled by the **live dot in the agent
  picker**: `scopeLiveRunIndex` also returns the machine-wide `sources`, and
  `AgentSelect` marks those entries with a `--status-running` dot. Cross-agent
  messages are reached by switching the dropdown, not by adding their rows here.
- Switching agent after opening a run clears the selection
  (`activeSessionKey` / `activePromptRunKey` / `selectedEventId`). If the new
  agent has a message executing now, `selectScopeFallbackRun` lands on that live
  message instead of the newest finished one — a resumed run may have started
  days ago, otherwise the footer Live button stays dark and the canvas opens the
  wrong run. The live candidates use the same newest-message-start ordering as
  the pinned list, `N LIVE` and the footer Live jump; only an agent with no live
  run falls back to its most recently executed message — `pinLiveRunHistory`
  orders the finished group by `end` (last execution time) too, and
  `selectScopeFallbackRun` uses that same key so the opened row matches the first
  row the list shows. A thread started days ago that just completed a follow-up
  rises above runs that merely started later. When a
  `?session=` deep link names another agent's run, the dropdown follows it and
  the address bar's `agent` is rewritten — the open run must always be a row of
  the list beside it. URL writes live only in `src/lib/console-location.ts`:
  switching drops the old `session` / `event`, writes the new agent's newest
  session when its filter has data (the canvas lands on the same message), and
  leaves only `agent` when it has none. Connection parameters such as `?api=`
  survive untouched.

## 7. Settings and local preferences

- The settings dialog holds browser-local preferences only. Changes apply
  immediately, with no server round trip and no Apply button.
- It is a **two-pane card**: a `settings-nav` rail on the left (appearance / run
  history / canvas / panels / performance / notifications / about) and a `settings-pane` on
  the right that renders only the active section, built on vertical `Tabs` so arrow keys
  work.
  A single stacked column either scrolled the whole dialog or squeezed every
  control on a short window. The card is 920×672 on a wide viewport (stacked on
  narrow ones); header and footer stay fixed and only the pane scrolls. The
  footer's Done button only closes — there is no Apply step.
- A preference that also has an inline control in the header or toolbar is still
  listed here: one place that lists everything beats hunting the chrome. "About"
  names the console version, where the preferences actually live (browser
  localStorage under the `ASTROX_` prefix), and that settings never write back
  to captured events.
- Keys are namespaced `ASTROX_` and centralized in `storageKeys` in
  `src/config/app-config.ts`.
- Invalid values must fall back to `appDefaults`; corrupt storage must never
  block rendering.
- A new preference must update: `storageKeys`, `appDefaults`, the settings
  dialog, the §15.1 table in `docs/user-manual-*.md`, and
  `tests/app-config.test.ts`.
- **The task-completion chime** is a local preference in Settings → Notifications
  (`ASTROX_TASK_COMPLETION_CHIME`, on by default so it works without hunting for a
  switch; that switch is the only off control). The sound is generated locally
  with a Web Audio oscillator in `src/lib/task-completion-chime.ts` — no audio
  asset, so a deployed console under a project path needs no `assetUrl()` call.
  The tone is keyed by the terminal status in that same module (`getChimeTone`):
  complete ascends, failed descends, terminated is a neutral double tap, so the
  sound alone tells a success from a failure from a plain stop. A style
  (`ASTROX_CHIME_STYLE`, option list beside the other preference options in
  `app-config.ts`) picks the timbre — waveform, loudness and note patterns —
  and the status contour rule holds within every style; the settings dialog
  previews the current style with one button per terminal status. A batch plays
  one sound, chosen by `resolveChimeStatus` (failed > terminated > complete) —
  a batch that also failed must not be announced with the success chime.
  Terminal transitions are detected by `collectTerminalTransitions` from the
  **recorded** status (`getRunHistoryDisplayStatus`), never the freshness/timeout
  display status, so a live run that merely *looks* terminated cannot chime. The
  effect in `app.tsx` seeds its known-terminal set from the first real snapshot
  (history that already finished stays silent), drops a key while the run is live
  so a resumed run can chime again, and skips Demo entirely. The bookkeeping lives
  in refs, not React state, so a streamed batch never re-renders the studio just
  to record a completion.
- A key whose *meaning* changed is retired (`retiredStorageKeys`) and deleted on
  write instead of migrated. The Live filter is the example: its stored `true`
  meant "show every message", which would arm the new filter on a machine where
  nothing runs.
- **Max sync time is a preference and a hard cap.** `ASTROX_MAX_SYNC` (`1h` /
  `4h` / `8h` / `12h` / `24h` / `off`, default `8h`). The budget is **one**
  `setTimeout` from `getSyncStopDelay`; with `off` no timer exists at all. When
  it fires, `syncStopped` closes the `EventSource`, which stops the appending,
  the re-derivation and the memory growth. Never implement it as a per-second
  poll.
- The budget is wall-clock from the start of the current sync window, so a
  pause also **stops the counting**: no timer runs while `syncStopped`. Once
  the window is spent it is terminal for this page — changing the cap (raising
  it, or to `off`) does not reopen the stream, and the header `paused` marker
  is a status read, not a button.
- The pause reaches the **displayed clock** too: the service card's uptime
  freezes at the reading it held when the pause began, and the uptime the
  service accrues during the pause is never displayed again (resume continues
  from the frozen reading instead of replaying the pause). The rule has one
  definition — `applyUptimePause` / `resolveDisplayedUptime` in
  `sync-budget.ts` — and the component only consumes the result; a new service
  process (pid change) resets the whole clock, since restarting the service is
  the documented way out of a spent budget.
- A spent budget has exactly two ways out, and both must work: **reloading the
  page** (`syncStartedAt` takes a fresh `Date.now()`) and **restarting the
  local service** (the service card's restart button, which re-pulls a
  **fresh snapshot** via `handleReloadLatestEvents` and resets
  `syncStartedAt` / `syncStopped`). Both reset the window; resuming pulls a
  fresh snapshot instead of replaying the missed tail, which would regrow the
  very array the budget capped. Still `paused` after a successful restart is a
  bug. Raising the cap mid-page does NOT lift a spent window.
- `syncStopped` is not `connected === false`: the latter is a dropped socket
  that `EventSource` retries, the former is a deliberate stop that a fresh
  window or service restart — not an in-page action — lifts.

## 8. Header controls

- The GitHub entry is an anchor (`<a>`) whose href comes from
  `appRepository.url`; it opens in a new tab with `rel="noreferrer noopener"`.
  Never hardcode the URL inside a component.
- Icon buttons are 28 px (`size="console-icon"`) with the same height and radius
  as the theme switcher, and they stay visible when the header nav collapses on
  narrow screens.
- The order is fixed: settings (gear) → theme → GitHub. GitHub is always the
  right-most control — it is the only one that leaves the console — so new
  controls go to its left.
- The settings trigger uses a gear, not a sliders glyph: it configures the Live
  filter rather than filtering the list itself.
- The `LOCAL SERVICE` card behind the uptime chip is split into 版本 / 进程 /
  数据 / 会话. The version line must name its subject: **console** is the page's
  build (`appVersion`), **service** is `build` from `/api/health`. A mismatch is
  called out, and `build: "unknown"` renders as "not reported" plus the reason
  (started from source, or an older install without a manifest) instead of a
  bare `unknown` the reader has to interpret.
- Release strings are `v0.x.y-<YYYY-MM-DD_HH:mm:ss>` (semver line:
  patch = fix, minor = feature), e.g. `v0.1.1-2026-12-21_21:53:49`. Dev
  manifests hold the timestamp-stamped dev value (`0.1.1-…`) and the header
  adds the `v`; a bare timestamp loses the release line, so the semver base
  comes from `RELEASE_BASE` in `scripts/stamp-version.mjs`. A formal merge
  writes the clean semver (no suffix) and cuts the tag; `RELEASE_BASE` is
  bumped with it.
  The suffix is
  the build time (`buildTimestamp`, fixed UTC+8): locally the moment `pnpm build` or the
  pre-commit hook runs, in a CI deploy that run's own build moment — a
  published page names when it was published, never a commit. An explicit
  `ASTRO_VERSION` still
  overrides it (full semver, timestamp or a legacy hash).
- Long-lived adapters (opencode / pi) stamp their own `package.json` version as
   `payload.captureVersion`; the service aggregates it per source into
   `/api/health.captureVersions`. Drift detection MUST bucket unversioned
   events separately — a process on pre-stamp code writes no version at all, so
   counting only stamped versions could never see it. `stale` = two stamped
   versions, or an unstamped event at/after the newest stamped one, derived from
   event timestamps not wall-clock freshness. The card shows a `v旧(未标记)`
   bucket and, when stale, a copyable host-specific restart command
   (`captureRestartCommand`: `opencode service restart` or a Pi session hint);
   it never claims a browser can restart a process. The adapter's own manifest
   is the single source of truth; no expected version is hardcoded.
- Every icon button keeps an `aria-label`, but a **tooltip is opt-in**: add one
  only when the glyph cannot carry the action by itself (the chevrons that say
  *which* panel collapses, the action menu, the topology/trajectory switches)
  or when it adds state or consequence (the `N LIVE` rules, the reload control
  while it is loading). A card that only translates a recognisable mark —
  GitHub, gear, sun/moon, copy — is noise: it trails the pointer across the
  header icon row and covers the panel underneath.
- In-list scroll controls belong in the panel header beside the list's search
  box (LOG, global history search), never as a floating overlay: a floating
  chevron sits on the first visible row, so the row the reader just scrolled to
  is the one they cannot read. Both directions stay mounted with their width
  reserved; an unreachable edge is a `disabled` button rather than an unmount,
  so the sibling search input never shifts as the list scrolls.

## 9. First paint, rendering, and feedback

- **Build formatters once.** `Intl.DateTimeFormat` / `Intl.NumberFormat` belong at
  module scope; never call `toLocaleString(...)` inside a render function or a
  row component. Constructing the formatter costs more than formatting with it,
  and a result list rebuilds one per row on every keystroke. Timestamp parsing
  follows the same rule: go through `getEventTimestamp` (cached per event
  object) instead of `Date.parse(event.capturedAt)`.
- **No allocation on the hot path.** Per-event predicates — `getTraceRunState`,
  `isWaitingTraceEvent`, `getExceptionOutcome`, `isUserQuestionToolEvent` — only
  look at module-level `Set`s. A `[...].includes(...)` inside those loops runs
  twice per event during a load and turns into a long main-thread task.
- **A streaming batch never re-walks the full history.** Every derive fold
  carries its stable prefix forward, so a batch pays only for the appended
  slice: `createSessionProjection` and the canvas path's
  `createAtomicProjection` (the app holds one long-lived fold instance; a
  session switch, a replay jump or a shorter list rebuilds from scratch inside
  the closure) fold only what arrived since the last call, and an unchanged
  re-derive returns the previous projection object untouched — the
  identity-stable result is what lets every downstream memo hit.
  `parseUserQuestionContent` caches its result per payload object (captured
  payloads are immutable references), so after the first pass the extraction
  is a lookup. `createFlowEntries` (`trace-model.ts`) **resumes its fold**:
  bounded slots carry the entries, the tool-pair queues and one content hash
  per folded event, a candidate array is matched by sampled per-event hashes
  (ids alone cannot tell two captures with deterministic id spellings apart),
  and only the appended slice is folded — `buildFlow`, `buildPairDurations`,
  `buildPairLinks` and the `buildAgentView` that calls the latter two share
  the resumed fold. An entry is immutable once handed out: a pair close
  **replaces** it at its `flowIndex` (not `stepIndex` — a collapsed pair
  drifts the event index from the entry's list position), so an older array's
  cached snapshot can never observe a pair that closed in a later batch.
  `buildFlow` keeps a separate bounded node/edge view pool outside that shared
  fold, matched by entry-id prefix (each fold hands out a fresh array, so array
  identity cannot match): an append creates only the new nodes, a close updates
  the node and its incoming edge at the same `flowIndex`, and every call hands
  out fresh array snapshots — an older result cannot see a later close. Pair /
  agent derivations that only need entries stay free of node work.
  `isUserQuestionToolEvent` caches its verdict per event object — a streaming
  batch re-asks it for the same tool events on every derive, and each
  uncached answer costs a normalized-candidate walk. The overlay's
  derivations (`overlayAtoms`, `overlayEventById`, `overlayAgentView`) are
  gated on the open dialog, and the dialog's hot lists (rail rows,
  transcript step cards) render from `useMemo`'d element arrays keyed on
  batch-stable inputs, so the root's once-per-second `now` tick reuses
  identical child elements and React bails out per row instead of re-diffing
  a 20k-row subtree. The parent row's duration is the accumulated time from the first message's send to the last message's end and is not capped at 24h; each Prompt child keeps its own live duration, while status and Live still follow the newest message. A real scroll gesture blocks a streamed batch from pinning the view back to the tail for 160ms. `buildExecutionTopology`'s per-event pass consults only
  the accumulators whose type sets match the event's name (one name →
  indices map per call) and the question predicates only for
  `questionCandidateEventNames`. That pass is resumable too: a bounded fold pool
  keyed by platform and a sampled event-id prefix carries the per-atom
  accumulators, subagent runs, prompt/terminal indices and tool count, so a
  streaming batch folds only its appended slice and rebuilds nodes from the
  carried state; a shorter / reordered history or another platform rebuilds in
  its own slot. A subagent run discovered in a new slice also scans the folded
  prefix for its children, matching a full rebuild. The excluded tool-input keys
  are one module-level `Set`, never rebuilt per event — a hot per-batch path
  must not call the full `projectTraceEvents` or re-parse stable payloads.
- **Never report a count that is not known yet.** Until the snapshot lands RUN
  HISTORY shows skeleton rows and a `loading…` subtitle, and the header marker
  reads `connecting`. `0 runs` and `offline` are statements about confirmed
  facts; neither is true while the snapshot is still on its way.
- **A virtualized list never measures on the state it writes.** `AtomicLog`
  reads row / separator heights from a ref and its layout effect follows entry
  changes only. With `metrics` in the dependencies, `setMetrics` mounted a new
  slice whose first row had a different height, looping until React threw #185
  (Maximum update depth exceeded) on the deployed console. The estimate is the
  tallest mounted row of each kind, so a sliding window neither clips a wrapped
  row nor flips the height by swapping the first row.
- **On-demand UI gets its own chunk.** A panel that only appears after an explicit
  action (history search) stays out of the first-paint bundle: `lazy()` plus an
  idle preload (`requestIdleCallback`, falling back to a timer). On a machine
  where the preload finished, opening it behaves exactly like a static import.
  The Suspense fallback reuses the real panel's class names so opening never
  flashes an unstyled frame.
- **Feedback goes through the console notices** (`ConsoleNotices`), not
  `window.alert`: a native alert blocks the page, cannot be styled and cannot be
  ignored. Success, failure and an empty result each need their own wording, and
  a failure must name the cause.
- **The cursor is an affordance.** Clickable things point: `button:not(:disabled)`,
  `[role="button"]`, and Radix menu/select items — never `cursor-default` on an
  operable row. Disabled controls read as the plain arrow (`button:disabled`,
  `[aria-disabled="true"]`; the console dims instead of `not-allowed`), busy
  controls may use `cursor: progress`, and draggable handles carry `grab`,
  switching to `grabbing` while held (the performance HUD drag does exactly
  this).
- **Long list rows are memoized end to end.** Row components (such as
  HistorySearch's `SearchResult`) are wrapped in `React.memo`, per-row
  derivation (snippet, highlight) is memoized per row, callbacks stay stable
  through a ref, and batch appends run inside `startTransition`. A scroll
  append or a background app-root re-render must never re-render the rows
  already on screen — otherwise every append rebuilds the snippet and highlight
  regex for a full screen of rows, and the scroll eats the jank it causes.
- **Performance claims are measured.** Compare before and after on the same data
  fixture, machine and sampling script, and put the numbers (script time, long
  tasks, chunk size) in the pull request instead of "faster now".

## 10. Restart and snapshot reload

- A local service restart means **the new process re-read the history from
  disk**; it is not "the same history plus a few events". The console must drop
  its resume cursor, ask for the full snapshot and re-apply the current filter
  (agent → default range → Live filter). Keeping the cursor makes the server
  answer an empty `resume`, so the list looks freshly loaded while showing the
  previous process's data.
- A snapshot is **only applied when it differs from the history on screen**. The
  client names the key it holds (`?snapshot=<key>`; server-side
  `getSnapshotKey` = event count + a rolling hash of every event id) and an
  unchanged history is answered by `reset-same`, so the page transfers nothing
  and parses nothing. Without a key (first load, older server)
  `isSameEventSequence` decides after parsing, and `setLiveEvents` is skipped on
  a match — replacing the array is exactly what forces a full session rebuild.
- The key answers "is this the same history". It is not a dedup mechanism; event
  deduplication stays with the per-connection `seenIds` set.
- While a snapshot is expected (restarting, or a forced snapshot in flight) the
  header reads `restarting` / `reloading`, never `offline`: a successful restart
  is not a dropped connection.
- After a restart the selection lands on the newest message the current filter
  allows; a filter that matches nothing keeps an empty list rather than falling
  back to another agent.

## 11. Keeping docs in sync

- Docs are published in pairs: `<name>-zh.md` / `<name>-en.md`; the docs site
  pairs the language switch by suffix.
- A behavior change updates four places:
  1. `docs/user-manual-*.md` — what a user sees;
  2. `docs/conventions-*.md` — this document, for rules;
  3. `AGENTS.md` — the invariants an agent executes against;
  4. `docs/index.md` and `site/src/docs.ts` — catalog and reading order.
- Docs describe current behavior. Planned work is marked explicitly.
- The optional hooks are documented in `docs/plugin-installation.md`:
  auto-approval under "Optional: auto-approve user questions" and console
  answering under "Optional: answer user questions from the console". The
  observe-only boundary in `AGENTS.md`, the user manuals and the README must
  also state that each hook is a separate, off-by-default component, that the
  capture chain never participates in permission decisions, and that the two
  hooks must not be installed on the same event.
- Quote interface copy as it appears on screen; do not invent translations for
  key names.

## 12. Verification checklist

Before pushing:

```bash
pnpm typecheck                                  # tsc --noEmit
./node_modules/.bin/tsc -p site/tsconfig.json --noEmit   # docs site typecheck
pnpm build
pnpm build:docs
pnpm test
```

For interface work, verify against an isolated data root so real history does not
slow the browser down:

```bash
ASTRO_HOME=/tmp/astro-check ASTRO_PORT=4401 node server/server.mjs
```

- Layout is `<source>/YYYY/MM-DD/HH_MM_SS-<session>/events.jsonl`.
- Cover three kinds of data: finished messages inside the window, older messages
  outside it, and one executing message. Then `POST /api/events` to confirm a new
  prompt is located automatically.

## 13. Atomic mapping rules

The rule engine, the builtin event→atom table and the resolution algorithm each have one definition: `shared/mapping-rules.cjs` (the TS facade `shared/mapping-rules.ts` adds types only). `atom-platforms.ts` imports the builtin table from the engine — never keep a second hand-written table. The fourth canvas view `mapping` is driven by the last `activeViewOptions` entry; AGENT RECORD stays first. The standalone `/mapping/` page reuses the same `MappingRulesView`; its table, source cards and empty states read one pure projection from `src/lib/mapping-view-model.ts`, never raw `kind/path` fields or a second precedence rule. The usage guide is a Radix dropdown in the header and takes no layout space.

- Rules only overlay the canvas atom landing: `effectiveAtomMap` in `getAtomIdForEvent` is the single point; exception classification, waiting, N LIVE and the sync timeout never read rules.
- Predicates are a closed vocabulary (`eq`/`in`/`exists`/`gt`); a document that fails validation is rejected whole, and resolution has no clock dependency.
- `match` belongs to the capture path: projection rules overlay the static atom-landing table, so a `kind: "projection"` rule with a non-empty `when.match` is rejected by `validateMappingRules` (the editor hides the match fields for projections) — otherwise the canvas and the mapping-page preview would disagree on one event.
- The single writer of L1 is the service `POST /api/mapping-rules`; L2 is server-fetch-only with allowlist + TLS + 512 KiB + 10 s, off by default.
- New rule behavior needs a differential gate: with no rules the table is bit-for-bit `defaultEventAtomMap`.

Full contract: [Atomic Mapping Rules](mapping-rules-en.md).

## 14. Common mistakes

| Symptom | Cause | Fix |
| --- | --- | --- |
| `N LIVE` misses an executing message | the live set was narrowed without the list's own key set | intersect the machine index with `scopeLiveRunIndex`; one set for count, pin and filter |
| Another agent's live row shows up under this agent | the live set was taken machine-wide | list only the intersected `liveSessionKeys`; neighbours are signalled by the picker dot |
| The canvas keeps a neighbour's run after switching agents | selection fell back to `sessions[0]`, or was never cleared | fall back to `filteredSessions[0]` and clear `activeSessionKey` on switch |
| A row says RUNNING but is missing from `N LIVE` | display state bypassed `isFreshLiveRun` | always go through `getRunDisplayState` |
| The list is empty the morning after | window ended at `now` | anchor on `getRunHistoryAnchorTime` |
| A new message has to be hunted for | Live filter never diffed the live set | see the auto-locate rule in §6 |
| The armed Live filter shows an empty list | possibly nothing is running; possibly the window was not dropped | check `0 LIVE` first, then that the rows come from `selectLiveRunHistory` (no window) |
| The setting changed but the list did not | window width was not reset with the range | keep `runHistoryHours` in step with `historyRangeHours` |
| The list flashes `0 runs` before the real count | first paint treated "not loaded" as "confirmed zero" | skeleton rows + `loading…`, see §9 |
| A refresh briefly reports `offline` | the first connection used the disconnected wording | separate `connecting` from `offline` (`everConnected`) |
| Every keystroke in search stutters | `toLocaleString(...)` rebuilt a formatter per row | module-level `Intl.DateTimeFormat`, see §9 |
| A large history produces a long first-load task | per-event predicates allocated temporary arrays | module-level `Set`s plus the `getEventTimestamp` cache |
| The list is stale after a service restart | the resume cursor was kept, so the server answered an empty `resume` | clear the cursor and force the snapshot, §10 |
| A restart flashes `offline` first | "waiting for the next snapshot" was treated as a dropped connection | use `restarting` / `reloading`, §10 |
| DeepSeek plugin is "installed" but no session events appear | the bundle was copied to `ASTRO_HOME` but never entered the profile's `dsh.profile.bundles` (a zero exit code from `dsh plugin add` proves nothing, especially with the `npx` fallback writing to another build's `DSH_HOME`), or an unnecessary `inject` kept the entry PENDING so `apply()` never ran | verify `dependencies` + `bundles` after every add and confirm `astro-trace` with `--dump-config`; subscribe to session events without a service dependency |
