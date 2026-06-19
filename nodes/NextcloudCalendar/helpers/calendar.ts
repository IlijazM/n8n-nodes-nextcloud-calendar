/**
 * High-level calendar operations: tsdav (CalDAV transport) wired to the
 * iCal engine. Calendars are matched by URL (stable), falling back to
 * display name. Recurring events are expanded client-side via the engine.
 */
import { DAVClient, DAVNamespaceShort } from 'tsdav';

import { buildICalString, applyEventUpdate, type EventUpdate } from '../ical/build';
import { expandCalendarObject, readObjectUid } from '../ical/expand';
import type { BuildEventInput, CalendarEvent } from '../types';

type Client = InstanceType<typeof DAVClient>;
export type DavCalendar = Awaited<ReturnType<Client['fetchCalendars']>>[number];
type DavObject = Awaited<ReturnType<Client['fetchCalendarObjects']>>[number];

export interface CalendarSummary {
	url: string;
	displayName: string;
	color?: string;
	components: string[];
}

export function calendarDisplayName(cal: DavCalendar): string {
	const name = cal.displayName;
	return typeof name === 'string' ? name : '';
}

function stripSlash(url: string): string {
	return url.replace(/\/+$/, '');
}

export async function listCalendars(client: Client): Promise<DavCalendar[]> {
	return client.fetchCalendars();
}

export function toCalendarSummary(cal: DavCalendar): CalendarSummary {
	return {
		url: cal.url,
		displayName: calendarDisplayName(cal),
		color: cal.calendarColor,
		components: cal.components ?? [],
	};
}

/** Resolve a calendar selector (URL or display name) to a DAVCalendar. */
export async function resolveCalendar(client: Client, selector: string): Promise<DavCalendar> {
	const calendars = await client.fetchCalendars();
	const target = stripSlash(selector);
	const byUrl = calendars.find((c) => stripSlash(c.url) === target);
	if (byUrl) return byUrl;
	const byName = calendars.find((c) => calendarDisplayName(c) === selector);
	if (byName) return byName;
	throw new Error(`Calendar not found: "${selector}"`);
}

export interface RangeOptions {
	start: Date;
	end: Date;
	expand: boolean;
	maxOccurrences?: number;
}

/** Fetch + expand all events overlapping [start, end]. */
export async function getEventsInRange(
	client: Client,
	calendar: DavCalendar,
	options: RangeOptions,
): Promise<CalendarEvent[]> {
	const objects = await client.fetchCalendarObjects({
		calendar,
		timeRange: { start: options.start.toISOString(), end: options.end.toISOString() },
	});
	const events: CalendarEvent[] = [];
	for (const obj of objects) {
		if (!obj.data) continue;
		events.push(
			...expandCalendarObject(obj.data, {
				rangeStart: options.start,
				rangeEnd: options.end,
				expandRecurrences: options.expand,
				maxOccurrences: options.maxOccurrences,
				url: obj.url,
				etag: obj.etag,
			}),
		);
	}
	events.sort((a, b) => a.start.localeCompare(b.start));
	return events;
}

/** Substring/term search over the events in a range (title/description/location). */
export function filterEvents(
	events: CalendarEvent[],
	term: string,
	opts: { titlesOnly?: boolean; caseSensitive?: boolean } = {},
): CalendarEvent[] {
	const needle = opts.caseSensitive ? term : term.toLowerCase();
	const norm = (s: string) => (opts.caseSensitive ? s : s.toLowerCase());
	return events.filter((e) => {
		if (norm(e.title).includes(needle)) return true;
		if (opts.titlesOnly) return false;
		return norm(e.description).includes(needle) || norm(e.location).includes(needle);
	});
}

async function findEventObject(
	client: Client,
	calendar: DavCalendar,
	uid: string,
): Promise<DavObject | null> {
	const objects = await client.fetchCalendarObjects({ calendar });
	for (const obj of objects) {
		if (obj.data && readObjectUid(obj.data) === uid) return obj;
	}
	return null;
}

/** Get a single event (master definition) by UID. */
export async function getEvent(
	client: Client,
	calendar: DavCalendar,
	uid: string,
): Promise<CalendarEvent | null> {
	const obj = await findEventObject(client, calendar, uid);
	if (!obj?.data) return null;
	const [event] = expandCalendarObject(obj.data, {
		expandRecurrences: false,
		url: obj.url,
		etag: obj.etag,
	});
	return event ?? null;
}

