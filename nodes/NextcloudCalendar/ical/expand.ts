/**
 * Recurrence-aware reader (server-agnostic).
 *
 * Parses a VCALENDAR object and expands its recurring event into the real
 * occurrences that fall within a window, honoring RRULE/RDATE/EXDATE and
 * RECURRENCE-ID overrides, with DST-correct times via the embedded VTIMEZONE.
 *
 * This is the fix for the class of bug where a node returns a recurring
 * event's *master* DTSTART (often months in the past) instead of the
 * occurrence that actually lands in the requested range.
 */
import ICAL from 'ical.js';

import type { CalendarEvent, EventAttendee, EventOrganizer } from '../types';

const DEFAULT_MAX_OCCURRENCES = 750;

export interface ExpandOptions {
	/** Inclusive-ish window start. Required to expand a recurring series. */
	rangeStart?: Date | null;
	/** Window end. */
	rangeEnd?: Date | null;
	/** Expand recurrences into occurrences (default true). When false, the master is returned as-is. */
	expandRecurrences?: boolean;
	/** Per-object cap on emitted occurrences (safety). */
	maxOccurrences?: number;
	/** CalDAV object URL/ETag to stamp onto every emitted event. */
	url?: string;
	etag?: string;
}

function stripMailto(value: unknown): string {
	return String(value ?? '').replace(/^mailto:/i, '');
}

function paramStr(prop: ICAL.Property, name: string): string | undefined {
	const value = prop.getParameter(name);
	if (value === undefined || value === null) return undefined;
	return Array.isArray(value) ? value.join(',') : String(value);
}

