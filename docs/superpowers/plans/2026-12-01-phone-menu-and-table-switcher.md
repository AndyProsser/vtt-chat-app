# Phone menu, table switcher and Notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the phone web app's menu campaign-first, move table management into a full-page switcher opened from the campaign name, and give Notes a sticky contents/attachments bar.

**Architecture:** Web app only (`web/`). A pure menu model drives the hamburger; a new `TableSwitcher` page replaces `CampaignPicker` and the "Find another table" screen; a small `BottomSheet` holds Notes' contents and attachments. No server or `shared/` change.

**Tech Stack:** React 19, Radix Themes, Vitest (`renderToStaticMarkup` style tests), existing `phoneApi` / `phoneStore`.

**Spec:** `docs/superpowers/specs/2026-12-01-phone-menu-and-table-switcher-design.md`

## Global Constraints

- TypeScript, React + Radix; simple but stylish; light/dark follow the OS (reuse existing `phone-*` CSS variables).
- Tests live in `web/test/` mirroring `web/src/`, importing from `../../../src/...`.
- Folder convention: components in `components/phone/`, non-React logic in `lib/phone/`, no logic in components beyond wiring.
- LF endings; Prettier + ESLint clean (`npm run lint`, `npx prettier --check`, `npx tsc --noEmit` in `web/`).
- Menu order, top to bottom: Campaign (all), Characters (players only), Invites & Requests (DM only, pending dot), Notes (DM only); separator; Home, Account, Download, Status, Sign out.
- Glossary and moving Sessions are out of scope. Choosing a table lands on Chat (`pickCampaign` already does this).
- Add user-visible changes under `## [Unreleased]` in `CHANGELOG.md` in the same change.

## Review Focus

- A note with no headings: Contents button is disabled or hidden, never opens an empty sheet.
- Zero attachments: the paperclip still opens the sheet so a file can be attached.
- Wrong or rate-limited (429) invite code: the message is shown, the code field is kept.
- Blank or whitespace-only table name: Create is disabled.
- Heading tapped in the Contents sheet: the sheet closes first, then the page scrolls (the sheet must not trap the scroll).
- Only one table: the switcher is still reachable from the campaign name.
- A player must not see Invites & Requests or Notes; a DM must not see Characters.

---

### Task 1: Create-table and join-by-code API calls

**Files:**

- Modify: `web/src/lib/phone/phoneApi.ts` (after `openTables`)
- Test: `web/test/lib/phone/gmNotesApi.test.ts` is the pattern for mocking `request`; create `web/test/lib/phone/tablesApi.test.ts`

**Interfaces:**

- Produces: `createCampaign(name: string): Promise<{ id: string }>` (POST `/api/campaigns`, body `{ name: name.trim() }`, returns `campaign.id`); `joinWithCode(code: string): Promise<{ id: string }>` (POST `/api/campaigns/join`, body `{ code: code.trim() }`, returns `membership.campaignId`).

- [ ] **Step 1:** Write failing tests `creates a table and returns its id` and `joins with a trimmed code and returns the campaign id`, asserting method, path, trimmed body and returned id (mock as `gmNotesApi.test.ts` does).
- [ ] **Step 2:** Run `cd web && npx vitest run test/lib/phone/tablesApi.test.ts`; expect FAIL (functions not defined).
- [ ] **Step 3:** Implement both functions in `phoneApi.ts` with the signatures above.
- [ ] **Step 4:** Run the test; expect PASS.
- [ ] **Step 5:** Commit `feat: phone API for creating a table and joining with a code`.

### Task 2: Menu model

**Files:**

- Create: `web/src/lib/phone/menu.ts`
- Test: `web/test/lib/phone/menu.test.ts`

**Interfaces:**

- Produces: `type MenuScreen = 'campaign' | 'characters' | 'requests' | 'notes'`; `interface MenuEntry { id: MenuScreen; label: string; badge?: number }`; `campaignMenu(role: 'dm' | 'player', pending: number): MenuEntry[]`.

- [ ] **Step 1:** Write failing tests: player gets `['Campaign','Characters']`; DM gets `['Campaign','Invites & Requests','Notes']`; DM's `requests` entry has `badge` equal to `pending` only when `pending > 0`; labels exactly as in Global Constraints.
- [ ] **Step 2:** Run it; expect FAIL.
- [ ] **Step 3:** Implement `campaignMenu` as a pure function.
- [ ] **Step 4:** Run it; expect PASS.
- [ ] **Step 5:** Commit `feat: campaign-first menu model for the phone`.

### Task 3: Table switcher page

**Files:**

- Create: `web/src/components/phone/TableSwitcher.tsx`, `web/src/components/phone/JoinWithCode.tsx`, `web/src/components/phone/CreateTable.tsx`
- Modify: `web/src/components/phone/PhoneApp.tsx` (replace `CampaignPicker` use and the `'tables'` screen), `web/src/styles/phone.css`
- Delete: `web/src/components/phone/CampaignPicker.tsx` once unused
- Test: `web/test/components/phone/TableSwitcher.test.ts`

**Interfaces:**

- Consumes: `createCampaign`, `joinWithCode` (Task 1); `OpenTables`, `NextSessionRow`, `campaigns()`, `usePhoneStore`.
- Produces: `TableSwitcher({ campaigns: CampaignItem[], currentId?: string, onPick(id: string): void })`. Cards show a crown for `role === 'dm'`, a tick on `currentId`, and `NextSessionRow`. Below the cards, three actions that unfold one at a time: **Find a table** (`<OpenTables />`), **Join with a code** (`JoinWithCode`), **Create a table** (`CreateTable`). `JoinWithCode` and `CreateTable` take `onDone(id: string)`; on success `TableSwitcher` reloads `campaigns()` into the store, then calls `onPick(id)`.

