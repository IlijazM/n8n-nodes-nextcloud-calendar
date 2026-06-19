import type { INodeProperties } from 'n8n-workflow';

const showFor = (operations: string[]) => ({
	show: { resource: ['event'], operation: operations },
});

export const eventOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['event'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a new event (optionally inviting attendees)',
				action: 'Create an event',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete an event by UID',
				action: 'Delete an event',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a single event by UID',
				action: 'Get an event',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get events within a time range, expanding recurrences',
				action: 'Get many events',
			},
			{
				name: 'Next Events',
				value: 'nextEvents',
				description: 'Get the next upcoming events from now',
				action: 'Get the next events',
			},
			{
				name: 'Search',
				value: 'search',
				description: 'Search events in a time range by term',
				action: 'Search events',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Update an existing event by UID',
				action: 'Update an event',
			},
		],
		default: 'getAll',
	},
];

const calendarLocator: INodeProperties = {
	displayName: 'Calendar',
	name: 'calendar',
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description: 'The calendar to operate on',
	displayOptions: { show: { resource: ['event'] } },
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchCalendars', searchable: true },
		},
		{
			displayName: 'By URL',
			name: 'url',
			type: 'string',
			placeholder: 'https://cloud.example.com/remote.php/dav/calendars/user/personal/',
		},
	],
};

const attendeesField: INodeProperties = {
	displayName: 'Attendees',
	name: 'attendees',
	type: 'fixedCollection',
	typeOptions: { multipleValues: true },
	default: {},
	description: 'People to invite. Nextcloud emails them when a valid organizer email is configured on the credential.',
	displayOptions: showFor(['create', 'update']),
	options: [
		{
			name: 'attendee',
			displayName: 'Attendee',
			values: [
				{
					displayName: 'Email',
					name: 'email',
					type: 'string',
					default: '',
					placeholder: 'name@example.com',
					description: 'Email address of the attendee',
				},
				{
					displayName: 'Name',
					name: 'name',
					type: 'string',
					default: '',
					description: 'Display name of the attendee',
				},
				{
					displayName: 'Role',
					name: 'role',
					type: 'options',
					default: 'REQ-PARTICIPANT',
					options: [
						{ name: 'Chair', value: 'CHAIR' },
						{ name: 'Optional Participant', value: 'OPT-PARTICIPANT' },
						{ name: 'Required Participant', value: 'REQ-PARTICIPANT' },
					],
					description: 'Participation role of the attendee',
				},
				{
					displayName: 'RSVP',
					name: 'rsvp',
					type: 'boolean',
					default: true,
					description: 'Whether to request a response from the attendee',
				},
			],
		},
	],
};

const statusOptions = [
	{ name: 'Cancelled', value: 'CANCELLED' },
	{ name: 'Confirmed', value: 'CONFIRMED' },
	{ name: 'Tentative', value: 'TENTATIVE' },
];

