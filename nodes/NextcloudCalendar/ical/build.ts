/**
 * iCalendar writer (server-agnostic).
 *
 * Builds VCALENDAR strings for create/update. Timed events are stored as UTC
 * instants (`DTSTART:...Z`) — unambiguous and VTIMEZONE-free; all-day events
 * use `VALUE=DATE` with an exclusive `DTEND`.
 *
 * Invitations: when attendees are present we add an `ORGANIZER` and `ATTENDEE`s
 * and deliberately never emit `SCHEDULE-AGENT=CLIENT`, so Nextcloud's
 * server-side scheduling sends the iMIP invitation emails. We do NOT add a
 * `METHOD` property: a calendar object stored on a CalDAV server MUST NOT have
 * one (RFC 4791 §4.1) — the server adds `METHOD:REQUEST` to the outgoing iMIP
 * message it generates.
 */
import ICAL from 'ical.js';

import type { BuildEventInput, EventAttendee, EventOrganizer } from '../types';

const DEFAULT_PRODID = '-//ilijaz//n8n-nodes-nextcloud-calendar//EN';

export interface EventUpdate {
	title?: string;
	start?: string;
	end?: string;
	allDay?: boolean;
	description?: string;
	location?: string;
	status?: string;
	rrule?: string;
	organizer?: EventOrganizer | null;
	attendees?: EventAttendee[];
}

function generateUid(): string {
	const rand = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
	return `${Date.now().toString(36)}-${rand}@n8n-nextcloud-calendar`;
}

function dateParts(iso: string): { year: number; month: number; day: number } {
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
	if (match) return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
	const date = new Date(iso);
	return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function allDayTime(iso: string): ICAL.Time {
	const { year, month, day } = dateParts(iso);
	return ICAL.Time.fromData({ year, month, day, isDate: true });
}

function utcTime(iso: string): ICAL.Time {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) throw new Error(`Invalid date/time: ${iso}`);
	return ICAL.Time.fromJSDate(date, true);
}

function addDays(time: ICAL.Time, days: number): ICAL.Time {
	const clone = time.clone();
	clone.adjust(days, 0, 0, 0);
	return clone;
}