- [ ] **Step 1:** Write failing render tests: cards for two campaigns with crown only on the DM one; tick on the current one; the three action buttons present; with zero campaigns, the "not in a campaign yet" hint shows and the actions still render.
- [ ] **Step 2:** Run `npx vitest run test/components/phone/TableSwitcher.test.ts`; expect FAIL.
- [ ] **Step 3:** Implement the three components. `CreateTable` disables Create for blank/whitespace names. `JoinWithCode` shows `ApiError.message` (429 included) and keeps the code on failure.
- [ ] **Step 4:** In `PhoneApp.tsx`: the no-campaign branch renders `TableSwitcher` (sign-out button stays below it); in `Shell`, add screen `'switch'` rendered in a `SubScreen` titled "Tables" with `onPick` = save choice + `pickCampaign` (so tabs reset to Chat); the campaign-name button opens `'switch'` with a down chevron and `aria-label` "Switch table"; remove the `'tables'` screen and the old menu items "Switch table"/"Find another table". Add CSS for the cards and action row, reusing `phone-picker-item` / `phone-card-button`.
- [ ] **Step 5:** Run the new test plus `npx tsc --noEmit`; expect PASS.
- [ ] **Step 6:** Commit `feat: full-page table switcher on the phone`.

### Task 4: Campaign-first menu and Invites & Requests screen

**Files:**

- Create: `web/src/components/phone/InvitesAndRequests.tsx`
- Modify: `web/src/components/phone/PhoneApp.tsx` (menu and screen union)
- Test: `web/test/components/phone/InvitesAndRequests.test.ts`

**Interfaces:**

- Consumes: `campaignMenu` (Task 2), `JoinRequestsScreen`, `InviteScreen`.
- Produces: `InvitesAndRequests({ campaignId })`: Join requests section first, then Invite, each under its own small heading, rendered by the existing screens unchanged.

- [ ] **Step 1:** Write a failing render test: both section headings appear in order (requests before invite).
- [ ] **Step 2:** Run it; expect FAIL.
- [ ] **Step 3:** Implement `InvitesAndRequests`.
- [ ] **Step 4:** In `PhoneApp.tsx` build the dropdown items from `campaignMenu(campaign.role, pending)` (badge as the existing violet `Badge`), then the separator and the five fixed items. Screen union becomes `'switch' | MenuScreen`; remove the separate `'invite'` screen; "Campaign" opens `CampaignInfoScreen` (title "This table"); "Characters" opens `CharactersScreen`. Keep the burger's pending dot for DMs.
- [ ] **Step 5:** Run `npx vitest run` and `npx tsc --noEmit`; expect PASS.
- [ ] **Step 6:** Commit `feat: campaign-first phone menu, invites and requests on one screen`.

### Task 5: Notes bar with Contents and Attachments sheets

**Files:**

- Create: `web/src/components/phone/BottomSheet.tsx`
- Modify: `web/src/components/phone/GmNotesView.tsx` (same props as today), `web/src/styles/phone.css`
- Test: update `web/test/components/phone/GmNotesView.test.ts`; create `web/test/components/phone/BottomSheet.test.ts`

**Interfaces:**

- Produces: `BottomSheet({ open: boolean, title: string, onClose(): void, children: ReactNode })`, built on Radix Themes `Dialog` positioned at the bottom, with a grab area, focus trap and Escape to close.
- `GmNotesView` keeps its props (`data, busy, error, onEdit, onOpenFile, onDeleteFile, onAttach`). New layout: a sticky bar (`position: sticky; top: 0`) with a Contents button (hidden when no headings), a paperclip button with the count (`aria-label` "Attachments (N)"), and the pencil; then the page full width. The "Jump to" and "Attachments" cards are removed. The Contents sheet lists headings (indented by level); tapping one closes the sheet, then scrolls to that heading. The Attachments sheet lists files (tap opens, trash with the existing confirm-click delete) and the "Attach a picture or PDF" control.

- [ ] **Step 1:** Write failing tests: bar shows the paperclip with count `2` for the fixture; no Contents button when the body has no headings; Contents button present with 3 headings; the old "Jump to" card text is absent; `BottomSheet` renders its title and children only when `open`.
- [ ] **Step 2:** Run `npx vitest run test/components/phone`; expect FAIL.
- [ ] **Step 3:** Implement `BottomSheet`, then restructure `GmNotesView`. Scroll after close: call `jump(index)` in a `requestAnimationFrame` after `setContentsOpen(false)`. Remove the now unused `.phone-note-jump` rules; keep `.phone-note-file*` and `.phone-attach`.
- [ ] **Step 4:** In `GmNotesScreen.tsx` confirm nothing else changes (editing mode renders its own view, so the bar is absent while editing); run the tests and `npx tsc --noEmit`; expect PASS.
- [ ] **Step 5:** Commit `feat: Notes bar with contents and attachments sheets on the phone`.

### Task 6: Docs and full check

**Files:**

- Modify: `CHANGELOG.md` (`## [Unreleased]`), `docs/BUILD-STATUS.md` if it lists the phone screens, `ROADMAP.md` 0.6.7 line if relevant.

- [ ] **Step 1:** Add CHANGELOG entries (Changed: phone menu is campaign-first; table switching, finding, joining by code and creating moved to a full-page switcher opened from the campaign name; Invites & Requests share one screen; Added: join with a code and create a table from the phone; Notes has a sticky contents/attachments bar).
- [ ] **Step 2:** Run `cd web && npx vitest run && npx tsc --noEmit && npx eslint . && npx prettier --check .`; expect all green.
- [ ] **Step 3:** Commit `docs: changelog for the phone menu and table switcher`. Do not push or tag.
