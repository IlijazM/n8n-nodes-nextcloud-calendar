# Nextcloud Calendar (CalDAV / iCalendar) API Reference

Domain reference for this node. Nextcloud exposes calendars over **CalDAV** (WebDAV +
iCalendar), served by **Sabre/dav**. This node talks to it with the **`tsdav`** client and
parses/builds iCalendar with **`ICAL.js`**. There is no Nextcloud server app — everything
runs node-side; invitations are dispatched by Nextcloud's own server-side scheduling when
we PUT a correctly-formed event.

> Golden rule of this package: a recurring event must be returned with the date of the
> **occurrence that falls in the requested range**, never the master's `DTSTART`. That
> bug (master date leaking through) is the whole reason this node exists.

---

## Authentication & connection

- **Auth:** HTTP Basic with a Nextcloud **app password** (User Settings → Security → App
  passwords). App passwords are required with 2FA and recommended always. Never the login
  password.
- **DAV root:** `https://<host>/remote.php/dav`. Calendars live at
  `…/remote.php/dav/calendars/<user>/<calendar-id>/`; a single event is
  `…/<calendar-id>/<uid>.ics`. `tsdav` discovers the principal/home-set automatically — do
  not hand-build the `calendars/<user>` path.
- **Credential** (`nextcloudCalendarApi`): `serverUrl`, `username`, `appPassword`,
  `invitationEmail`. `invitationEmail` is the `ORGANIZER` used for invitations and MUST
  equal the account's registered Nextcloud email exactly (see Invitations).
- **Client lifecycle:** create and `login()` **one** `DAVClient` per node execution
  (`helpers/client.ts → createDavClient`). The previous third-party node re-authenticated
  on every action — don't.

```ts
const client = new DAVClient({
  serverUrl: 'https://cloud.example.com/remote.php/dav',
  credentials: { username, password: appPassword },
  authMethod: 'Basic',
  defaultAccountType: 'caldav',
});
await client.login();
```

The credential's `authenticate`/`test` blocks use n8n's HTTP helper (a `GET
/ocs/v2.php/cloud/user`) only to validate credentials in the UI — the node itself never
uses them; it uses `tsdav`.

---

## tsdav methods used

| Method | Purpose | Returns |
| --- | --- | --- |
| `fetchCalendars()` | list calendars in the home set | `DAVCalendar[]` (`{ url, displayName, calendarColor, components, ctag }`) |
| `fetchCalendarObjects({ calendar, timeRange?, filters?, objectUrls? })` | fetch event objects, optionally pre-filtered by a `{ start, end }` time range (ISO/UTC) | `DAVCalendarObject[]` (`{ url, etag, data }`, `data` = raw VCALENDAR text) |
| `createCalendarObject({ calendar, filename, iCalString })` | PUT a new object (`If-None-Match: *`) | `fetch` `Response` |
| `updateCalendarObject({ calendarObject: { url, etag, data } })` | PUT an update (`If-Match: <etag>`) | `Response` |
| `deleteCalendarObject({ calendarObject: { url, etag } })` | DELETE an object | `Response` |
| `makeCalendar({ url, props })` | MKCALENDAR a new collection | `DAVResponse[]` |
| `deleteObject({ url })` | DELETE a collection (calendar) | `Response` |

**time-range caveat:** per RFC 4791 the server's `time-range` filter is *supposed* to
consider recurrence when matching, and Sabre does — so a weekly event whose master
`DTSTART` is months in the past is still returned when an occurrence lands in the window.
But the returned `.ics` is the **master** (RRULE + overrides), not pre-expanded instances.
So `timeRange` is a coarse pre-filter to limit downloads; **we expand precisely client-side**
(`ical/expand.ts`). Do not rely on server-side `expand`.

---

## iCalendar event model

A calendar object (`.ics`) is a `VCALENDAR` containing:

- one **master** `VEVENT` — `UID`, `DTSTART`/`DTEND` (or `DURATION`), optional `RRULE`,
  `RDATE`, `EXDATE`;
- zero or more **override** `VEVENT`s — same `UID`, plus a `RECURRENCE-ID` pointing at the
  instance they replace (a moved/edited single occurrence);
- optional `VTIMEZONE` components defining each `TZID`'s offsets/DST rules.

