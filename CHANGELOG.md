# Changelog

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
