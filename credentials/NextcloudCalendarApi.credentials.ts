import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class NextcloudCalendarApi implements ICredentialType {
	name = 'nextcloudCalendarApi';

	displayName = 'Nextcloud Calendar API';

	icon: Icon = {
		light: 'file:../icons/nextcloud.svg',
		dark: 'file:../icons/nextcloud.dark.svg',
	};

	documentationUrl = 'https://docs.nextcloud.com/server/latest/user_manual/en/groupware/calendar.html';

	properties: INodeProperties[] = [
		{
			displayName: 'Server URL',
			name: 'serverUrl',
			type: 'string',
			default: '',
			placeholder: 'https://cloud.example.com',
			description: 'The URL of your Nextcloud instance, without /remote.php/dav',
			required: true,
		},
		{
			displayName: 'Username',
			name: 'username',
			type: 'string',
			default: '',
			required: true,
		},
		{
			displayName: 'App Password',
			name: 'appPassword',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description:
				'App password generated in Nextcloud under User Settings → Security → App passwords',
			required: true,
		},
		{
			displayName: 'Invitation Email',
			name: 'invitationEmail',
			type: 'string',
			default: '',
			placeholder: 'you@example.com',
			description:
				'The account email used as the ORGANIZER when sending invitations. Must match your Nextcloud account email exactly, or Nextcloud will not send invitation emails. Leave empty if you do not send invitations.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			auth: {
				username: '={{$credentials.username}}',
				password: '={{$credentials.appPassword}}',
			},
			headers: {
				'OCS-APIRequest': 'true',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.serverUrl}}',
			url: '/ocs/v2.php/cloud/user',
			method: 'GET',
			qs: { format: 'json' },
		},
	};
}