export const eventFields: INodeProperties[] = [
	calendarLocator,

	// ---- Identifier (get / update / delete) ----
	{
		displayName: 'Event UID',
		name: 'eventId',
		type: 'string',
		default: '',
		required: true,
		description: 'The UID of the event',
		displayOptions: showFor(['get', 'update', 'delete']),
	},

	// ---- Time range (get many / search) ----
	{
		displayName: 'Start',
		name: 'rangeStart',
		type: 'dateTime',
		default: '={{ $now }}',
		required: true,
		description: 'Start of the time range to search',
		displayOptions: showFor(['getAll', 'search']),
	},
	{
		displayName: 'End',
		name: 'rangeEnd',
		type: 'dateTime',
		default: '={{ $now.plus({ weeks: 1 }) }}',
		required: true,
		description: 'End of the time range to search',
		displayOptions: showFor(['getAll', 'search']),
	},

	// ---- Search-specific ----
	{
		displayName: 'Search Term',
		name: 'searchTerm',
		type: 'string',
		default: '',
		required: true,
		description: 'Term to look for in the event title (and description/location)',
		displayOptions: showFor(['search']),
	},
	{
		displayName: 'Search Options',
		name: 'searchOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: showFor(['search']),
		options: [
			{
				displayName: 'Case Sensitive',
				name: 'caseSensitive',
				type: 'boolean',
				default: false,
				description: 'Whether the search is case sensitive',
			},
			{
				displayName: 'Titles Only',
				name: 'titlesOnly',
				type: 'boolean',
				default: false,
				description: 'Whether to match the title only, ignoring description and location',
			},
		],
	},

	// ---- Next Events ----
	{
		displayName: 'Max Results',
		name: 'maxResults',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 10,
		description: 'Maximum number of upcoming events to return',
		displayOptions: showFor(['nextEvents']),
	},
	{
		displayName: 'Look Ahead (Days)',
		name: 'lookAheadDays',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 90,
		description: 'How many days from now to look ahead for upcoming events',
		displayOptions: showFor(['nextEvents']),
	},

	// ---- Shared read toggles ----
	{
		displayName: 'Expand Recurrences',
		name: 'expandRecurrences',
		type: 'boolean',
		default: true,
		description: 'Whether to expand recurring events into their individual occurrences within the range. When off, the master event is returned with its raw recurrence rule.',
		displayOptions: showFor(['getAll', 'search', 'nextEvents']),
	},
	{
		displayName: 'Return as Single List',
		name: 'returnAsList',
		type: 'boolean',
		default: false,
		description:
			'Whether to return all events as one item containing an array, instead of one item per event',
		displayOptions: showFor(['getAll', 'search', 'nextEvents']),
	},

	// ---- Create ----
	{
		displayName: 'Title',
		name: 'title',
		type: 'string',
		default: '',
		required: true,
		description: 'Title (summary) of the event',
		displayOptions: showFor(['create']),
	},
	{
		displayName: 'Start',
		name: 'start',
		type: 'dateTime',
		default: '={{ $now }}',
		required: true,
		description: 'Start date/time of the event',
		displayOptions: showFor(['create']),
	},
	{
		displayName: 'End',
		name: 'end',
		type: 'dateTime',
		default: '={{ $now.plus({ hours: 1 }) }}',
		required: true,
		description: 'End date/time of the event',
		displayOptions: showFor(['create']),
	},
	{
		displayName: 'All Day',
		name: 'allDay',
		type: 'boolean',
		default: false,
		description: 'Whether the event lasts the whole day (date only, no time)',
		displayOptions: showFor(['create']),
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: showFor(['create']),
		options: [
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				typeOptions: { rows: 3 },
				default: '',
				description: 'Description of the event',
			},
			{
				displayName: 'Location',
				name: 'location',
				type: 'string',
				default: '',
				description: 'Location of the event',
			},
			{
				displayName: 'Recurrence Rule (RRULE)',
				name: 'rrule',
				type: 'string',
				default: '',
				placeholder: 'FREQ=WEEKLY;BYDAY=MO',
				description: 'Raw iCalendar recurrence rule to make the event repeat',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'CONFIRMED',
				options: statusOptions,
				description: 'Status of the event',
			},
		],
	},
	attendeesField,

	// ---- Update ----
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: showFor(['update']),
		options: [
			{
				displayName: 'All Day',
				name: 'allDay',
				type: 'boolean',
				default: false,
				description: 'Whether the event lasts the whole day (date only, no time)',
			},
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				typeOptions: { rows: 3 },
				default: '',
				description: 'Description of the event',
			},
			{
				displayName: 'End',
				name: 'end',
				type: 'dateTime',
				default: '={{ $now.plus({ hours: 1 }) }}',
				description: 'End date/time of the event',
			},
			{
				displayName: 'Location',
				name: 'location',
				type: 'string',
				default: '',
				description: 'Location of the event',
			},
			{
				displayName: 'Recurrence Rule (RRULE)',
				name: 'rrule',
				type: 'string',
				default: '',
				placeholder: 'FREQ=WEEKLY;BYDAY=MO',
				description: 'Raw iCalendar recurrence rule to make the event repeat',
			},
			{
				displayName: 'Start',
				name: 'start',
				type: 'dateTime',
				default: '={{ $now }}',
				description: 'Start date/time of the event',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'CONFIRMED',
				options: statusOptions,
				description: 'Status of the event',
			},
			{
				displayName: 'Title',
				name: 'title',
				type: 'string',
				default: '',
				description: 'Title (summary) of the event',
			},
		],
	},
];