Time value types: timed (`DTSTART;TZID=Europe/Berlin:20260620T100000` or UTC
`…T080000Z`) vs all-day (`DTSTART;VALUE=DATE:20260620`, with an **exclusive** `DTEND`).

---

## Recurrence expansion — the core fix (`ical/expand.ts`)

`expandCalendarObject(raw, { rangeStart, rangeEnd, expandRecurrences, url, etag })` →
`CalendarEvent[]`:

1. `ICAL.parse` → `ICAL.Component`; register every embedded `VTIMEZONE` with
   `ICAL.TimezoneService` so `TZID` conversions are DST-correct.
2. Split `VEVENT`s into master (no `RECURRENCE-ID`) + overrides; build an `ICAL.Event` and
   `relateException()` each override.
3. If recurring **and** expanding **and** a range is given: iterate `event.iterator()`,
   and for each time call `event.getOccurrenceDetails(t)`; keep occurrences that overlap
   `[rangeStart, rangeEnd]`. This automatically applies `EXDATE` (excluded instances are
   skipped) and `RECURRENCE-ID` overrides (`det.item` is the override's component, so its
   moved time/summary win).
4. Non-recurring events are returned once (overlap-filtered when a range is given).
5. `expandRecurrences:false` returns the master with its raw `RRULE` (for editing a series).

Output is the flat `CalendarEvent` (`types.ts`): `uid, title, start, end, allDay,
timezone, description, location, status, organizer, attendees[], categories[], rrule,
isRecurring, recurrenceId, sequence, url, etag`.

- **Times:** timed events → UTC ISO via `toJSDate().toISOString()`. All-day events →
  `YYYY-MM-DDT00:00:00.000Z` with `allDay: true` (date-only, no real instant).
- **`recurrenceId`** identifies which instance an expanded occurrence is (the original
  slot), so the agent can still target the series for edits.