function icalTimeToIso(time: ICAL.Time): string {
	if (time.isDate) {
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${time.year}-${pad(time.month)}-${pad(time.day)}`;
	}
	return time.toJSDate().toISOString();
}

function setDates(
	event: ICAL.Event,
	vevent: ICAL.Component,
	input: { start: string; end: string; allDay?: boolean },
): void {
	vevent.removeAllProperties('dtstart');
	vevent.removeAllProperties('dtend');
	if (input.allDay) {
		const start = allDayTime(input.start);
		let end = allDayTime(input.end);
		if (end.compare(start) <= 0) end = addDays(start, 1); // exclusive end; default to one day
		event.startDate = start;
		event.endDate = end;
	} else {
		event.startDate = utcTime(input.start);
		event.endDate = utcTime(input.end);
	}
}

function setOrganizer(vevent: ICAL.Component, organizer: EventOrganizer): void {
	vevent.removeAllProperties('organizer');
	const prop = vevent.addPropertyWithValue('organizer', `mailto:${organizer.email}`);
	if (organizer.name) prop.setParameter('cn', organizer.name);
}

function setAttendees(vevent: ICAL.Component, attendees: EventAttendee[]): void {
	vevent.removeAllProperties('attendee');
	for (const attendee of attendees) {
		if (!attendee.email) continue;
		const prop = vevent.addPropertyWithValue('attendee', `mailto:${attendee.email}`);
		prop.setParameter('role', attendee.role ?? 'REQ-PARTICIPANT');
		prop.setParameter('partstat', attendee.partstat ?? 'NEEDS-ACTION');
		prop.setParameter('rsvp', attendee.rsvp === false ? 'FALSE' : 'TRUE');
		if (attendee.cutype) prop.setParameter('cutype', attendee.cutype);
		if (attendee.name) prop.setParameter('cn', attendee.name);
		// Never set SCHEDULE-AGENT=CLIENT — that would suppress Nextcloud's iMIP send.
	}
}

/** Build a fresh VCALENDAR string for an event. Returns the string and the UID used. */
export function buildICalString(input: BuildEventInput): { iCalString: string; uid: string } {
	const uid = input.uid && input.uid.trim() ? input.uid.trim() : generateUid();
	const attendees = (input.attendees ?? []).filter((a) => a.email);

	const vcalendar = new ICAL.Component('vcalendar');
	vcalendar.updatePropertyWithValue('version', '2.0');
	vcalendar.updatePropertyWithValue('prodid', input.prodId ?? DEFAULT_PRODID);
	vcalendar.updatePropertyWithValue('calscale', 'GREGORIAN');

	const vevent = new ICAL.Component('vevent');
	vcalendar.addSubcomponent(vevent);
	const event = new ICAL.Event(vevent);
	event.uid = uid;
	event.summary = input.title ?? '';
	if (input.description) event.description = input.description;
	if (input.location) event.location = input.location;
	setDates(event, vevent, input);
	vevent.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
	vevent.updatePropertyWithValue('sequence', input.sequence ?? 0);
	vevent.updatePropertyWithValue('status', input.status ?? 'CONFIRMED');
	if (input.rrule) vevent.addPropertyWithValue('rrule', ICAL.Recur.fromString(input.rrule));
	if (input.organizer?.email) setOrganizer(vevent, input.organizer);
	if (attendees.length > 0) setAttendees(vevent, attendees);

	return { iCalString: vcalendar.toString(), uid };
}

/**
 * Apply a partial update to an existing VCALENDAR object (the master VEVENT),
 * bumping SEQUENCE so the server re-sends invitations on significant changes.
 */
export function applyEventUpdate(
	existingRaw: string,
	updates: EventUpdate,
	options: { bumpSequence?: boolean } = {},
): { iCalString: string; uid: string } {
	const vcalendar = new ICAL.Component(ICAL.parse(existingRaw));
	const vevents = vcalendar.getAllSubcomponents('vevent');
	if (vevents.length === 0) throw new Error('No VEVENT found in the existing calendar object');
	const vevent = vevents.find((c) => !c.hasProperty('recurrence-id')) ?? vevents[0];
	const event = new ICAL.Event(vevent);
	const uid = String(vevent.getFirstPropertyValue('uid') ?? '');

	if (updates.title !== undefined) event.summary = updates.title;
	if (updates.description !== undefined) {
		vevent.removeAllProperties('description');
		if (updates.description) event.description = updates.description;
	}
	if (updates.location !== undefined) {
		vevent.removeAllProperties('location');
		if (updates.location) event.location = updates.location;
	}
	if (updates.status !== undefined) vevent.updatePropertyWithValue('status', updates.status);

	if (updates.start !== undefined || updates.end !== undefined) {
		const existingStart = vevent.getFirstPropertyValue('dtstart') as ICAL.Time | null;
		const existingEnd = vevent.getFirstPropertyValue('dtend') as ICAL.Time | null;
		const allDay = updates.allDay ?? Boolean(existingStart?.isDate);
		const start = updates.start ?? (existingStart ? icalTimeToIso(existingStart) : '');
		const end = updates.end ?? (existingEnd ? icalTimeToIso(existingEnd) : '');
		setDates(event, vevent, { start, end, allDay });
	}

	if (updates.rrule !== undefined) {
		vevent.removeAllProperties('rrule');
		if (updates.rrule) vevent.addPropertyWithValue('rrule', ICAL.Recur.fromString(updates.rrule));
	}
	if (updates.organizer !== undefined) {
		vevent.removeAllProperties('organizer');
		if (updates.organizer?.email) setOrganizer(vevent, updates.organizer);
	}
	if (updates.attendees !== undefined) {
		setAttendees(vevent, updates.attendees.filter((a) => a.email));
	}

	vevent.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
	if (options.bumpSequence !== false) {
		const seq = vevent.getFirstPropertyValue('sequence');
		const current = typeof seq === 'number' ? seq : 0;
		vevent.updatePropertyWithValue('sequence', current + 1);
	}

	return { iCalString: vcalendar.toString(), uid };
}
