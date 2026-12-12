# Panel Round 5 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Address the nine items in the panel's "Command Center and App Issues Audit" (Update-Issues-from-panels.docx).

**Architecture:** Command Center changes are in the React SPA (`command/`). App changes are in the Expo app (`mobile/src`). Two items add API endpoints in Laravel (`api/`). No new dependencies.

**Tech Stack:** React 19 + Vite + Vitest (Command Center); Expo Router + jest-expo (app); Laravel 13 + Pest (API); Playwright (e2e).

**Spec:** the panel audit document (9 items), summarised per task below. Item 8 says "Details to be confirmed": Task 8 is a proposal that waits for the panel.

## Global Constraints

- Tab names, exactly: "Analytics" (was "Reports & analytics", originally "Evac Reports") and "Safety Monitoring" (was "Safety").
- QR wording, one sticker name everywhere: "QR sticker". Main line: "Scan the QR sticker in your room to share your exact location", with a short hint under the button.
- The app never guesses a location silently: every starting point shows where it came from and a **Change** button.
- The Command Center has a dark theme only (`command/src/main.tsx:16`). "Both themes" in item 1 applies to the app's light/dark; the Command Center fix targets dark.
- Commit per task, no AI attribution lines, author is the repo identity.

## Findings that change the panel's items

- **Item 4:** "Evac Reports" was already renamed to "Reports & analytics" (commit 7cb3484). Only the old redirect `command/src/routes.tsx:32` keeps the name.
- **Item 6:** no code picks a random location. With no class and no saved pick, `route.tsx:129` asks "Where are you?". Likely causes of what the panel saw:
  1. A location saved earlier today on the same phone and account (shared demo accounts). `restoreWhereabouts` keeps it all day.
  2. The room picker pre-selects the first building (`LocationChooser.tsx:47`, `?? snapshot?.buildings[0]`), which looks like a guess.
  3. "Starting from X (from your class schedule)" reads as random when the account has an uploaded schedule.

  Task 5 reproduces the issue first, then fixes all three.
- **Item 6, GPS building lookup:** not possible yet. Building outlines are not in the campus data (`footprint: []`, `origin: null`); see the "Limits of automatic indoor location" document. It is out of scope here.
- **Item 9:** the activity log exists (`user_activity_logs`, `App\Support\Activity`), but officers only get an admin-only CSV. SOS chat messages are not logged.

## Review Focus

1. **A deep link with an unknown or old sticker code** (`/q/ZZZZ`): should open the report form with a clear "sticker not recognised, pick your place" message. It must not crash or land on an empty route. Test in Task 6.
2. **Change, then cancel, on the route screen:** should keep the previous starting point. Cancelling must not clear it. Test in Task 5.
3. **Recent activity for a student:** the endpoint must return 403, and it must never include other people's emails or IP addresses. Test in Task 7.
4. **Recent activity with an empty log:** should show "No activity yet" rather than an empty box. Test in Task 7.
5. **Deep link while signed out:** should sign in first, then land on the prefilled report form. Test in Task 6.

---

### Task 1: Calendar icon visible (item 1)

**Files:**
- Modify: `command/src/theme.css` (near `:35-42`, the `input, select, textarea` rule)

- [ ] **Step 1:** Add `:root { color-scheme: dark; }`. Add `input::-webkit-calendar-picker-indicator { filter: invert(1); opacity: .9; cursor: pointer; width: 1.25rem; height: 1.25rem; }`.
- [ ] **Step 2:** Verify by hand on `/command/reports` ("Date range" and "Month" modes) in Chrome and Firefox: the icon is white, about 20 px, and clicking it opens the picker. Take one screenshot for the panel.
- [ ] **Step 3:** Commit `fix(command): visible calendar icon on date filters`.

### Task 2: Remove Alpha and Acceptance Testing from the Command Center (item 2)

**Files:**
- Modify: `command/src/screens/Analytics.tsx` (remove `<Evaluations />` at :247 and the "Evaluation results (CSV)" link at :146)
- Delete: `command/src/screens/Evaluations.tsx`
- Test: `command/src/screens/Analytics.test.tsx`

Only the website display goes. The in-app survey (`mobile/src/app/evaluate.tsx`) and the `/api/officer/evaluations*` endpoints stay, so results can still be exported for the paper.

