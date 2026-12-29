# Changelog

## 1.1.1 — 2026-12-29

- Host: fall back to the default `minIntervalMs` on empty/whitespace config
  strings, reject API keys containing invalid HTTP header characters as
  `unauthorized` before calling `fetch`, preserve abort errors when reading
  OpenCode auth files, prevent in-flight fetches from overwriting a concurrent
  `credentials/reference-updated` invalidation, and parse `refresh=1` safely
  without throwing on malformed request URLs.
- Client: bind anchored placement to the mounted panel element so deferred
  `useDocumentPortal` renders reveal and position reliably, account for
  `--dsh-frame-overlay-top` to avoid overlapping the trigger pill, handle
  `Escape` in capture phase with `stopPropagation`, avoid dismissing on
  inside-panel pointer drags or non-Node targets, surface JSON `500`
  `internal_error` snapshots while preserving valid readings on `500` or
  `pending`, render `pending` with muted tone, align date/time formatting with
  the active translator locale, and fall back cleanly on unknown key sources.
- Added regression tests in `scripts/usage.test.mjs` and
  `scripts/client.test.mjs`.

## 1.1.0 — 2026-12-27

Adapt to `dsh-v0.4.0-rc.1` (while remaining compatible with DSH `0.2.x` and `0.3.x`):

- Declared `engines.dsh` (`>=0.2.0-0 <0.5.0-0`), exported `./package.json` for DSH
  metadata lookup, and removed `dsh.client.immediately: true` so the bundle loads
  in the shared application batch.
- Exposed plugin CSS through `meta().stylesheets` for DSH `0.3+`/`0.4`
  `DocumentStyles` (and `@scope` style isolation), keeping the manual `<style>`
  element only as a legacy `0.2.x` fallback via `ctx.get('modules')`.
- Rendered the detail card through `useDocumentPortal` when available, added
  scrollbar elevation tokens (`--dsh-scrollbar-thumb{,-hover}`), guarded hover
  styles with `@media (hover: hover)`, dismissed on capture-phase outside clicks
  for keyboard sibling switching, and observed composer ancestors for reflow.
- Marked the Host route `auth: 'required'`, rejected non-owner Peers (e.g.
  LiveShare guests) with HTTP `403` without exposing quota or refreshing
  upstream, and hid the meter quietly on `403` in the browser.
- Aborted in-flight upstream fetches on plugin disposal and `Fiber.signal`,
  invalidated the refresh cache gate on `credentials/reference-updated`, and
  bumped the request `user-agent` to `dsh-opencode-go-usage/1.1`.
- Added `scripts/client.test.mjs`, expanded `scripts/validate.mjs` and
  `scripts/usage.test.mjs`, and ran unit tests in `.github/workflows/publish.yml`.

## 1.0.2 — 2026-11-28

- Fit the usage meter and detail card to narrow conversation panes. The card
  wraps long text, scrolls in short windows, and returns focus to the meter on Escape.
- Share polling across composers on one page, pause while the page is hidden,
  and honor manual refreshes during background reads.
- Keep the last successful reading during temporary failures, surface key and
  subscription errors, and use the Host clock for reset countdowns.
- Use the documented OpenCode Go usage endpoint and restore the Host route when
  the web server service is replaced.

## 1.0.1 — 2026-11-03

Docs and packaging only; no runtime changes.

- README: npm and GitHub Release badges, separate install paths for npm / GitHub
  Release tarball / local development, and an English summary.
- Added `.github/workflows/publish.yml`: pushing a `v*` tag publishes to npm via
  OIDC trusted publishing (provenance) and attaches the tarball to the release.
- Recorded the npm publication and the trusted-publisher setup in the README.

## 1.0.0 — 2026-10-26

First public release.

- Composer-dock meter for the OpenCode Go subscription: rolling 5-hour, weekly
  and monthly windows rendered as small rings plus used percentages.
- Click-open detail card matching the shipped stat-dialog card metrics
  (16px padding, 12/18px type, 76px label column, 6/16px grid gaps, title rule).
- Settings-metrics detail rows with per-window quota progress bars and reset
  countdowns.
- Host half resolves the API key from plugin config, the Harness credential
  service (`OPENCODE_GO_API_KEY`), or OpenCode's own `auth.json`, then polls
  `https://opencode.ai/zen/go/v1/usage`. The key never reaches the browser.
- Same-origin JSON route with demand-driven refresh, in-flight coalescing and a
  minimum upstream interval; background polling is visually silent and a
  transient failure keeps the last good reading.
