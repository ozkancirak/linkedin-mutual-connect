# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/) (0.x = early, the behaviour may still change).

## [0.1.2] - 2026-12-14

Stability and security release. The fixes were checked with unit tests and simulated pages, not with a live LinkedIn
account.

### Fixed
- The daily and weekly invite limits could be overshot: the send preview ignored the weekly cap, manual Connect
  clicks were not checked, and two tabs could both read "one invite left". The limits are now checked in the
  preview, on manual connects and under a cross-tab lock, and sent-counter writes are serialized.
- An invite was counted as sent before its outcome was verified. Invites are now counted only after confirmation,
  Stop cancels pending actions right away, and leaving the suggestions page stops pending invites.
- Connect actions in newer card markup (`role="button"`, custom-invite links, "Connect with X" labels) were
  missed. They are recognized now, anchored to the full label.
- A failed invite left no mark on its card. Failures are now shown on the suggestion card itself.
- Pending profile jobs were shared across profiles and tabs, so one profile's job could be overwritten by or
  consumed in the wrong tab. Jobs and results are now keyed by the exact profile path and expire.
- Panel edges: the mode buttons can no longer be switched mid-run, a closed panel cannot take keyboard focus
  (visible focus styles added), and the floating panel stays within the viewport when the window is resized.

### Security
- Send actions are now restricted to a verified invitation dialog. Look-alike dialogs (message windows, generic
  "add a note" titles, unrelated Send buttons) are left alone.
- A profile invite is sent only on an exact full-profile match; a name or address prefix is no longer enough.
  Profile-tab messages are accepted only from the tab the extension opened.
- Panel error messages are rendered as plain text (with a hover tooltip for the full text), not as HTML.

### Changed
- Tests expanded from the pure helpers to simulated pages covering scan, send, profile, panel and background
  flows (143 tests). Still no testing against a live LinkedIn account.

## [0.1.1] - 2026-11-27

Bug-fix release. The fixes were checked with unit tests and simulated pages, not with a live LinkedIn account.

### Fixed
- A profile tab opened by the extension could send an invite to the wrong person when two profile addresses shared a
  prefix (`/in/ali` and `/in/ali-yilmaz`). The tab is now matched by the exact address or by the person's name.
- Pressing Stop and then Start right away could run two sending loops at once and invite the same people twice.
- An unexpected error during scanning left the panel stuck on "running", and "Find and send" waited forever.
- Changing the minimum mutual connections while running emptied the list of found people. The minimum and the daily
  limit are now locked while running.
- A full `chrome.storage.local` quota silently stopped saving the found people. The oldest entries are now dropped to
  make room.
- A button removed by a LinkedIn re-render was counted as a sent invite even when the invite had not gone out.

### Changed
- Removed unused code and merged duplicated invite-counter and card-marking code into shared helpers.
- README: corrected the test coverage and 7-day cache wording, added notes about keeping the tab in the foreground and
  about the invite pace.
- CI runs `npm run check` and `npm test` directly, without the leftover `package.json` guard.
- One more unit test (invite counter).

## [0.1.0] - 2026-11-27

First public version.

### Added
- Floating pill and settings panel on `linkedin.com/mynetwork/*` (draggable, opens upward or downward).
- **Find only** mode: scrolls the whole suggestion list, filters by minimum mutual connections and shows matches in a
  sorted "Mutual connections" box at the top of the page.
- **Find and send** mode: sends invites in order (most mutual connections first) with a daily limit (1-100) and a
  rolling 7-day cap, handles the "add a note" dialog (including shadow DOM) and retries failures.
- Profile-tab fallback managed by a background service worker for people whose invite cannot be sent from the list.
- 7-day cache of found people that survives page refreshes; people already invited are not suggested again.
- English and Turkish LinkedIn interface support.
- Unit tests, static checks and a GitHub Actions workflow.
