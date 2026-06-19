import { describe, it, expect, beforeAll, afterAll } from 'vitest';

import { NextcloudCalendar } from '../../nodes/NextcloudCalendar/NextcloudCalendar.node';
import { flushNextcloudJobs } from './globalSetup';
import { clearMailpit, waitForMessageTo } from './helpers/mailpit';
import { createExecuteContext } from './helpers/realContext';

const node = new NextcloudCalendar();

async function run(params: Record<string, unknown>) {
	const out = await node.execute.call(createExecuteContext(params));
	return out[0];
}

describe('Invitations (integration)', () => {
	let cal = '';

	beforeAll(async () => {
		await clearMailpit();
		const cals = await run({ resource: 'calendar', operation: 'getAll' });
		cal = cals[0].json.url as string;
	});

	it(
		'sends an iMIP invitation email to an attendee',
		async () => {
			const created = await run({
				resource: 'event',
				operation: 'create',
				calendar: cal,
				title: 'Project sync',
				start: '2026-09-15T09:00:00Z',
				end: '2026-09-15T10:00:00Z',
				allDay: false,
				additionalFields: {},
				attendees: {
					attendee: [
						{ email: 'invitee@example.com', name: 'Invitee', role: 'REQ-PARTICIPANT', rsvp: true },
					],
				},
			});
			expect(created[0].json.success).toBe(true);

			flushNextcloudJobs(); // flush any queued scheduling mail
			const message = await waitForMessageTo('invitee@example.com', 40000);
			expect(
				message,
				'expected an iMIP invitation email to invitee@example.com captured by mailpit',
			).toBeTruthy();
		},
		60000,
	);
});
