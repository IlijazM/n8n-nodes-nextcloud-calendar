# @ilijazm/n8n-nodes-nextcloud-calendar

n8n community node for Nextcloud Calendar over CalDAV. Package name: `@ilijazm/n8n-nodes-nextcloud-calendar`.

The CalDAV/iCalendar core is server-agnostic; Nextcloud-specific bits (URL defaults, invitation gates, `X-NC-*` props) live in a thin layer.

## Nodes

**NextcloudCalendar** (`nodes/NextcloudCalendar/NextcloudCalendar.node.ts`) — programmatic-style node, `usableAsTool: true`:
- **Calendar**: get many, create, delete
- **Event**: get many, search, next events, get, create, update, delete

Read operations expand recurring events into real occurrences within the requested range (RRULE/RDATE/EXDATE/RECURRENCE-ID, DST-correct), emitting one item per event with an optional "Return as single list" toggle.

## Architecture

- `nodes/NextcloudCalendar/helpers/client.ts` — builds one `tsdav` `DAVClient` per execution from the credential.
- `nodes/NextcloudCalendar/ical/` — the iCal engine (server-agnostic): `parse.ts` (VCALENDAR → flat events), `expand.ts` (recurrence expansion within a range via ICAL.js), `build.ts` (event → iCal string incl. ORGANIZER/ATTENDEE, all-day, SEQUENCE).
- `nodes/NextcloudCalendar/types.ts` — shared interfaces.
- `nodes/NextcloudCalendar/descriptions/` — one file per resource exporting `<res>Operations` + `<res>Fields`.

## Credentials

**NextcloudCalendarApi** (`credentials/NextcloudCalendarApi.credentials.ts`) — Basic auth with a Nextcloud username + app password. Fields: `serverUrl`, `username`, `appPassword`, `invitationEmail`.

## Tests

- **Unit** (`tests/unit/`, no server): the iCal/recurrence engine against `.ics` fixtures. Run: `npm test`.
- **Integration** (`tests/integration/`): CRUD + recurrence read-back + invitation email (mailpit) against a Dockerized Nextcloud, sequential, `globalSetup.ts` owns the lifecycle. Run: `npm run test:integration`.

## Key guidelines
- Use the `n8n-node` CLI for building, linting, and dev mode.
- Always fix lint/typecheck errors.
- Use proper types throughout; never log credentials.
- Recurrence correctness is the point — never return a master event's date for an in-range occurrence.
- Read `.agents/workflow.md` before starting any non-trivial task.

## Context-specific docs

| Working on...               | Read first                                  |
|-----------------------------|---------------------------------------------|
| Node files in `nodes/`      | `.agents/nodes.md`, `.agents/properties.md` |
| Programmatic-style node     | above + `.agents/nodes-programmatic.md`     |
| Credentials                 | `.agents/credentials.md`                    |
| CalDAV / iCal / recurrence  | `.agents/nextcloud-calendar-api.md`         |
| Adding a node version       | `.agents/versioning.md`                     |
| Starting a task or planning | `.agents/workflow.md`                       |
