import { describe, it, expect } from 'vitest';

import { buildICalString, applyEventUpdate } from '../../nodes/NextcloudCalendar/ical/build';
import { expandCalendarObject } from '../../nodes/NextcloudCalendar/ical/expand';

// iCalendar folds lines at 75 octets (RFC 5545 §3.1); unfold before substring checks,
// exactly as a conformant CalDAV server does when reading the object.
const unfold = (s: string): string => s.replace(/\r\n[ \t]/g, '');

describe('buildICalString', () => {
	it('builds a timed event stored as UTC', () => {
		const { iCalString, uid } = buildICalString({
			title: 'Project sync',
			start: '2026-06-20T10:00:00+02:00',
			end: '2026-06-20T11:00:00+02:00',
		});
		expect(uid).toBeTruthy();
		expect(iCalString).toContain('SUMMARY:Project sync');
		expect(iCalString).toContain('DTSTART:20260620T080000Z'); // 10:00 +02:00 → 08:00Z
		expect(iCalString).toContain('DTEND:20260620T090000Z');
		expect(iCalString).toContain('STATUS:CONFIRMED');
	});

	it('builds an all-day event with VALUE=DATE and an exclusive end', () => {
		const { iCalString } = buildICalString({
			title: 'Deadline',
			start: '2026-06-22',
			end: '2026-06-22',
			allDay: true,
		});
		expect(iCalString).toContain('DTSTART;VALUE=DATE:20260622');
		expect(iCalString).toContain('DTEND;VALUE=DATE:20260623'); // exclusive next day
	});

	it('writes a working invitation payload (METHOD/ORGANIZER/ATTENDEE) with NO SCHEDULE-AGENT=CLIENT', () => {
		const { iCalString } = buildICalString({
			title: 'Standup',
			start: '2026-06-20T09:00:00Z',
			end: '2026-06-20T09:30:00Z',
			organizer: { email: 'me@ilijaz.de', name: 'Me' },
			attendees: [
				{ email: 'alice@example.com', name: 'Alice', rsvp: true },
				{ email: 'bob@example.com', role: 'OPT-PARTICIPANT' },
			],
		});
		const ics = unfold(iCalString);
		expect(ics).toContain('ORGANIZER;CN=Me:mailto:me@ilijaz.de');
		expect(ics).toContain('mailto:alice@example.com');
		expect(ics).toContain('PARTSTAT=NEEDS-ACTION');
		expect(ics).toContain('RSVP=TRUE');
		expect(ics.toUpperCase()).not.toContain('SCHEDULE-AGENT');
		// A stored CalDAV object MUST NOT carry METHOD (RFC 4791 §4.1); Sabre rejects it
		// with HTTP 415. The server adds METHOD:REQUEST to the outgoing iMIP message.
		expect(ics).not.toContain('METHOD:');
	});

	it('never writes a METHOD property (forbidden on stored CalDAV objects)', () => {
		const { iCalString } = buildICalString({
			title: 'Solo',
			start: '2026-06-20T09:00:00Z',
			end: '2026-06-20T09:30:00Z',
		});
		expect(iCalString).not.toContain('METHOD:');
	});

	it('round-trips through the expander', () => {
		const { iCalString, uid } = buildICalString({
			title: 'Round trip',
			start: '2026-06-23T07:45:00Z',
			end: '2026-06-23T09:15:00Z',
		});
		const events = expandCalendarObject(iCalString, {
			rangeStart: new Date('2026-06-22T00:00:00Z'),
			rangeEnd: new Date('2026-06-24T00:00:00Z'),
		});
		expect(events).toHaveLength(1);
		expect(events[0].uid).toBe(uid);
		expect(events[0].title).toBe('Round trip');
		expect(events[0].start).toBe('2026-06-23T07:45:00.000Z');
	});

	it('writes a recurring event from a raw RRULE', () => {
		const { iCalString } = buildICalString({
			title: 'Weekly',
			start: '2026-06-22T08:00:00Z',
			end: '2026-06-22T08:30:00Z',
			rrule: 'FREQ=WEEKLY;BYDAY=MO',
		});
		expect(iCalString).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO');
	});
});

describe('applyEventUpdate', () => {
	const base = buildICalString({
		uid: 'evt-1@test',
		title: 'Original',
		start: '2026-06-20T09:00:00Z',
		end: '2026-06-20T10:00:00Z',
		sequence: 0,
	}).iCalString;

	it('updates the title and bumps SEQUENCE', () => {
		const { iCalString, uid } = applyEventUpdate(base, { title: 'Renamed' });
		expect(uid).toBe('evt-1@test');
		expect(iCalString).toContain('SUMMARY:Renamed');
		expect(iCalString).toContain('SEQUENCE:1');
	});

	it('moves the time when only start/end provided, keeping it parseable', () => {
		const { iCalString } = applyEventUpdate(base, {
			start: '2026-06-21T12:00:00Z',
			end: '2026-06-21T13:00:00Z',
		});
		const events = expandCalendarObject(iCalString, {
			rangeStart: new Date('2026-06-21T00:00:00Z'),
			rangeEnd: new Date('2026-06-22T00:00:00Z'),
		});
		expect(events[0].start).toBe('2026-06-21T12:00:00.000Z');
	});

	it('adds attendees + organizer on update without writing METHOD', () => {
		const { iCalString } = applyEventUpdate(base, {
			attendees: [{ email: 'carol@example.com' }],
			organizer: { email: 'me@ilijaz.de' },
		});
		const ics = unfold(iCalString);
		expect(ics).toContain('mailto:carol@example.com');
		expect(ics).toContain('ORGANIZER:mailto:me@ilijaz.de');
		expect(ics).not.toContain('METHOD:');
		expect(ics.toUpperCase()).not.toContain('SCHEDULE-AGENT');
	});
});
