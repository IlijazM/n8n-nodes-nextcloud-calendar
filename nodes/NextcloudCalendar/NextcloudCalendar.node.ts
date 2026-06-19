import {
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type ILoadOptionsFunctions,
	type INodeExecutionData,
	type INodeListSearchResult,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';

import { calendarOperations, calendarFields } from './descriptions/calendar.description';
import { eventOperations, eventFields } from './descriptions/event.description';
import {
	calendarDisplayName,
	createCalendar,
	createEvent,
	deleteCalendar,
	deleteEvent,
	filterEvents,
	getEvent,
	getEventsInRange,
	listCalendars,
	resolveCalendar,
	toCalendarSummary,
	updateEvent,
} from './helpers/calendar';
import { createDavClient, getCalendarCredentials } from './helpers/client';
import type { BuildEventInput, CalendarEvent, EventAttendee } from './types';
import type { EventUpdate } from './ical/build';

function parseAttendees(raw: IDataObject | undefined): EventAttendee[] {
	const list = (raw?.attendee as IDataObject[] | undefined) ?? [];
	return list
		.map((a) => {
			const attendee: EventAttendee = { email: String(a.email ?? '').trim() };
			if (a.name) attendee.name = String(a.name);
			if (a.role) attendee.role = String(a.role);
			if (typeof a.rsvp === 'boolean') attendee.rsvp = a.rsvp;
			return attendee;
		})
		.filter((a) => a.email);
}

export class NextcloudCalendar implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Nextcloud Calendar',
		name: 'nextcloudCalendar',
		icon: {
			light: 'file:../../icons/nextcloud.svg',
			dark: 'file:../../icons/nextcloud.dark.svg',
		},
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Read and manage Nextcloud Calendar events over CalDAV, with correct recurrence handling and invitations',
		defaults: { name: 'Nextcloud Calendar' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'nextcloudCalendarApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Calendar', value: 'calendar' },
					{ name: 'Event', value: 'event' },
				],
				default: 'event',
			},
			...calendarOperations,
			...calendarFields,
			...eventOperations,
			...eventFields,
		],
	};

	methods = {
		listSearch: {
			async searchCalendars(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const cred = await getCalendarCredentials(this);
				const client = await createDavClient(cred);
				const calendars = await listCalendars(client);
				const needle = filter?.toLowerCase();
				const results = calendars
					.map((c) => {
						const name = calendarDisplayName(c) || c.url;
						return { name, value: c.url, url: c.url };
					})
					.filter((r) => !needle || r.name.toLowerCase().includes(needle));
				return { results };
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;

		const cred = await getCalendarCredentials(this);
		let client: Awaited<ReturnType<typeof createDavClient>>;
		try {
			client = await createDavClient(cred);
		} catch (error) {
			throw new NodeOperationError(
				this.getNode(),
				`Could not connect to Nextcloud CalDAV: ${(error as Error).message}`,
			);
		}

		for (let i = 0; i < items.length; i++) {
			try {
				const emitEvents = (events: CalendarEvent[]) => {
					const returnAsList = this.getNodeParameter('returnAsList', i, false) as boolean;
					if (returnAsList) {
						returnData.push({
							json: { events, count: events.length } as unknown as IDataObject,
							pairedItem: { item: i },
						});
						return;
					}
					for (const event of events) {
						returnData.push({ json: event as unknown as IDataObject, pairedItem: { item: i } });
					}
				};

				if (resource === 'calendar') {
					if (operation === 'getAll') {
						const calendars = await listCalendars(client);
						for (const cal of calendars) {
							returnData.push({
								json: toCalendarSummary(cal) as unknown as IDataObject,
								pairedItem: { item: i },
							});
						}
					} else if (operation === 'create') {
						const name = this.getNodeParameter('name', i) as string;
						const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
						const summary = await createCalendar(client, {
							name,
							color: additional.color as string | undefined,
							description: additional.description as string | undefined,
						});
						returnData.push({
							json: summary as unknown as IDataObject,
							pairedItem: { item: i },
						});
					} else if (operation === 'delete') {
						const selector = this.getNodeParameter('calendar', i, '', {
							extractValue: true,
						}) as string;
						const result = await deleteCalendar(client, selector);
						returnData.push({
							json: { success: true, ...result },
							pairedItem: { item: i },
						});
					}
				} else if (resource === 'event') {
					const selector = this.getNodeParameter('calendar', i, '', {
						extractValue: true,
					}) as string;

					if (operation === 'getAll') {
						const calendar = await resolveCalendar(client, selector);
						const events = await getEventsInRange(client, calendar, {
							start: new Date(this.getNodeParameter('rangeStart', i) as string),
							end: new Date(this.getNodeParameter('rangeEnd', i) as string),
							expand: this.getNodeParameter('expandRecurrences', i, true) as boolean,
						});
						emitEvents(events);
					} else if (operation === 'search') {
						const calendar = await resolveCalendar(client, selector);
						const events = await getEventsInRange(client, calendar, {
							start: new Date(this.getNodeParameter('rangeStart', i) as string),
							end: new Date(this.getNodeParameter('rangeEnd', i) as string),
							expand: this.getNodeParameter('expandRecurrences', i, true) as boolean,
						});
						const term = this.getNodeParameter('searchTerm', i) as string;
						const searchOptions = this.getNodeParameter('searchOptions', i, {}) as IDataObject;
						emitEvents(
							filterEvents(events, term, {
								titlesOnly: searchOptions.titlesOnly as boolean | undefined,
								caseSensitive: searchOptions.caseSensitive as boolean | undefined,
							}),
						);
					} else if (operation === 'nextEvents') {
						const calendar = await resolveCalendar(client, selector);
						const lookAheadDays = this.getNodeParameter('lookAheadDays', i, 90) as number;
						const maxResults = this.getNodeParameter('maxResults', i, 10) as number;
						const now = new Date();
						const end = new Date(now.getTime() + lookAheadDays * 24 * 60 * 60 * 1000);
						const events = await getEventsInRange(client, calendar, {
							start: now,
							end,
							expand: this.getNodeParameter('expandRecurrences', i, true) as boolean,
						});
						emitEvents(events.slice(0, maxResults));
					} else if (operation === 'get') {
						const calendar = await resolveCalendar(client, selector);
						const uid = this.getNodeParameter('eventId', i) as string;
						const event = await getEvent(client, calendar, uid);
						if (!event) throw new NodeOperationError(this.getNode(), `Event not found: "${uid}"`, { itemIndex: i });
						returnData.push({ json: event as unknown as IDataObject, pairedItem: { item: i } });
					} else if (operation === 'create') {
						const calendar = await resolveCalendar(client, selector);
						const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
						const attendees = parseAttendees(this.getNodeParameter('attendees', i, {}) as IDataObject);
						const input: BuildEventInput = {
							title: this.getNodeParameter('title', i) as string,
							start: this.getNodeParameter('start', i) as string,
							end: this.getNodeParameter('end', i) as string,
							allDay: this.getNodeParameter('allDay', i, false) as boolean,
							description: additional.description as string | undefined,
							location: additional.location as string | undefined,
							status: additional.status as string | undefined,
							rrule: additional.rrule as string | undefined,
							attendees,
						};
						if (attendees.length > 0 && cred.invitationEmail) {
							input.organizer = { email: cred.invitationEmail };
						}
						const result = await createEvent(client, calendar, input);
						returnData.push({
							json: { success: true, ...result } as unknown as IDataObject,
							pairedItem: { item: i },
						});
					} else if (operation === 'update') {
						const calendar = await resolveCalendar(client, selector);
						const uid = this.getNodeParameter('eventId', i) as string;
						const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
						const attendees = parseAttendees(this.getNodeParameter('attendees', i, {}) as IDataObject);
						const updates: EventUpdate = {};
						if (fields.title !== undefined) updates.title = fields.title as string;
						if (fields.description !== undefined) updates.description = fields.description as string;
						if (fields.location !== undefined) updates.location = fields.location as string;
						if (fields.status !== undefined) updates.status = fields.status as string;
						if (fields.rrule !== undefined) updates.rrule = fields.rrule as string;
						if (fields.start !== undefined) updates.start = fields.start as string;
						if (fields.end !== undefined) updates.end = fields.end as string;
						if (fields.allDay !== undefined) updates.allDay = fields.allDay as boolean;
						if (attendees.length > 0) {
							updates.attendees = attendees;
							if (cred.invitationEmail) updates.organizer = { email: cred.invitationEmail };
						}
						const result = await updateEvent(client, calendar, uid, updates);
						returnData.push({
							json: { success: true, ...result } as unknown as IDataObject,
							pairedItem: { item: i },
						});
					} else if (operation === 'delete') {
						const calendar = await resolveCalendar(client, selector);
						const uid = this.getNodeParameter('eventId', i) as string;
						const result = await deleteEvent(client, calendar, uid);
						returnData.push({
							json: { success: true, ...result },
							pairedItem: { item: i },
						});
					}
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