- [ ] **Step 1:** In `Analytics.test.tsx`, change the test "shows the evacuation summary, SOS incidents, evaluation results and the downloads". Drop the `/api/officer/evaluations` mock and the `grand mean` assertion. Add `expect(screen.queryByText(/Alpha testing|Acceptance testing/i)).toBeNull()` and `expect(screen.queryByRole('link', { name: /Evaluation results/ })).toBeNull()`.
- [ ] **Step 2:** Run `npx vitest run src/screens/Analytics.test.tsx` in `command/`. It should FAIL.
- [ ] **Step 3:** Remove the component, the import and the link.
- [ ] **Step 4:** Run the test again. It should PASS.
- [ ] **Step 5:** Commit `feat(command): remove evaluation results from the website`.

### Task 3: Rename tabs to "Analytics" and "Safety Monitoring" (item 4)

**Files:**
- Modify: `command/src/Shell.tsx:20,23` (labels), `command/src/screens/ReportsHub.tsx:16` (h1 "Analytics"), `command/src/screens/Safety.tsx:41` (h1 "Safety Monitoring")
- Modify tests: `command/src/Shell.test.tsx:53,72` (`'Analytics 3 new'`), `command/src/auth.test.tsx:99,105` (heading `'Analytics'`), `e2e/command.spec.ts:50` (`/^Analytics/`), `scripts/capture-screens.mjs:85-86`
- Docs: `docs/setup-guide.html:345,361`, `docs/walkthrough.html:544,762,769`, and the matching `.md` files

- [ ] **Step 1:** Update the test assertions to the new names. Run `npx vitest run` in `command/`. Shell and auth tests should FAIL.
- [ ] **Step 2:** Change the labels and headings. Keep the paths `/reports` and `/safety`, so bookmarks still work.
- [ ] **Step 3:** Run `npx vitest run`. All tests should PASS.
- [ ] **Step 4:** Update the docs wording. Commit `feat(command): rename tabs to Analytics and Safety Monitoring`.

### Task 4: Clear QR wording everywhere (item 5)

**Files:**
- Modify: `mobile/src/components/LocationChooser.tsx` (:15, :31, :39, :58, :61)
- Modify: `mobile/src/app/route.tsx:129,142`, `mobile/src/app/sos.tsx:117,128`, `mobile/src/app/checkin.tsx:106,129`
- Test: `mobile/src/__tests__/route.test.tsx:113`, `mobile/src/__tests__/safety.test.tsx` (scan button names)

Exact copy:
- **Link or button:** "Scan QR sticker".
- **Hint under it, in a small muted `Text`:** "Find the EvacuAI QR sticker by the door of your room. Scanning it shares your exact location."
- **Check-in button:** "Scan safe zone QR sticker".
- **Check-in hint:** "The sticker is on the safe zone sign. Scanning it marks you safe there."
- **Prompts** (route :129, sos :128): "Where are you? Pick your room, or scan the QR sticker in your room to share your exact location."

- [ ] **Step 1:** Update the tests to the new names: link `'Scan QR sticker'`, button `'Scan safe zone QR sticker'`. Add `expect(screen.getByText(/Scanning it shares your exact location/)).toBeTruthy()` in `route.test.tsx` "a QR scan sets an exact starting point".
- [ ] **Step 2:** Run `npx jest src/__tests__/route.test.tsx src/__tests__/safety.test.tsx` in `mobile/`. It should FAIL.
- [ ] **Step 3:** Add a `hint?: string` prop to `LocationChooser`, with the room hint above as its default. Render it under the scan control. Drop the word "instead". Update the copy in the three screens.
- [ ] **Step 4:** Run the same command. It should PASS. Commit `feat(app): clear QR sticker wording with a hint`.

### Task 5: Evacuate now never guesses; the starting point can be changed (items 6 and 7)

**Files:**
- Modify: `mobile/src/app/route.tsx` (:123-137), `mobile/src/components/LocationChooser.tsx` (:47, plus new props), `mobile/src/lib/whereabouts.ts` (new `clearWhereabouts`)
- Test: `mobile/src/__tests__/route.test.tsx`

**Interfaces:**
- Produces: `clearWhereabouts(): void` in `whereabouts.ts`. It forgets today's saved pick but keeps the signed-in state. It reuses the body of `forgetWhereabouts`, without the sign-out side effects.
- Produces: `LocationChooser` props `open?: boolean` and `onCancel?: () => void`, so the route screen can open the picker from **Change**.

- [ ] **Step 1: Reproduce.** On the test server, with a student account that has no schedule:
  1. Pick a room.
  2. Restart the app.
  3. Tap Evacuate now.

  Note what "Starting from …" says. Then repeat with a fresh account. Write down which of the three causes in "Findings" happened, so the panel answer is factual.
