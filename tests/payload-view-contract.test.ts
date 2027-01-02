import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// The AGENT RECORD content (Agent / Preview / Code, the LOG-standard rail,
// the hover card, the image + Markdown pipeline) lives once in the payload
// surface, which *is* the canvas view: the docked pane and the enlarged dialog
// it used to be split across are gone, so this file pins one reading.
const surface = readFileSync(
  new URL("../src/components/payload-surface.tsx", import.meta.url),
  "utf8",
);
const documentLib = readFileSync(
  new URL("../src/lib/payload-document.ts", import.meta.url),
  "utf8",
);
const relatedFields = readFileSync(
  new URL("../src/components/related-fields.tsx", import.meta.url),
  "utf8",
);
const agentTranscript = readFileSync(
  new URL("../src/components/agent-transcript.tsx", import.meta.url),
  "utf8",
);
const scrollLib = readFileSync(
  new URL("../src/lib/agent-transcript-scroll.ts", import.meta.url),
  "utf8",
);
const embeddedImage = readFileSync(
  new URL("../src/lib/embedded-image.ts", import.meta.url),
  "utf8",
);
const app = readFileSync(new URL("../src/app.tsx", import.meta.url), "utf8");
const stepperComponent = readFileSync(
  new URL("../src/components/message-stepper.tsx", import.meta.url),
  "utf8",
);
const traceModel = readFileSync(
  new URL("../src/lib/trace-model.ts", import.meta.url),
  "utf8",
);
const durationLabel = readFileSync(
  new URL("../src/lib/duration-label.ts", import.meta.url),
  "utf8",
);
const stylesForOverlay = readFileSync(
  new URL("../src/styles.css", import.meta.url),
  "utf8",
);
// The atom chain moved into the projection: its row vocabulary lives in
// `buildPayloadAtoms` (payload-document.ts); the LOG entries it folds still
// come from `buildLogEntries` in app.tsx.
const railBinding = documentLib.slice(
  documentLib.indexOf("export function buildPayloadAtoms"),
);
// The canvas mount is the only one: it hands the surface the shared document,
// the one view state and the run-scoped follow controls.
const payloadViewBinding = app.slice(
  app.indexOf("<PayloadSurface"),
  app.indexOf("/>", app.indexOf("<PayloadSurface")),
);

/**
 * The global layer follows the atom's type: a user.question Input tab shows
 * the question / option / answer list the reader saw, while every other tab
 * reads as Markdown. Both must keep using one preview definition each.
 */
test("the payload view switches preview by atom type", () => {
  // A structured question payload wins over the flattened Markdown whatever
  // tab the reader came from: the view reads one scope (`PAYLOAD_VIEW_SCOPE`).
  assert.match(surface, /preview\.showQuestion \?/);
  // The rail can hand the whole event over; both previews unwrap it to the
  // payload first (`payloadBodyOf`), so the envelope's source / cwd / toolName
  // never read as the step's content.
  assert.match(
    surface,
    /<QuestionPreview\s+payload=\{payloadBodyOf\(activePayload\) as TracePayload\}\s*\/>/,
  );
  // The `{ __html }` wrapper is memoized on the string: React compares the
  // wrapper object by identity, and an inline literal re-set identical
  // markup on every app tick — recreating the children and resetting any
  // horizontal scroll inside a wide code block about once a second. Mermaid
  // resolves its placeholders into the same string before that memo, so the
  // diagram never re-renders on the tick either.
  assert.match(surface, /dangerouslySetInnerHTML=\{previewHtml\}/);
  assert.match(surface, /useMermaidHtml\(preview\.contentHtml\)/);
  assert.match(surface, /\(\) => \(\{ __html: renderedHtml \}\)/);
});

test("the preview splits the atom's content from its related data", () => {
  assert.match(surface, /splitPayloadPreview/);
  assert.match(surface, /contentToMarkdown/);
  assert.match(surface, /payload-surface__pane--content/);
  assert.match(surface, /payload-surface__pane--related/);
  assert.match(
    surface,
    /<RelatedFields fields=\{preview\.related\} resetToken=\{selectedEventId\} \/>/,
  );
  assert.match(relatedFields, /payload-surface__fields/);
  assert.match(relatedFields, /key=\{`\$\{resetToken\}\\u0000\$\{field\.key\}`\}/);
  assert.match(stylesForOverlay, /\.payload-surface__preview-grid/);
  assert.match(stylesForOverlay, /\.payload-surface__field\.is-annotation/);
});

