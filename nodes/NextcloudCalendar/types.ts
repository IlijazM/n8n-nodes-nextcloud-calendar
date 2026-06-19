/**
 * Shared types for the Nextcloud Calendar node.
 *
 * The flat `CalendarEvent` is the shape returned to n8n. For recurring events
 * each emitted occurrence is a separate `CalendarEvent` whose `start`/`end`
 * are the *occurrence's* real instant (DST-correct), not the master's.
 */

export interface EventOrganizer {
	email: string;
	name?: string;
}

export interface EventAttendee {
	email: string;
	name?: string;
	/** REQ-PARTICIPANT | OPT-PARTICIPANT | NON-PARTICIPANT | CHAIR */
	role?: string;
	/** NEEDS-ACTION | ACCEPTED | DECLINED | TENTATIVE | DELEGATED */
	partstat?: string;
	rsvp?: boolean;
	/** INDIVIDUAL | GROUP | RESOURCE | ROOM */
	cutype?: string;
}

export interface CalendarEvent {
	uid: string;
	title: string;
	/** ISO 8601 UTC instant. All-day events use `YYYY-MM-DDT00:00:00.000Z`. */
	start: string;
	/** ISO 8601 UTC instant (exclusive end for all-day events). */
	end: string;
	allDay: boolean;
	/** Source IANA timezone for timed events, else null. */
	timezone: string | null;
	description: string;
	location: string;
	status: string | null;
	organizer: EventOrganizer | null;
	attendees: EventAttendee[];
	categories: string[];
	/** Raw RRULE of the series if this event recurs, else null. */
	rrule: string | null;
	isRecurring: boolean;
	/**
	 * For an expanded occurrence: the original slot it maps to (RECURRENCE-ID),
	 * which identifies the instance within its series. Null for non-recurring
	 * events and for the unexpanded master.
	 */
	recurrenceId: string | null;
	sequence: number | null;
	/** CalDAV object URL (filled by the node from the DAV response). */
	url?: string;
	/** CalDAV ETag (filled by the node). */
	etag?: string;
}

export interface BuildEventInput {
	uid?: string;
	title: string;
	/** ISO 8601 (with offset or Z). For all-day, only the date part is used. */
	start: string;
	end: string;
	allDay?: boolean;
	description?: string;
	location?: string;
	/** CONFIRMED | TENTATIVE | CANCELLED */
	status?: string;
	sequence?: number;
	/** Raw RRULE string, e.g. `FREQ=WEEKLY;BYDAY=MO`. */
	rrule?: string;
	organizer?: EventOrganizer | null;
	attendees?: EventAttendee[];
	prodId?: string;
}