- [ ] **Step 2: Write failing tests** in `route.test.tsx`:
  - `'with no class and no saved pick, no starting point is shown and the picker has no building pre-selected'`. Asserts: text `/Where are you\?/`; after pressing 'Pick my room', no building chip is selected (`accessibilityState.selected` false on all building chips).
  - `'the starting point shows a Change button that replaces it'`. Pick room A, press 'Change', pick room B. Asserts: text `/Starting from B/`.
  - `'cancelling Change keeps the previous starting point'`. Pick room A, press 'Change', press 'Cancel'. Asserts: text `/Starting from A/`.
  - `'a saved pick from earlier today says when it was set'`. Restore an estimate with `at` set 3 hours ago. Asserts: text `/you picked it at \d{1,2}:\d{2}/`.
- [ ] **Step 3:** Run `npx jest src/__tests__/route.test.tsx` in `mobile/`. It should FAIL.
- [ ] **Step 4: Implement:**
  - Remove the `?? snapshot?.buildings[0]` pre-selection at `LocationChooser.tsx:47`. With more than one building, the user must tap a building first.
  - On the route screen, when `live && originNode`, show "Starting from X (source, at HH:MM)" plus a **Change** button. Change opens the chooser, and Cancel restores the screen without touching the estimate.
  - Hide the inline chooser while a starting point is shown. Keep it visible when there is none.
- [ ] **Step 5:** Run the same command. It should PASS, together with the existing tests at :91, :100 and :131.
- [ ] **Step 6:** Commit `fix(app): no silent starting point; Change button for the evacuation start`.

### Task 6: QR stickers open a hazard report with the place filled in (item 3)

**Files:**
- Create: `mobile/src/app/q/[id].tsx` (deep-link landing: resolves the code, then `router.replace` to `/report` with params)
- Modify: `mobile/src/app/report.tsx` (read the params `building`, `level`, `room`, `node`; add a "Scan QR sticker" control through `LocationChooser` with `onNode`)
- Modify: `api/app/Filament/Pages/QrStickers.php:35-38` (sticker caption "Scan to report a hazard or find your way out"; the payload stays `evacuai://q/{id}`)
- Test: `mobile/src/__tests__/report.test.tsx` (create it if missing), `api/tests/Feature/Admin/QrStickersTest.php`

**Interfaces:**
- Consumes: `parseQr`, `nodeForQr` (`mobile/src/lib/estimator.ts:69-77`), `useCampus()`.
- Produces: route `/q/[id]`, and `/report?building=&level=&room=&node=` params (all strings; `level` parsed with `Number`).

- [ ] **Step 1: Write failing tests:**
  - `'opening evacuai://q/<id> lands on the report form with building, floor and room filled in'`. `renderRouter('./src/app', { initialUrl: '/q/S2STICKR' })`. Asserts the building and floor chips are selected and the room name is shown. The hazard chips are shown, none selected.
  - `'an unknown sticker code opens the empty form with a message'`. `initialUrl: '/q/ZZZZ'`. Asserts the text `/sticker not recognised/i`.
  - `'signed out, the sticker link signs in first and then opens the report'`. Asserts a redirect to `/login`, then `/report` with params after sign-in.
  - `'scanning a sticker inside the report form fills the place'`.
  - `QrStickersTest`: `'labels stickers for reports and routes'`. Asserts `assertSee('Scan to report a hazard or find your way out')`.
- [ ] **Step 2:** Run `npx jest src/__tests__/report.test.tsx` in `mobile/`, and `php artisan test --filter=QrStickers` in `api/`. Both should FAIL.
- [ ] **Step 3: Implement** the landing route, the params prefill (they override the `buildings[0]` default at `report.tsx:53`), the scan control, and the sticker caption.
  - Remember the signed-out target the way `index.tsx` does for alerts.
  - A scanned outdoor node (`assembly_point`) maps to `node_id`; a room node maps to `room_id`.
- [ ] **Step 4:** Run both commands. They should PASS.
- [ ] **Step 5: Device check.** Scan a printed sticker with the phone's camera app on Android and on iOS. The installed app should open the form. Note: a web-only tester (app.evacuai.tech) cannot open `evacuai://` links. Supporting them needs an https sticker payload; leave this out unless the panel asks.
- [ ] **Step 6:** Commit `feat: QR stickers open a prefilled hazard report`.

