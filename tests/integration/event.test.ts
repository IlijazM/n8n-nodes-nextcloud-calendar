import { describe, it, expect, beforeAll, afterAll } from 'vitest';

import { NextcloudCalendar } from '../../nodes/NextcloudCalendar/NextcloudCalendar.node';
import { createExecuteContext } from './helpers/realContext';

const node = new NextcloudCalendar();

async function run(params: Record<string, unknown>) {
	const out = await node.execute.call(createExecuteContext(params));
	return out[0];
}

const uidOf = (items: Awaited<ReturnType<typeof run>>) =>
	(items[0].json as { uid: string }).uid;

describe('Event resource (integration)', () => {
	let cal = '';

	beforeAll(async () => {
		// Use an existing calendar (the seeded "personal") so these tests don't depend on the create op.
		const cals = await run({ resource: 'calendar', operation: 'getAll' });
		expect(cals.length).toBeGreaterThan(0);
		cal = cals[0].json.url as string;
	});

	it('creates and reads back a single timed event', async () => {
		const created = await run({
			resource: 'event',
			operation: 'create',
			calendar: cal,
			title: 'Standup',
			start: '2026-09-07T09:00:00Z',
			end: '2026-09-07T09:30:00Z',
			allDay: false,
			additionalFields: { location: 'Room 1' },
			attendees: {},
		});
		expect(created[0].json.success).toBe(true);
		const uid = uidOf(created);

		const got = await run({ resource: 'event', operation: 'get', calendar: cal, eventId: uid });
		expect(got[0].json.title).toBe('Standup');
		expect(got[0].json.location).toBe('Room 1');
		expect(got[0].json.start).toBe('2026-09-07T09:00:00.000Z');

		const many = await run({
			resource: 'event',
			operation: 'getAll',
			calendar: cal,
			rangeStart: '2026-09-07T00:00:00Z',
			rangeEnd: '2026-09-08T00:00:00Z',
			expandRecurrences: true,
		});
		expect(many.map((i) => i.json.uid)).toContain(uid);
	});

	it('expands a recurring all-day event to the FUTURE occurrence (the core fix)', async () => {
		// Weekly all-day on Mondays starting 2026-06-22 (a Monday). Master date is 06-22.
		const created = await run({
			resource: 'event',
			operation: 'create',
			calendar: cal,
			title: 'Abgabe',
			start: '2026-06-22',
			end: '2026-06-22',
			allDay: true,
			additionalFields: { rrule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=12' },
			attendees: {},
		});
		expect(created[0].json.success).toBe(true);

		// Query a window 3 weeks later: Monday 2026-07-13.
		const items = await run({
			resource: 'event',
			operation: 'getAll',
			calendar: cal,
			rangeStart: '2026-07-13T00:00:00Z',
			rangeEnd: '2026-07-14T00:00:00Z',
			expandRecurrences: true,
		});
		const abgabe = items.find((i) => i.json.title === 'Abgabe');
		expect(abgabe, 'recurring occurrence should be returned in the future window').toBeTruthy();
		// The occurrence date, NOT the master 2026-06-22 — this is the bug we fixed.
		expect((abgabe!.json.start as string).startsWith('2026-07-13')).toBe(true);
		expect(abgabe!.json.allDay).toBe(true);
		expect(abgabe!.json.isRecurring).toBe(true);
	});

	it('updates an event title', async () => {
		const created = await run({
			resource: 'event',
			operation: 'create',
			calendar: cal,
			title: 'Before',
			start: '2026-09-10T10:00:00Z',
			end: '2026-09-10T11:00:00Z',
			allDay: false,
			additionalFields: {},
			attendees: {},
		});
		const uid = uidOf(created);
		await run({
			resource: 'event',
			operation: 'update',
			calendar: cal,
			eventId: uid,
			updateFields: { title: 'After' },
			attendees: {},
		});
		const got = await run({ resource: 'event', operation: 'get', calendar: cal, eventId: uid });
		expect(got[0].json.title).toBe('After');
	});

	it('deletes an event', async () => {
		const created = await run({
			resource: 'event',
			operation: 'create',
			calendar: cal,
			title: 'Temp',
			start: '2026-09-11T10:00:00Z',
			end: '2026-09-11T11:00:00Z',
			allDay: false,
			additionalFields: {},
			attendees: {},
		});
		const uid = uidOf(created);
		const del = await run({ resource: 'event', operation: 'delete', calendar: cal, eventId: uid });
		expect(del[0].json.success).toBe(true);

		const got = await run({
			resource: 'event',
			operation: 'getAll',
			calendar: cal,
			rangeStart: '2026-09-11T00:00:00Z',
			rangeEnd: '2026-09-12T00:00:00Z',
			expandRecurrences: true,
		});
		expect(got.map((i) => i.json.uid)).not.toContain(uid);
	});
});