- Why ICAL.js, not `rrule`: `rrule` parses rules in isolation — no `VEVENT`, no
  `RECURRENCE-ID`, no `VTIMEZONE`/DST. ICAL.js folds RRULE+RDATE+EXDATE+overrides+timezones
  together (it's the Thunderbird engine).

`readObjectUid(raw)` returns the master `UID` (used to find an object for get/update/delete).

---

## Writing events (`ical/build.ts`)

`buildICalString(input)` → `{ iCalString, uid }`; `applyEventUpdate(existingRaw, updates,
{ bumpSequence })` → `{ iCalString, uid }`.

- **Timed events are stored as UTC** (`DTSTART:…Z`) — unambiguous and VTIMEZONE-free.
- **All-day** uses `VALUE=DATE` with an **exclusive** `DTEND` (a one-day event → `DTEND` =
  next day).
- `SEQUENCE` is bumped on update so the server re-sends invitations on significant changes.
- `DTSTAMP` set to now; `STATUS` defaults to `CONFIRMED`.
- iCalendar **line folding** (75 octets, RFC 5545 §3.1) is applied by ICAL.js — unfold
  (`replace(/\r\n[ \t]/g, '')`) before substring-asserting in tests.

---

## Invitations (iTIP / iMIP, RFC 6638 + 5546)

**Feasible and automatic:** PUTting a `VEVENT` with `ORGANIZER` + `ATTENDEE`s makes Sabre's
implicit scheduling + Nextcloud's `IMipPlugin` email the attendees. No POST to a scheduling
Outbox. **Five gates — all must hold; the node controls all but the admin ones:**

1. Nextcloud has a working **mail server** configured, and **Settings → Groupware → "Send
   invitations to attendees"** is **on** (admin).
2. **`ORGANIZER` mailto exactly equals the authenticated user's Nextcloud email**
   (case-sensitive) — the #1 silent-failure cause. Sourced from the credential's
   `invitationEmail`. PUT into that user's own calendar.
3. **No `SCHEDULE-AGENT=CLIENT`** on attendees (absent ⇒ defaults to `SERVER` ⇒ Nextcloud
   sends). Apple clients inject `CLIENT`, which silently suppresses sending — this node
   never emits it.
4. Attendees are real `mailto:` individuals (not rooms/resources), and external attendees
   aren't disabled (`occ config:app:set dav caldav_external_attendees_disabled --value no`).
5. The event isn't entirely in the past; on update, bump `SEQUENCE`.

Canonical payload (what `buildICalString` produces with attendees). Note there is **no
`METHOD` property** — a calendar object stored on a CalDAV server MUST NOT have one (RFC
4791 §4.1; Sabre rejects it with **HTTP 415**). The server adds `METHOD:REQUEST` to the
outgoing iMIP email it generates.

```ics
BEGIN:VEVENT
UID:…@n8n-nextcloud-calendar
DTSTAMP:20260618T120000Z
DTSTART:20260620T080000Z
DTEND:20260620T090000Z
SUMMARY:Project sync
SEQUENCE:0
STATUS:CONFIRMED
ORGANIZER;CN=Me:mailto:me@ilijaz.de
ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN=Alice:mailto:alice@example.com
END:VEVENT
```

The invite email's `From:` is Nextcloud's system address, not the organizer's mailbox.
On delete, Sabre auto-sends a `CANCEL`.

---

## This package: engine ↔ operations map

| Node operation | Helper (`helpers/calendar.ts`) | CalDAV + engine |
| --- | --- | --- |
| Event → Get Many | `getEventsInRange` | `fetchCalendarObjects({ timeRange })` → `expandCalendarObject` per object, sorted by start |
| Event → Search | `getEventsInRange` + `filterEvents` | as above, then term filter (title, optionally description/location) |
| Event → Next Events | `getEventsInRange` (now → now+lookAhead) | as above, sliced to `maxResults` |
| Event → Get | `getEvent` | find object by UID → master (no expand) |
| Event → Create | `createEvent` | `buildICalString` → `createCalendarObject` |
| Event → Update | `updateEvent` | find by UID → `applyEventUpdate` (SEQUENCE++) → `updateCalendarObject` |
| Event → Delete | `deleteEvent` | find by UID → `deleteCalendarObject` |
| Calendar → Get Many | `listCalendars` | `fetchCalendars` → `toCalendarSummary` |
| Calendar → Create | `createCalendar` | `makeCalendar` (MKCALENDAR) with displayname/color/component-set props |
| Calendar → Delete | `deleteCalendar` | resolve → `deleteObject` |

- Calendars are selected via a `resourceLocator` and resolved by **URL** first, then display
  name (`resolveCalendar`) — display names are non-unique and mutable.
- Read ops emit **one item per event**, or a single `{ events, count }` item when **Return
  as Single List** is on.
- get/update/delete locate the object by fetching all objects and matching `readObjectUid`
  (no reliable UID→filename mapping for externally-created events).

---

## Gotchas & troubleshooting

- **A recurring event shows a stale (past) date** → expansion isn't running; the master
  `DTSTART` leaked. Check `expandRecurrences` and that `timeRange` was passed.
- **Invitations not emailed** → almost always gate #2 (ORGANIZER ≠ account email, or wrong
  case) or gate #1 (mail server / admin toggle). Verify against the live server.
- **Wrong time by 1–2h** → a `TZID` not converted; ensure `VTIMEZONE` is registered (the
  engine does this) and never coerce local wall-clock to UTC.
- **All-day event off by a day** → remember `DTEND` is exclusive for `VALUE=DATE`.
- **DST drift on a recurring series created here** → writes store UTC, so a series spanning
  a DST change can drift the wall-clock by an hour; prefer per-occurrence events or accept
  UTC anchoring (a future enhancement could write `TZID`+`VTIMEZONE`).
- **EXDATE / overrides on *write*** are not yet supported (read-side only).

---

## Sources

- tsdav: <https://tsdav.vercel.app/docs/> · <https://github.com/natelindev/tsdav>
- ICAL.js: <https://github.com/kewisch/ical.js/wiki/Common-Use-Cases>
- Nextcloud Calendar (admin/CalDAV): <https://docs.nextcloud.com/server/stable/admin_manual/groupware/calendar.html>
- Scheduling/invitations: RFC 6638 (CalDAV scheduling), RFC 5546 (iTIP), RFC 6047 (iMIP) · <https://sabre.io/dav/scheduling/> · Nextcloud `apps/dav/lib/CalDAV/Schedule/IMipPlugin.php`
- iCalendar: RFC 5545 (`RRULE` §3.8.5.3, `EXDATE` §3.8.5.1, folding §3.1)
