# Atomic Mapping Rules

**Atomic Mapping Rules** (eyebrow `ATOM MAPPING`) makes the two rule chains behind every capture — host event → canonical event → canvas atom — visible, customizable and file-loadable. It is a global page and does not depend on an open session.

## Entry: standalone config page

The console's canvas toolbar **Atomic Mapping Rules** button (grid icon) opens `<console address>/mapping/` in a **new tab** (e.g. `http://127.0.0.1:5678/mapping/`, or `/astro/mapping/` on GitHub Pages). A dedicated page: no trace stream, no canvas; the header carries a usage guide plus the service address / CORS hint, and loading shows a spinner.

It renders the same `MappingRulesView` over the one engine in `shared/mapping-rules.cjs`; there is a single rule document, save and dry-run path. The standalone page does not take the root path `/`; that remains the main console. Older versions tucked the editor into a cramped fourth canvas view — that path is retired; use the button to reach the standalone page.

## Three layers

| Layer | Source | Writable | Default |
| --- | --- | --- | --- |
| L0 builtin | exported by `shared/mapping-rules.cjs` | read-only | always on |
| L1 local | `<ASTRO_HOME>/mapping-rules.json` | single writer (service `POST /api/mapping-rules`) | empty (no file = pure builtin) |
| L2 remote | `mapping.remote` URL, fetched server-side | read-only, never written back | off (unconfigured / allowlist miss / fetch failure) |

Every effective rule carries a layer badge (builtin / local file / remote URL); the source panel shows the path or URL, `mtime` / `fetchedAt`, `sha256`, rule count and diagnostics.

## Rule document v1

```json
{
  "version": 1,
  "rules": [
    {
      "id": "oc-stop-failed",
      "kind": "capture",
      "source": "opencode",
      "when": { "event": "Stop", "match": { "payload.status": { "eq": "failed" } } },
      "then": { "status": "failed" }
    }
  ]
}
```

Closed vocabularies (an invalid document is rejected whole, never partially applied):

- `event` / `then.eventName` ∈ the 17 canonical names in `docs/event-protocol-en.md` §4;
- `then.atom` ∈ the atom id table;
- `match` is a closed predicate vocabulary `eq` / `in` / `exists` / `gt` — no expressions, no scripts; **capture rules only**: a projection rule overlays the static atom landing table (the canvas routes by event name alone), so a projection rule whose `when.match` is non-empty is rejected by the validator — otherwise the canvas and the mapping-page preview would disagree on the same event;
- `then.status` only writes the `status` field, never a new terminal/failure semantic; `then.rename` only renames fields; `then.drop` drops the whole event.

Deterministic resolution: specificity desc → layer desc (remote > local > builtin) → rule id ascending; first match wins. No clock dependency, replayable. `specificity = non-trivial match terms + has event + has source`.

## Two application points

- **Projection (read time, always on):** the effective table overlays `getAtomIdForEvent`, changing only which atom a canonical event lands on. Run state, exception classification, waiting detection, N LIVE and the sync timeout never read rules.
- **Capture (write time, opt-in, off by default):** the engine already implements `interpretCapture` / `builtinCaptureRules`; wiring it into hooks is a separate opt-in change and is not enabled in this version — host events still pass through the adapter mapping.

## Configuration

`config.yaml`:

```yaml
mapping:
  rulesFile: null          # default <ASTRO_HOME>/mapping-rules.json
  applyOnCapture: false    # capture application, off by default
  remote: null             # URL (supports ${ENV} references)
  remoteOrigins: []        # allowlist; empty = no remote allowed
```

Environment overrides (following the `ASTRO_CORS_ORIGINS` convention): `ASTRO_MAPPING_RULES` (local file path), `ASTRO_MAPPING_RULES_URL` (remote URL), `ASTRO_MAPPING_REMOTE_ORIGINS` (comma-separated origin allowlist).

## Remote loading safety

- Server-side fetch only — the browser never fetches a remote rule file directly, so there is no CORS or SSRF surface.
- Explicit origin allowlist; unlisted origins, loopback, private IPs and `*.local` are rejected with the reason shown in the source panel.
- HTTPS only, 512 KiB size cap, 10 s timeout; on unconfigured / fetch failure / validation failure L2 does not participate and the page shows the specific status instead of silently applying it.

## Service routes

| Route | Meaning |
| --- | --- |
| `GET /api/mapping-rules` | three layer sources + local/remote rules + builtin projection table |
| `POST /api/mapping-rules` | write L1 (single writer; invalid document → 400 + diagnostics) |
| `POST /api/mapping-rules/preview` | dry-run preview, no write |
| `GET /api/mapping-rules/remote` | remote layer source and cached doc (404 + reason when unconfigured) |

## Invariants

Rules never change run state: `exception-events.ts`, `trace-event-kind.ts`, RUN HISTORY live / N LIVE and the sync timeout do not read from rules. The builtin table is locked by a bit-for-bit differential test against `defaultEventAtomMap`; with no rule files, capture and projection behave exactly as before rules existed.