test("related data renders each array as one field row with indexed lines", () => {
  // Arrays (including todos / oldTodos) merge into ONE field row: the field
  // name on the left (no container prefix, no `[n]` suffix) and one `[n]`
  // prefixed line per element on the right, foldable as one unit.
  const previewLib = readFileSync(
    new URL("../src/lib/payload-preview.ts", import.meta.url),
    "utf8",
  );
  assert.match(previewLib, /export function formatRelatedValue/);
  assert.match(previewLib, /childPrefix = `\$\{prefix\}\[\$\{index\}\]`/);
  assert.match(relatedFields, /function expandRelatedFields/);
  assert.match(relatedFields, /function groupRelatedFields/);
  assert.match(relatedFields, /function RelatedArrayRows/);
  assert.match(relatedFields, /function arrayIndex\(/);
  assert.match(relatedFields, /payload-surface__field--array/);
  assert.match(relatedFields, /payload-surface__array-index/);
  assert.match(relatedFields, /arrayIndex\(field\.key\)/);
  assert.match(relatedFields, /rows\.length > LIST_COLLAPSE_AT/);
  assert.match(relatedFields, /payload-surface__array-code/);
  assert.match(relatedFields, /highlightJson/);
  assert.match(stylesForOverlay, /\.payload-surface__array-code \{/);
  assert.match(stylesForOverlay, /\.payload-surface__array-code \.hljs-string/);
  assert.doesNotMatch(relatedFields, /parseTodoList\(value\)/);
  assert.match(stylesForOverlay, /\.payload-surface__array-rows \{/);
  assert.match(stylesForOverlay, /\.payload-surface__array-index \{/);
});

test("the markdown reading surface carries its own code language and token map", () => {
  // The fence renderer labels the block with its sanitized language; the
  // badge lives outside the scrolling <pre>, so wide code pans under it.
  const previewPipeline = readFileSync(
    new URL("../src/lib/markdown-preview.ts", import.meta.url),
    "utf8",
  );
  assert.match(previewPipeline, /class="md-code" data-lang="\$\{language\}"/);
  assert.match(stylesForOverlay, /\.md-code__lang \{/);
  // Every token class the registered grammars emit gets a colour; the
  // name/key family uses the dedicated accent instead of near-white text.
  assert.match(stylesForOverlay, /--code-accent: #7dd3fc/);
  assert.match(stylesForOverlay, /--code-accent: #0369a1/);
  assert.match(stylesForOverlay, /\.hljs-attr,\n\.markdown-preview pre code \.hljs-attribute/);
  assert.match(stylesForOverlay, /\.hljs-addition \{[^}]*--teal/);
  assert.match(stylesForOverlay, /\.hljs-deletion \{[^}]*--red/);
  // GFM task lists render as plain checkbox rows (`.md-taskrow` inside a
  // `.md-tasklist`), never a `<li>` bullet doubling the marker; the checkbox
  // carries the primary accent.
  assert.match(stylesForOverlay, /\.markdown-preview \.md-tasklist/);
  assert.match(stylesForOverlay, /\.markdown-preview \.md-taskrow/);
  assert.match(
    stylesForOverlay,
    /input\[type="checkbox"\][\s\S]*?accent-color: var\(--primary\)/,
  );
});

test("prepared previews are cached per row and scoped by the document", () => {
  assert.match(surface, /useRef<Map<string, PreparedPreview>>/);
  assert.match(surface, /cache\.get\(rowKey\)/);
  assert.match(surface, /cache\.set\(rowKey, prepared\)/);
  // One row's payload depends on which run is open, so the cache is scoped by
  // the document key and a run switch resets it; the view reads one scope, so
  // there is no second dial to keep in step.
  assert.match(surface, /document\.key/);
  assert.match(surface, /resolvePayload/);
  assert.match(surface, /variantForAtom/);
  assert.match(surface, /PAYLOAD_VIEW_SCOPE/);
});

test("the payload view offers Agent, Preview and the raw JSON Code view", () => {
  assert.match(surface, /<JsonViewer value=\{activePayload\} \/>/);
  // The Agent / Preview / Code switch is lifted into the canvas toolbar so it
  // sits in the one top header; the surface still consumes the controlled mode.
  assert.match(app, /Code2/);
  assert.match(app, /ToggleGroup/);
  assert.match(surface, /viewMode/);
  assert.match(app, /value="agent"/);
  assert.match(app, /value="preview"/);
  assert.match(app, /value="code"/);
  // Agent is the default and shares the rail's selection; Preview and Code
  // remain one click away. The view state is controlled by the app — the one
  // source every entry point shares — never a component-local copy.
  assert.doesNotMatch(surface, /useState<PayloadViewMode>/);
  assert.match(app, /const \[payloadViewMode, setPayloadViewMode\] = useState/);
  assert.match(surface, /<AgentTranscript/);
  assert.match(surface, /onSelectEvent=\{handleAgentSelectEvent\}/);
  const agentBranch = surface.indexOf("viewMode === \"agent\"");
  const previewBranch = surface.indexOf("viewMode === \"preview\"");
  const codeBranch = surface.indexOf("payload-surface__body--code");
  assert.ok(agentBranch >= 0 && agentBranch < previewBranch);
  assert.ok(previewBranch < codeBranch);
  assert.match(surface, /切到 Code 查看原始载荷/);
});

test("the Agent view keeps a reader's scroll and offers a jump to the newest step", () => {
  // Only an explicit pick bumps the locate token; live follow changes the
  // selection without stealing a reader who scrolled back through the chain.
  assert.doesNotMatch(surface, /useState<PayloadViewMode>/);
  assert.match(surface, /const \[agentLocateRequest, setAgentLocateRequest\]/);
  assert.match(surface, /locateRequest=\{agentLocateRequest\}/);
  // The Agent view's loading / scroll control is driven by the selected
  // message's execution state, not the session-level follow capability.
  assert.match(surface, /live=\{agentRunExecuting\}/);
  assert.match(surface, /agentRunExecuting\?: boolean/);
  assert.match(app, /agentRunExecuting=\{executingLive\}/);
  assert.match(app, /agentRunExecuting=\{executingLive\}/);
  assert.match(surface, /setAgentLocateRequest\(\(current\) => current \+ 1\)/);
  // The follow decision is one generous rule read live from the DOM at the
  // moment a batch lands — a batch arriving between a wheel gesture and its
  // rAF must not undo the reader with a stale cached flag, and no second
  // atBottom flag may creep back in.
  assert.match(agentTranscript, /if \(!explicit && !following\)/);
  assert.match(agentTranscript, /isAgentTranscriptAtBottom\(container\)/);
  assert.match(agentTranscript, /isFollowingNewestStep\(/);
  // The generous rule itself composes the same primitives: strict bottom, or
  // the newest step anywhere in the viewport (a tall last reply can be visible
  // well above the bottom edge).
  assert.match(scrollLib, /export function isFollowingNewestStep/);
  assert.match(scrollLib, /isAgentTranscriptAtBottom\(container\)/);
  assert.match(scrollLib, /isLatestStepVisible\(viewport, lastStep\)/);
  assert.doesNotMatch(agentTranscript, /atBottomRef/);
  // Direction is not consulted: the pill reads how far the newest step has
  // left the viewport, so an explicit locate and a wheel gesture land on the
  // same state. No `scrolledUpRef` / consecutive scrollTop latch may creep
  // back in.
  assert.match(agentTranscript, /latestStepHiddenOutside\(viewport, stepRect\)/);
  assert.match(
    agentTranscript,
    /hidden > AGENT_SCROLL_HIDDEN_STEP_THRESHOLD &&\s*\n\s*\(liveRef\.current \|\| scrollable\)/,
  );
  assert.doesNotMatch(agentTranscript, /scrolledUpRef|lastScrollTopRef/);
  assert.doesNotMatch(agentTranscript, /AGENT_SCROLL_JUMP_THRESHOLD/);
  // With the gesture latch gone, the append pin and the re-check must both
  // run before paint — otherwise a streamed batch paints one frame with the
  // new step below the fold and the pill already armed.
  assert.match(
    agentTranscript,
    /useLayoutEffect\(\(\) => \{\s*\n\s*const count = view\.steps\.length/,
  );
  assert.match(
    agentTranscript,
    /useLayoutEffect\(\(\) => \{\s*\n\s*syncScrollState\(\);/,
  );
  // A merged streaming snapshot keeps the step count but grows the last
  // step's body: while following, the pin re-runs on every batch instead of
  // early-returning on an unchanged count — the reader at the bottom must
  // never watch the text pile up below the fold while the waiting pill rides.
  assert.match(agentTranscript, /const following = isFollowingNewestStep\(/);
  // A live advance whose newest event resolves into an older (merged) step
  // must never scroll the view mid-list or disarm follow — the append pin
  // owns the bottom, and only an explicit pick locates an older step.
  assert.match(agentTranscript, /if \(!explicit && !isLastStep\)/);
  // The status bar stacks vertically: the live waiting / jump control on top,
  // the todos pill underneath. The settled "消息已结束" pill is gone; the live
  // "正在等待新消息…" spinner stays when the reader is at the tail.
  assert.match(agentTranscript, /agent-transcript__pending/);
  assert.match(agentTranscript, /live && !showJump/);
  // The jump control stays gated by showJump like main: hidden at the tail
  // and in settled views, shown only when the newest step is off screen.
  assert.match(agentTranscript, /:\s*showJump \?\s*\(/);
  assert.doesNotMatch(agentTranscript, /消息已结束/);
  assert.match(agentTranscript, /快速滚动到底部/);
  assert.match(agentTranscript, /ChevronsDown/);
  assert.match(stylesForOverlay, /\.agent-transcript__jump\.is-settled \{/);
  assert.match(agentTranscript, /window\.requestAnimationFrame/);
  assert.match(agentTranscript, /setPendingCount\(\(current\) => current \+ \(count - previous\)\)/);
  // The loading pill is pinned to the surface, not to the scrolled content;
  // clicking it jumps instantly to the end instead of animating through a
  // stream of re-rendering steps.
  assert.match(agentTranscript, /agent-transcript__jump/);
  assert.match(agentTranscript, /agent-transcript__status-bar-row/);
  assert.match(agentTranscript, /agent-transcript__surface/);
  assert.match(agentTranscript, /scrollToTop\(container, container\.scrollHeight\)/);
  // Opening the overlay / switching chains pins to the newest step before
  // paint; without this a long thread opened at the top while the follow rule
  // claimed the reader was at the bottom, and the jump pill could describe a
  // position the reader never saw.
  assert.match(agentTranscript, /useLayoutEffect\(/);
  assert.match(agentTranscript, /initializedChainRef\.current === chainId/);
  assert.match(agentTranscript, /chainId = view\.steps\[0\]\?\.id/);
  assert.doesNotMatch(agentTranscript, /firstStepIdRef/);
  // Explicit atom picks animate; live follow / streamed appends stay instant.
  // A chain switch (message / run change) reveals its anchor instantly: the
  // whole chain is new, so the old position is not tweened across.
  assert.match(agentTranscript, /behavior: "smooth"/);
  assert.match(agentTranscript, /scrollToTop\(container, container\.scrollHeight, explicit && !instant\)/);
  assert.match(agentTranscript, /const instant = locatedChainRef\.current !== chainId;/);
  // content-visibility cards settle their real heights over the frames after
  // a chain switch: the tail stays pinned while they do and the quick-scroll
  // pill waits for the final geometry instead of reading the estimate.
  assert.match(agentTranscript, /settleTail/);
  assert.match(stylesForOverlay, /overflow-anchor: none;/);
  assert.match(stylesForOverlay, /\.agent-transcript__status-bar \{[\s\S]*?display: flex;/);
  assert.match(stylesForOverlay, /:not\(\.agent-transcript__jump\):not\(\.agent-transcript__question-chip\):not\(\.agent-transcript__stat-button\):not\(\.agent-transcript__stat-card-row\):not\(\.preview-mac-frame__locate\):not\(\.json-line__toggle\):not\(\.run-history__parent-link\):not\(\.agent-comm-main-card\):not\(\.timeline-footer__fn-btn\) \{/);
  assert.match(stylesForOverlay, /:not\(\.agent-transcript__jump\):not\(\.agent-transcript__question-chip\):not\(\.agent-transcript__stat-button\):not\(\.agent-transcript__stat-card-row\):not\(\.preview-mac-frame__locate\):not\(\.json-line__toggle\):not\(\.run-history__parent-link\):not\(\.agent-comm-main-card\):not\(\.timeline-footer__fn-btn\):focus-visible/);
});

test("a live question stays visible in the Agent header while history is scrolled", () => {
  // The step is pinned to its LOG index and the one-shot reveal respects a
  // reader who is back in history. The header — the one part that never
  // scrolls — therefore carries a persistent, clickable question summary so
  // a WorkBuddy AskUserQuestion is visible in real time and reachable without
  // abandoning the reader's place.
  assert.match(agentTranscript, /const questionIsLive = Boolean\(/);
  assert.match(agentTranscript, /questionIsLive \? \(/);
  assert.match(agentTranscript, /"agent-transcript__question-chip"/);
  assert.match(agentTranscript, /agent-transcript__question-chip-text/);
  assert.match(agentTranscript, /userQuestionSummary\(step\.payload\)/);
  assert.match(agentTranscript, /const locateQuestion = useCallback\(/);
  assert.match(agentTranscript, /onClick=\{locateQuestion\}/);
  // The chip selects the question through the shared explicit-locate path,
  // rather than adding another scroll rule to the transcript.
  assert.match(agentTranscript, /onSelectEvent\(questionEventId\)/);
  // WorkBuddy can record follow-up events behind an AskUserQuestion. The
  // canvas falls back to the newest open request bound to this message, so
  // moving the LOG selection past the question cannot hide it — while the
  // inspector keeps its strict selection binding.
  assert.match(app, /const liveQuestion = useMemo\(/);
  assert.match(app, /matchQuestionInteraction\(interactions\.requests, event, \{/);
  assert.match(app, /inspectedQuestionEvent\?\.id \?\? liveQuestion\?\.event\.id/);
  assert.match(app, /payloadQuestionBinding \?\? liveQuestionBinding/);
  assert.match(stylesForOverlay, /\.agent-transcript__question-chip \{[\s\S]*?border: 1px solid color-mix/);
});

test("the Agent view's header reads its execution time from the root display state", () => {
  // One clock for two surfaces: the chip reuses the same display state the
  // RUN HISTORY row reads (prompt-anchored, timeout-capped), so they can
  // never disagree. The root's secondly `now` tick advances a live run; an
  // ended one settles on its recorded total.
  assert.match(app, /payloadRunDurationMs = activeDisplayState\?\.duration \?\? null/);
  assert.match(app, /agentRunDurationMs=\{payloadRunDurationMs\}/);
  assert.match(surface, /runDurationMs=\{agentRunDurationMs\}/);
  assert.match(agentTranscript, /agent-transcript__duration/);
  assert.match(agentTranscript, /runDurationMs !== null/);
  // The header's clock uses the shared separator-free `DHMS` compound
  // formatter: zero units disappear and a full day replaces the hour tier.
  // One definition in duration-label.ts — no second clock in trace-model or
  // the component. `4M25s`, never `4M:25s`.
  assert.match(agentTranscript, /<RunClockChip[\s\S]*?durationMs=\{runDurationMs\}/);
  // The flat formatter still backs the tooltip foot and the chip's aria-label,
  // and the hero digits are drawn from the same `splitExecutionClock` source
  // (numbers large, unit letters small) so the two can never disagree.
  assert.match(agentTranscript, /formatExecutionClock\(durationMs\)/);
  assert.match(agentTranscript, /<ClockDigits ms=\{durationMs\} \/>/);
  assert.match(durationLabel, /export function formatExecutionClock/);
  assert.match(durationLabel, /parts\.join\(""\)/);
  assert.match(durationLabel, /export function splitExecutionClock/);
  assert.doesNotMatch(traceModel, /formatExecutionClock/);
  // The header clock is a run timer, not an atom badge: 执行 while running,
  // 结束 once stopped. No failure / waiting / terminated vocabulary leaks in.
  assert.match(agentTranscript, /live \? "is-live" : "is-ended"/);
  assert.match(agentTranscript, /\{live \? "执行" : "结束"\} <ClockDigits ms=\{durationMs\} \/>/);
  assert.match(agentTranscript, /本条消息 · \{live \? "执行中" : "已结束"\}/);
  const clock = agentTranscript.slice(
    agentTranscript.indexOf("function RunClockChip"),
    agentTranscript.indexOf("function StepStatusBadge"),
  );
  assert.doesNotMatch(clock, /runStatusLabels|is-\$\{status\}|heat-/);
  assert.match(stylesForOverlay, /\.agent-transcript__duration\.is-live \{[\s\S]*?color: var\(--teal\)/);
  assert.match(stylesForOverlay, /\.agent-transcript__duration\.is-ended \{[\s\S]*?color: var\(--muted-soft, var\(--muted\)\)/);
  assert.doesNotMatch(stylesForOverlay, /\.agent-transcript__duration\.is-(failed|terminated|waiting)/);
});

test("agent steps show a captured command and real thinking on first render", () => {
  // All textual bodies share one content-shape decision: prose stays a
  // document, code and captured commands become language-highlighted fences.
  assert.match(agentTranscript, /contentToMarkdown\(step\.text\)/);
  assert.match(agentTranscript, /contentToMarkdown\(step\.summary\)/);
  assert.match(stylesForOverlay, /--type-accent: var\(--violet\)/);
  assert.match(stylesForOverlay, /--type-accent: var\(--amber\)/);
  // One structured CallBlock renders either a captured shell command (terminal
  // frame + language badge + an optional OUTPUT block) or a structured tool's
  // inputs as a labelled field list — never flattened `field=value` text. The
  // single extractor in trace-model feeds both shapes, so a field is never
  // parsed out of a flattened string.
  assert.match(
    agentTranscript,
    /<CallBlock[\s\S]{0,200}?apiBase=\{apiBase\}[\s\S]{0,200}?inputs=\{step\.inputs\}[\s\S]{0,200}?output=\{shellOutput\}[\s\S]{0,200}?error=\{shellError\}[\s\S]{0,200}?description=\{description\}/,
  );
  assert.match(
    agentTranscript,
    /function CallBlock\(\{[\s\S]*?apiBase,[\s\S]*?inputs,[\s\S]*?output,[\s\S]*?error,[\s\S]*?description,[\s\S]*?\}\)/,
  );
  assert.match(agentTranscript, /inputs\.fields\.map\(\(field\) =>/);
  assert.match(agentTranscript, /<dt>\{field\.key\}<\/dt>/);
  // Call fields render through CallFieldValue so a captured image path /
  // data-URL reads as an image (a thumbnail when loadable, a labelled chip
  // otherwise) instead of a raw string.
  assert.match(
    agentTranscript,
    /<dd>\s*<CallFieldValue apiBase=\{apiBase\} field=\{field\} \/>\s*<\/dd>/,
  );
  assert.match(
    agentTranscript,
    /contentToMarkdown\(inputs\.command, null, inferred\)/,
  );
  assert.match(agentTranscript, /fenceCode\(output, inferCodeLanguage\(output\)\)/);
  assert.match(stylesForOverlay, /\.agent-step__call-bar/);
  assert.match(stylesForOverlay, /\.agent-step__call-fields \{/);
  assert.match(stylesForOverlay, /\.agent-step__call-field dd \{[\s\S]*?overflow-wrap: break-word/);
  assert.match(stylesForOverlay, /\.agent-step__command \.markdown-preview pre,[\s\S]*?\.agent-step__call \.markdown-preview pre \{[\s\S]*?white-space: pre-wrap/);
  // A finished question's recorded answers (projected off the paired result
  // event) light the static preview's chips; a question tool's result step
  // shows them in the shared answer-rows rendering, not a JSON body.
  assert.match(agentTranscript, /<QuestionPreview answers=\{step\.answers\} payload=\{step\.payload\} \/>/);
  assert.match(agentTranscript, /step\.answers\.length > 0/);
  assert.match(agentTranscript, /<AnswerRows questions=\{step\.answerQuestions\} rows=\{step\.answers\} \/>/);
  assert.match(stylesForOverlay, /\.agent-step__answers \{[\s\S]*?border-left: 3px solid var\(--teal\)/);
  assert.match(stylesForOverlay, /\.agent-step__command \{/);
  assert.match(stylesForOverlay, /\.agent-step--tool-result \{/);
  // Step bodies are always shown in full: thinking, reply, tool result and
  // generic content have no expand/collapse control. Only the related-fields
  // inventory folds individual long values, and questions stay unfoldable.
  assert.doesNotMatch(agentTranscript, /StepBodyCollapse|agent-step__toggle/);
  assert.match(agentTranscript, /function StepRelated\(/);
  assert.match(agentTranscript, /<details/);
});

test("an answers-only question falls back to the markdown answer preview", () => {
  assert.match(surface, /parseUserQuestionContent/);
  assert.match(surface, /showQuestion \?/);
  // Structured questions win over the flattened Markdown for every row;
  // free-form message / plan text stays gated to question-keyed rows so a
  // prompt or command payload is never swallowed by the Question heading.
  assert.match(
    surface,
    /question\.prompts\.length \|\|\s*\n\s*\(variant === "question" &&\s*\n\s*\(question\.message\.trim\(\) \|\| question\.plan\.trim\(\)\)\)/,
  );
});

test("the payload view resolves every row from the one document", () => {
  // There is no inspector tab to inherit any more: the mount hands over the
  // document, the selection and the follow state, and nothing else.
  assert.match(payloadViewBinding, /document=\{payloadDocument\}/);
  assert.match(payloadViewBinding, /selectedEventId=\{selectedEventId \|\| ""\}/);
  assert.doesNotMatch(payloadViewBinding, /payload=\{/);
  assert.doesNotMatch(payloadViewBinding, /scope=\{/);
  assert.doesNotMatch(payloadViewBinding, /variant=\{/);
});

/**
 * The left rail is the run's message chain: every event of the run, newest
 * first, split by the LOG's turn separators. The pipeline-atom rail could not
 * reproduce the chain — each atom aggregated all events of its type and bound
 * only the newest one — so the rail now reads the same `buildLogEntries`
 * result the LOG list prints, one row per event with LOG row numbers.
 */
test("the overlay rail is the run's message chain built from the LOG's own entries", () => {
  // The LOG entries come from the app's single projection; the row vocabulary
  // is folded onto the rail by the one `buildPayloadAtoms` in the document.
  // The rail passes the displayed window count so a START row never pre-spends
  // the future partner's row number/duration before that node is on screen.
  assert.match(
    app,
    /buildLogEntries\(activeEvents, platformId, displayedEvents\.length\)/,
  );
  // One data standard with the LOG list: the same builder yields the row
  // number, turn, pair duration and pair link the LOG row prints.
  assert.match(railBinding, /sequence: formatLogSequence\(index \+ 1\)/);
  assert.match(railBinding, /turn,/);
  assert.match(railBinding, /pairDuration,/);
  assert.match(railBinding, /pairLink,/);
  assert.match(railBinding, /atomType\?\.label \?\? ""/);
  assert.match(railBinding, /eventMeta\[event\.eventName\]\?\.tone/);
  // The chain must reach the harness atom the event commits to.
  assert.match(railBinding, /atomId: getAtomIdForEvent\(event, platform\)/);
});

test("the rail splits the chain by turn with position-keyed separators", () => {
  assert.match(surface, /atom\.turn !== previousTurn/);
  assert.match(surface, /kind: "turn", turn: atom\.turn/);
  assert.match(surface, /className="atomic-log__turn payload-surface__turn"/);
  // Key by position, never by the turn value: two groups can legitimately
  // repeat a number, and duplicate keys leave orphaned chips behind.
  assert.match(surface, /key=\{`rail-turn-\$\{railIndex\}`\}/);
  assert.doesNotMatch(surface, /key=\{`rail-turn-\$\{item\.turn\}`\}/);
});

test("the rail renders newest first with each row keeping its LOG number", () => {
  // The newest-first reversal runs over the (optionally search-filtered)
  // source list, so a filtered chain keeps its order.
  assert.match(surface, /\[\.\.\.source\]\.reverse\(\)/);
  assert.match(surface, /<span className="log-sequence">\{atom\.sequence\}<\/span>/);
});

test("the rail row is the LOG row, not a second row imitation", () => {
  assert.match(surface, /"atomic-log__row payload-surface__atom"/);
  assert.match(surface, /className="log-sequence"/);
  assert.match(surface, /className="atomic-log__name"/);
  assert.match(surface, /className="atomic-log__key"/);
  assert.match(surface, /<time dateTime=\{atom\.timestamp\}/);
  assert.match(surface, /className="atomic-log__summary"/);
  // Off-screen rail rows skip layout / paint; `auto <size>` keeps their real
  // height once measured so scrolling a long run stays stable.
  assert.match(stylesForOverlay, /\.atomic-log__row \{[\s\S]*?content-visibility: auto[\s\S]*?contain-intrinsic-size: auto 46px/);
  // Execution duration: the closed-pair badge the LOG row prints, with heat.
  // No native `title` tooltips: the row itself carries the data (the old
  // "Turn N · #NNN / event / TYPE / STATUS" hover title is gone).
  assert.match(surface, /atomic-log__duration heat-\$\{atom\.durationHeat\}/);
  assert.doesNotMatch(surface, /title=\{details\}/);
  // The native tooltip is replaced by one controlled hover card for the whole
  // rail: the pointer follows a row's atom, shows its own data, and the click
  // still commits through the same rail selection.
  assert.match(surface, /const AtomHoverCardLayer = memo\(/);
  assert.match(surface, /onPointerEnter=\{\(pointerEvent\) =>/);
  assert.match(surface, /openAtomHover\(atom, pointerEvent\.currentTarget\)/);
  assert.match(surface, /<AtomHoverCardLayer/);
  assert.match(surface, /payload-surface__atom-hover-fields/);
  assert.match(stylesForOverlay, /\.payload-surface__atom-hover \{[\s\S]*?position: fixed[\s\S]*?pointer-events: auto/);
  assert.match(surface, /setTimeout\(\(\) => \{[\s\S]{0,140}\}, 180\)/);
  assert.match(agentTranscript, /agent-transcript__stat-card/);
  // The card is capped, grows with one summary, and stops at three lines: a
  // hover is a glance, so there is no fold to open and no toggle to hunt for.
  assert.match(stylesForOverlay, /\.payload-surface__atom-hover-card \{[\s\S]*?max-height: min\(360px, calc\(100vh - 24px\)\)/);
  assert.match(stylesForOverlay, /\.payload-surface__atom-hover-summary \{[\s\S]*?-webkit-line-clamp: 3/);
  assert.doesNotMatch(surface, /summaryExpanded|HOVER_SUMMARY_CHARS/);
  assert.doesNotMatch(surface, /payload-surface__atom-hover-toggle/);
  assert.doesNotMatch(stylesForOverlay, /payload-surface__atom-hover-toggle/);
  assert.match(surface, /onClick=\{\(\) => onSelectAtom\(card\.atomId, card\.id\)\}/);
  assert.match(surface, /点击卡片跳转到此原子/);
  assert.match(stylesForOverlay, /\.payload-surface__atom-hover-card \{[\s\S]*?scrollbar-width: thin/);
  // Pair cross-reference marker, shared with the LOG and trajectory.
  assert.match(surface, /<PairLinkMarker/);
  assert.match(stylesForOverlay, /\.payload-surface__rail \.atomic-log__row \{/);
  assert.match(surface, /payload-surface__atom-type/);
  assert.match(surface, /`tone-\$\{atom\.tone \|\| "unknown"\}`/);
  assert.match(surface, /handleAtomKeyDown/);
  assert.match(stylesForOverlay, /\.payload-surface__atom\.tone-tool \{[\s\S]*?--log-tone: var\(--amber\)/);
});

test("the rail stays readable: wider grid, larger type, wrapping names", () => {
  // The rail is wide enough for a full event key — no more `trajectory.pr…`.
  assert.match(
    stylesForOverlay,
    /\.payload-surface__rail \{[\s\S]*?width: clamp\(300px, 26%, 384px\)/,
  );
  assert.match(
    stylesForOverlay,
    /\.payload-surface__rail \.atomic-log__row \{[\s\S]*?grid-template-columns: 34px 6px minmax\(0, 1fr\) 72px/,
  );
  // The key and summary wrap instead of ellipsizing away the content. The
  // overrides must out-rank the base `.atomic-log__row …` rules (same layer,
  // later source), so they carry the row scope too.
  assert.match(
    stylesForOverlay,
    /\.payload-surface__rail \.atomic-log__row \.atomic-log__key \{[\s\S]*?overflow-wrap: anywhere/,
  );
  assert.match(
    stylesForOverlay,
    /\.payload-surface__rail \.atomic-log__row \.atomic-log__summary \{[\s\S]*?-webkit-line-clamp: 2/,
  );
  // One step larger than the LOG panel.
  assert.match(
    stylesForOverlay,
    /\.payload-surface__rail \.atomic-log__row strong\.atomic-log__name \{[\s\S]*?font-size: var\(--text-body\)/,
  );
});

test("the LOG and the rail share one row-gap token, with a wider rail value", () => {
  // Both lists reuse `.atomic-log__row`; the gap belongs to one definition.
  assert.match(stylesForOverlay, /--log-row-gap: 6px;/);
  assert.match(
    stylesForOverlay,
    /\.atomic-log__list \{[\s\S]*?gap: var\(--log-row-gap\);/,
  );
  assert.match(
    stylesForOverlay,
    /\.payload-surface__atom-list \{[\s\S]*?--log-row-gap: 10px;[\s\S]*?gap: var\(--log-row-gap\);/,
  );
});

test("the canvas mounts the payload view with the shared document, view state and follow", () => {
  // One projection, one view state, one follow toggle: the view reads the same
  // document the app derives for it and never keeps a copy of its own.
  assert.match(payloadViewBinding, /document=\{payloadDocument\}/);
  assert.match(payloadViewBinding, /onSelectAtom=\{handlePayloadSelectEvent\}/);
  assert.match(payloadViewBinding, /following=\{payloadFollowing\}/);
  assert.match(payloadViewBinding, /followAvailable=\{payloadFollowAvailable\}/);
  assert.match(payloadViewBinding, /onFollowingChange=\{handlePayloadFollowingChange\}/);
  assert.match(payloadViewBinding, /viewMode=\{payloadViewMode\}/);
  assert.match(payloadViewBinding, /onViewModeChange=\{setPayloadViewMode\}/);
  assert.match(payloadViewBinding, /loading=\{!eventsLoaded && !isDemo\}/);
  // The view is gated on being the visible canvas, not on a left column.
  assert.match(app, /if \(activeView !== "payload"\) \{\s*\n\s*return EMPTY_PAYLOAD_DOCUMENT;/);
  assert.doesNotMatch(app, /<PayloadOverlay/);
  assert.doesNotMatch(app, /CapturedPayloadPanel/);
});

test("AGENT RECORD answers a running question inline in the Agent sub-mode, floating otherwise", () => {
  // Only the Agent sub-mode renders the live question inline in its step card,
  // so the floating card is suppressed there; the read-only Preview / Code
  // sub-modes (and topology / trajectory) keep the floating card so a running
  // question stays answerable. The stored dock preference still decides where
  // the inspector's card sits.
  assert.match(app, /const effectiveQuestionPanelMode = questionPanelMode/);
  assert.match(app, /isDockedQuestionPanelMode\(effectiveQuestionPanelMode\) && consoleOpen/);
  assert.match(app, /!\(payloadView && payloadViewMode === "agent"\) && !questionDocked/);
  assert.match(app, /mode=\{effectiveQuestionPanelMode\}/);
  assert.match(app, /questionActionable && activeInteraction && questionFloats/);
  assert.match(app, /questionBinding: payloadQuestionBinding/);
  assert.match(agentTranscript, /revealedQuestionRef/);
  // The wait cue now rides inside the compact surface's single toolbar row
  // (question-inline__hint) instead of a standalone <p> stacked above it;
  // the compact contract itself is asserted in question-content-contract.
  assert.match(
    agentTranscript,
    /<QuestionContent answer=\{answer\} compact payload=\{step\.payload\} \/>/,
  );
});

/**
 * Picking a rail row commits the same state the LOG's own select handler
 * writes — the picked event plus the harness atom it maps to — so the rail,
 * LOG, canvas and inspector cannot disagree about what is selected.
 */
test("the rail and the LOG share one event-selection commit", () => {
  assert.match(
    app,
    /const handlePayloadSelectEvent = useCallback\(\s*\n\s*\(atomId: string, eventId: string\) => \{/,
  );
  assert.match(
    app,
    /handlePayloadSelectEvent[\s\S]*?setSelectedAtomId\(atomId \|\| null\);\s*\n\s*setSelectedEventId\(eventId\);/,
  );
  // The payload of a picked row resolves the row's own event, not just the
  // atom's newest one — that row-first rule now lives in the single
  // projection, not a loose resolver in the app.
  assert.match(
    documentLib,
    /const rowEvent = eventId \? eventById\.get\(eventId\) \?\? null : null;/,
  );
});

/**
 * The rail header's 跟随 toggle mirrors the console's live following: arming
 * restores the follow state, disarming pins the current atom, and the toggle
 * is only armable while the open run executes.
 */
test("the rail's follow toggle mirrors the console's live following", () => {
  assert.match(surface, /aria-pressed=\{following\}/);
  assert.match(surface, /onFollowingChange\(!following\)/);
  // The recorded status decides availability, so the toggle is never dead on
  // a run whose capsule still reads RUNNING.
  assert.match(surface, /disabled=\{!followAvailable\}/);
  // Armed, the rail keeps the selected row in view as new events land —
  // scroll only the rail list's own scrollTop, never a selection change and
  // never a walk up the scrollable ancestors (which would yank the content
  // pane's horizontal scroll back to the start).
  assert.match(surface, /const row = selectedRowRef\.current;/);
  assert.match(surface, /closest<HTMLElement>\("\.payload-surface__atom-list"\)/);
  // The reveal is shared: a locate (定位) animates the rail into view, while
  // live follow and Agent-panel scroll jump instantly so they never lag.
  assert.match(surface, /const revealTarget = \(/);
  assert.match(surface, /const animateRailTo = \(list: HTMLElement, target: number\)/);
  assert.match(surface, /lastLocateRequestRef\.current = railLocateRequest/);
  assert.match(surface, /if \(animate\) \{\s*\n\s*animateRailTo\(list, target\);/);
  assert.doesNotMatch(surface, /scrollIntoView/);
  assert.match(
    app,
    /const handlePayloadFollowingChange = useCallback\(/,
  );
  assert.match(
    app,
    /handlePayloadFollowingChange[\s\S]*?setSelectedAtomId\(undefined\);\s*\n\s*setSelectedEventId\(followRun\?\.events\.at\(-1\)\?\.id \|\| ""\);/,
  );
  assert.match(
    app,
    /handlePayloadFollowingChange[\s\S]*?setSelectedAtomId\(currentAtomId \|\| null\);/,
  );
  assert.match(app, /following=\{payloadFollowing\}/);
  assert.match(app, /followAvailable=\{payloadFollowAvailable\}/);
  // Availability keys off the *recorded* status (the RUNNING capsule the RUN
  // HISTORY card keeps printing, STALE included) — a finished run has nothing
  // to follow; a silent-but-recorded-running run stays clickable.
  assert.match(
    app,
    /const sessionRecordedStatus = activeSession\s*\n\s*\? getRunHistoryDisplayStatus\(activeSession\.status, activePromptRuns\)/,
  );
  assert.match(
    app,
    /payloadFollowAvailable =\s*\n\s*Boolean\(activeSession\) &&\s*\n\s*!isDemo &&\s*\n\s*!replayMode &&\s*\n\s*\(isLiveRunStatus\(sessionRecordedStatus\) \|\| Boolean\(liveFollowTarget\)\)/,
  );
  // Armed is the follow posture: no explicit atom selection, so a genuinely
  // executing message keeps advancing to its newest atom.
  assert.match(
    app,
    /const payloadFollowing =\s*\n\s*payloadFollowAvailable && selectedAtomId === undefined;/,
  );
  // Arming keeps the message on screen: Live follows the selected run, not a
  // newer message that gains a prompt while the reader is elsewhere.
  assert.match(
    app,
    /if \(!isLiveRunStatus\(sessionRecordedStatus\) && liveFollowTarget\) \{[\s\S]*?selectSession\(liveFollowTarget\.key, run\?\.key\)/,
  );
  assert.match(
    app,
    /handlePayloadFollowingChange[\s\S]*?const followRun =\s*\n\s*latestRunningPromptRun \|\| activePromptRun \|\| latestPromptRun;/,
  );
  assert.match(
    app,
    /handlePayloadFollowingChange[\s\S]*?setActivePromptRunKey\(followRun\.key\)/,
  );
  assert.match(
    app,
    /followingSessionLive && latestRunningPromptRun[\s\S]*?latestRunningPromptRun\.events\.at\(-1\)\?\.id/,
  );
  assert.match(
    app,
    /const latestRunningPromptRun = activePromptRuns\.findLast\([\s\S]*?isLiveRunStatus\(/,
  );
});

test("the follow toggle reads as the console's Live mark with a breathing halo", () => {
  assert.match(surface, />\s*Live\s*<\/button>/);
  assert.match(stylesForOverlay, /\.payload-surface__follow\.is-armed \{[\s\S]*?animation: payload-follow-breathe/);
  assert.match(stylesForOverlay, /@keyframes payload-follow-breathe/);
});

/**
 * Rail rows carry one soft hover highlight: the list is scanned for one
 * selected step, and the pointer washes the row under it. Selected / running
 * / pair-partner rows keep their stronger state, which the base :hover rule
 * must not out-rank.
 */
test("rail rows highlight on hover but the selected row reads strongly", () => {
  assert.match(
    stylesForOverlay,
    /\.payload-surface__rail\s*\n\s*\.atomic-log__row:hover:not\(\.is-selected\):not\(\.is-running\):not\(\.is-pair-partner\)/,
  );
  // The hover is a real highlight (tone background + inset bar), not the
  // old "no hover styling" rule that wiped the base row's hover.
  assert.match(
    stylesForOverlay,
    /\.payload-surface__rail\s*\n\s*\.atomic-log__row:hover:not\(\.is-selected\):not\(\.is-running\):not\(\.is-pair-partner\)\s*\{[\s\S]*?background: color-mix\(in srgb, var\(--log-tone\) 8%, var\(--panel-hover\)/,
  );
  assert.match(
    stylesForOverlay,
    /\.payload-surface__rail \.atomic-log__row\.is-selected strong\.atomic-log__name \{[\s\S]*?font-size: 12px/,
  );
});

/**
 * A payload whose split has no prose (arguments, contract envelopes,
 * structured results) still renders: its JSON is dumped as a highlighted code
 * block instead of an empty pane, so switching rows always changes the
 * content the reader sees.
 */
test("a payload without prose falls back to highlighted JSON", () => {
  assert.match(surface, /split\.content\.trim\(\)/);
  assert.match(surface, /fallbackPayloadMarkdown\(payload\)/);
  // The fallback lives in the one preview-definition module the overlay
  // imports from; no second dump heuristic grows in the component.
  assert.match(
    surface,
    /import \{\s*\n\s*contentToMarkdown,\s*\n\s*fallbackPayloadMarkdown,/,
  );
});

/**
 * The overlay's duration badge uses the same stepped ladder as the LOG list:
 * `formatDurationMs` lives in the shared `src/lib/duration-label.ts` module,
 * so the same closed pair reads with the same unit in both surfaces. No
 * second composite formatter may grow in the overlay.
 */
test("the overlay's duration badge shares the LOG unit ladder", () => {
  assert.match(
    app,
    /import \{[\s\S]*?formatDurationMs,[\s\S]*?\} from "\.\/lib\/duration-label";/,
  );
  assert.match(railBinding, /formatDurationMs\(pairDuration\)/);
  // The Agent view's step badges and the header clock grade their spans with
  // the same shared heat classifier — no second tone table in the component.
  assert.match(
    agentTranscript,
    /import \{[\s\S]*?durationHeatClass,[\s\S]*?\} from "@\/lib\/duration-label";/,
  );
  assert.doesNotMatch(app, /formatOverlayDuration/);
  assert.doesNotMatch(app, /function formatDurationMs\(milliseconds: number\)/);
});

/**
 * The rail has its own search box: rail-local state filtering the chain over
 * the rows' display fields AND the row event's payload content (deep match
 * through the shared per-event haystacks the LOG warms), with the same
 * deferred-needle pattern the LOG uses, so a keystroke re-renders only the
 * rail. The rail head is one row — growing search input with a clear button,
 * jump-to-edge buttons, then the Live toggle — exactly as the old dialog had
 * it. The jump buttons stay mounted with reserved width and disable the
 * unreachable edge, beside the search box rather than floating over the chain.
 */
test("the chain is filtered from the rail's search box, with Live at its end", () => {
  assert.match(surface, /const \[query, setQuery\] = useState\(""\)/);
  assert.match(surface, /useDeferredValue\(query\)/);
  assert.match(surface, /placeholder="搜索事件或内容"/);
  assert.match(surface, /没有匹配的事件/);
  // Deep content match rides the projection's `searchEvent`, resolved through
  // the shared per-event haystacks the LOG warms.
  assert.match(surface, /searchEvent\?\.\(atom\.id, needle\)/);
  assert.match(
    app,
    /searchEvent: \(eventId, needle\) => \{\s*\n\s*const event = eventById\.get\(eventId\);\s*\n\s*return event \? matchesEventQuery\(event, needle\) : false;/,
  );
  assert.match(payloadViewBinding, /document=\{payloadDocument\}/);
  // The search box stays in the rail head, before the jump buttons and the
  // Live toggle — the same order the dialog used. No second search in the head.
  assert.doesNotMatch(surface, /payload-surface__head-search/);
  assert.match(surface, /className="payload-surface__rail-search"/);
  assert.match(surface, /aria-label="清空搜索"/);
  assert.match(stylesForOverlay, /\.payload-surface__rail-search \{\s*\n\s*flex: 1;/);
  const railAt = surface.indexOf('className="payload-surface__rail-head"');
  const searchAt = surface.indexOf('className="payload-surface__rail-search"');
  const controlsAt = surface.indexOf("payload-surface__rail-scroll-controls");
  const followAt = surface.indexOf('"payload-surface__follow"');
  assert.ok(railAt < searchAt, "search opens the rail row");
  assert.ok(searchAt < controlsAt && controlsAt < followAt, "search → jumps → Live");

  assert.match(surface, /aria-label="滚动到顶部"/);
  assert.match(surface, /aria-label="滚动到底部"/);
  assert.match(surface, /disabled=\{!railEdges\.canScrollUp\}/);
  assert.match(surface, /disabled=\{!railEdges\.canScrollDown\}/);
  assert.match(surface, /scrollRailToEdge\("top"\)/);
  assert.match(surface, /scrollRailToEdge\("bottom"\)/);
  assert.match(surface, /onScroll=\{syncRailEdges\}/);
  assert.match(
    stylesForOverlay,
    /\.payload-surface__rail-scroll-controls \{\s*\n\s*display: flex;\s*\n\s*flex: 0 0 48px;/,
  );
});

/**
 * The dialog title is a formal product name plus the inspected content, not a
 * raw atom label with an uppercase tab suffix. The per-event identity stays in
 * the rail and the eyebrow; the title reads as a named inspection surface.
 */
test("the canvas toolbar names the view once, in one table", () => {
  // The eyebrow per view is one record, so the payload view cannot be labelled
  // in the toolbar and miss the settings default (or vice versa).
  assert.match(app, /\{activeViewEyebrows\[activeView\]\}/);
  const config = readFileSync(
    new URL("../src/config/app-config.ts", import.meta.url),
    "utf8",
  );
  assert.match(config, /export const activeViewEyebrows: Readonly<Record<ActiveView, string>> = \{/);
  assert.match(config, /payload: "AGENT RECORD"/);
  assert.match(payloadViewBinding, /label="AGENT RECORD"/);
});

/**
 * The two preview panes keep their titles pinned: 「原子内容」 / 「相关字段」
 * stay put while their bodies scroll under them. The related pane has no
 * section-wide fold — each value folds on its own instead.
 */
test("the pane titles stay pinned while their bodies scroll", () => {
  assert.match(
    stylesForOverlay,
    /\.payload-surface__pane \{[\s\S]*?overflow: hidden/,
  );
  assert.match(
    stylesForOverlay,
    /\.payload-surface__pane \.payload-surface__body \{[\s\S]*?overflow: auto/,
  );
  assert.match(
    surface,
    /payload-surface__pane-head">\s*\n\s*<h4 className="payload-surface__pane-title">相关字段<\/h4>/,
  );
  assert.match(
    surface,
    /payload-surface__pane-title">相关字段<\/h4>[\s\S]*?<div\s*\n?\s*className="payload-surface__body payload-surface__related-body"/,
  );
});

/**
 * Folding is per related-data value, not per pane: a long path or blob gets
 * its own 展开 control while the short fields beside it stay readable. No
 * pane-wide cap may reappear — that was the bug this replaced.
 */
test("related values fold individually, never the whole pane", () => {
  const preview = readFileSync(
    new URL("../src/lib/payload-preview.ts", import.meta.url),
    "utf8",
  );
  assert.match(preview, /export const RELATED_VALUE_MAX_CHARS = 200;/);
  assert.match(preview, /export function isFoldableRelatedValue/);
  // A per-value component owns its own expanded state.
  assert.match(relatedFields, /function RelatedValue\(\{ value \}: \{ value: string \}\)/);
  assert.match(relatedFields, /const \[expanded, setExpanded\] = useState\(false\)/);
  assert.match(relatedFields, /isFoldableRelatedValue\(value\)/);
  assert.match(relatedFields, /value\.slice\(0, RELATED_VALUE_MAX_CHARS\)/);
  assert.match(relatedFields, /<RelatedValue value=\{field\.value\} \/>/);
  assert.match(relatedFields, /className="payload-surface__field-more"/);
  // The old section-wide fold is gone.
  assert.doesNotMatch(surface, /relatedExpanded/);
  assert.doesNotMatch(surface, /related-toggle/);
  assert.doesNotMatch(stylesForOverlay, /\.payload-surface__related-body\.is-folded/);
  assert.doesNotMatch(stylesForOverlay, /\.payload-surface__related-toggle \{/);
});

/**
 * The reader's position belongs to the reader. While a run executes, following
 * advances the selection to every new event — and a streamed message arrives
 * as a new event every ~800ms — so the preview content is replaced under the
 * reader; the panes' scroll must survive that (the memo restores it) and only
 * a row the reader picked themselves re-anchors to the top.
 */
test("a follow advance keeps the reader's scroll; picking a row re-anchors", () => {
  // The panes' scroll is memoised by their onScroll handlers (ref writes
  // only — a streamed batch must not re-render to record a position).
  assert.match(surface, /const readerScrollRef = useRef\(\{/);
  assert.match(surface, /onScroll=\{handleContentScroll\}/);
  assert.match(surface, /onScroll=\{handleRelatedScroll\}/);
  // Restore after the commit: the layout effect runs on every preview change
  // and puts the memo back, so the line the reader was on stays put.
  assert.match(surface, /content\.scrollTop = memo\.contentTop;/);
  assert.match(surface, /content\.scrollLeft = memo\.contentLeft;/);
  assert.match(
    surface,
    /\}, \[preview\.contentHtml, selectedEventId, viewMode\]\);/,
  );
  // A rail pick is the one re-anchor: the click marks the row, the effect
  // consumes the mark and zeroes both panes.
  assert.match(surface, /railPickedEventRef\.current = atom\.id;/);
  assert.match(surface, /if \(picked && picked === selectedEventId\) \{/);
  assert.match(surface, /content\.scrollTop = 0;/);
  // The Code view unmounts the panes and starts the memo over.
  assert.match(surface, /if \(!content\) \{/);
  // Wide Markdown tables scroll inside their own block, like fenced code —
  // the pane wraps prose and never widens for one wide element.
  assert.match(
    stylesForOverlay,
    /\.markdown-preview table \{[\s*\S]*?overflow-x: auto;/,
  );
});

/**
 * The content pane previews the payload's *core* information — the tool
 * result, the prompt, the message content — rendered by its type (Markdown
 * lists, highlighted code, a structured patch as a diff), never the raw
 * envelope. The core extractor is the shared `payloadToMarkdown`, which now
 * also reads the camel `toolResponse` spelling and renders a structured patch
 * as a highlighted diff.
 */
test("the related pane lists every captured field, not just metadata", () => {
  // One inventory function, shared with the Agent step's own 相关字段
  // disclosure: the canvas pane and the step read the same fields of the
  // same event — the full event payload, not the output-unwrapped value
  // (a bare string `tool_response` carries no keys of its own).
  assert.match(surface, /related: stepRelatedFieldsOf\(/);
  assert.match(
    surface,
    /import \{ AgentTranscript, stepRelatedFieldsOf \} from "@\/components\/agent-transcript"/,
  );
  assert.match(
    agentTranscript,
    /export function stepRelatedFieldsOf\(payload: unknown\): RelatedField\[\]/,
  );
  assert.match(
    surface,
    /document\.eventById\.get\(activeRow\.id\)\?\.payload \?\? null/,
  );
  assert.match(surface, /preparePreview\(rowPayload, rowVariant, rowRelatedSource\)/);
  const previewLib = readFileSync(
    new URL("../src/lib/payload-preview.ts", import.meta.url),
    "utf8",
  );
  assert.match(previewLib, /export function collectPayloadFields/);
  assert.match(previewLib, /value === "" \? '""'/);
  // Content keys are no longer dropped from the field inventory.
  assert.doesNotMatch(previewLib, /related\/\*content only\*\//);
});

test("the content pane extracts the payload's core information", () => {
  assert.match(surface, /payloadToMarkdown\(payload\) \|\| fallbackPayloadMarkdown\(payload\)/);
  const markdown = readFileSync(
    new URL("../src/lib/payload-markdown.ts", import.meta.url),
    "utf8",
  );
  assert.match(markdown, /"toolResponse",/);
  assert.match(markdown, /function structuredPatchToMarkdown/);
  assert.match(markdown, /Fenced as `diff`/);
  assert.match(markdown, /findPatchMarkdown\(value, depth, new WeakSet\(\)\)/);
});

/**
 * The recorder normalizes `toolInput` / `toolResponse` onto the snake names
 * even when the producer only carried the camel spelling, so an empty `{}` can
 * sit beside real content. That placeholder must never shadow the next
 * spelling — an empty tool_input once blanked every tool call's Input preview
 * while `toolInput.command` was right there. One resolver
 * (`src/lib/inspector-payload.ts`) feeds the inspector tabs and the overlay
 * dialog, and its output side never ends on a fabricated `{message: null}`
 * stub: a prompt row or a recovered Reasoning falls back to its own payload,
 * which is what the Agent view body renders from the same event.
 */
test("an empty tool_input placeholder never shadows the real spelling", () => {
  const inspectorPayload = readFileSync(
    new URL("../src/lib/inspector-payload.ts", import.meta.url),
    "utf8",
  );
  assert.match(inspectorPayload, /export function payloadField\(/);
  assert.match(
    inspectorPayload,
    /payloadField\(\s*\n\s*payload\.tool_response,\s*\n\s*payload\.toolResponse,\s*\n\s*endEvent\?\.payload\?\.tool_response,\s*\n\s*endEvent\?\.payload\?\.toolResponse,\s*\n\s*\)/,
  );
  assert.match(
    inspectorPayload,
    /payloadField\(\s*\n\s*payload\.tool_input,\s*\n\s*payload\.toolInput,\s*\n\s*startPayload\.tool_input,\s*\n\s*startPayload\.toolInput,\s*\n\s*\)/,
  );
  // The output side ends on the row's own payload — never a null-only stub.
  assert.match(inspectorPayload, /return payload;/);
  assert.doesNotMatch(inspectorPayload, /\|\|\s*\n?\s*null,\s*\n\s*\}/);
  // The shadowing pattern is gone from every payload resolution, and both
  // surfaces delegate to the one resolver instead of growing their own.
  assert.doesNotMatch(app, /payload\.tool_input \|\|\s*\n\s*payload\.toolInput/);
  assert.doesNotMatch(app, /payload\.tool_response \|\|\s*\n\s*payload\.toolResponse/);
  assert.doesNotMatch(app, /function payloadField\(/);
  assert.match(app, /resolveInputPayload\(/);
  assert.match(app, /resolveOutputPayload\(/);
  assert.doesNotMatch(
    app,
    /message:\s*\n?\s*boundEvent\.payload\.last_assistant_message \|\|\s*\n?\s*boundEvent\.payload\.message \|\|\s*\n?\s*null,/,
  );
});

/**
 * Reader comfort in the global layer: a live batch must not reset the content
 * pane's scroll, each pane's scroll region keeps its own padding, the jump
 * buttons carry a tinted surface and a pointer cursor, and the Live control is
 * legible at rest with a larger hover response.
 */
test("scroll, padding and control polish keep the reading surface stable", () => {
  // Scroll confined to the rail, never a walk up the scrollable ancestors.
  assert.doesNotMatch(surface, /scrollIntoView/);
  // The reveal target is computed from the row's own top/bottom against the
  // list's viewport band; a locate animates into it, the rest assign directly.
  assert.match(surface, /const revealTarget = \(/);
  assert.match(surface, /list\.scrollTop = target/);

  // Padding moved off the pane onto head + body so the scroll region has an
  // inset on all sides while the bar still hugs the pane edge.
  assert.match(stylesForOverlay, /\.payload-surface__pane--content \{\s*\n\s*min-width: 0;/);
  assert.match(
    stylesForOverlay,
    /\.payload-surface__pane \.payload-surface__body \{[\s*\S]*?padding: 12px 18px 22px;/,
  );
  assert.match(
    stylesForOverlay,
    /\.payload-surface__pane--related \.payload-surface__body \{[\s*\S]*?padding: 8px 18px 22px;/,
  );
  // The pane title is a section header, not a floating label: an accent rule
  // before it and a hairline under it, with the body inset below.
  assert.match(
    stylesForOverlay,
    /\.payload-surface__pane-title::before \{[\s*\S]*?background: color-mix\(in srgb, var\(--violet\)/,
  );
  assert.match(
    stylesForOverlay,
    /\.payload-surface__pane-title \{[\s*\S]*?padding: 14px 18px 10px;[\s*\S]*?border-bottom: 1px solid/,
  );

  // The rail head no longer prints a "LOG · N" counter beside the search box.
  assert.doesNotMatch(surface, /payload-surface__rail-title/);
  assert.doesNotMatch(stylesForOverlay, /\.payload-surface__rail-title/);

  // Jump buttons: a tinted resting surface and a pointer cursor, with a dimmer
  // surface and the plain arrow on the disabled edge.
  assert.match(
    stylesForOverlay,
    /\.payload-surface__rail-scroll-button \{[\s*\S]*?color: var\(--selection-text\);[\s*\S]*?background: var\(--selection-bg\);[\s*\S]*?cursor: pointer;/,
  );
  assert.match(
    stylesForOverlay,
    /\.payload-surface__rail-scroll-button:disabled \{[\s*\S]*?background: color-mix\(in srgb, var\(--panel-raised\) 72%, transparent\);[\s*\S]*?cursor: default;/,
  );

  // Live: visible default background, stronger hover with a ring.
  assert.match(
    stylesForOverlay,
    /\.payload-surface__follow \{[\s*\S]*?background: color-mix\(in srgb, var\(--panel-raised\) 70%, transparent\);/,
  );
  assert.match(
    stylesForOverlay,
    /\.payload-surface__follow:hover:not\(:disabled\) \{[\s*\S]*?box-shadow: 0 0 0 3px/,
  );
});

test("the rail hover card clears when the dialog closes or the row disappears", () => {
  // Escape (and any close while the pointer is over a rail row) does not fire
  // pointerleave, so the debounced close never runs. The card must be gated on
  // `open` and the hover state cleared, or a fixed card stays over the console
  // anchored to a row that has just unmounted. Filtering can unmount that row
  // with the pointer still resting on it, so a vanished atom clears it too.
  assert.match(surface, /card=\{hoveredAtom\}/);
  assert.match(
    surface,
    /if \(!atoms\.length\) \{[\s\S]*?setHoveredAtom\(null\);[\s\S]*?\}, \[atoms, hoveredAtom\]\)/,
  );
  assert.match(
    surface,
    /hoveredAtom && !atoms\.some\(\(atom\) => atom\.id === hoveredAtom\.id\)/,
  );
});

test("a shrinking step chain clears the pending new-message count", () => {
  // A replay back-step or a prefix break can shorten the chain. The jump pill
  // must not keep offering a count of steps that no longer exist.
  assert.match(
    agentTranscript,
    /if \(count < previous\) \{\s*\n\s*setPendingCount\(0\);/,
  );
});

/**
 * The producing agent is identified once, in the dialog header, as an icon
 * plus its name. The recorder's client version is envelope data and is never
 * printed: the preview body strips it in the markdown projection, and the
 * Agent head no longer carries a brand or a version chip.
 */
test("the agent identity lives in the header as an icon and a name only", () => {
  // Lifted into the canvas toolbar: one badge, icon + name, no version chip.
  assert.match(app, /toolbar-summary__agent-name/);
  assert.match(app, /<PlatformIcon/);
  assert.match(app, /getAtomPlatformConfig\(platformId\)\.label/);
  assert.doesNotMatch(surface, /agentVersion/);
  assert.doesNotMatch(agentTranscript, /agentVersion|agent-transcript__version|agent-transcript__brand/);
  assert.doesNotMatch(app, /overlayAgentVersion/);
  assert.match(stylesForOverlay, /\.payload-surface__agent \{/);
});

/**
 * Pre / Post hooks share the `tool` tone but gain a phase class in both the
 * rail and the Agent chain, with different colours for the outgoing call and
 * the returning result.
 */
test("Pre and Post hooks carry distinct phase colours", () => {
  assert.match(agentTranscript, /hookPhaseOf\(/);
  assert.match(agentTranscript, /hookPhase && `hook-\$\{hookPhase\}`/);
  assert.match(surface, /hookPhaseOf\(atom\.eventName\)/);
  assert.match(surface, /hookPhase && `hook-\$\{hookPhase\}`/);
  assert.match(stylesForOverlay, /\.agent-step\.hook-pre \{[\s\S]*?--log-tone: var\(--cyan\)/);
  assert.match(stylesForOverlay, /\.agent-step\.hook-post \{[\s\S]*?--log-tone: var\(--teal\)/);
  assert.match(stylesForOverlay, /\.payload-surface__atom\.hook-pre \{[\s\S]*?--log-tone: var\(--cyan\)/);
  assert.match(stylesForOverlay, /\.payload-surface__atom\.hook-post \{[\s\S]*?--log-tone: var\(--teal\)/);
});

/**
 * The Agent pane reports the event at its reading line so the rail can mark
 * the atom that produced it. The marker is distinct from selection and Live,
 * and the rail only scrolls for a row that has drifted out of view.
 */
test("Agent content scroll marks its source atom in the rail", () => {
  assert.match(agentTranscript, /onActiveEventChange\?:\s*\(eventId: string \| null\) => void/);
  assert.match(agentTranscript, /readingLine = container\.getBoundingClientRect\(\)\.top \+ 28/);
  assert.match(agentTranscript, /onActiveEventChange\?\.\(activeEventId\)/);
  assert.match(surface, /onActiveEventChange=\{setContentActiveEventId\}/);
  assert.match(surface, /!selected && contentActive && "is-content-active"/);
  assert.match(stylesForOverlay, /\.payload-surface__rail \.atomic-log__row\.is-content-active \{/);
});

/**
 * The frame bar's language badge is the single one for a shell command; the
 * fenced-code renderer's duplicate badge is suppressed inside the call frame.
 */
test("the shell call frame prints its language badge only once", () => {
  assert.match(stylesForOverlay, /\.agent-step__call .md-code__lang,\s*\.agent-step__command-line \.md-code__lang \{\s*display: none/);
  assert.match(agentTranscript, /agent-step__call-lang/);
});

/** Hook-driven steps keep their phase tone through the card and command frame. */
test("Pre and Post tool frames follow the phase tone", () => {
  assert.match(stylesForOverlay, /\.agent-step\.hook-pre \.agent-step__call--shell \{[\s\S]*?var\(--cyan\)/);
  assert.match(stylesForOverlay, /\.agent-step\.hook-post \.agent-step__call--shell \{[\s\S]*?var\(--teal\)/);
  assert.match(stylesForOverlay, /\.agent-step\.hook-post\.agent-step--tool-result \{[\s\S]*?var\(--teal\)/);
});

/** Hook badges and the compact eyebrow identity keep their new contracts. */
test("the header carries a prominent agent badge and hook badges are phase-coloured", () => {
  assert.match(stylesForOverlay, /\.payload-surface__agent \{\s*\n\s*display: inline-flex/);
  assert.match(agentTranscript, /agent-step__meta--hook is-\$\{hookPhase\}/);
  assert.match(stylesForOverlay, /\.agent-step__meta--hook \{[\s\S]*?var\(--log-tone\)/);
});

/** Preview and Code mark the inspected atom, and embedded images render as images. */
test("Preview and Code locate the inspected atom and embedded images are previews", () => {
  assert.match(surface, /if \(viewMode === "agent"\) \{\s*return;/);
  assert.match(surface, /setContentActiveEventId\(selectedEventId \|\| null\)/);
  // Embedded image resources are rendered through the shared helper, which
  // rewrites the display source and appends Markdown image lines.
  assert.match(surface, /markdownWithEmbeddedImages\(textSource, payload\)/);
  assert.match(embeddedImage, /!\[内嵌图片 \$\{index \+ 1\}\]\(\$\{entry\.source\}\)/);
  assert.match(stylesForOverlay, /\.payload-surface__field-image \{/);
  assert.match(stylesForOverlay, /\.preview-mac-frame \.markdown-preview img \{/);
});

/** Switching into Preview/Code commits the Agent reading-line atom. */
test("Preview/Code switch commits the reading-line atom as the inspected one", () => {
  assert.match(surface, /committedViewRef/);
  assert.match(surface, /previous !== "agent" \|\| viewMode === "agent"/);
  assert.match(surface, /onSelectAtom\(atom\.atomId, atom\.id\)/);
});

/** The header's left block is the agent identity itself (icon + name) with an
 * sr-only title; the duplicate right-side badge is gone. */
test("the header leads with the agent identity and no longer repeats it on the right", () => {
  // The agent badge now lives in the canvas toolbar (one copy, no duplicate
  // on the reading surface); the stepper alone stays beside the chain.
  assert.match(app, /<span\s*\n?\s*className="toolbar-summary__agent-line"/);
  assert.match(surface, /<section aria-label=\{label\} className="payload-surface">/);
  const badgeCount = (app.match(/className="toolbar-summary__agent-line"/g) ?? []).length;
  assert.equal(badgeCount, 1);
  assert.match(stylesForOverlay, /\.toolbar-summary__agent-line \{\s*\n\s*display: inline-flex/);
});

/** The message stepper follows the agent name in the one canvas toolbar: an
 * independent component mounted right after the badge, before the view switch.
 * The reading surface no longer carries a second header. */
test("the message stepper follows the agent name in the canvas toolbar", () => {
  const badge = app.indexOf("toolbar-summary__agent-line");
  const copy = app.slice(app.indexOf('className="toolbar-payload-head"'));
  const stepper = copy.indexOf("<MessageStepper");
  const toggle = copy.indexOf("<ToggleGroup");
  assert.ok(badge >= 0 && stepper > 0 && toggle > stepper,
    "agent line → stepper → view switch in the one header");
  assert.doesNotMatch(surface, /payload-surface__identity/);
  assert.match(stepperComponent, /export function MessageStepper/);
  const stepperCss = stylesForOverlay.slice(
    stylesForOverlay.indexOf(".run-stepper {"),
    stylesForOverlay.indexOf(".run-stepper__button {"),
  );
  assert.doesNotMatch(stepperCss, /justify-self/);
});

/** The 定位 affordance animates the rail into view while the scroll-into-view
 * for live follow stays instant. */
test("a locate request smooth-scrolls the rail; the reveal target is shared", () => {
  assert.match(surface, /lastLocateRequestRef\.current = railLocateRequest/);
  assert.match(surface, /animateRailTo\(list, target\)/);
  assert.match(surface, /requestAnimationFrame\(step\)/);
});

/** Base64 image resources in a payload are rendered as images, never left as
 * a wall of encoded text: the shared helper rewrites the display source and
 * appends Markdown image lines, and both reading surfaces use it. */
test("embedded base64 images render as images in the Agent bodies and the Preview pane", () => {
  assert.match(
    agentTranscript,
    /import \{ markdownWithEmbeddedImages \} from "@\/lib\/embedded-image";/,
  );
  // Each step body's Markdown source passes through the helper (thinking /
  // reply over their text, result / generic over the captured payload).
  const bodyUses = agentTranscript.match(
    /markdownWithEmbeddedImages\(/g,
  );
  assert.ok(bodyUses && bodyUses.length >= 4, "all step bodies embed images");
  assert.match(surface, /markdownWithEmbeddedImages\(textSource, payload\)/);
});

/** Scrolling the Agent pane drives the rail: the reading line's atom row is
 * scrolled back into the rail's visible band — even when it is the selected
 * step — without fighting Live follow or the animated locate reveal. */
test("the rail follows the Agent pane's reading line into the visible band", () => {
  assert.match(surface, /lastFollowLocateRef\.current = railLocateRequest/);
  assert.match(surface, /const row = contentActiveRowRef\.current;/);
  // The reading line owns the rail while the Agent pane is showing — Live
  // follow advances the selection but must not yank the rail away from the
  // card the reader is on, so `following` is not a guard here any more.
  assert.match(surface, /\}, \[contentActiveEventId, railLocateRequest, viewMode\]\);/);
  assert.doesNotMatch(surface, /if \(!open \|\| following \|\| !contentActiveEventId\)/);
  // …and the selection-driven reveal steps aside in the Agent view, so the
  // two effects cannot fight over the same row.
  assert.match(surface, /if \(viewMode === "agent"\) \{\s*\n\s*return;/);
  // Yielding to the animated locate for one pass keeps the two reveals from
  // racing over the same row.
  assert.match(
    surface,
    /if \(railLocateRequest !== lastFollowLocateRef\.current\) \{\s*\n\s*lastFollowLocateRef\.current = railLocateRequest;\s*\n\s*return;/,
  );
});

/** Selected Agent cards breathe — a slow glow pulse, disabled under reduced
 * motion. */
test("a selected Agent step carries a breathing highlight", () => {
  assert.match(stylesForOverlay, /agent-step-selected-breathe/);
  assert.match(stylesForOverlay, /animation: agent-step-selected-breathe 2\.6s ease-in-out infinite/);
  assert.match(stylesForOverlay, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?animation: none/);
});

/** The Mac frame's border and title bar stay pinned; only the inner region
 * scrolls, so its scrollbar hugs the frame's own edge. */
test("the Mac frame keeps its border fixed and scrolls only its inner region", () => {
  assert.match(surface, /preview-mac-frame__scroll/);
  assert.match(stylesForOverlay, /\.preview-mac-frame \{\s*\n\s*display: flex;/);
  assert.match(stylesForOverlay, /\.preview-mac-frame__scroll \{[\s\S]*?overflow: auto;/);
});

/**
 * The replay footer's transport bar carries a "expand the global dialog"
 * affordance that only appears when a message is selected: it opens the wide
 * payload layer for the selected message, mirroring the inspector header's
 * own expand button. The open state is hoisted to App so both triggers share
 * it.
 */
test("the replay footer hosts the Agent button and its TODOS + Sub Agent tray", () => {
  // No dialog state to hoist: the footer's Agent button toggles a tray that
  // rises above the function strip, and its two pills open their own upward
  // popovers in place — the same panels as AGENT RECORD's status bar, no
  // view jump.
  assert.doesNotMatch(app, /overlayOpen/);
  assert.doesNotMatch(app, /setOverlayOpen/);
  // The footer is fed the current todo list and the main-agent flow summary.
  assert.match(app, /todos=\{latestTodoList\(activeEvents\)\}/);
  assert.match(app, /agentFlowSummary=\{activeFlowSummary\}/);
  assert.match(app, /onOpenAgentSession=\{openAgentSession\}/);
  // The Agent button toggles the tray; the tray pills open shared panels.
  assert.match(app, /timeline-footer__agent-tray/);
  assert.match(app, /timeline-footer__fn-btn[\s\S]{0,200}is-agent/);
  assert.match(app, /timeline-footer__agent-popover/);
  assert.match(app, /<TodoPopoverBody items=\{todos\} \/>/);
  assert.match(app, /<AgentFlowPopoverBody[\s\S]{0,400}summary=\{agentFlowSummary\}/);
  assert.match(app, /activeAgentSummary=\{activeAgentSummary\}/);
  assert.match(app, /subagentGraph=\{subagentMessageGraph\}/);
  // The old view-jump plumbing is gone from both the shell and the surface.
  assert.doesNotMatch(app, /onOpenAgentPanel/);
  assert.doesNotMatch(app, /expandRequest=\{agentPanelRequest\}/);
  assert.doesNotMatch(surface, /expandRequest/);
  // The inspector's expand glyph still opens the payload view, not a modal.
  assert.match(app, /onOpenPayloadView=\{\(\) => setActiveView\("payload"\)\}/);
});

/**
 * The footer's Agent button is the only owner of the tray: it raises and
 * lowers the pills, and lowering it drops the open panel with them. Inside
 * the tray, picking a panel or opening a row only swaps / dismisses the
 * panel — it must never clear the Agent button's highlight, so the reader
 * keeps the same tray across a todo / sub-agent / session interaction.
 */
test("the Agent button alone owns the footer's tray visibility", () => {
  const footer = app.slice(
    app.indexOf("const ReplayFooter"),
    app.indexOf("<ReplayFooter"),
  );
  // The tray is raised / lowered in exactly one place: the Agent button's
  // own click handler. Nothing else writes `setAgentTrayOpen(false)`.
  assert.equal(
    footer.match(/setAgentTrayOpen\(false\)/g)?.length ?? 0,
    1,
  );
  const agentButton = footer.slice(footer.indexOf('aria-label="Agent"'));
  assert.match(agentButton, /setAgentTrayOpen\(false\)/);
  assert.match(agentButton, /setTrayPanel\(null\)/);
  // The button is permanent chrome: it renders with or without agent data,
  // is click-locked while empty, and only breathes when there is data.
  assert.match(agentButton, /disabled=\{!hasAgentData\}/);
  assert.match(agentButton, /!agentTrayOpen && hasAgentData \? \(/);
  // The click-away / Escape handler dismisses the PANEL only — the tray and
  // the Agent button's highlight survive it.
  const dismiss = footer.slice(
    footer.indexOf("const closeTrayPanel"),
    footer.indexOf("return (", footer.indexOf("const closeTrayPanel")),
  );
  assert.match(dismiss, /closeTrayPanel\(\)/);
  assert.doesNotMatch(dismiss, /setAgentTrayOpen/);
  // The Sub Agents panel's own "close" (picking a row / MAIN) dismisses the
  // panel through the same path, so it cannot collapse the tray either.
  assert.match(app, /onClose=\{closeTrayPanel\}/);
});

/**
 * The footer's Agent button reads as one of the playback controls: a hairline
 * frame at rest and a flat teal frame when open. The old glow (a box-shadow
 * halo around the icon) and the ghost (borderless) chrome are gone.
 */
test("the footer's Agent button has a frame and no glow", () => {
  const agentBtn = stylesForOverlay.slice(
    stylesForOverlay.indexOf(".timeline-footer__fn-btn.is-agent {"),
  );
  assert.match(agentBtn, /border: 1px solid var\(--line-bright\)/);
  assert.match(agentBtn, /background: var\(--panel-raised\)/);
  const agentOpen = stylesForOverlay.slice(
    stylesForOverlay.indexOf(".timeline-footer__fn-btn.is-agent.is-open {"),
  );
  assert.match(agentOpen, /box-shadow: none/);
  // The two pills in the raised tray read as ONE block: the group carries the
  // frame, the pills inside stay borderless.
  const group = stylesForOverlay.slice(
    stylesForOverlay.indexOf(".timeline-footer__fn-group {"),
  );
  assert.match(group, /border: 1px solid var\(--line-bright\)/);
  const trayPills = stylesForOverlay.slice(
    stylesForOverlay.indexOf(".timeline-footer__agent-tray .timeline-footer__fn-btn {"),
  );
  assert.match(trayPills, /border-color: transparent/);
  assert.match(trayPills, /box-shadow: none/);
});

const itemBlocks = readFileSync(
  new URL("../src/components/payload-item-blocks.tsx", import.meta.url),
  "utf8",
);
const capturedImage = readFileSync(
  new URL("../src/lib/captured-image.ts", import.meta.url),
  "utf8",
);

/** Key/value payloads read as framed records, not unstyled label dumps; the
 *  call fields and the related-fields disclosure share the same care. */
test("key-value blocks have a framed, hoverable surface", () => {
  const fieldsCss = stylesForOverlay.slice(
    stylesForOverlay.indexOf(".payload-item__fields {"),
    stylesForOverlay.indexOf(".agent-transcript__progress {"),
  );
  assert.match(fieldsCss, /\.payload-item__fields \{[\s\S]*?border: 1px solid color-mix\(in srgb, var\(--violet\)/);
  assert.match(fieldsCss, /\.payload-item__field \{[\s\S]*?border-radius: 4px[\s\S]*?transition: background/);
  assert.match(fieldsCss, /\.payload-item__field:hover/);
  assert.match(fieldsCss, /\.payload-item__field dd \{[\s\S]*?border-left: 1px solid/);
  assert.match(stylesForOverlay, /\.agent-step__call-fields \{[\s\S]*?border: 1px solid/);
  assert.match(stylesForOverlay, /\.agent-step__call-field:hover/);
  assert.match(stylesForOverlay, /\.agent-step__related summary \{[\s\S]*?border-radius: 999px/);
  assert.match(stylesForOverlay, /\.agent-step__related\[open\] summary::before/);
  // A bounded key gutter keeps the value column usable, and both the clock
  // tooltip and the pane headers share the content inset.
  assert.match(stylesForOverlay, /\.payload-surface__field \{[\s\S]*?minmax\(96px, 168px\) minmax\(0, 1fr\)/);
  assert.match(stylesForOverlay, /\.agent-transcript__stat-card \{[\s\S]*?padding: 9px 14px/);
  assert.match(stylesForOverlay, /\.payload-surface__pane-head \{[\s\S]*?padding: 14px 18px 12px/);
  assert.match(stylesForOverlay, /\.payload-surface__pane--related \.payload-surface__body \{[\s\S]*?padding: 8px 18px 22px/);
  // Table headers are labels: keep them on one line and scroll a wide table
  // locally instead of wrapping every column name across rows.
  assert.match(stylesForOverlay, /\.markdown-preview th \{[\s\S]*?white-space: nowrap/);
  assert.match(stylesForOverlay, /\.markdown-preview table \{[\s\S]*?overflow-x: auto/);
});

/** A one-item array is one message: its content is rendered directly, never
 * tabulated. Multi-item arrays keep per-record blocks for context. */
test("a single array item renders its content, not a key/value grid", () => {
  const bareBranch = itemBlocks.slice(
    itemBlocks.indexOf("if (bare) {"),
    itemBlocks.indexOf("if (item !== null"),
  );
  assert.match(bareBranch, /splitPayloadPreview\(item\)/);
  assert.match(bareBranch, /contentToMarkdown\(split\.content/);
  assert.match(bareBranch, /payloadToMarkdown\(item\)/);
  assert.doesNotMatch(bareBranch, /payload-item__fields|<dl>/);
  assert.match(itemBlocks, /<PayloadItemContent apiBase=\{apiBase\} bare item=\{items\[0\]\} \/>/);
  // Results are shown in full: no per-block fold control. Code still takes the
  // shared fence decision in `contentToMarkdown`, and images are typed by the
  // shared classifier before any text rendering.
  assert.doesNotMatch(itemBlocks, /FoldableMarkdown|FOLD_TEXT_CHARS/);
  assert.match(itemBlocks, /classifyCapturedResource\(item, apiBase\)/);
  assert.match(itemBlocks, /contentToMarkdown\(split\.content, findPayloadFilePath\(item\)\)/);
  // A tool result nests its array under `toolResponse.content`; the Agent
  // view must find that array through the same list-shape definition.
  assert.match(agentTranscript, /return findFirstListPayload\(candidate\);/);
  assert.doesNotMatch(agentTranscript, /const firstArray = Object\.values\(/);
});

/** One resource classifier types file paths, image paths and data URLs on
 * every preview surface; a non-image file is a chip, never a broken <img>. */
test("file and image values share one typed resource classifier", () => {
  assert.match(capturedImage, /export function classifyCapturedResource\(/);
  assert.match(capturedImage, /kind: "file"/);
  assert.match(capturedImage, /CAPTURED_IMAGE_MIME_TYPES/);
  assert.match(itemBlocks, /classifyCapturedResource\(item, apiBase\)/);
  assert.match(itemBlocks, /payload-to-markdown|payloadToMarkdown/);
  assert.match(itemBlocks, /className="payload-item__file"/);
  assert.match(
    agentTranscript,
    /classifyCapturedResource\(field\.value, apiBase\)/,
  );
  assert.doesNotMatch(agentTranscript, /IMAGE_SOURCE_EXT|imageFieldKind/);
  assert.match(embeddedImage, /CAPTURED_IMAGE_MIME_TYPES/);
});

/** The pan buttons stay at the two outer edges, the track owns the middle,
 * the strip appears only when a chain overflows, and the tick layer eases to
 * its denser width. */
test("the progress strip keeps edge buttons, hides when idle, and grows smoothly", () => {
  const progressCss = stylesForOverlay.slice(
    stylesForOverlay.indexOf(".agent-transcript__progress {"),
    stylesForOverlay.indexOf(".agent-transcript__progress-tick {"),
  );
  assert.match(progressCss, /margin-top: -3px/);
  assert.match(
    progressCss,
    /grid-template-columns: 18px minmax\(0, 1fr\) 18px/,
  );
  assert.doesNotMatch(progressCss, /--progress-edge|33\.333%/);
  assert.match(progressCss, /transition: opacity 200ms ease/);
  assert.match(
    progressCss,
    /\.agent-transcript__progress\.is-hidden \{[\s\S]*?height: 0[\s\S]*?opacity: 0/,
  );
  assert.match(progressCss, /\.agent-transcript__progress-ticks \{[\s\S]*?width 320ms/);
  assert.match(progressCss, /\.agent-transcript__progress-fill \{[\s\S]*?width 320ms/);
  // Stepping between messages slides the dots on the shared time axis.
  assert.match(stylesForOverlay, /\.agent-transcript__progress-tick \{[\s\S]*?transition: left 320ms/);
  // The bed lives on the track, so the reading starts between the buttons.
  assert.match(stylesForOverlay, /\.agent-transcript__progress-track::before \{[\s\S]*?inset: 4px 0 auto/);
  assert.doesNotMatch(stylesForOverlay, /\.agent-transcript__progress::before/);
  assert.match(progressCss, /\.agent-transcript__progress-edge \{[\s\S]*?background: var\(--panel-raised\)/);
  assert.doesNotMatch(progressCss, /background: none/);
  assert.doesNotMatch(progressCss, /opacity: 0\.6/);
  assert.match(agentTranscript, /className=\{cn\(\s*"agent-transcript__progress-edge"/);
  assert.match(agentTranscript, /<div className="agent-transcript__progress-track" ref=\{trackRef\}>/);
  assert.match(agentTranscript, /const trackWidth = trackRef\.current\?\.clientWidth \?\? 0/);
  assert.match(agentTranscript, /!visible && "is-hidden"/);
  // Dots stay whole at both ends, sit above the fill, and brighten once the
  // reader has passed them; the pan buttons light up for the whole slide.
  assert.match(scrollLib, /PROGRESS_TICK_INSET = 7/);
  // Dots sit on a *time* axis: each gap to the next is a minimum floor plus a
  // capped, time-scaled extra, laid out by `progressTickLayout` from the turns'
  // own timestamps. The position fraction is `frac`, not the scroll `ratio`.
  assert.match(scrollLib, /export const PROGRESS_TICK_MIN_GAP_PX = 11/);
  assert.match(scrollLib, /export function progressTickLayout/);
  assert.match(agentTranscript, /progressTickLayout\(/);
  assert.match(
    agentTranscript,
    /PROGRESS_TICK_INSET \+ tick\.frac \* \(layerWidth - 2 \* PROGRESS_TICK_INSET\)/,
  );
  assert.match(agentTranscript, /tick\.turn < activeTurn && "is-passed"/);
  assert.match(agentTranscript, /PROGRESS_PAN_FEEDBACK_MS = 560/);
  assert.match(agentTranscript, /panning && "is-panning"/);
  // A transform on the ticks layer creates a stacking context: the layer, not
  // just the dots, must be lifted over the later-painted fill.
  assert.match(stylesForOverlay, /\.agent-transcript__progress-ticks \{[\s\S]*?z-index: 1/);
  assert.match(stylesForOverlay, /\.agent-transcript__progress-tick \{[\s\S]*?z-index: 1/);
  assert.match(stylesForOverlay, /\.agent-transcript__progress-tick\.is-passed::after/);
  assert.match(stylesForOverlay, /\.agent-transcript__progress\.is-panning [\s\S]{0,180}box-shadow/);
  assert.match(stylesForOverlay, /\.agent-transcript__progress-edge:not\(\.is-idle\)/);
  // Scrolling only reads scrollTop and writes the fill; the O(steps) geometry
  // pass runs on step / resize changes, with its own rAF budget.
  assert.match(agentTranscript, /const updateReading = useCallback/);
  assert.match(agentTranscript, /const measureTicks = useCallback/);
  assert.match(agentTranscript, /frameRef\.current = null;\s*\n\s*updateReadingRef\.current\(\);/);
  assert.match(agentTranscript, /\}, \[scrollRef\]\);/);
  assert.match(agentTranscript, /new ResizeObserver\(onResize\)/);
  assert.match(agentTranscript, /ticksRef\.current = next/);
  assert.match(agentTranscript, /for \(const tick of ticksNow\)/);
  // A single controlled tip lives on the strip, outside the track's overflow
  // window, so a hovered dot actually shows its turn / steps / LOG row.
  assert.match(agentTranscript, /const showTickTip = useCallback/);
  assert.match(agentTranscript, /\{hoveredTick \? \(\s*\n\s*<div/);
  assert.match(agentTranscript, /onPointerEnter=\{\(event\) => showTickTip\(tick, event\.currentTarget\)\}/);
  assert.match(agentTranscript, /第 \{hoveredTick\.tick\.turn\} 轮/);
  assert.doesNotMatch(agentTranscript, /<span className="agent-transcript__progress-tip"/);
  assert.match(stylesForOverlay, /\.agent-transcript__progress-tip \{[\s\S]*?width: 148px[\s\S]*?pointer-events: none/);
  // The tip opens below the strip: above it sit the header's stat chips and
  // the canvas toolbar, whose opaque rows clipped the tip's title line.
  assert.match(stylesForOverlay, /\.agent-transcript__progress-tip \{[\s\S]*?top: calc\(100% \+ 6px\)/);
  assert.doesNotMatch(stylesForOverlay, /\.agent-transcript__progress-tip \{[^}]*bottom: calc\(100%/);
  // A one-line field value must not inherit the markdown paragraph's bottom
  // margin as a blank band under a scalar like `Bash`.
  assert.match(stylesForOverlay, /\.payload-item__field dd \.markdown-preview > :last-child \{[\s\S]*?margin-bottom: 0/);
  // The bed casts a soft shadow downward so the strip reads above the list;
  // the hidden strip has no height and no visible shadow of its own.
  assert.match(progressCss, /box-shadow:[\s\S]*?0 2px 5px -3px rgb\(0 0 0 \/ 55%\)[\s\S]*?0 8px 16px -8px rgb\(0 0 0 \/ 45%\)/);
  // Turn state reads by colour: green for completed, blue for executing.
  assert.match(stylesForOverlay, /\.agent-transcript__progress-tick\.is-passed::after \{[\s\S]*?background: var\(--green\)/);
  assert.match(stylesForOverlay, /\.agent-transcript__progress-tick\.is-active::after \{[\s\S]*?background: var\(--blue-deep\)/);
  assert.match(stylesForOverlay, /@keyframes agent-progress-breathe \{[\s\S]*?var\(--blue-deep\)/);
  // An actionable edge chip points at its own direction; an idle one is still.
  assert.match(progressCss, /\.agent-transcript__progress-edge:not\(\.is-idle\) svg \{[\s\S]*?agent-progress-edge-hint-left/);
  assert.match(progressCss, /\.agent-transcript__progress-edge:last-of-type:not\(\.is-idle\) svg \{[\s\S]*?agent-progress-edge-hint-right/);
  assert.match(progressCss, /@keyframes agent-progress-edge-hint-left \{[\s\S]*?translateX\(-2px\)/);
  assert.match(progressCss, /@keyframes agent-progress-edge-hint-right \{[\s\S]*?translateX\(2px\)/);
  assert.match(progressCss, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.agent-transcript__progress-edge:not\(\.is-idle\) svg \{[\s\S]*?animation: none/);
  // Reachability is per direction: the chip whose edge the window has reached
  // is a disabled idle chip — not an unmounted one, so the strip keeps its
  // grid while "cannot pan this way" reads at a glance. A press that would
  // not slide the bar is skipped before the handover and the highlight, and
  // the hover cue stays with the actionable chips.
  assert.match(agentTranscript, /const canShiftLeft = canShift && pan > 1/);
  assert.match(agentTranscript, /const canShiftRight = canShift && maxOverflow - pan > 1/);
  assert.match(agentTranscript, /disabled=\{!canShiftLeft\}/);
  assert.match(agentTranscript, /disabled=\{!canShiftRight\}/);
  assert.match(agentTranscript, /if \(next === panRef\.current\) \{\s*\n\s*return;/);
  assert.match(progressCss, /\.agent-transcript__progress-edge:not\(\.is-idle\):hover/);
});

/** A live message keeps producing turns past the pan window. The newest tick
 *  is brought into view through the same `pan` the edge buttons write; a
 *  finished run keeps the reader's last window instead. */
test("the progress strip pans to the newest turn only while the reader follows", () => {
  assert.match(agentTranscript, /function ChainProgress\(\{[\s\S]*?armed,[\s\S]*?onManualNavigate,/);
  assert.match(agentTranscript, /<ChainProgress\s+armed=\{progressArmed\}/);
  assert.match(agentTranscript, /onManualNavigate=\{disarmProgress\}/);
  assert.match(agentTranscript, /const followLatestTick = useCallback/);
  assert.match(agentTranscript, /if \(!live \|\| !armed \|\| !canShift\) \{/);
  assert.match(agentTranscript, /const newest = ticks\.at\(-1\)/);
  assert.match(scrollLib, /center - trackWidth \+ PROGRESS_TICK_INSET/);
  assert.match(agentTranscript, /progressPanToNewestTick\(/);
  assert.match(agentTranscript, /panRef\.current = next;\s*\n\s*setPan\(next\);/);
  assert.match(
    agentTranscript,
    /useEffect\(\(\) => \{\s*\n\s*followLatestTick\(\);\s*\n\s*\}, \[followLatestTick\]\)/,
  );
});

/** A hand-moved progress window belongs to the reader: only a real scroll back
 *  to the newest message hands it back to automatic following. */
test("the progress strip yields to manual panning until the reader returns to the newest message", () => {
  assert.match(scrollLib, /export function shouldDisarmProgressFollow/);
  assert.match(scrollLib, /return armed && !atBottom && fromScrollEvent/);
  assert.match(scrollLib, /export function shouldRearmProgressFollow/);
  assert.match(scrollLib, /return !armed && atBottom && returnedToBottom/);
  // The handover happens only when the window actually slides: a press at an
  // already-reached edge computes a no-op target and returns before it.
  assert.match(
    agentTranscript,
    /const next = Math\.min\(max, Math\.max\(0, panRef\.current \+ direction/ ,
  );
  assert.match(
    agentTranscript,
    /if \(next === panRef\.current\) \{\s*\n\s*return;\s*\n\s*\}\s*\n\s*onManualNavigate\(\);/,
  );
  assert.match(agentTranscript, /onManualNavigate\(\);\s*\n\s*const element = stepRefs\.get\(tick\.firstStepId\)/);
  assert.match(agentTranscript, /const disarmProgress = useCallback/);
  assert.match(agentTranscript, /progressArmedRef\.current = false/);
  assert.match(agentTranscript, /const armProgress = useCallback/);
  assert.match(
    agentTranscript,
    /shouldDisarmProgressFollow\(\s*\n\s*progressArmedRef\.current,\s*\n\s*absoluteBottom,\s*\n\s*recordFollow,/,
  );
  assert.match(
    agentTranscript,
    /shouldRearmProgressFollow\(\s*\n\s*progressArmedRef\.current,\s*\n\s*absoluteBottom,\s*\n\s*recordFollow && !tailReturnRef\.current,/,
  );
  // Re-arming the follow is a reader choice: the locate effect re-runs on
  // every streamed batch while the reader is pinned to the tail, so a silent
  // live advance must never re-arm — it would yank the tick window back to
  // the newest tick the moment the reader panned it left by hand. Only an
  // explicit jump to the newest message hands the window back.
  assert.match(
    agentTranscript,
    /if \(explicit && isLastStep\) \{\s*\n\s*armProgress\(\);\s*\n\s*\}\s*\n\s*explicitLocateTargetRef\.current = null/,
  );
  // The pan window belongs to one chain: switching message / agent resets it,
  // and a stale offset can never exceed the current layer's overflow (a shorter
  // chain would otherwise slide every dot off the left edge).
  assert.match(agentTranscript, /const chainId = steps\[0\]\?\.id \?\? ""/);
  assert.match(agentTranscript, /chainIdRef\.current = chainId;\s*\n\s*panRef\.current = 0;\s*\n\s*setPan\(0\)/);
  assert.match(agentTranscript, /const maxPan = natural > trackWidth \? natural - trackWidth : 0/);
  assert.match(agentTranscript, /if \(panRef\.current > maxPan\) \{\s*\n\s*panRef\.current = maxPan;\s*\n\s*setPan\(maxPan\);/);
  // A chain can settle taller than the frame `measureTicks` first saw. The
  // scroll box has a fixed height, so watch the step cards themselves: their
  // resize re-measures and restores a strip hidden by a transient zero-overflow.
  assert.match(agentTranscript, /const elements = steps\s*\n\s*\.map\(\(step\) => stepRefs\.get\(step\.id\)\)/);
  assert.match(agentTranscript, /elements\.forEach\(\(element\) => observer\.observe\(element\)\)/);
  assert.match(agentTranscript, /new ResizeObserver\(\(\) => \{\s*\n\s*if \(frame !== null\)/);
});

/** Only agent-to-agent communication inside the main timeline carries the
 *  communicating child mark; ordinary main steps (and a child session's own
 *  steps) carry no per-step role badge. */
test("the agent view marks subagent steps from one shared attribution", () => {
  assert.match(traceModel, /export function getSubagentAttribution/);
  assert.match(traceModel, /subagentAgent\?\: unknown/);
  assert.match(agentTranscript, /showsChildMessage && step\.subagent \? \(/);
  assert.match(agentTranscript, /showCrossAgentMarks/);
  assert.match(agentTranscript, /Agent to Agent/);
  assert.doesNotMatch(agentTranscript, /agent-step__main/);
  assert.match(agentTranscript, /className="agent-step__subagent"/);
  assert.match(agentTranscript, /SUB AGENT/);
  assert.match(
    stylesForOverlay,
    /\.agent-step__subagent \{[\s\S]*?border-radius: 999px/,
  );
});

/**
 * Reaching the tail of one message is a scroll gesture inside that message:
 * it may re-arm selection for the same still-executing message, but must never
 * switch to another message (or session). Scroll pinning itself stays a live
 * DOM read, never a cached flag.
 */
test("a return to the tail never leaves the displayed message", () => {
  assert.match(agentTranscript, /onReturnToBottom\?: \(\) => void/);
  assert.match(
    agentTranscript,
    /if \(absoluteBottom && !tailReturnRef\.current\)/,
  );
  assert.match(agentTranscript, /onReturnToBottomRef\.current\?\.\(\)/);
  assert.match(agentTranscript, /tailReturnRef\.current = absoluteBottom/);
  assert.match(surface, /onReturnToBottom\?: \(\) => void/);
  assert.match(surface, /onReturnToBottom=\{onReturnToBottom\}/);
  assert.match(app, /onReturnToBottom=\{handlePayloadReturnToBottom\}/);
  assert.match(
    app,
    /const handlePayloadReturnToBottom = useCallback\(\(\) => \{[\s\S]*?activePromptRun\.key !== activePromptRunKey[\s\S]*?isLiveRunStatus\(activeDisplayState\?\.status\)/,
  );
  const handler = app.match(
    /const handlePayloadReturnToBottom = useCallback\(\(\) => \{([\s\S]*?)\n  \}, \[/,
  )?.[1] ?? "";
  assert.doesNotMatch(handler, /handlePayloadFollowingChange/);
  assert.doesNotMatch(handler, /setActivePromptRunKey/);
  assert.doesNotMatch(handler, /selectSession/);
});

/**
 * An explicit pick animates to a target. Until that scroll lands, follow must
 * stay off — otherwise a streamed batch during the tween jumps back to the
 * tail and the pick is lost.
 */
test("an explicit locate holds follow until its animated target is reached", () => {
  assert.match(agentTranscript, /explicitLocateTargetRef\.current = target/);
  assert.match(
    agentTranscript,
    /explicitLocateTargetRef\.current === null &&\s*\n\s*gestureQuiet\(\) &&\s*\n\s*followAfterAppend\(/,
  );
  assert.match(
    agentTranscript,
    /if \(pendingTarget !== null\) \{[\s\S]*?following = false;/,
  );
  assert.match(
    agentTranscript,
    /const record = !suppressNextScrollRecordRef\.current/,
  );
  assert.match(agentTranscript, /const steps = stepsRef\.current/);
});

/**
 * A multi-item array's record fields used to render as `String(value)` — a
 * shell command or nested JSON became a flat monospaced dump with no fence and
 * no fold. Every field now goes through the same content decision as a bare
 * item, so code keeps its fence and long text keeps its toggle.
 */
test("array record fields render through the shared content decision", () => {
  assert.doesNotMatch(itemBlocks, /<dd>\{String\(value\)\}<\/dd>/);
  assert.match(itemBlocks, /contentToMarkdown\(raw, findPayloadFilePath\(item\)\)/);
  assert.match(itemBlocks, /<dd>\s*<MarkdownView source=\{source\} \/>\s*<\/dd>/);
});

/**
 * A streamed batch cannot yank a reader who is actively scrolling: the gate
 * uses a gesture timestamp, not another geometry threshold that would break
 * the "tall last reply still visible" follow rule.
 */
test("a scroll gesture blocks automatic follow for one quiet window", () => {
  assert.match(agentTranscript, /lastGestureAtRef/);
  assert.match(
    agentTranscript,
    /onTouchStart=\{\(\) => \{ lastGestureAtRef\.current = performance\.now\(\); \}\}/,
  );
  assert.match(agentTranscript, /const gestureQuiet = useCallback\(/);
  assert.match(scrollLib, /AGENT_SCROLL_GESTURE_QUIET_MS = 160/);
  assert.match(scrollLib, /export function isGestureQuiet\(/);
});

/** The inspector's Output tab reuses the wide layer's one content pipeline. */
test("Output tab offers the shared Preview and the raw Code view", () => {
  // The inspector's Output tab reuses the payload view's pipeline: the preview
  // resolver is defined once in the shared surface, imported by the app.
  assert.match(app, /preparePreview\(capturedOutput, "default"\)/);
  assert.match(app, /import \{\s*\n\s*PayloadSurface,\s*\n\s*preparePreview,\s*\n\s*type AgentSplitPaneModel,\s*\n\s*\} from "\.\/components\/payload-surface"/);
  assert.match(app, /tab === "output" \? \(/);
  assert.match(app, /<MarkdownView source=\{outputPreview\.source\} \/>/);
  assert.match(app, /<JsonViewer value=\{payloadByTab\.output\} \/>/);
  assert.match(surface, /export function preparePreview\(/);
  assert.match(surface, /source,\s*\n\s*contentHtml: rendered\.html/);
});

/** Every captured image surface shares one zoom layer; the Markdown images
 *  produced by the sanitizer are reached by click delegation, not a parser. */
test("captured images zoom through one shared layer with a flat scrim", () => {
  const imageZoom = readFileSync(
    new URL("../src/components/image-zoom.tsx", import.meta.url),
    "utf8",
  );
  const markdownView = readFileSync(
    new URL("../src/components/markdown-view.tsx", import.meta.url),
    "utf8",
  );
  assert.match(imageZoom, /export function ImageZoomDialog/);
  assert.match(imageZoom, /DialogPrimitive\.Overlay[\s\S]*?onPointerDown=\{\(\) => onOpenChange\(false\)\}/);
  assert.match(imageZoom, /event\.target === event\.currentTarget/);
  assert.match(imageZoom, /export function useMarkdownImageZoom/);
  assert.match(imageZoom, /closest\("img"\)/);
  assert.match(markdownView, /onClick=\{zoom\.onClick\}/);
  assert.match(markdownView, /\{zoom\.dialog\}/);
  assert.match(agentTranscript, /<ZoomableImage/);
  assert.match(stylesForOverlay, /\.image-zoom__overlay \{[\s\S]*?background: rgb\(0 0 0 \/ 82%\)/);
  assert.match(stylesForOverlay, /\.image-zoom__image \{[\s\S]*?object-fit: contain/);
});

/** Captured text is validated before the Markdown decision, so a coloured
 *  tool result or an undecodable blob still lands on a styled surface. */
test("captured text is normalized before the single Markdown decision", () => {
  const previewLib = readFileSync(
    new URL("../src/lib/payload-preview.ts", import.meta.url),
    "utf8",
  );
  assert.match(previewLib, /export function normalizeCapturedText/);
  assert.match(previewLib, /const ANSI_ESCAPE/);
  assert.match(previewLib, /export function looksLikeBinaryText/);
  assert.match(
    previewLib,
    /const cleaned = normalizeCapturedText\(content\)\.trim\(\)/,
  );
  assert.match(previewLib, /return fenceCode\(text, null\)/);
  // A Read dump names its language in the header text when no field carries a
  // path; both `N→` and `N:` prefixes reach the same renderer.
  const numberedCode = readFileSync(
    new URL("../src/lib/numbered-code.ts", import.meta.url),
    "utf8",
  );
  assert.match(numberedCode, /const NUMBERED_LINE = .*→\|:/);
  assert.match(numberedCode, /export function filePathFromNumberedDump/);
  assert.match(previewLib, /filePathFromNumberedDump\(text\)/);
  assert.match(previewLib, /languageFromFilePath\(filePath \?\? dumpPath\)/);
});

/**
 * AGENT RECORD is one canvas view. The dialog is gone: the third item in
 * the canvas switch selects it, the same projection feeds it, and the view
 * state is still held once at the app root and persisted under
 * `ASTROX_PAYLOAD_VIEW`.
 */
test("AGENT RECORD is a canvas view with one app-level view state", () => {
  // The third switch item, next to the topology and the trajectory.
  assert.match(app, /label="Agent 记录视图"/);
  assert.match(app, /onClick=\{\(\) => setActiveView\("payload"\)\}/);
  assert.match(app, /activeView === "payload" &&/);
  // One surface, no dialog shell and no second mount.
  assert.doesNotMatch(surface, /<Dialog/);
  assert.doesNotMatch(surface, /"docked" \| "dialog"/);
  assert.doesNotMatch(surface, /onExpand/);
  assert.doesNotMatch(surface, /useState<PayloadViewMode>/);
  // The projection and the view state are the app's.
  assert.match(app, /buildPayloadDocument\(/);
  assert.match(app, /buildPayloadAtoms\(/);
  assert.match(app, /const \[payloadViewMode, setPayloadViewMode\] = useState/);
  assert.match(app, /storageKeys\.payloadViewMode/);
});

/**
 * The global search used to force the topology open; with three views it must
 * land on whichever one the reader is already reading, and the record reveals
 * the picked event through its own token.
 */
test("the global search lands in whichever view the reader is on", () => {
  const handler = app.slice(
    app.indexOf("const selectHistorySearchResult"),
    app.indexOf("const importTrace"),
  );
  assert.doesNotMatch(handler, /setActiveView\("topology"\)/);
  assert.match(handler, /setLocateRequest\(\(current\) => current \+ 1\)/);
  assert.match(handler, /setTrajectoryLocateRequest\(\(current\) => current \+ 1\)/);
  assert.match(handler, /setPayloadLocateRequest\(\(current\) => current \+ 1\)/);
  assert.match(payloadViewBinding, /locateRequest=\{payloadLocateRequest\}/);
  // One bump reveals the rail row, the reading line and the Agent step; the
  // mount value never animates, so arriving in the view is still.
  assert.match(surface, /mountedLocateRef/);
  assert.match(surface, /setAgentLocateRequest\(\(value\) => value \+ 1\)/);
});

/**
 * The payload view must not fabricate content: a run that is not open reads as
 * one sentence on the canvas, and a not-yet-loaded first snapshot says it is
 * loading rather than showing an empty rail beside an empty reading.
 */
test("the payload view stays truthful in its loading and empty states", () => {
  assert.match(surface, /正在载入捕获事件…/);
  assert.match(surface, /选择一条运行查看 Agent 记录/);
  // The empty state keys off the chain, not the payload: a run whose newest
  // payload is blank still renders its rail and reading.
  assert.match(surface, /if \(!atoms\.length\) \{/);
  assert.match(surface, /payload-surface__empty/);
  // The empty canvas carries one large record glyph as its focal point.
  assert.match(surface, /payload-surface__empty-icon/);
  assert.match(surface, /<BotMessageSquare \/>/);
  assert.match(
    stylesForOverlay,
    /\.payload-surface__empty-icon \{[\s\S]*?width: 72px;[\s\S]*?height: 72px/,
  );
  // While the first snapshot is in flight only the staggered skeleton of the
  // step chain shows — the same phased pulse the topology and RUN HISTORY
  // loaders use, with no badge or caption — and it disappears once the chain
  // arrives, when the settled empty state (glyph + caption) returns.
  assert.match(surface, /aria-busy=\{loading \|\| undefined\}/);
  assert.match(surface, /\[0, 1, 2\]\.map\(\(index\) =>/);
  assert.match(surface, /className="payload-surface__empty-skeleton-row"/);
  assert.match(surface, /\{ "--skeleton-index": index \} as CSSProperties/);
  assert.match(
    stylesForOverlay,
    /\.payload-surface__empty-skeleton-row \{[\s\S]*?animation: flow-skeleton-phase 2\.4s ease-in-out infinite;[\s\S]*?animation-delay: calc\(var\(--skeleton-index, 0\) \* 180ms\)/,
  );
  assert.match(
    stylesForOverlay,
    /@media \(prefers-reduced-motion: reduce\) \{\s*\n\s*\.payload-surface__empty-skeleton-row \{[\s\S]*?animation: none/,
  );
  // A first snapshot in flight shows the loading copy, never "0 runs".
  assert.match(payloadViewBinding, /loading=\{!eventsLoaded && !isDemo\}/);
});

test("the toolbar view-switch glyphs are legible and centre-aligned", () => {
  // A 14px icon next to the small mono caption; centred so it shares the
  // label's vertical midline instead of riding high on a 16px box.
  assert.match(
    stylesForOverlay,
    /\.prompt-input__mode \[data-slot="toggle-group-item"\] svg \{[\s\S]*?width: 14px;[\s\S]*?height: 14px;[\s\S]*?align-self: center/,
  );
});

test("the inspector Output switch is the shared pill toggle, and a trajectory locate slides + flashes", () => {
  // The Output pane's Preview / Code switch is one segmented control, not two
  // loose buttons: it reuses the canvas switch's pill class and icons.
  assert.match(app, /className="inspector-output__bar"/);
  assert.match(app, /aria-label="Output view"/);
  assert.match(app, /className="prompt-input__mode[^"]*"[\s\S]{0,400}aria-label="Output view"|aria-label="Output view"[\s\S]{0,100}className="prompt-input__mode/);
  // An explicit atom locate centers with a smooth scroll and flashes the row;
  // live jumps keep the instant assignment.
  assert.match(app, /container\.scrollTo\(\{ top, behavior: "smooth" \}\)/);
  assert.match(app, /setLocatingAtomId\(selectedTrajectoryAtomId\)/);
  assert.match(app, /locating && "is-locating"/);
  // The Output bar is a slim strip, so its pill runs a compact size that is
  // scoped to that bar — the prompt / canvas switches keep the base sizing.
  assert.match(app, /prompt-input__mode prompt-input__mode--compact/);
  assert.match(
    stylesForOverlay,
    /\.inspector-output__bar \.prompt-input__mode--compact \[data-slot="toggle-group-item"\] \{[\s\S]*?height: 19px;[\s\S]*?min-width: 58px;[\s\S]*?font-size: var\(--text-caption\);/,
  );
  assert.match(
    stylesForOverlay,
    /\.trajectory-row\.is-locating \{[\s\S]*?animation: trajectory-locate-flash 900ms/,
  );
});

test("the stat card paints above the progress strip and view glyphs are centred", () => {
  // The card opens down onto the strip and must clear its stacking context
  // (z-index 30), or the bar's hairline is drawn across the card.
  assert.match(
    stylesForOverlay,
    /\.agent-transcript__stat-card \{[\s\S]*?z-index: 40/,
  );
  // Symmetric inline padding keeps the icon+label group centred in each
  // toggle instead of pushed left by the base toggle's inline-start inset.
  assert.match(
    stylesForOverlay,
    /\.prompt-input__mode \[data-slot="toggle-group-item"\] \{[\s\S]*?padding-inline: 8px/,
  );
});

test("a tool result shows its stderr in red and its description under the card head", () => {
  const styles = readFileSync(
    new URL("../src/styles.css", import.meta.url),
    "utf8",
  );
  assert.match(agentTranscript, /function shellErrorOf/);
  assert.match(agentTranscript, /function resultDescriptionOf/);
  assert.match(agentTranscript, /ERRORS/);
  // Steps without a call block still get the description band.
  assert.match(agentTranscript, /agent-step__result-description/);
  // A call frame carries the description in its head bar instead.
  assert.match(agentTranscript, /agent-step__call-bar-desc/);
  // The stderr frame reuses the terminal body in a red variant.
  assert.match(
    styles,
    /\.agent-step__terminal--error \{[\s\S]*?var\(--red\)/,
  );
  assert.match(styles, /\.agent-step__terminal-stderr \{[\s\S]*?color: var\(--red\);/);
  assert.match(styles, /\.agent-step__result-description \{/);
  // A non-null tool-result description also fills the `description` row of
  // the related-fields inventory, through the one extractor.
  assert.match(agentTranscript, /function stepRelatedFieldsOf[\s\S]*?resultDescriptionOf\(payload\)/);
  // A PreToolUse call event (GenericBody) reads toolInput.description too, so
  // the call bar shows the host's one-line summary beside COMMAND.
  assert.match(agentTranscript, /function GenericBody[\s\S]*?resultDescriptionOf\(step\.payload\)/);
  assert.match(agentTranscript, /"toolInput", "tool_input"/);
  // Offscreen step cards skip layout/paint so a 20k-event chain scrolls fast.
  assert.match(
    styles,
    /\.agent-step \{[\s\S]*?content-visibility: auto[\s\S]*?contain-intrinsic-size: auto 180px/,
  );
});

test("checklist-shaped payloads show the checklist by default and keep raw related fields", () => {
  const styles = readFileSync(
    new URL("../src/styles.css", import.meta.url),
    "utf8",
  );
  // AGENT RECORD: list-shaped results show the structured field inventory in
  // place of the violet item-block dump, with the 相关字段 disclosure gated.
  assert.doesNotMatch(agentTranscript, /<PayloadItemBlocks/);
  assert.match(agentTranscript, /<StepRelated payload=\{step\.payload\} resetToken=\{step\.id\} inline \/>/);
  assert.match(agentTranscript, /\{arrayItems \? null : \(\s*<StepRelated payload=\{step\.payload\} resetToken=\{step\.id\} \/>/);
  assert.match(agentTranscript, /function StepRelated[\s\S]*?inline\?: boolean/);
  assert.match(agentTranscript, /if \(inline\) \{[\s\S]*?agent-step__related-inline/);
  // A TodoWrite step opens with the checklist and keeps complete raw data in
  // the 相关字段 disclosure below.
  assert.match(agentTranscript, /<div className="agent-step__todo-checklist">\s*<TodoChecklist items=\{todoItems\} \/>/);
  assert.match(agentTranscript, /<summary>相关字段 · \{fields\.length\}<\/summary>/);
  // Preview always keeps both panes; the related pane is named 相关字段.
  assert.doesNotMatch(surface, /useRelatedAsContent/);
  assert.match(surface, /<div className="payload-surface__preview-grid">/);
  assert.match(surface, /<h4 className="payload-surface__pane-title">相关字段<\/h4>/);
  assert.match(styles, /\.agent-step__related-inline \{[\s\S]*?var\(--violet\)/);
  assert.match(styles, /\.agent-step__todo-checklist \{[\s\S]*?var\(--violet\)/);
});

test("AGENT RECORD appends the current todos after execution and restores selection on reload", () => {
  const app = readFileSync(
    new URL("../src/app.tsx", import.meta.url),
    "utf8",
  );
  const doc = readFileSync(
    new URL("../src/lib/payload-document.ts", import.meta.url),
    "utf8",
  );
  assert.match(doc, /todos: latestTodoList\(input\.events\)/);
  assert.match(surface, /todos=\{document\.todos\}/);
  assert.match(agentTranscript, /<AgentTodoPanel[\s\S]{0,160}items=\{todos\}[\s\S]{0,120}executing=\{live\}/);
  assert.match(agentTranscript, /function AgentTodoPanel[\s\S]*?agent-transcript__todos-pill/);
  assert.match(agentTranscript, /export function TodoPopoverBody[\s\S]*?<TodoChecklist items=\{items\} \/>/);
  assert.match(agentTranscript, /function AgentTodoPanel[\s\S]*?<TodoPopoverBody items=\{items\} \/>/);
  assert.match(agentTranscript, /`处理中 \$\{completed\}\/\$\{total\}`/);
  assert.match(agentTranscript, /`已完成 \$\{completed\}\/\$\{total\}`/);
  // A reload follows the newest event when Live was armed, and the exact URL
  // event when a specific event was pinned.
  assert.match(app, /storageKeys\.liveFollow/);
  assert.match(app, /eventId: liveFollow \? null : params\.get\("event"\)/);
  assert.match(app, /selectedAtomId === undefined && !replayMode \? "1" : "0"/);
});

test("LOAD EARLIER is hidden until the first run-history snapshot lands", () => {
  const app = readFileSync(
    new URL("../src/app.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    app,
    /canLoadMore && !liveFiltering && !initialLoading/,
  );
});

test("LOAD EARLIER stays available on an empty window so the range can widen", () => {
  const app = readFileSync(
    new URL("../src/app.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    app,
    /filteredSessions\.length === 0/,
  );
});
