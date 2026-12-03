# Phone menu, table switcher and Notes (0.6.7)

Status: approved by Andy 2026-12-01 and built in 0.6.7 (tagged 2026-12-02). Web app only; no wire change.

## Intent

The phone web app's menu mixes table management and campaign management, and Notes buries its contents list and
attachments at the bottom of a long page. Make the phone flow match the desktop app: tables are managed from the
campaign name; the menu leads with campaign management; Notes is navigable by touch.

## Goals / non-goals

- Goals: switcher page opened from the campaign name; campaign-first menu; Notes with contents and attachments
  reachable at once.
- Non-goals: Glossary on the phone (desktop-only, separate feature); moving Sessions out of the bottom tabs; any
  server or `shared/` change.

## Approaches

One sensible way: every piece (`Sheet.tsx`, `OpenTables`, `InviteScreen`, `JoinRequestsScreen`, the existing
campaign create/join endpoints) already exists. A dropdown or popover switcher was rejected: create/join/find need
forms and cards, which want a full page on a small screen.

## Design

- **Header:** campaign name opens the switcher (down chevron instead of right).
- **Menu (top to bottom):** Campaign (all), Characters (players only), Invites & Requests (DM, pending dot),
  Notes (DM); separator; Home, Account, Download, Status, Sign out. Switch/Find/My characters/Invite entries removed.
- **Switcher (full page):** table cards (crown for DM, tick for current, next-session RSVP row); actions Find a
  table (existing `OpenTables`), Join with a code (new), Create a table (new; creator is DM). Choosing a table saves
  it and lands on Chat. The no-table-chosen screen after sign-in becomes this page.
- **Invites & Requests:** one screen, Join requests above Invite, reusing both existing screens as sections.
- **Notes:** sticky bar with Contents (bottom sheet of headings; tap jumps and closes), attachments paperclip with
  count (bottom sheet: open, delete, attach), and pencil. Bottom "Jump to" and "Attachments" cards removed. Bar is
  hidden while editing.

## Left to the builder

Phone API functions for create and join-by-code (use the endpoints the desktop `addCampaign` calls); styling
details; tests for the new pieces; CHANGELOG `[Unreleased]` entry; docs touch-ups.
