# Spec + Plan: EvacuAI Round 4 bugs and changes — V1

## Context
The panel's Round 4 document (`EvacuAI_Bugs_and_Changes(Round 4_).pdf`) lists 6 items. Officer/admin UI = `command/` (React), API = `api/` (Laravel), user app = `mobile/` (Expo).

Decisions from you:
- Item 3 → the **Evacuation reports** page. It shares one period filter with item 2.
- Item 4 → the **SOS incidents** become tickets. Hazard reports stay as they are.

On approval, step 0 saves this spec to `docs/specs/round4.md`.

## Assumptions
1. Item 1's highlight goes on the Command Center SOS desk. Unread is tracked per officer through the existing `sos_seen` table, so the schema doesn't change.
2. Item 5 hides Back on the student Home and on the Responder home. When an officer opens Home through "Student view" (`/?student=1`), Back stays so they can return.
3. Item 6 applies black and yellow to every active alert, drills included. Drills keep a "DRILL" label so they stay distinguishable.
4. Charts stay hand-drawn SVG/CSS as they are now. No chart library is added.

## Items, root cause, and change

### 1. SOS read/unread indicator
- **Root cause:** `Officer\SosController::index` sends only `unseen`, which counts student chat messages. A brand-new SOS carries its text in `sos_alerts.message`, so its count is 0 and it shows no highlight until the student types again.
- **API** (`api/app/Http/Controllers/Officer/SosController.php` index):
  - left-join `sos_seen` for the current officer;
  - add `unread` = open status AND (no seen row OR `unseen > 0`).
- **UI** (`command/src/screens/Sos.tsx`, plus the same class wherever `SosItem` rows render in `LiveOps.tsx`):
  - unread rows get an `unread` class: bold name, tinted background, danger left bar and a dot;
  - the chip reads "Unread" or "New · n";
  - read rows show a muted "Read".
- **CSS:** `command/src/theme.css`.

### 2 + 3. Evacuation reports: period filter, everything shown by default
- **API** (`AnalyticsController::show`):
  - accept optional `from` and `to` (`Y-m-d`, Manila zone, validated);
  - the scope is active and resolved alerts whose `issued_at` falls in the range, with no 20 or 10 limit;
  - the response returns all alerts in the period, plus `history` rows extended with `issued_at`, `drill`, `monitored`, `safe`, `sos` and `median_minutes`;
  - with no `alert` param it returns the overview only, with `alert: null`. The per-alert detail is unchanged when `alert` is given.
  - `// ponytail: DrillStats per alert in range; cache or pre-aggregate if a period ever holds hundreds of alerts`
- **UI** (`command/src/screens/Analytics.tsx`):
  - **Period control**, with native inputs only:
    - a mode select: All time (default), Month, Year, Custom range;
    - Month uses `<input type="month">`, Year a select of years, Custom range two `<input type="date">`;
    - all modes map to `from` and `to`.
  - **Overview** (the default, styled like the reference dashboard):
    - KPI counters: alerts and drills, average check-in rate, total SOS, average SOS response;
    - a vertical column chart of check-in rate per alert over time;
    - a column chart of SOS counts;
    - an "All reports" table with one row per alert: date, label, check-in rate, SOS, average response, "Open report", and CSV links.
  - Clicking "Open report" shows the existing per-alert view, with a "← All reports" button.

### 4. SOS incident tickets
- **API:** new `GET /api/officer/sos/{sos}/ticket` in `Officer\SosController`, routed in `api/routes/api.php`.
  - Ticket number `SOS-000123`.
  - Requester, alert label, location with its source, the first message, status, and the created, acknowledged and resolved times with names.
  - The full chat.
  - `history`: the `user_activity_logs` rows where `details->sos_id = id`, joined to user names (sent, acknowledged, taken over from/to, resolved, cancelled), merged with chat messages by sender and sorted by time.
  - It reuses the existing `Activity::log` entries, so no new tables are needed.
- **UI:**
  - new route `/sos/:id/ticket` (`command/src/routes.tsx`) to a new `command/src/screens/SosTicket.tsx`, which has a details grid, a status-history timeline showing who did what and when, the transcript, and a "Print ticket" button;
  - links to it from the "#" column of the incident table in `Analytics.tsx` and from a "Ticket" link in the `Sos.tsx` chat header.

### 5. No Back button on the dashboard
- `mobile/src/components/ui.tsx` `Screen`: add a `back?: boolean` prop (default true) and gate on `back !== false && router.canGoBack()`.
- `mobile/src/app/index.tsx`: pass `back={student}`, so it shows only in the officer's Student view.
- `mobile/src/app/responder/index.tsx`: pass `back={false}`.

### 6. Black and yellow alert on the user Home
- `mobile/src/theme.ts`: add `hazardFill: '#111111'` and `hazardYellow: '#FFC23D'`.
- `mobile/src/components/AlertBanner.tsx`:
  - black background with a yellow diagonal stripe band, reusing the existing drill stripe SVG;
  - title in yellow uppercase and body in white. Yellow on black is about 12:1 contrast.
  - drills keep a "DRILL" tag.
- `AlertBanner` is shared, so the Alerts screen also gets the new look.

## Commands
- API tests, in PowerShell with Herd PHP: `cd api; php artisan test`
- Command type-check and build: `cd command; npm run build`
- Mobile type-check: `cd mobile; npx tsc --noEmit`

## Testing
Pest/PHPUnit feature tests in `api/tests/Feature/Officer/`:
- `OfficerSosTest`:
  - a new SOS with no chat is `unread`;
  - after the officer opens it, it is read;
  - a new student message makes it unread again;
  - another officer still sees it as unread.
- `OfficerSosTest`: the ticket endpoint returns history with actor names for acknowledge, take-over and resolve, and a student gets 403 or 404.
- New `OfficerAnalyticsTest`:
  - `from`/`to` include only alerts in range;
  - no params returns all alerts, more than 20;
  - an invalid date gets 422.

## Boundaries
- **Always:** reuse `Activity`, `Unseen`, `DrillStats` and `SosIncidents`; keep the CSV formula-injection guard; run the tests before committing.
- **Ask first:** any schema change or new dependency (none planned); pushing or deploying to evacuai.tech.
- **Never:** touch the student prototype repo (Lexageda/evacuai), add AI attribution lines, or put PII in emails.

## Success criteria
1. A new, unopened SOS shows as unread on every officer's desk. Opening it clears the highlight for that officer only.
2. Evacuation reports opens on All time, with every alert listed. Month, Year and Custom range narrow the KPIs, charts and table.
3. Every SOS has a ticket page showing its full details, transcript and a timeline that names who acknowledged, took over and resolved it.
4. Neither the student Home nor the Responder home shows Back. The officer's Student view still does.
5. An active alert on the user Home is black and yellow. Drills are still labelled.
6. All API tests pass, and the command and mobile type-checks are clean.

## Out of scope (deferred)
- Tickets for hazard reports, and resolver tracking on them: not chosen for this round.
- Read receipts for students ("Seen" on officer replies): not asked for.
- A CSV export of the period overview: the per-alert CSVs still cover it.

## Execution order
0. Save the spec doc.
1. Item 5, then item 6 (mobile, small).
2. Item 1 (API, test, UI).
3. Item 4 ticket (API, test, screen, links).
4. Items 2 and 3 (API, test, Analytics overview).
5. Run every check, then preview Command in the browser pane against the local stack: unread highlight, period filter, ticket page.
6. Wrap up. Commit only when you ask.
