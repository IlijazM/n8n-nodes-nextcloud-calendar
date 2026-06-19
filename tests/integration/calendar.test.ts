import { describe, it, expect } from 'vitest';

import { NextcloudCalendar } from '../../nodes/NextcloudCalendar/NextcloudCalendar.node';
import { createExecuteContext } from './helpers/realContext';

const node = new NextcloudCalendar();

async function run(params: Record<string, unknown>) {
	const out = await node.execute.call(createExecuteContext(params));
	return out[0];
}

describe('Calendar resource (integration)', () => {
	let url = '';

	it('creates a calendar', async () => {
		const items = await run({
			resource: 'calendar',
			operation: 'create',
			name: 'IT Calendar',
			additionalFields: { color: '#FF0000' },
		});
		expect(items).toHaveLength(1);
		url = items[0].json.url as string;
		expect(url).toContain('/remote.php/dav/calendars/');
	});

	it('lists calendars including the new one', async () => {
		const items = await run({ resource: 'calendar', operation: 'getAll' });
		expect(items.map((i) => i.json.url)).toContain(url);
	});

	it('deletes the calendar', async () => {
		const del = await run({ resource: 'calendar', operation: 'delete', calendar: url });
		expect(del[0].json.success).toBe(true);
		const after = await run({ resource: 'calendar', operation: 'getAll' });
		expect(after.map((i) => i.json.url)).not.toContain(url);
	});
});
