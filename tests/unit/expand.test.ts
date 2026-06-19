import { describe, it, expect } from 'vitest';

import { expandCalendarObject } from '../../nodes/NextcloudCalendar/ical/expand';
import {
	ABGABE_SWS,
	ABGABE_MCI,
	TIMED_SERIES,
	DST_SERIES,
	SINGLE_TIMED,
} from './ical-fixtures';

// Window covering Monday 2026-06-22 .. Wednesday 2026-06-24 (the production-bug window).
const monWindow = {
	rangeStart: new Date('2026-06-22T00:00:00+02:00'),
	rangeEnd: new Date('2026-06-24T23:59:59+02:00'),
};

describe('expandCalendarObject — recurrence expansion', () => {
	it('expands the weekly all-day "Abgabe SWS" onto Monday 2026-06-22 (the bug)', () => {
		const events = expandCalendarObject(ABGABE_SWS, monWindow);
		expect(events).toHaveLength(1);
		expect(events[0].start).toBe('2026-06-22T00:00:00.000Z');
		expect(events[0].end).toBe('2026-06-23T00:00:00.000Z');
		expect(events[0].allDay).toBe(true);
		expect(events[0].isRecurring).toBe(true);
		expect(events[0].title).toBe('Abgabe SWS');
		expect(events[0].rrule).toContain('FREQ=WEEKLY');
	});

	it('expands the biweekly all-day "Abgabe MCI" onto Monday 2026-06-22 (the bug)', () => {
		const events = expandCalendarObject(ABGABE_MCI, monWindow);
		expect(events).toHaveLength(1);
		expect(events[0].start).toBe('2026-06-22T00:00:00.000Z');
		expect(events[0].title).toBe('Abgabe Mensch-Computer-Interaktion');
	});

	it('does NOT return the master date when it is outside the window', () => {
		const events = expandCalendarObject(ABGABE_SWS, monWindow);
		// master DTSTART is 2026-05-11 — must never leak through as the occurrence date
		expect(events.every((e) => !e.start.startsWith('2026-05-11'))).toBe(true);
	});

	it('honors EXDATE and RECURRENCE-ID overrides, DST-correct (CEST = +02:00)', () => {
		const events = expandCalendarObject(TIMED_SERIES, {
			rangeStart: new Date('2026-06-15T00:00:00+02:00'),
			rangeEnd: new Date('2026-07-06T23:59:59+02:00'),
		});
		const byStart = events.map((e) => e.start);
		// 06-22 is EXDATE'd out; 06-29 is moved to 14:00 Berlin (=12:00Z) with a new title.
		expect(byStart).toContain('2026-06-15T07:45:00.000Z'); // 09:45 CEST
		expect(byStart).not.toContain('2026-06-22T07:45:00.000Z'); // excluded
		expect(byStart).toContain('2026-06-29T12:00:00.000Z'); // moved occurrence
		expect(byStart).toContain('2026-07-06T07:45:00.000Z');
		const moved = events.find((e) => e.start === '2026-06-29T12:00:00.000Z');
		expect(moved?.title).toBe('Lecture (moved)');
		expect(events[0].timezone).toBe('Europe/Berlin');
	});

	it('preserves wall-clock across the autumn DST boundary (CEST→CET)', () => {
		const events = expandCalendarObject(DST_SERIES, {
			rangeStart: new Date('2026-10-19T00:00:00+02:00'),
			rangeEnd: new Date('2026-10-26T23:59:59+01:00'),
		});
		const byStart = events.map((e) => e.start);
		// 09:00 Berlin: Oct 19 is CEST (+02 → 07:00Z); Oct 26 is CET (+01 → 08:00Z). Same wall-clock.
		expect(byStart).toContain('2026-10-19T07:00:00.000Z');
		expect(byStart).toContain('2026-10-26T08:00:00.000Z');
	});

	it('returns a non-recurring event once when it overlaps the window', () => {
		const events = expandCalendarObject(SINGLE_TIMED, monWindow);
		expect(events).toHaveLength(1);
		expect(events[0].isRecurring).toBe(false);
		expect(events[0].start).toBe('2026-06-23T07:45:00.000Z');
		expect(events[0].location).toBe('Room 1');
	});

	it('filters out a non-recurring event outside the window', () => {
		const events = expandCalendarObject(SINGLE_TIMED, {
			rangeStart: new Date('2026-07-01T00:00:00Z'),
			rangeEnd: new Date('2026-07-31T00:00:00Z'),
		});
		expect(events).toHaveLength(0);
	});

	it('with expandRecurrences=false returns the master with its raw RRULE', () => {
		const events = expandCalendarObject(ABGABE_SWS, { ...monWindow, expandRecurrences: false });
		expect(events).toHaveLength(1);
		expect(events[0].start).toBe('2026-05-11T00:00:00.000Z'); // master date, intentionally
		expect(events[0].rrule).toContain('FREQ=WEEKLY');
	});

	it('stamps url/etag onto every emitted occurrence', () => {
		const events = expandCalendarObject(TIMED_SERIES, {
			rangeStart: new Date('2026-06-15T00:00:00+02:00'),
			rangeEnd: new Date('2026-07-06T23:59:59+02:00'),
			url: 'https://cloud/remote.php/dav/.../lecture.ics',
			etag: '"abc"',
		});
		expect(events.length).toBeGreaterThan(0);
		expect(events.every((e) => e.url === 'https://cloud/remote.php/dav/.../lecture.ics')).toBe(true);
		expect(events.every((e) => e.etag === '"abc"')).toBe(true);
	});

	it('returns [] for unparseable input', () => {
		expect(expandCalendarObject('not a calendar')).toEqual([]);
	});
});
