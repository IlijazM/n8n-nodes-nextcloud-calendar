/**
 * Fake n8n execution contexts for integration tests.
 *
 * The node talks to Nextcloud via tsdav (its own HTTP), so — unlike a node that
 * uses n8n's HTTP helper — we only need `getCredentials` to return real creds;
 * tsdav then hits the live container. `getNodeParameter` returns the supplied
 * params (resourceLocator values are passed as plain strings).
 */
import type { IDataObject, IExecuteFunctions, ILoadOptionsFunctions } from 'n8n-workflow';

export function testCredentials(): IDataObject {
	return {
		serverUrl: process.env.NEXTCLOUD_URL ?? 'http://localhost:8080',
		username: process.env.NEXTCLOUD_CAL_USER ?? 'admin',
		appPassword: process.env.NEXTCLOUD_CAL_PASS ?? 'testpassword123',
		invitationEmail: process.env.NEXTCLOUD_CAL_EMAIL ?? 'admin@example.com',
	};
}

export function createExecuteContext(
	params: Record<string, unknown>,
	inputItems: Array<{ json: IDataObject }> = [{ json: {} }],
): IExecuteFunctions {
	return {
		getInputData: () => inputItems,
		getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) =>
			params[name] !== undefined ? params[name] : fallback,
		continueOnFail: () => false,
		getNode: () =>
			({ name: 'NextcloudCalendar', type: 'nextcloudCalendar' }) as ReturnType<
				IExecuteFunctions['getNode']
			>,
		getCredentials: async () => testCredentials(),
	} as unknown as IExecuteFunctions;
}

export function createLoadOptionsContext(): ILoadOptionsFunctions {
	return {
		getCredentials: async () => testCredentials(),
		getNode: () =>
			({ name: 'NextcloudCalendar', type: 'nextcloudCalendar' }) as ReturnType<
				ILoadOptionsFunctions['getNode']
			>,
	} as unknown as ILoadOptionsFunctions;
}