### Task 7: Recent activity below the charts (item 9)

**Files:**
- Modify: `api/app/Models/SosAlert.php:97-99` (`addMessage` logs `sos_message` with `sos_id`, the sender's role and no message text)
- Create: method `recent(Request): JsonResponse` in `api/app/Http/Controllers/Officer/AnalyticsController.php`. Route `GET /api/officer/activity` in `api/routes/api.php` (officer group, next to :80).
- Modify: `command/src/screens/Analytics.tsx` (a `RecentActivity` list after the overview charts, before the alerts table, reusing the `.feed-item` styles at `theme.css:105-123`), `command/src/realtime.ts:8-15` (add `['activity']` to the sos, checkin and report rows)
- Test: `api/tests/Feature/Officer/OfficerActivityTest.php` (new), `command/src/screens/Analytics.test.tsx`

**Interfaces:**
- Produces: `GET /api/officer/activity?limit=50` returns `{ activity: Array<{ id: int, type: string, label: string, who: string, at: ISO8601, sos_id?: int, report_id?: int }> }`, newest first, at most 100.
  - Types included: `sos_sent`, `sos_acknowledged`, `sos_taken_over`, `sos_message`, `sos_cancelled`, `sos_resolved`, `checked_in`, `report_submitted`, `reports_auto_verified`, `alert_issued`.
  - `who` = the user's name only. No email, no IP.
  - Labels: reuse the `EVENTS` map in `Officer/SosController.php:101-102`, moved to a shared `App\Support\ActivityLabels::for(string $type, array $details): string`.

- [ ] **Step 1: Write failing Pest tests:**
  - `'lists recent tracking activity newest first for officers'`. Asserts the order and labels "SOS sent", "Message sent", "Checked in: safe".
  - `'hides activity from students'`. Asserts 403.
  - `'never exposes emails or IP addresses'`. Asserts the response JSON does not contain the user's email or `ip`.
  - `'logs an SOS chat message without its text'`. Asserts a `sos_message` row whose details hold `sos_id` but no `body`.
- [ ] **Step 2: Write failing Vitest tests:**
  - `'shows recent activity under the charts'`. Mock `/api/officer/activity`. Asserts the heading "Recent activity" and the rows.
  - `'says No activity yet when the log is empty'`.
- [ ] **Step 3:** Run `php artisan test --filter=OfficerActivity` in `api/`, and `npx vitest run src/screens/Analytics.test.tsx` in `command/`. Both should FAIL.
- [ ] **Step 4:** Implement. SOS rows link to `/sos/{id}/ticket`, as the incident table does at `Analytics.tsx:235`.
- [ ] **Step 5:** Run both commands, then the full suites (`php artisan test` and `npx vitest run`). All should PASS.
- [ ] **Step 6:** Commit `feat: recent activity on Analytics`.

### Task 8: Hazard report ticket (item 8; proposal, waits for the panel)

The panel left the details open. Proposal, matching the SOS ticket they already approved:
- Each hazard report gets an incident ticket at `/reports/:id/ticket`, numbered `RPT-000123`. It shows:
  - the details card (hazard, place, reporter's name, photo, AI check);
  - a History table built from `user_activity_logs` where `details->report_id` matches (submitted, verified, rejected, resolved);
  - a Print button.
- Clicking a bar in the hazard charts (`command/src/screens/Reports.tsx:89-100`) filters the desk to that hazard, status or AI result. Each desk row has a "Ticket" link.

**Files (when confirmed):**
- API: `ReportController::ticket` and route `GET /api/officer/reports/{report}/ticket`.
- SPA: `command/src/screens/ReportTicket.tsx` (copy the `SosTicket.tsx` layout and `.ticket-details` CSS).
- SPA: `Bars` gets an `onSelect?: (key: string) => void` prop.
- Tests:
  - Pest: `'shows the report ticket with who did what'`, mirroring `OfficerSosTest.php:168`.
  - Vitest: `'clicking a chart bar filters the desk'`.

- [ ] **Step 1:** Confirm the proposal with the panel. Do not start before that.
- [ ] **Steps 2–6:** Follow the same pattern as Task 7: failing tests, then implementation, then a passing run, then a commit.

---

**Suggested order:** Tasks 1–4 are small, independent copy and UI fixes, so they can be done in one sitting. Task 5 and Task 6 both change `LocationChooser`, so do Task 5 first. Task 7 is the largest; Task 8 waits for the panel.