function timeToIso(time: ICAL.Time): string {
	if (time.isDate) {
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${time.year}-${pad(time.month)}-${pad(time.day)}T00:00:00.000Z`;
	}
	return time.toJSDate().toISOString();
}

function readOrganizer(comp: ICAL.Component): EventOrganizer | null {
	const prop = comp.getFirstProperty('organizer');
	if (!prop) return null;
	const email = stripMailto(prop.getFirstValue());
	if (!email) return null;
	const name = paramStr(prop, 'cn');
	return name ? { email, name } : { email };
}

function readAttendees(comp: ICAL.Component): EventAttendee[] {
	return comp.getAllProperties('attendee').map((prop) => {
		const attendee: EventAttendee = { email: stripMailto(prop.getFirstValue()) };
		const cn = paramStr(prop, 'cn');
		if (cn) attendee.name = cn;
		const role = paramStr(prop, 'role');
		if (role) attendee.role = role;
		const partstat = paramStr(prop, 'partstat');
		if (partstat) attendee.partstat = partstat;
		const cutype = paramStr(prop, 'cutype');
		if (cutype) attendee.cutype = cutype;
		const rsvp = paramStr(prop, 'rsvp');
		if (rsvp !== undefined) attendee.rsvp = rsvp.toUpperCase() === 'TRUE';
		return attendee;
	});
}

function readCategories(comp: ICAL.Component): string[] {
	const out: string[] = [];
	for (const prop of comp.getAllProperties('categories')) {
		for (const value of prop.getValues()) out.push(String(value));
	}
	return out;
}

interface FlattenMeta {
	isRecurring: boolean;
	recurrenceId: string | null;
	seriesRrule: string | null;
	url?: string;
	etag?: string;
}

function flatten(
	startTime: ICAL.Time,
	endTime: ICAL.Time,
	comp: ICAL.Component,
	meta: FlattenMeta,
): CalendarEvent {
	const tzid = !startTime.isDate && startTime.zone ? startTime.zone.tzid : null;
	const seqValue = comp.getFirstPropertyValue('sequence');

	const event: CalendarEvent = {
		uid: String(comp.getFirstPropertyValue('uid') ?? ''),
		title: String(comp.getFirstPropertyValue('summary') ?? ''),
		start: timeToIso(startTime),
		end: timeToIso(endTime),
		allDay: Boolean(startTime.isDate),
		timezone: tzid && tzid !== 'UTC' && tzid !== 'floating' ? tzid : null,
		description: String(comp.getFirstPropertyValue('description') ?? ''),
		location: String(comp.getFirstPropertyValue('location') ?? ''),
		status: (comp.getFirstPropertyValue('status') as string | null) ?? null,
		organizer: readOrganizer(comp),
		attendees: readAttendees(comp),
		categories: readCategories(comp),
		rrule: meta.seriesRrule,
		isRecurring: meta.isRecurring,
		recurrenceId: meta.recurrenceId,
		sequence: typeof seqValue === 'number' ? seqValue : null,
	};
	if (meta.url) event.url = meta.url;
	if (meta.etag) event.etag = meta.etag;
	return event;
}

/** Register any VTIMEZONEs embedded in the object so TZID conversions are DST-correct. */
function registerTimezones(comp: ICAL.Component): void {
	for (const vtimezone of comp.getAllSubcomponents('vtimezone')) {
		try {
			const tz = new ICAL.Timezone(vtimezone);
			if (tz.tzid && !ICAL.TimezoneService.has(tz.tzid)) {
				ICAL.TimezoneService.register(vtimezone);
			}
		} catch {
			// Ignore a malformed VTIMEZONE; the time may still resolve via a known zone.
		}
	}
}

/** Read the master VEVENT's UID from a raw VCALENDAR object (for find-by-UID), or null. */
export function readObjectUid(raw: string): string | null {
	let comp: ICAL.Component;
	try {
		comp = new ICAL.Component(ICAL.parse(raw));
	} catch {
		return null;
	}
	const vevents = comp.getAllSubcomponents('vevent');
	if (vevents.length === 0) return null;
	const master = vevents.find((c) => !c.hasProperty('recurrence-id')) ?? vevents[0];
	const uid = master.getFirstPropertyValue('uid');
	return uid ? String(uid) : null;
}

/**
 * Parse one VCALENDAR object and return its events as flat `CalendarEvent`s.
 * Recurring series are expanded within [rangeStart, rangeEnd]; non-recurring
 * events are returned once (and, when a range is given, filtered by overlap).
 */
export function expandCalendarObject(raw: string, options: ExpandOptions = {}): CalendarEvent[] {
	const expand = options.expandRecurrences !== false;
	const maxOcc = options.maxOccurrences ?? DEFAULT_MAX_OCCURRENCES;

	let comp: ICAL.Component;
	try {
		comp = new ICAL.Component(ICAL.parse(raw));
	} catch {
		return [];
	}
	registerTimezones(comp);

	const vevents = comp.getAllSubcomponents('vevent');
	if (vevents.length === 0) return [];

	const masterComp = vevents.find((c) => !c.hasProperty('recurrence-id')) ?? vevents[0];
	const event = new ICAL.Event(masterComp);
	for (const candidate of vevents) {
		if (candidate !== masterComp && candidate.hasProperty('recurrence-id')) {
			try {
				event.relateException(new ICAL.Event(candidate));
			} catch {
				// Ignore an unrelatable override component.
			}
		}
	}

	const rruleProp = masterComp.getFirstProperty('rrule');
	const seriesRrule = rruleProp ? String(rruleProp.getFirstValue()) : null;
	const recurring = event.isRecurring();

	// Master-only path: non-recurring, or expansion disabled.
	if (!recurring || !expand) {
		const startTime = event.startDate;
		const endTime = event.endDate;
		if (!recurring && options.rangeStart && options.rangeEnd) {
			const s = startTime.toJSDate().getTime();
			const e = endTime.toJSDate().getTime();
			if (!(s < options.rangeEnd.getTime() && e > options.rangeStart.getTime())) return [];
		}
		return [
			flatten(startTime, endTime, masterComp, {
				isRecurring: recurring,
				recurrenceId: null,
				seriesRrule,
				url: options.url,
				etag: options.etag,
			}),
		];
	}

	// Recurring + expand, but no window → return the master as a single representative.
	if (!options.rangeStart || !options.rangeEnd) {
		return [
			flatten(event.startDate, event.endDate, masterComp, {
				isRecurring: true,
				recurrenceId: null,
				seriesRrule,
				url: options.url,
				etag: options.etag,
			}),
		];
	}

	const rs = ICAL.Time.fromJSDate(options.rangeStart, true);
	const re = ICAL.Time.fromJSDate(options.rangeEnd, true);
	const out: CalendarEvent[] = [];
	const iterator = event.iterator();
	let guard = 0;
	const guardLimit = maxOcc * 4 + 16;

	for (let next = iterator.next(); next && guard < guardLimit; next = iterator.next()) {
		guard++;
		if (next.compare(re) > 0) break;
		const det = event.getOccurrenceDetails(next);
		if (det.endDate.compare(rs) <= 0) continue; // occurrence ends before the window
		if (det.startDate.compare(re) >= 0) continue; // occurrence starts after the window
		out.push(
			flatten(det.startDate, det.endDate, det.item.component, {
				isRecurring: true,
				recurrenceId: det.recurrenceId ? det.recurrenceId.toString() : next.toString(),
				seriesRrule,
				url: options.url,
				etag: options.etag,
			}),
		);
		if (out.length >= maxOcc) break;
	}
	return out;
}
