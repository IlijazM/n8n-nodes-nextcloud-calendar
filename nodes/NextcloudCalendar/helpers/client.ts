/**
 * CalDAV client + credential helpers.
 *
 * One `DAVClient` is created and logged in per node execution (the previous
 * third-party node re-authenticated on every action). The node code talks to
 * Nextcloud through tsdav; n8n's HTTP helper is only used by the credential test.
 */
import { DAVClient } from 'tsdav';

import type { IExecuteFunctions, ILoadOptionsFunctions } from 'n8n-workflow';

export const CREDENTIAL_NAME = 'nextcloudCalendarApi';

export interface NextcloudCalendarCredential {
	serverUrl: string;
	username: string;
	appPassword: string;
	invitationEmail?: string;
}

export async function getCalendarCredentials(
	ctx: IExecuteFunctions | ILoadOptionsFunctions,
): Promise<NextcloudCalendarCredential> {
	const raw = await ctx.getCredentials(CREDENTIAL_NAME);
	const invitationEmail = raw.invitationEmail ? String(raw.invitationEmail).trim() : undefined;
	return {
		serverUrl: String(raw.serverUrl ?? '').replace(/\/+$/, ''),
		username: String(raw.username ?? ''),
		appPassword: String(raw.appPassword ?? ''),
		invitationEmail: invitationEmail || undefined,
	};
}

/** Normalize a Nextcloud base URL to its DAV root (`.../remote.php/dav`). */
export function davRootUrl(serverUrl: string): string {
	const base = serverUrl.replace(/\/+$/, '');
	return base.endsWith('/remote.php/dav') ? base : `${base}/remote.php/dav`;
}

export async function createDavClient(cred: NextcloudCalendarCredential): Promise<DAVClient> {
	const client = new DAVClient({
		serverUrl: davRootUrl(cred.serverUrl),
		credentials: { username: cred.username, password: cred.appPassword },
		authMethod: 'Basic',
		defaultAccountType: 'caldav',
	});
	await client.login();
	return client;
}