async function assertOk(res: Response, action: string): Promise<void> {
	if (res.ok) return;
	let detail = '';
	try {
		detail = (await res.text()).slice(0, 500);
	} catch {
		// ignore unreadable body
	}
	throw new Error(`${action} failed: HTTP ${res.status} ${res.statusText}. ${detail}`.trim());
}

export interface WriteResult {
	uid: string;
	url: string;
	etag?: string;
	event: CalendarEvent | null;
}

export async function createEvent(
	client: Client,
	calendar: DavCalendar,
	input: BuildEventInput,
): Promise<WriteResult> {
	const { iCalString, uid } = buildICalString(input);
	const res = await client.createCalendarObject({ calendar, filename: `${uid}.ics`, iCalString });
	await assertOk(res, 'Create event');
	const url = res.headers.get('location') ?? `${stripSlash(calendar.url)}/${uid}.ics`;
	const etag = res.headers.get('etag') ?? undefined;
	const [event] = expandCalendarObject(iCalString, { expandRecurrences: false, url, etag });
	return { uid, url, etag, event: event ?? null };
}

export async function updateEvent(
	client: Client,
	calendar: DavCalendar,
	uid: string,
	updates: EventUpdate,
): Promise<WriteResult> {
	const obj = await findEventObject(client, calendar, uid);
	if (!obj?.data) throw new Error(`Event not found: "${uid}"`);
	const { iCalString } = applyEventUpdate(obj.data, updates, { bumpSequence: true });
	const res = await client.updateCalendarObject({
		calendarObject: { url: obj.url, etag: obj.etag, data: iCalString },
	});
	await assertOk(res, 'Update event');
	const etag = res.headers.get('etag') ?? obj.etag;
	const [event] = expandCalendarObject(iCalString, { expandRecurrences: false, url: obj.url, etag });
	return { uid, url: obj.url, etag, event: event ?? null };
}

export async function deleteEvent(
	client: Client,
	calendar: DavCalendar,
	uid: string,
): Promise<{ uid: string; url: string }> {
	const obj = await findEventObject(client, calendar, uid);
	if (!obj) throw new Error(`Event not found: "${uid}"`);
	const res = await client.deleteCalendarObject({
		calendarObject: { url: obj.url, etag: obj.etag },
	});
	await assertOk(res, 'Delete event');
	return { uid, url: obj.url };
}

export interface CreateCalendarInput {
	name: string;
	color?: string;
	description?: string;
}

function slugify(name: string): string {
	const base = name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return base || 'calendar';
}

export async function createCalendar(
	client: Client,
	input: CreateCalendarInput,
): Promise<CalendarSummary> {
	const calendars = await client.fetchCalendars();
	if (calendars.length === 0) {
		throw new Error('Cannot determine the calendar home URL (no existing calendars found)');
	}
	const home = calendars[0].url.replace(/[^/]+\/?$/, '');
	const id = `${slugify(input.name)}-${Date.now().toString(36)}`;
	const url = `${home}${id}/`;

	const props: Record<string, unknown> = {
		[`${DAVNamespaceShort.DAV}:displayname`]: input.name,
		[`${DAVNamespaceShort.CALDAV}:supported-calendar-component-set`]: {
			[`${DAVNamespaceShort.CALDAV}:comp`]: { _attributes: { name: 'VEVENT' } },
		},
	};
	if (input.description) props[`${DAVNamespaceShort.CALDAV}:calendar-description`] = input.description;
	if (input.color) props[`${DAVNamespaceShort.CALDAV_APPLE}:calendar-color`] = input.color;

	const responses = await client.makeCalendar({ url, props });
	const failed = responses.find((r) => r.status && r.status >= 400);
	if (failed) throw new Error(`Create calendar failed: HTTP ${failed.status}`);
	return { url, displayName: input.name, color: input.color, components: ['VEVENT'] };
}

export async function deleteCalendar(client: Client, selector: string): Promise<{ url: string }> {
	const calendar = await resolveCalendar(client, selector);
	const res = await client.deleteObject({ url: calendar.url });
	await assertOk(res, 'Delete calendar');
	return { url: calendar.url };
}
